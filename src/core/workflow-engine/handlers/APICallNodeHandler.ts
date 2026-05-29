import { WorkflowNode, APICallNodeData } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";
import { Http } from "@/core/services/HttpService";
import { auditLogger } from "@/core/utils/AuditLogger";

interface FileData {
  name: string;
  size: number;
  type: string;
  base64?: string;
  isFile?: boolean;
}

export class APICallNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // API Call nodes should have data with URL, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext
  ): Promise<NodeResult> {
    const data = node.data as APICallNodeData || {} as APICallNodeData;

    // Evaluate URL with variables
    const url = context.evaluateExpression(data.url);

    // Evaluate params
    const params = data.params ? context.evaluateObject(data.params) : {};

    // Evaluate headers
    // Workflow JSON may store headers as a JSON string (e.g. "{'Content-Type': 'application/json'}") —
    // parse it back to an object so header keys can be accessed properly.
    let rawHeaders = data.headers ? context.evaluateObject(data.headers) : {};
    if (typeof rawHeaders === 'string') {
      try {
        rawHeaders = JSON.parse(rawHeaders.replace(/'/g, '"'));
      } catch {
        rawHeaders = {};
      }
    }
    const headers = rawHeaders as Record<string, string>;

    // Evaluate body (for POST/PUT)
    const body = data.body ? context.evaluateObject(data.body) : undefined;

    // Track journey
    context.trackJourneyStep("API Call");

    try {
      // Build URL with query params for GET requests
      let finalUrl = url;
      if (data.method === "GET" && Object.keys(params).length > 0) {
        const queryString = new URLSearchParams(params).toString();
        finalUrl = `${url}${url.includes("?") ? "&" : "?"}${queryString}`;
      }

      // Check if body contains file data (objects with isFile: true or base64 property)
      const hasFiles = body && this.hasFileData(body);

      console.log(`[APICallNodeHandler] Making ${data.method} request to: ${finalUrl}, hasFiles: ${hasFiles}`);

      let responseData: any;
      let httpStatus = 200;

      if (hasFiles) {
        // Use multipart/form-data for file uploads via Http (auto-injects auth headers)
        const formData = this.buildFormData(body);

        // Strip Content-Type from user-supplied headers; axios/HttpService sets it with the multipart boundary
        const fileHeaders: Record<string, string> = {};
        if (headers && typeof headers === 'object') {
          for (const [key, value] of Object.entries(headers)) {
            if (key.toLowerCase() !== 'content-type') {
              fileHeaders[key] = String(value);
            }
          }
        }

        console.log(`[APICallNodeHandler] Using FormData for file upload`);
        const fileUploadHeaders = { "Content-Type": "multipart/form-data", ...fileHeaders };
        ({ responseData, httpStatus } = await this.dispatchRequest(data.method, finalUrl, formData, fileUploadHeaders));
      } else {
        // Determine content type; default to JSON
        const contentType = headers?.["Content-Type"] || headers?.["content-type"] || "application/json";

        // Merge Content-Type into headers (normalised to a single key)
        const mergedHeaders: Record<string, string> = {
          "Content-Type": contentType,
          ...headers,
        };

        // Build request body for non-GET methods
        let requestBody: any = null;
        if (data.method !== "GET" && body) {
          let parsedBody = body;
          if (typeof body === 'string') {
            // Only try JSON-parse when the string isn't already URL-encoded
            const isUrlEncoded = body.includes('=') && body.includes('&');
            if (!isUrlEncoded) {
              try { parsedBody = JSON.parse(body); } catch { parsedBody = body; }
            }
          }
          requestBody = parsedBody;
        }

                console.log(`[APICallNodeHandler] Final headers being sent:`, JSON.stringify(mergedHeaders, null, 2));
      ({ responseData, httpStatus } = await this.dispatchRequest(data.method, finalUrl, requestBody, mergedHeaders));
       }

      // Check success by HTTP status first, then by response body fields
      const httpOk = httpStatus >= 200 && httpStatus < 300;
      const apiSuccess = httpOk && (
        responseData.status === true || responseData.success === true ||
        responseData.status_code === 200 || responseData.status_code === "200" ||
        !responseData.error
      );

      if (!apiSuccess) {
        console.log(`[APICallNodeHandler] API returned business logic failure:`, responseData);

        // Log the API failure directly with endpoint context
        auditLogger.logEvent({
          event_type: 'api_call_failed',
          node_status: 'error',
          node_type: 'api_call',
          selected_value: `${data.method} ${finalUrl}`,
          error_msg: `HTTP ${httpStatus} — ${String(responseData?.message || responseData?.error || JSON.stringify(responseData)).slice(0, 200)}`,
          is_workflow: true,
        });

        // Check if predefined errors should be used
        if (data.usePredefinedErrors) {
          const errorMessage = await context.getApiFailureMessage();
          console.log(`[APICallNodeHandler] Using API failure error message: ${errorMessage}`);
          // Return success with error message, stop workflow to show message (awaitingInput)
          // The message will be shown and workflow stops here
          const msg = this.createMessage(errorMessage, [{ label: "Main Menu", action: "main_menu" }]);
          msg.metadata = { ...msg.metadata, isWorkflowError: true, errorType: 'api_call_failed', errorMsg: `API business logic failure at ${url}` };
          return this.success(msg, undefined, true, "Success");
        }

        // Return failure action for edge routing
        return this.success(undefined, undefined, false, "Failure");
      }

      // Extract data using transformPath if provided
      let extractedData = responseData;
      if (data.responseMapping && data.responseMapping.transformPath) {
        extractedData = this.extractByPath(
          responseData,
          data.responseMapping.transformPath
        );
      }

      // Save response to variable (use node name as prefix for clarity)
      const saveAsVar = (data.responseMapping && data.responseMapping.saveAs) || `${node.id}_response`;
      context.setVariable(saveAsVar, extractedData);
      console.log(`[APICallNodeHandler] Saved response as variable: ${saveAsVar}`, extractedData);

      // Add to history
      context.addToHistory(node.id, node.type, null, {
        url: finalUrl,
        method: data.method,
        status: responseData?.status_code ?? 200,
        savedAs: saveAsVar,
      });

      // Return success with "Success" action for edge routing
      return this.success(undefined, undefined, false, "Success");
    } catch (error: any) {
      console.error("[APICallNodeHandler] API Call Error:", error);

      // Log the network/CORS/timeout failure directly with endpoint context
      auditLogger.logEvent({
        event_type: 'api_call_failed',
        node_status: 'error',
        node_type: 'api_call',
        selected_value: `${data.method} ${url}`,
        error_msg: error.message || 'Network / API call failed',
        is_workflow: true,
      });

      // Add to history
      context.addToHistory(node.id, node.type, null, {
        url,
        method: data.method,
        error: error.message,
      });

      // Always show error message on network/API failure
      const errorMessage = await context.getApiFailureMessage();
      console.log(`[APICallNodeHandler] Using API failure error message: ${errorMessage}`);
      // Return success with error message, stop workflow to show message
      const errMsg = this.createMessage(errorMessage, [{ label: "Main Menu", action: "main_menu" }]);
      errMsg.metadata = { ...errMsg.metadata, isWorkflowError: true, errorType: 'api_call_failed', errorMsg: error.message || 'API call failed' };
      return this.success(errMsg, undefined, true, "Success");
    }
  }

  /**
   * Dispatch HTTP request and always return { responseData, httpStatus }.
   * 4xx/5xx responses are captured from AxiosError instead of propagating,
   * so the caller can inspect the status and body rather than hitting the catch block.
   * Network-level errors (no response) are re-thrown for the outer catch.
   */
  private async dispatchRequest(
    method: string,
    url: string,
    body: any,
    headers: Record<string, string>
  ): Promise<{ responseData: any; httpStatus: number }> {
    const config = { headers };
    try {
      let responseData: any;
      switch (method.toUpperCase()) {
        case "GET":
          responseData = await Http.get(url, config);
          break;
        case "POST":
          responseData = await Http.post(url, body, config);
          break;
        case "PUT":
          responseData = await Http.put(url, body, config);
          break;
        case "DELETE":
          responseData = await Http.delete(url, config);
          break;
        default:
          responseData = await Http.post(url, body, config);
      }
      // HttpService strips the status; 2xx is the only way we reach here
      return { responseData, httpStatus: 200 };
    } catch (error: any) {
      const httpStatus = error?.response?.status;
      if (httpStatus) {
        // HTTP error (4xx/5xx) — return body + status so caller can handle it
        console.log(`[APICallNodeHandler] HTTP ${httpStatus} response:`, error.response.data);
        return { responseData: error.response.data ?? {}, httpStatus };
      }
      // Network / CORS / timeout — re-throw for outer catch
      throw error;
    }
  }

  /**
   * Check if body contains file data
   */
  private hasFileData(body: any): boolean {
    if (!body || typeof body !== 'object') return false;

    for (const value of Object.values(body)) {
      if (this.isFileValue(value)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if a value is a file (has isFile: true or base64 property)
   */
  private isFileValue(value: any): boolean {
    if (Array.isArray(value)) {
      return value.some(item => this.isFileValue(item));
    }
    return value && typeof value === 'object' && (value.isFile === true || value.base64);
  }

  /**
   * Build FormData from body, handling files properly
   */
  private buildFormData(body: any): FormData {
    const formData = new FormData();

    for (const [key, value] of Object.entries(body)) {
      if (value === null || value === undefined) {
        continue;
      }

      // Special handling for supporting_docs - use indexed notation
      if (key === 'supporting_docs' && Array.isArray(value)) {
        const files = value.filter(v => this.isFileValue(v));

        if (files.length > 0) {
          files.forEach((fileObj: any, index: number) => {
            if (fileObj.base64) {
              const blob = this.base64ToBlob(fileObj.base64, fileObj.type);
              formData.append(`supporting_docs[${index}][document]`, blob, fileObj.name);
              formData.append(`supporting_docs[${index}][description]`, fileObj.description || '');
            } else if (fileObj.file) {
              formData.append(`supporting_docs[${index}][document]`, fileObj.file, fileObj.name);
              formData.append(`supporting_docs[${index}][description]`, fileObj.description || '');
            }
          });
        }
        // If no files, don't add anything (optional field)
        continue;
      }

      if (Array.isArray(value)) {
        // Handle array of files or values
        const files = value.filter(v => this.isFileValue(v));

        if (files.length > 0) {
          // This is an array of files
          files.forEach((fileObj: any) => {
            if (fileObj.base64) {
              // Convert base64 to Blob
              const blob = this.base64ToBlob(fileObj.base64, fileObj.type);
              formData.append(key, blob, fileObj.name);
            } else if (fileObj.isFile) {
              // File object without base64 - store metadata as JSON string
              formData.append(key, JSON.stringify(fileObj));
            }
          });
        } else {
          // Regular array - send as JSON string
          formData.append(key, JSON.stringify(value));
        }
      } else if (this.isFileValue(value)) {
        // Single file
        const fileValue = value as any;
        if (fileValue.base64) {
          const blob = this.base64ToBlob(fileValue.base64, fileValue.type);
          formData.append(key, blob, fileValue.name);
        } else {
          formData.append(key, JSON.stringify(value));
        }
      } else if (typeof value === 'object') {
        // Nested object - send as JSON string
        formData.append(key, JSON.stringify(value));
      } else {
        // Simple value
        formData.append(key, String(value));
      }
    }

    return formData;
  }

  /**
   * Build URL-encoded form data from body
   * Used when there's no file data but API expects form data instead of JSON
   */
  private buildFormDataUrlEncoded(body: any): string {
    const params: string[] = [];

    for (const [key, value] of Object.entries(body)) {
      if (value === null || value === undefined) {
        continue;
      }

      if (Array.isArray(value)) {
        // Send arrays as repeated fields with [] notation (PHP-style)
        value.forEach(item => {
          params.push(`${encodeURIComponent(key + '[]')}=${encodeURIComponent(String(item))}`);
        });
      } else if (typeof value === 'object') {
        // Nested objects - send as JSON string
        params.push(`${encodeURIComponent(key)}=${encodeURIComponent(JSON.stringify(value))}`);
      } else {
        // Simple value
        params.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
      }
    }

    return params.join('&');
  }

  /**
   * Convert base64 string to Blob
   */
  private base64ToBlob(base64: string, mimeType: string = 'application/octet-stream'): Blob {
    // Remove data URL prefix if present (e.g., "data:image/png;base64,")
    let base64Data = base64;
    if (base64Data.includes(',')) {
      base64Data = base64Data.split(',')[1];
    }

    const byteCharacters = atob(base64Data);
    const byteArrays = [];

    for (let offset = 0; offset < byteCharacters.length; offset += 512) {
      const slice = byteCharacters.slice(offset, offset + 512);
      const byteNumbers = new Array(slice.length);
      for (let i = 0; i < slice.length; i++) {
        byteNumbers[i] = slice.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      byteArrays.push(byteArray);
    }

    return new Blob(byteArrays, { type: mimeType });
  }

  /**
   * Extract data from object using path (e.g., "data.items")
   */
  private extractByPath(obj: any, path: string): any {
    const parts = path.split(".");
    let current = obj;

    for (const part of parts) {
      if (current && typeof current === "object" && part in current) {
        current = current[part];
      } else {
        return undefined;
      }
    }

    return current;
  }
}
