import { WorkflowNode, UINodeData, UIType } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

export class UINodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // UI nodes should have data, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as UINodeData || {} as UINodeData;

    // If we have user input, validate and store it
    if (userInput !== undefined) {
      const validation = this.validateInput(userInput, data);

      if (!validation.isValid) {
        const errorMessage = this.createMessage(
          validation.error || "Invalid input. Please try again.",
          []
        );
        return this.success(errorMessage, undefined, true);
      }

      // Store the value
      if (data.saveAs) {
        context.setVariable(data.saveAs, userInput);
      }

      context.addToHistory(node.id, node.type, userInput, {
        uiType: data.uiType,
        savedAs: data.saveAs,
      });

      // Move to next node
      const nextNode = data.nextNode || undefined;
      return this.success(undefined, nextNode, false);
    }

    // Track journey
    context.trackJourneyStep(`UI: ${data.uiType}`);

    // Render UI based on type
    const message = await this.renderUI(data, context);

    // Wait for user input
    return this.success(message, undefined, true);
  }

  /**
   * Render UI component based on type
   */
  private async renderUI(
    data: UINodeData,
    context: ExecutionContext
  ): Promise<any> {
    const config = context.evaluateObject(data.config);

    switch (data.uiType) {
      case "checkbox":
        return this.renderCheckbox(config, context);
      case "radio":
        return this.renderRadio(config, context);
      case "slider":
        return this.renderSlider(config, context);
      case "rating":
        return this.renderRating(config, context);
      case "datepicker":
        return this.renderDatePicker(config, context);
      case "switch":
        return this.renderSwitch(config, context);
      case "multiselect":
        return this.renderMultiSelect(config, context);
      case "tags":
        return this.renderTags(config, context);
      case "card":
        return this.renderCardSelection(config, context);
      case "table":
        return this.renderTable(config, context);
      case "progressbar":
        return this.renderProgressBar(config, context);
      case "timeline":
        return this.renderTimeline(config, context);

      // Add more UI types as needed
      default:
        return this.createMessage(
          `UI Type "${data.uiType}" is not yet implemented.`,
          []
        );
    }
  }

  // UI Rendering Methods

  private renderCheckbox(config: any, context: ExecutionContext): any {
    const question = config.question || "Select options:";
    const options = config.options || [];

    const content = `${question}\n\n${options
      .map((opt: any, idx: number) => `☐ ${idx + 1}. ${opt.label}`)
      .join("\n")}\n\nSelect multiple (comma-separated numbers, e.g., 1,3,5)`;

    return this.createMessage(content, [], {
      uiType: "checkbox",
      options,
      minSelections: config.minSelections,
      maxSelections: config.maxSelections,
    });
  }

  private renderRadio(config: any, context: ExecutionContext): any {
    const question = config.question || "Select an option:";
    const options = config.options || [];

    const buttons = options.map((opt: any) => ({
      label: opt.label,
      action: opt.value,
    }));

    return this.createMessage(question, buttons, {
      uiType: "radio",
      layout: config.layout || "vertical",
    });
  }

  private renderSlider(config: any, context: ExecutionContext): any {
    const label = config.label || "Select value:";
    const min = config.min || 0;
    const max = config.max || 100;
    const step = config.step || 1;
    const defaultValue = config.defaultValue || min;

    const content = `${label}\n\nRange: ${min} - ${max} (Step: ${step})\nDefault: ${defaultValue}\n\nEnter a value:`;

    return this.createMessage(content, [], {
      uiType: "slider",
      min,
      max,
      step,
      defaultValue,
    });
  }

  private renderRating(config: any, context: ExecutionContext): any {
    const question = config.question || "Rate your experience:";
    const maxRating = config.maxRating || 5;

    const buttons = Array.from({ length: maxRating }, (_, i) => ({
      label: `${"⭐".repeat(i + 1)} (${i + 1})`,
      action: (i + 1).toString(),
    }));

    return this.createMessage(question, buttons, {
      uiType: "rating",
      maxRating,
    });
  }

  private renderDatePicker(config: any, context: ExecutionContext): any {
    const label = config.label || "Select a date:";
    const format = config.format || "YYYY-MM-DD";

    const content = `${label}\n\nFormat: ${format}\nExample: 2025-02-03\n\nEnter date:`;

    return this.createMessage(content, [], {
      uiType: "datepicker",
      format,
      minDate: config.minDate,
      maxDate: config.maxDate,
    });
  }

  private renderSwitch(config: any, context: ExecutionContext): any {
    const label = config.label || "Toggle option:";
    const onLabel = config.onLabel || "Yes";
    const offLabel = config.offLabel || "No";

    const buttons = [
      { label: onLabel, action: "true" },
      { label: offLabel, action: "false" },
    ];

    return this.createMessage(label, buttons, { uiType: "switch" });
  }

  private renderMultiSelect(config: any, context: ExecutionContext): any {
    const label = config.label || "Select multiple:";
    const options = config.options || [];

    const content = `${label}\n\n${options
      .map((opt: any, idx: number) => `${idx + 1}. ${opt.label}`)
      .join("\n")}\n\nSelect multiple (comma-separated numbers):`;

    return this.createMessage(content, [], {
      uiType: "multiselect",
      options,
      maxSelections: config.maxSelections,
    });
  }

  private renderTags(config: any, context: ExecutionContext): any {
    const label = config.label || "Enter tags:";
    const maxTags = config.maxTags || 10;
    const suggestions = config.suggestions || [];

    const content = `${label}\n\nMax tags: ${maxTags}\nSuggestions: ${suggestions.join(
      ", "
    )}\n\nEnter tags (comma-separated):`;

    return this.createMessage(content, [], {
      uiType: "tags",
      maxTags,
      suggestions,
    });
  }

  private renderCardSelection(config: any, context: ExecutionContext): any {
    const question = config.question || "Select an option:";
    const cards = config.cards || [];

    const content = `${question}\n\n${cards
      .map(
        (card: any, idx: number) =>
          `${card.icon || "📋"} ${idx + 1}. **${card.title}**\n   ${
            card.description || ""
          }`
      )
      .join("\n\n")}`;

    const buttons = cards.map((card: any, idx: number) => ({
      label: `${idx + 1}. ${card.title}`,
      action: card.id,
    }));

    return this.createMessage(content, buttons, {
      uiType: "card",
      selectionType: config.selectionType || "single",
    });
  }

  private renderTable(config: any, context: ExecutionContext): any {
    const dataSource = context.getVariable(config.dataSource) || [];

    if (!Array.isArray(dataSource) || dataSource.length === 0) {
      return this.createMessage("No data available.", []);
    }

    // Build table
    const columns = config.columns || [];
    let table = `| ${columns.map((c: any) => c.label).join(" | ")} |\n`;
    table += `| ${columns.map(() => "---").join(" | ")} |\n`;

    dataSource.slice(0, config.pageSize || 10).forEach((row: any) => {
      const rowData = columns.map((col: any) => row[col.key] || "-").join(" | ");
      table += `| ${rowData} |\n`;
    });

    return this.createMessage(table, [], { uiType: "table" });
  }

  private renderProgressBar(config: any, context: ExecutionContext): any {
    const label = config.label || "Progress:";
    const percentage = config.percentage || 0;

    const filled = Math.round(percentage / 5);
    const empty = 20 - filled;
    const bar = "█".repeat(filled) + "░".repeat(empty);

    const content = `${label}\n\n[${bar}] ${percentage}%`;

    return this.createMessage(content, []);
  }

  private renderTimeline(config: any, context: ExecutionContext): any {
    const items = config.items || [];

    const content = items
      .map(
        (item: any) =>
          `${item.icon || "●"} **${item.title}**\n   ${item.date || ""}\n   ${
            item.description || ""
          }\n   Status: ${item.status || "pending"}`
      )
      .join("\n\n");

    return this.createMessage(content, []);
  }

  /**
   * Validate user input based on UI type
   */
  private validateInput(
    input: any,
    data: UINodeData
  ): { isValid: boolean; error?: string } {
    if (data.validation?.required && !input) {
      return { isValid: false, error: "This field is required." };
    }

    // UI-specific validation
    switch (data.uiType) {
      case "checkbox":
      case "multiselect":
        return this.validateMultiSelect(input, data.config);

      case "slider":
        return this.validateSlider(input, data.config);

      case "datepicker":
        return this.validateDate(input, data.config);

      case "rating":
        return this.validateRating(input, data.config);

      // Add more validations as needed
      default:
        return { isValid: true };
    }
  }

  private validateMultiSelect(
    input: any,
    config: any
  ): { isValid: boolean; error?: string } {
    const selections = Array.isArray(input) ? input : input.split(",").map((s: string) => s.trim());

    if (config.minSelections && selections.length < config.minSelections) {
      return {
        isValid: false,
        error: `Please select at least ${config.minSelections} options.`,
      };
    }

    if (config.maxSelections && selections.length > config.maxSelections) {
      return {
        isValid: false,
        error: `Please select at most ${config.maxSelections} options.`,
      };
    }

    return { isValid: true };
  }

  private validateSlider(
    input: any,
    config: any
  ): { isValid: boolean; error?: string } {
    const value = Number(input);

    if (isNaN(value)) {
      return { isValid: false, error: "Please enter a valid number." };
    }

    if (config.min !== undefined && value < config.min) {
      return { isValid: false, error: `Value must be at least ${config.min}.` };
    }

    if (config.max !== undefined && value > config.max) {
      return { isValid: false, error: `Value must be at most ${config.max}.` };
    }

    return { isValid: true };
  }

  private validateDate(
    input: any,
    config: any
  ): { isValid: boolean; error?: string } {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

    if (!dateRegex.test(input)) {
      return { isValid: false, error: "Invalid date format. Use YYYY-MM-DD." };
    }

    const date = new Date(input);
    if (isNaN(date.getTime())) {
      return { isValid: false, error: "Invalid date." };
    }

    return { isValid: true };
  }

  private validateRating(
    input: any,
    config: any
  ): { isValid: boolean; error?: string } {
    const rating = Number(input);
    const maxRating = config.maxRating || 5;

    if (isNaN(rating) || rating < 1 || rating > maxRating) {
      return {
        isValid: false,
        error: `Please select a rating between 1 and ${maxRating}.`,
      };
    }

    return { isValid: true };
  }
}
