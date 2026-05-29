import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface DropdownOption {
  label: string;
  value: string;
  data?: any;
}

interface DropdownNodeData {
  label?: string;
  options?: Array<DropdownOption>;
  optionsFromApi?: {
    url: string;
    valuePath: string;
    labelPath: string;
    dataPath?: string;
  };
  optionsFromVariable?: string;
  optionLabel?: string;
  optionValue?: string;
  labelFormat?: string;
  placeholder?: string;
  searchable?: boolean;
  saveAs: string;
  required?: boolean;
  dynamicOptions?: string;
  allowSkip?: boolean;
  skipOnEmptyOptions?: boolean;
  emptyOptionsMessage?: string;
  buttons?: Array<{
    label: string;
    action: string;
    icon?: string;
    data?: any;
  }>;
  backButton?: boolean;
  backAction?: string;
}

export class DropdownNodeHandler extends BaseNodeHandler {
  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    // Dropdown nodes should have data with saveAs, but we'll be lenient
    // The execute method handles missing data gracefully
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as DropdownNodeData || {} as DropdownNodeData;

    // Phase 6 Fix: Clear stale labels before processing new input
    context.setVariable('currentAnswer_label', undefined);

    // If we have user input, validate and store it
    if (userInput !== undefined) {
      if (data.required && !userInput) {
        const errorMessage = this.createMessage("Please select an option.", []);
        return this.success(errorMessage, undefined, true);
      }

      // Check for back button action BEFORE treating it as a selection
      if (
        data.backButton &&
        data.backAction &&
        typeof userInput === "string" &&
        userInput === data.backAction
      ) {
        return this.success(undefined, undefined, false, data.backAction);
      }

      // Store selection - parse if it's a JSON string (from button action)
      let selectedOption: any = userInput;
      if (typeof userInput === 'string' && userInput.startsWith('{')) {
        try {
          selectedOption = JSON.parse(userInput);
          // console.log(`[DropdownNodeHandler] Parsed JSON string input:`, selectedOption);
        } catch (e) {
          console.error(`[DropdownNodeHandler] Failed to parse JSON input:`, userInput, e);
          // If not valid JSON, use as-is (already sanitized by WorkflowExecutor)
          selectedOption = userInput;
        }
      }

      /* console.log(`[DropdownNodeHandler] Processing user input for node "${node.name}":`, {
        userInput,
        selectedOption,
        selectedValueType: typeof selectedOption,
        hasValueField: selectedOption && typeof selectedOption === 'object' && 'value' in selectedOption,
        valueFieldValue: selectedOption?.value,
        saveAs: data.saveAs
      }); */

      // Flatten the option: if it's an object with a data field, merge its properties
      // This allows templates to use {{selectedTopic.topicId}} instead of {{selectedTopic.data.topicId}}
      if (selectedOption && typeof selectedOption === 'object' && selectedOption.data && typeof selectedOption.data === 'object') {
        const { data, ...rest } = selectedOption;
        selectedOption = { ...rest, ...data };
        console.log(`[DropdownNodeHandler] Flattened data field into selectedOption:`, selectedOption);
      }

      // Note: Sanitization is already done in WorkflowExecutor before reaching this handler
      // No need to sanitize dropdown options since they come from trusted sources (API/static data)

      // Store the selection — may be a plain string value or a full option object
      if (data.saveAs) {
        context.setVariable(data.saveAs, selectedOption);

        // Phase 6 Fix Part 2: Also set the label variable for allAnswers / conditional logic
        let selectedLabel = typeof selectedOption === 'string' ? selectedOption : (selectedOption?.label || selectedOption?.value);
        if (selectedLabel) {
          context.setVariable(`${data.saveAs}_label`, selectedLabel);
        }
      }

      context.addToHistory(node.id, node.type, selectedOption, {
        savedAs: data.saveAs,
      });

      // Move to next node
      return this.success(undefined, undefined, false, "submitted");
    }

    // Track journey
    context.trackJourneyStep("Dropdown Selection");

    // Evaluate template variables in field properties
    // For optionLabel/optionValue: if they contain [?] (array iterator pattern), strip {{}} but
    // do NOT pass through evaluateExpression — getOptionsFromFullPattern handles them directly.
    const resolvedLabel = data.label ? context.evaluateExpression(data.label) : "";
    const resolvedPlaceholder = data.placeholder ? context.evaluateExpression(data.placeholder) : "Select an option...";
    const resolvedOptionsFromVariable = data.optionsFromVariable ? context.evaluateExpression(data.optionsFromVariable) : "";

    // Strip surrounding {{...}} from optionLabel/optionValue but keep the raw path with [?]
    const stripTemplateWrapper = (val: string): string =>
      val.replace(/^\s*\{\{\s*([\s\S]+?)\s*\}\}\s*$/, "$1").trim();

    const rawOptionLabel = data.optionLabel ? stripTemplateWrapper(data.optionLabel) : "";
    const rawOptionValue = data.optionValue ? stripTemplateWrapper(data.optionValue) : "";

    // Only evaluate through context if there is NO [?] in the pattern
    const resolvedOptionLabel = rawOptionLabel && !rawOptionLabel.includes("[?]")
      ? context.evaluateExpression(rawOptionLabel)
      : rawOptionLabel;
    const resolvedOptionValue = rawOptionValue && !rawOptionValue.includes("[?]")
      ? context.evaluateExpression(rawOptionValue)
      : rawOptionValue;

    // Get options
    let options: Array<DropdownOption> = [];

    // Check if dynamicOptions expression is provided (like CheckboxRadioNodeHandler)
    if (data.dynamicOptions) {
      const resolved = context.evaluateExpression(data.dynamicOptions);
      if (Array.isArray(resolved) && resolved.length > 0) {
        options = resolved.map((opt: any) =>
          typeof opt === "object" && opt !== null
            ? { label: String(opt.label ?? opt.text ?? opt.value ?? opt), value: String(opt.value ?? opt.label ?? opt) }
            : { label: String(opt), value: String(opt) }
        );
        // console.log(`[DropdownNodeHandler] Resolved ${options.length} dynamic options from dynamicOptions`);
      }
    } else if (resolvedOptionLabel && resolvedOptionLabel.includes("[?]")) {
      // [?] pattern: iterate over an array variable (e.g. "departmentlist.result[?].department_name")
      options = await this.getOptionsFromVariable("", resolvedOptionLabel, resolvedOptionValue, data.labelFormat || '', context);
    } else if (resolvedOptionsFromVariable) {
      // Get options from a context variable that holds an array
      options = await this.getOptionsFromVariable(resolvedOptionsFromVariable, resolvedOptionLabel, resolvedOptionValue, data.labelFormat || '', context);
    } else if (data.optionsFromApi) {
      // Fetch options from API (legacy support)
      options = await this.fetchOptionsFromApi(data.optionsFromApi, context);
    } else {
      // Use static options
      options = data.options || [];
    }

    if (options.length === 0) {
      console.log(`[DropdownNodeHandler] No options found. skipOnEmptyOptions=${data.skipOnEmptyOptions}, data:`, data);

      // Check if we should skip when no options are available
      if (data.skipOnEmptyOptions) {
        console.log(`[DropdownNodeHandler] Skipping node as configured`);

        // Show message if configured
        if (data.emptyOptionsMessage) {
          const message = this.createMessage(data.emptyOptionsMessage, []);
          console.log(`[DropdownNodeHandler] Returning skip message:`, message);
          return this.success(message, undefined, false);
        }

        // Skip to next node without waiting for input
        return this.success(undefined, undefined, false);
      }

      // Use Data Missing Message from chatbot configuration
      const dataMissingMessage = await context.getDataMissingMessage();
      console.log(`[DropdownNodeHandler] Using data missing message: ${dataMissingMessage}`);
      const message = this.createMessage(dataMissingMessage, []);
      return this.success(message, undefined, true);
    }

    // Create message with metadata keys the UI expects:
    // showDropdown: true, dropdownData: { placeholder, options, action }
    const message = this.createMessage(resolvedLabel, [], {
      showDropdown: true,
      searchable: data.searchable,
      dropdownData: {
        placeholder: resolvedPlaceholder,
        options: options.map((opt) => ({
          label: opt.label,
          value: opt.value,
          data: opt.data,
        })),
        action: data.saveAs || "dropdown_selection",
      },
    });
    // Wait for selection
    return this.success(message, undefined, true);
  }

  /**
   * Fetch options from API
   */
  private async fetchOptionsFromApi(
    config: DropdownNodeData["optionsFromApi"],
    context: ExecutionContext
  ): Promise<Array<DropdownOption>> {
    if (!config) return [];

    try {
      const url = context.evaluateExpression(config.url);
      const response = await fetch(url);

      if (!response.ok) {
        console.error(`Failed to fetch options: ${response.status}`);
        return [];
      }

      const data = await response.json();

      // Check for API error responses
      if (data._resultflag === "0" || data._resultflag === 0) {
        console.log(`[DropdownNodeHandler] API returned error: ${data.message || 'No data found'}`);
        return [];
      }

      // Extract options using paths
      // Handle common API response patterns
      let items: any[] = [];

      if (Array.isArray(data)) {
        items = data;
      } else if (data.topics && Array.isArray(data.topics)) {
        // Handle {topics: [...]} pattern
        items = data.topics;
      } else if (data.result && Array.isArray(data.result)) {
        // Handle {result: [...]} pattern
        items = data.result;
      } else if (data.applications && Array.isArray(data.applications)) {
        // Handle {applications: [...]} pattern
        items = data.applications;
      } else if (data.data && Array.isArray(data.data)) {
        // Handle {data: [...]} pattern
        items = data.data;
      } else if (data.items && Array.isArray(data.items)) {
        // Handle {items: [...]} pattern
        items = data.items;
      } else {
        // If no array found and no error flag, return empty
        console.log('[DropdownNodeHandler] No array found in API response:', data);
        return [];
      }

      return items.map((item: any) => ({
        label: this.getValueByPath(item, config.labelPath),
        value: this.getValueByPath(item, config.valuePath),
        data: item, // Store the full item as data
      }));
    } catch (error) {
      console.error("Error fetching dropdown options:", error);
      return [];
    }
  }

  /**
   * Get value from object by path (e.g., "user.name")
   * Supports array notation like "items[0].name"
   */
  private getValueByPath(obj: any, path: string): any {
    if (!obj || !path) return "";

    // Handle array notation like "items[0].name" or "options[?].name"
    const arrayPathRegex = /^(.+?)\[(\d+|\?)\](?:\.(.+))?$/;
    const match = path.match(arrayPathRegex);

    if (match) {
      const [, arrayPath, index, remainingPath] = match;
      let arrayValue = this.getNestedValue(obj, arrayPath);

      if (Array.isArray(arrayValue)) {
        if (index === "?") {
          // Return all values for this path
          if (remainingPath) {
            return arrayValue.map((item: any) => this.getNestedValue(item, remainingPath));
          }
          return arrayValue;
        } else {
          // Get specific index
          const item = arrayValue[parseInt(index, 10)];
          if (item && remainingPath) {
            return this.getNestedValue(item, remainingPath);
          }
          return item;
        }
      }
      return "";
    }

    return this.getNestedValue(obj, path);
  }

  /**
   * Get nested value from object using dot notation
   */
  private getNestedValue(obj: any, path: string): any {
    const parts = path.split(".");
    let current = obj;

    for (const part of parts) {
      if (current && typeof current === "object" && part in current) {
        current = current[part];
      } else {
        return "";
      }
    }

    return current !== undefined ? current : "";
  }

  /**
   * Get options from context variable with label formatting
   * Supports full patterns like: response.result[?].state_name
   */
  private async getOptionsFromVariable(
    variablePath: string,
    labelPattern: string,
    valuePattern: string,
    labelFormat: string,
    context: ExecutionContext
  ): Promise<Array<DropdownOption>> {
    try {
      // Check if labelPattern contains [?] - if so, it's a full pattern
      if (labelPattern && labelPattern.includes("[?]")) {
        return this.getOptionsFromFullPattern(labelPattern, valuePattern, labelFormat, context);
      }

      // If no variablePath provided but also no [?] pattern, return empty
      if (!variablePath) {
        console.log(`[DropdownNodeHandler] No variable path provided and no [?] pattern found`);
        return [];
      }

      // Legacy mode: Get the data from context variable
      const data = context.getVariable(variablePath);
      console.log(`[DropdownNodeHandler] Options from variable "${variablePath}":`, data);

      if (!data) {
        console.log(`[DropdownNodeHandler] No data found for variable "${variablePath}"`);
        return [];
      }

      // Determine if data is an array or needs path extraction
      let items: any[] = [];

      if (Array.isArray(data)) {
        items = data;
      } else if (typeof data === "object" && data.data && Array.isArray(data.data)) {
        items = data.data;
      } else if (typeof data === "object" && data.result && Array.isArray(data.result)) {
        items = data.result;
      } else if (typeof data === "object" && data.topics && Array.isArray(data.topics)) {
        items = data.topics;
      } else {
        // Try to use the valuePattern to extract array
        const extracted = this.getValueByPath(data, valuePattern);
        if (Array.isArray(extracted)) {
          items = extracted;
        } else {
          items = [data]; // Wrap single object in array
        }
      }

      console.log(`[DropdownNodeHandler] Extracted ${items.length} items:`, items);

      // Map items to dropdown options with label formatting
      return items.map((item: any) => {
        const rawLabel = labelPattern ? this.getValueByPath(item, labelPattern) : (item.name || item.title || item.label || JSON.stringify(item));
        const formattedLabel = this.formatLabel(rawLabel, labelFormat);
        // Use valuePattern if provided, otherwise use the label as the value
        const value = valuePattern ? this.getValueByPath(item, valuePattern) : (item.id || item.value || item.code || rawLabel);

        return {
          label: formattedLabel,
          value: value,
          data: item,
        };
      });
    } catch (error) {
      console.error("[DropdownNodeHandler] Error getting options from variable:", error);
      return [];
    }
  }

  /**
   * Get options from full pattern like: response.result[?].state_name
   * The ? indicates the array to iterate over
   */
  private async getOptionsFromFullPattern(
    labelPattern: string,
    valuePattern: string,
    labelFormat: string,
    context: ExecutionContext
  ): Promise<Array<DropdownOption>> {
    try {
      console.log(`[DropdownNodeHandler] Parsing full pattern - label: "${labelPattern}", value: "${valuePattern}"`);

      // Parse the label pattern to extract base path and field path
      // Pattern format: response.result[?].state_name or response.data.items[?].name
      const labelParsed = this.parseArrayPattern(labelPattern);
      const valueParsed = valuePattern ? this.parseArrayPattern(valuePattern) : null;

      // Get the array data using the base path from label pattern
      // The base path might have dots in it (like "departmentResponse")
      // So we need to get the full variable name, not just the first part
      let baseData: any;

      // Check if the base path itself contains nested properties
      // For patterns like "departmentResponse.result[?].state_name"
      // We need to get "departmentResponse" first, then navigate to "result"
      if (labelParsed.nestedPath) {
        // Get the root variable
        const rootVar = context.getVariable(labelParsed.basePath);
        if (!rootVar) {
          console.log(`[DropdownNodeHandler] No data found at root path "${labelParsed.basePath}"`);
          return [];
        }
        // Navigate to nested path
        baseData = this.getNestedValue(rootVar, labelParsed.nestedPath);
        console.log(`[DropdownNodeHandler] Data from "${labelParsed.basePath}.${labelParsed.nestedPath}":`, baseData);
      } else {
        // No nested path, get directly
        baseData = context.getVariable(labelParsed.basePath);
        console.log(`[DropdownNodeHandler] Base data from "${labelParsed.basePath}":`, baseData);
      }

      if (!baseData) {
        console.log(`[DropdownNodeHandler] No data found at path "${labelParsed.basePath}${labelParsed.nestedPath ? '.' + labelParsed.nestedPath : ''}"`);
        return [];
      }

      // Navigate to the array using the nested path (if not already done)
      let items: any[] = [];
      if (Array.isArray(baseData)) {
        items = baseData;
      } else if (labelParsed.nestedPath && !baseData) {
        // If we have nested path but haven't navigated yet (shouldn't happen after above fix)
        const arrayData = this.getNestedValue(context.getVariable(labelParsed.basePath), labelParsed.nestedPath);
        items = Array.isArray(arrayData) ? arrayData : [arrayData];
      } else {
        items = [baseData];
      }

      console.log(`[DropdownNodeHandler] Extracted ${items.length} items from array`);

      // Map items to dropdown options
      return items.map((item: any, index: number) => {
        // Get label from field path (e.g., state_name)
        const rawLabel = labelParsed.fieldPath
          ? this.getNestedValue(item, labelParsed.fieldPath)
          : (item.name || item.title || item.label || JSON.stringify(item));

        const formattedLabel = this.formatLabel(rawLabel, labelFormat);

        // Get value from value pattern
        let value: any;
        if (valueParsed) {
          // If value pattern is provided, use its base path and field path
          let valueBaseData: any;
          if (valueParsed.basePath !== labelParsed.basePath) {
            // Different base variable
            if (valueParsed.nestedPath) {
              const rootVar = context.getVariable(valueParsed.basePath);
              valueBaseData = rootVar ? this.getNestedValue(rootVar, valueParsed.nestedPath) : null;
            } else {
              valueBaseData = context.getVariable(valueParsed.basePath);
            }
          } else {
            // Same base variable, reuse baseData
            valueBaseData = baseData;
          }

          const valueItems = Array.isArray(valueBaseData) ? valueBaseData : [valueBaseData];
          const valueItem = valueItems[index] || valueItems[0];
          value = valueParsed.fieldPath
            ? this.getNestedValue(valueItem, valueParsed.fieldPath)
            : (valueItem?.id || valueItem?.value || valueItem?.code || formattedLabel);
        } else {
          // No value pattern, use label or id as value
          value = item?.id || item?.value || item?.code || formattedLabel;
        }

        return {
          label: formattedLabel,
          value: value,
          data: item,
        };
      });
    } catch (error) {
      console.error("[DropdownNodeHandler] Error getting options from full pattern:", error);
      return [];
    }
  }

  /**
   * Parse array pattern like "response.result[?].state_name" or "departmentResponse.result[?].state_name"
   * Returns: { basePath: "response", nestedPath: "result", fieldPath: "state_name" }
   *
   * The [?] indicates an array to iterate over.
   * Pattern format: basePath.nestedPath[?].fieldPath
   *
   * Examples:
   * - "departmentResponse.result[?].state_name" => basePath="departmentResponse", nestedPath="result", fieldPath="state_name"
   * - "response.data.items[?].name" => basePath="response", nestedPath="data.items", fieldPath="name"
   * - "data[?].name" => basePath="data", nestedPath="", fieldPath="name"
   */
  private parseArrayPattern(pattern: string): { basePath: string; nestedPath: string; fieldPath: string } {
    // Match pattern like: departmentResponse.result[?].state_name
    // The [?] marks the array to iterate over
    // We need to capture: everything before [?, everything after [?, and the field after the dot
    const fullMatch = pattern.match(/^([\w.\[\]()]+)\[(\?)\](?:\.([\w.]+))?$/);

    if (fullMatch) {
      const [, basePathWithNested, , fieldPath] = fullMatch;
      console.log(`[parseArrayPattern] Full match for "${pattern}": basePathWithNested="${basePathWithNested}", fieldPath="${fieldPath}"`);

      // The basePathWithNested could be:
      // - "departmentResponse" (simple variable name)
      // - "departmentResponse.result" (variable.nestedProperty)
      // - "response.data.items" (variable with multiple nested levels)

      // We need to split this into:
      // - basePath: the root variable name (first part)
      // - nestedPath: the rest (path to the array)

      const lastDotIndex = basePathWithNested.lastIndexOf('.');

      if (lastDotIndex === -1) {
        // No dots - simple variable name like "data[?].name"
        // basePath = "data", nestedPath = "" (array is the variable itself)
        console.log(`[parseArrayPattern] No dots - treating "${basePathWithNested}" as direct array variable`);
        return {
          basePath: basePathWithNested,
          nestedPath: "",
          fieldPath: fieldPath || ""
        };
      }

      // Has dots - split into root variable and nested path
      const basePath = basePathWithNested.substring(0, lastDotIndex);
      const nestedPath = basePathWithNested.substring(lastDotIndex + 1);

      console.log(`[parseArrayPattern] Parsed "${pattern}":`, {
        basePath,
        nestedPath,
        fieldPath: fieldPath || ""
      });

      return {
        basePath,
        nestedPath,
        fieldPath: fieldPath || ""
      };
    }

    // No [?] found - this shouldn't happen for this function
    console.warn(`[parseArrayPattern] No [?] pattern found in: ${pattern}`);
    const parts = pattern.split(".");
    return {
      basePath: parts[0] || "",
      nestedPath: parts.slice(1, -1).join("."),
      fieldPath: parts[parts.length - 1] || ""
    };
  }

  /**
   * Format label according to the specified format
   */
  private formatLabel(text: any, format: string): string {
    // Convert non-string values to string
    if (text === null || text === undefined) return "";
    if (typeof text !== "string") {
      text = typeof text === "object" ? JSON.stringify(text) : String(text);
    }
    if (!text) return "";

    const str = text as string;

    switch (format) {
      case "title":
        // Title Case: first letter of each word capitalized
        return str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());

      case "capitalize":
        // First letter capitalized only
        return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();

      case "lower":
        // All lowercase
        return str.toLowerCase();

      case "upper":
        // All uppercase
        return str.toUpperCase();

      case "none":
      default:
        // Original - no formatting
        return str;
    }
  }
}