import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface CheckboxOption {
  label: string;
  value: string;
  data?: any;
}

interface CheckboxNodeData {
  mode?: 'manual' | 'dynamic';
  targetVariable: string;
  message?: string;
  searchable?: boolean;
  // Manual mode fields
  manualItems?: Array<{ label: string; value: string }>;
  // Dynamic mode fields - new pattern-based approach (like dropdown)
  optionLabel?: string;
  optionValue?: string;
  // Legacy dynamic fields (for backward compatibility)
  dynamicSource?: string;
  labelField?: string;
  valueField?: string;
}

export class CheckboxNodeHandler extends BaseNodeHandler {
  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as CheckboxNodeData || {} as CheckboxNodeData;

    // Track journey
    context.trackJourneyStep("Checkbox Selection");

    // Get checkbox options
    let options: CheckboxOption[] = [];

    if (data.mode === 'manual') {
      options = data.manualItems || [];
    } else if (data.mode === 'dynamic') {
      // Use new pattern-based approach (like dropdown)
      if (data.optionLabel && data.optionLabel.includes("[?]")) {
        options = await this.getOptionsFromFullPattern(data.optionLabel, data.optionValue || '', context);
      } else if (data.optionLabel) {
        // Legacy: simple variable reference with labelField/valueField
        options = await this.getOptionsFromDynamicSource(data, context);
      } else if (data.dynamicSource) {
        // Even more legacy: old dynamicSource field
        options = await this.getOptionsFromDynamicSource(data, context);
      }
    }

    if (options.length === 0) {
      const dataMissingMessage = await context.getDataMissingMessage();
      const message = this.createMessage(dataMissingMessage, []);
      return this.success(message, undefined, true);
    }

    // Store checkbox options in context for later use when continue is clicked
    context.setVariable(`__checkbox_${node.id}_options`, options);
    context.setVariable(`__checkbox_${node.id}_targetVariable`, data.targetVariable);

    // Create message with checkbox options and searchable metadata
    const message = this.createMessage(
      data.message || "Please select options:",
      [],
      {
        inputType: "checkbox",
        checkboxOptions: options,
        nodeId: node.id,
        targetVariable: data.targetVariable,
        searchable: data.searchable || false,
      }
    );

    // Checkbox node should NOT wait - continue to next node (button node will wait)
    return this.success(message, undefined, false);
  }

  /**
   * Get options from full pattern like: response.result[?].state_name
   * Similar to DropdownNodeHandler implementation
   */
  private async getOptionsFromFullPattern(
    labelPattern: string,
    valuePattern: string,
    context: ExecutionContext
  ): Promise<CheckboxOption[]> {
    try {
      console.log(`[CheckboxNodeHandler] Parsing full pattern - label: "${labelPattern}", value: "${valuePattern}"`);

      // Parse the label pattern to extract base path and field path
      const labelParsed = this.parseArrayPattern(labelPattern);
      const valueParsed = valuePattern ? this.parseArrayPattern(valuePattern) : null;

      // Get the array data using the base path from label pattern
      let baseData: any;

      if (labelParsed.nestedPath) {
        const rootVar = context.getVariable(labelParsed.basePath);
        if (!rootVar) {
          console.log(`[CheckboxNodeHandler] No data found at root path "${labelParsed.basePath}"`);
          return [];
        }
        baseData = this.getNestedValue(rootVar, labelParsed.nestedPath);
        console.log(`[CheckboxNodeHandler] Data from "${labelParsed.basePath}.${labelParsed.nestedPath}":`, baseData);
      } else {
        baseData = context.getVariable(labelParsed.basePath);
        console.log(`[CheckboxNodeHandler] Base data from "${labelParsed.basePath}":`, baseData);
      }

      if (!baseData) {
        console.log(`[CheckboxNodeHandler] No data found at path "${labelParsed.basePath}${labelParsed.nestedPath ? '.' + labelParsed.nestedPath : ''}"`);
        return [];
      }

      let items: any[] = [];
      if (Array.isArray(baseData)) {
        items = baseData;
      } else {
        items = [baseData];
      }

      console.log(`[CheckboxNodeHandler] Extracted ${items.length} items from array`);

      // Map items to checkbox options
      return items.map((item: any, index: number) => {
        const rawLabel = labelParsed.fieldPath
          ? this.getNestedValue(item, labelParsed.fieldPath)
          : (item.name || item.title || item.label || JSON.stringify(item));

        let value: any;
        if (valueParsed) {
          let valueBaseData: any;
          if (valueParsed.basePath !== labelParsed.basePath) {
            if (valueParsed.nestedPath) {
              const rootVar = context.getVariable(valueParsed.basePath);
              valueBaseData = rootVar ? this.getNestedValue(rootVar, valueParsed.nestedPath) : null;
            } else {
              valueBaseData = context.getVariable(valueParsed.basePath);
            }
          } else {
            valueBaseData = baseData;
          }

          const valueItems = Array.isArray(valueBaseData) ? valueBaseData : [valueBaseData];
          const valueItem = valueItems[index] || valueItems[0];
          value = valueParsed.fieldPath
            ? this.getNestedValue(valueItem, valueParsed.fieldPath)
            : (valueItem?.id || valueItem?.value || valueItem?.code || rawLabel);
        } else {
          value = item?.id || item?.value || item?.code || rawLabel;
        }

        return {
          label: rawLabel,
          value: value,
          data: item,
        };
      });
    } catch (error) {
      console.error("[CheckboxNodeHandler] Error getting options from full pattern:", error);
      return [];
    }
  }

  /**
   * Parse array pattern like "response.result[?].state_name"
   * Returns: { basePath: "response", nestedPath: "result", fieldPath: "state_name" }
   */
  private parseArrayPattern(pattern: string): { basePath: string; nestedPath: string; fieldPath: string } {
    const fullMatch = pattern.match(/^([\w.\[\]()]+)\[(\?)\](?:\.([\w.]+))?$/);

    if (fullMatch) {
      const [, basePathWithNested, , fieldPath] = fullMatch;
      console.log(`[parseArrayPattern] Full match for "${pattern}": basePathWithNested="${basePathWithNested}", fieldPath="${fieldPath}"`);

      const lastDotIndex = basePathWithNested.lastIndexOf('.');

      if (lastDotIndex === -1) {
        return {
          basePath: basePathWithNested,
          nestedPath: "",
          fieldPath: fieldPath || ""
        };
      }

      const basePath = basePathWithNested.substring(0, lastDotIndex);
      const nestedPath = basePathWithNested.substring(lastDotIndex + 1);

      return {
        basePath,
        nestedPath,
        fieldPath: fieldPath || ""
      };
    }

    console.warn(`[parseArrayPattern] No [?] pattern found in: ${pattern}`);
    const parts = pattern.split(".");
    return {
      basePath: parts[0] || "",
      nestedPath: parts.slice(1, -1).join("."),
      fieldPath: parts[parts.length - 1] || ""
    };
  }

  /**
   * Get options from dynamic source (legacy support for backward compatibility)
   */
  private async getOptionsFromDynamicSource(
    data: CheckboxNodeData,
    context: ExecutionContext
  ): Promise<CheckboxOption[]> {
    try {
      const source = data.dynamicSource || data.optionLabel || "";
      const labelField = data.labelField || "label";
      const valueField = data.valueField || "value";

      console.log(`[CheckboxNodeHandler] Getting options from dynamic source (legacy): ${source}`);

      // Check if source contains [?] pattern (array iteration)
      if (source.includes("[?]")) {
        return this.getOptionsFromArrayPattern(source, labelField, valueField, context);
      }

      // Simple variable reference
      const variableData = context.getVariable(source);
      if (!variableData) {
        console.log(`[CheckboxNodeHandler] No data found for variable: ${source}`);
        return [];
      }

      let items: any[] = [];
      if (Array.isArray(variableData)) {
        items = variableData;
      } else if (variableData.data && Array.isArray(variableData.data)) {
        items = variableData.data;
      } else if (variableData.result && Array.isArray(variableData.result)) {
        items = variableData.result;
      } else if (variableData.items && Array.isArray(variableData.items)) {
        items = variableData.items;
      } else {
        items = [variableData];
      }

      return items.map((item: any) => ({
        label: this.getNestedValue(item, labelField) || item.label || item.name || String(item),
        value: this.getNestedValue(item, valueField) || item.value || item.id || String(item),
      }));
    } catch (error) {
      console.error("[CheckboxNodeHandler] Error getting options from dynamic source:", error);
      return [];
    }
  }

  /**
   * Get options from array pattern like: response.data[?].label
   */
  private async getOptionsFromArrayPattern(
    pattern: string,
    labelField: string,
    valueField: string,
    context: ExecutionContext
  ): Promise<CheckboxOption[]> {
    try {
      console.log(`[CheckboxNodeHandler] Parsing array pattern: ${pattern}`);

      const match = pattern.match(/^([\w.\[\]()]+)\[(\?)\](?:\.([\w.]+))?$/);
      if (!match) {
        console.warn(`[CheckboxNodeHandler] Invalid array pattern: ${pattern}`);
        return [];
      }

      const [, basePathWithNested, , fieldPath] = match;
      const lastDotIndex = basePathWithNested.lastIndexOf('.');

      let basePath: string;
      let nestedPath: string;

      if (lastDotIndex === -1) {
        basePath = basePathWithNested;
        nestedPath = "";
      } else {
        basePath = basePathWithNested.substring(0, lastDotIndex);
        nestedPath = basePathWithNested.substring(lastDotIndex + 1);
      }

      let baseData: any;
      if (nestedPath) {
        const rootVar = context.getVariable(basePath);
        if (!rootVar) {
          console.log(`[CheckboxNodeHandler] No data found at root path: ${basePath}`);
          return [];
        }
        baseData = this.getNestedValue(rootVar, nestedPath);
      } else {
        baseData = context.getVariable(basePath);
      }

      if (!baseData) {
        console.log(`[CheckboxNodeHandler] No data found at path: ${basePath}${nestedPath ? '.' + nestedPath : ''}`);
        return [];
      }

      let items: any[] = Array.isArray(baseData) ? baseData : [baseData];

      console.log(`[CheckboxNodeHandler] Extracted ${items.length} items from array`);

      return items.map((item: any) => {
        let label: string;
        let value: string;

        if (fieldPath) {
          label = this.getNestedValue(item, fieldPath) || item.label || item.name || String(item);
          value = this.getNestedValue(item, valueField) || item.value || item.id || label;
        } else {
          label = this.getNestedValue(item, labelField) || item.label || item.name || String(item);
          value = this.getNestedValue(item, valueField) || item.value || item.id || label;
        }

        return { label, value };
      });
    } catch (error) {
      console.error("[CheckboxNodeHandler] Error getting options from array pattern:", error);
      return [];
    }
  }

  /**
   * Get nested value from object using dot notation
   */
  private getNestedValue(obj: any, path: string): any {
    if (!obj || !path) return "";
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
}
