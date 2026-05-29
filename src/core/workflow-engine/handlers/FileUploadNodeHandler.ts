import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface FileUploadNodeData {
  message: string;
  content?: string;  // Alternative to message for consistency
  allowedTypes: string[]; // ["pdf", "jpg", "png", etc.]
  maxSize: number; // in bytes
  maxFiles: number;
  required?: boolean;
  saveAs: string;
  buttons?: Array<{
    label: string;
    action: string;
    icon?: string;
    data?: any;
  }>;
}

export class FileUploadNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // File Upload nodes should have data, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as FileUploadNodeData || {} as FileUploadNodeData;

    // If we have user input (uploaded files), validate and store
    if (userInput !== undefined) {
      // Handle empty array (skip button clicked) if not required
      if (Array.isArray(userInput) && userInput.length === 0 && !data.required) {
        // Store empty array
        if (data.saveAs) {
          context.setVariable(data.saveAs, []);
        }
        context.addToHistory(node.id, node.type, [], { savedAs: data.saveAs, skipped: true });
        return this.success(undefined, undefined, false);
      }

      const validation = this.validateFiles(userInput, data);

      if (!validation.isValid) {
        const errorMessage = this.createMessage(
          validation.error || "Invalid files. Please try again.",
          []
        );
        return this.success(errorMessage, undefined, true);
      }

      // Store file information
      if (data.saveAs) {
        context.setVariable(data.saveAs, userInput);
      }

      context.addToHistory(node.id, node.type, userInput, {
        fileCount: Array.isArray(userInput) ? userInput.length : 1,
        savedAs: data.saveAs,
      });

      // Move to next node
      return this.success(undefined, undefined, false);
    }

    // Track journey
    context.trackJourneyStep("File Upload");

    // Evaluate message with variables (use content or message field)
    const messageText = context.evaluateExpression(data.content || data.message);

    // Build file requirements message
    const requirementsMsg = this.buildRequirementsMessage(data);
    const fullMessage = `${messageText}\n\n${requirementsMsg}`;

    // Store file upload requirements for the button_list node to pick up
    // This allows the workflow to continue and show buttons alongside file upload option
    context.setVariable('_pendingFileUpload', {
      message: fullMessage,
      saveAs: data.saveAs,
      allowedTypes: data.allowedTypes,
      maxSize: data.maxSize,
      maxFiles: data.maxFiles,
      required: data.required,
      nodeId: node.id,
    });

    console.log(`[FileUploadNodeHandler] Stored pending file upload requirements and continuing workflow execution`);

    // Don't pause - let the workflow continue to the button_list node
    // The button_list node will handle showing the message and file upload option
    return this.success(undefined, undefined, false);
  }

  /**
   * Build requirements message
   */
  private buildRequirementsMessage(data: FileUploadNodeData): string {
    const parts: string[] = [];

    if (data.allowedTypes && data.allowedTypes.length > 0) {
      parts.push(`📎 Allowed types: ${data.allowedTypes.join(", ").toUpperCase()}`);
    }

    if (data.maxSize) {
      const sizeMB = (data.maxSize / (1024 * 1024)).toFixed(2);
      parts.push(`📏 Max size: ${sizeMB} MB per file`);
    }

    if (data.maxFiles) {
      parts.push(`📁 Max files: ${data.maxFiles}`);
    }

    if (data.required) {
      parts.push(`⚠️ File upload is required`);
    }

    return parts.join("\n");
  }

  /**
   * Validate uploaded files
   */
  private validateFiles(
    files: any,
    data: FileUploadNodeData
  ): { isValid: boolean; error?: string } {
    // Required check
    if (data.required && (!files || (Array.isArray(files) && files.length === 0))) {
      return { isValid: false, error: "File upload is required." };
    }

    // Convert to array if single file
    const fileArray = Array.isArray(files) ? files : [files];

    // Check max files
    if (data.maxFiles && fileArray.length > data.maxFiles) {
      return {
        isValid: false,
        error: `Maximum ${data.maxFiles} file(s) allowed.`,
      };
    }

    // Validate each file
    for (const file of fileArray) {
      // Check file type
      if (data.allowedTypes && data.allowedTypes.length > 0) {
        const fileExtension = this.getFileExtension(file.name || file.fileName);
        if (!data.allowedTypes.includes(fileExtension.toLowerCase())) {
          return {
            isValid: false,
            error: `File type .${fileExtension} is not allowed. Allowed types: ${data.allowedTypes
              .join(", ")
              .toUpperCase()}`,
          };
        }
      }

      // Check file size
      if (data.maxSize && file.size > data.maxSize) {
        const sizeMB = (data.maxSize / (1024 * 1024)).toFixed(2);
        return {
          isValid: false,
          error: `File "${file.name || file.fileName}" exceeds maximum size of ${sizeMB} MB.`,
        };
      }
    }

    return { isValid: true };
  }

  /**
   * Get file extension
   */
  private getFileExtension(filename: string): string {
    return filename.slice(((filename.lastIndexOf(".") - 1) >>> 0) + 2);
  }
}
