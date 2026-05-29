import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

interface DisplayDataNodeData {
  dataSource: string; // Variable name containing data
  displayType: "list" | "table" | "cards" | "accordion" | "image" | "video";
  saveAs?: string; // Variable to save selected item/action
  template?: {
    title?: string;
    content?: string;
    actions?: Array<{ label: string; action: string; data?: string }>;
    itemAction?: string; // Action ID to trigger when item clicked
    itemActionLabel?: string; // Label for button (defaults to title)
    itemActionData?: string; // Expression to extract data to save
    showSearchBar?: boolean;
    searchPlaceholder?: string;
  };
  pagination?: {
    enabled: boolean;
    itemsPerPage: number;
  };
  emptyMessage?: string;
}

export class DisplayDataNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // Display Data nodes should have data, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as DisplayDataNodeData;

    // If user input, it might be pagination or action
    if (userInput) {
      context.setVariable(`${node.id}_action`, userInput);
      
      // Support saving selection if saveAs is defined
      if (data.saveAs) {
          // If userInput is an object with data property (from item button), use that
          // Otherwise use userInput as is
          const valueToSave = (typeof userInput === 'object' && userInput.data) ? userInput.data : userInput;
          context.setVariable(data.saveAs, valueToSave);
          console.log(`[DisplayDataNode] Saved selection to ${data.saveAs}:`, valueToSave);
      }

      // context.addToHistory(node.id, node.type, userInput, { action: userInput });
      // Continue to next node (let WorkflowExecutor handle edge traversal based on userInput label)
      return this.success(undefined, undefined, false);
    }

    // Get data from variable
    const dataSourceName = data.dataSource ? context.evaluateExpression(data.dataSource) : null;
    const dataArray = dataSourceName ? context.getVariable(dataSourceName) || [] : [];

    // Track journey
    context.trackJourneyStep("Display Data");

    // Check if data is empty or invalid
    let displayData: any[] = [];
    
    if (Array.isArray(dataArray)) {
      displayData = dataArray;
    } else if (dataArray && typeof dataArray === 'object') {
      // Handle single object as one-item array
      displayData = [dataArray];
    }

    // Allow empty displayData for image/video if template content exists
    const isStaticMedia = (data.displayType === 'image' || data.displayType === 'video') && data.template?.content;

    if (displayData.length === 0 && !isStaticMedia) {
      const emptyMessage = this.createMessage(
        data.emptyMessage || "No data to display.",
        []
      );
      return this.success(emptyMessage, undefined, false);
    }

    // Apply pagination if enabled
    let paginationInfo = "";
    let paginationButtons: any[] = [];

    if (data.pagination?.enabled) {
      const itemsPerPage = data.pagination.itemsPerPage || 5;
      const currentPage = context.getVariable(`${node.id}_page`) || 1;
      const totalPages = Math.ceil(dataArray.length / itemsPerPage);

      const startIndex = (currentPage - 1) * itemsPerPage;
      const endIndex = startIndex + itemsPerPage;
      displayData = dataArray.slice(startIndex, endIndex);

      paginationInfo = `Showing ${startIndex + 1}-${Math.min(
        endIndex,
        dataArray.length
      )} of ${dataArray.length}`;

      // Create pagination buttons
      if (currentPage > 1) {
        paginationButtons.push({
          label: "◀ Previous",
          action: `${node.id}_page_${currentPage - 1}`,
        });
      }
      if (currentPage < totalPages) {
        paginationButtons.push({
          label: "Next ▶",
          action: `${node.id}_page_${currentPage + 1}`,
        });
      }
    }

    // Format data based on display type
    const formattedContent = this.formatData(
      displayData,
      data.displayType,
      data.template,
      context
    );

    // Add pagination info
    const finalContent = paginationInfo
      ? `${formattedContent}\n\n${paginationInfo}`
      : formattedContent;
    
    // Generate Item Buttons if itemAction is configured
    let itemButtons: any[] = [];
    if (data.template?.itemAction) {
        itemButtons = displayData.map((item, index) => {
            const label = data.template?.itemActionLabel 
                ? this.evaluateTemplate(data.template.itemActionLabel, item, context)
                : (data.template?.title ? this.evaluateTemplate(data.template.title, item, context) : `Item ${index + 1}`);
            
            // Shorten label if too long (mimicking FAQHandler)
            const displayLabel = label.length > 50 ? label.substring(0, 47) + "..." : label;

            return {
                label: displayLabel,
                action: data.template?.itemAction, // This will match edge label
                data: item // Pass full item data
            };
        });
    }

    // Add explicit actions from template
    const customActions = data.template?.actions?.map(action => ({
        label: action.label,
        action: action.action,
        data: action.data
    })) || [];

    const allButtons = [...paginationButtons, ...itemButtons, ...customActions];

    // Add to history
    context.addToHistory(node.id, node.type, null, {
      dataSource: dataSourceName,
      itemsDisplayed: displayData.length,
      displayType: data.displayType,
    });

    // Build UI-compatible metadata so the chatbot widget renders correctly
    const uiMetadata: Record<string, any> = {
      displayType: data.displayType,
      contentType: data.displayType === 'table' || data.displayType === 'list' ? data.displayType : data.displayType,
      itemCount: displayData.length,
      showSearchBar: data.template?.showSearchBar,
      searchPlaceholder: data.template?.searchPlaceholder,
      displayData: displayData,
    };

    if (data.displayType === 'table') {
      // Build tableConfig compatible with the chatbot table widget
      const keys = displayData.length > 0 ? Object.keys(displayData[0]) : [];
      uiMetadata.tableConfig = {
        columns: keys.map(k => ({ key: k, label: k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) })),
        pagination: {
          options: [{ value: 10, isDefault: true }, { value: 25 }, { value: 50 }],
        },
      };
      uiMetadata.tableData = displayData;
    } else if (data.displayType === 'list') {
      const keys = displayData.length > 0 ? Object.keys(displayData[0]) : [];
      uiMetadata.listConfig = {
        fields: keys.map(k => ({ key: k })),
        maxItems: 20,
        showIndex: true,
      };
      uiMetadata.listData = displayData;
    }

    const message = this.createMessage(
      data.displayType === 'table' || data.displayType === 'list' ? '' : finalContent,
      allButtons,
      uiMetadata
    );

    // If buttons exist, wait for input
    const awaitingInput = allButtons.length > 0;

    return this.success(message, undefined, awaitingInput);
  }

  /**
   * Format data based on display type
   */
  private formatData(
    data: any[],
    displayType: string,
    template: any,
    context: ExecutionContext
  ): string {
    switch (displayType) {
      case "list":
        return this.formatAsList(data, template, context);
      case "table":
        return this.formatAsTable(data, template, context);
      case "cards":
        return this.formatAsCards(data, template, context);
      case "accordion":
        return this.formatAsAccordion(data, template, context);
      case "video":
        return this.formatAsVideo(data, template, context);
      case "image":
        return this.formatAsImage(data, template, context);
      default:
        return JSON.stringify(data, null, 2);
    }
  }

  private formatAsImage(data: any[], template: any, context: ExecutionContext): string {
    let imageUrl = "";

    if (data.length > 0) {
      const item = data[0];
      if (typeof item === 'string') {
        imageUrl = item;
      } else if (template?.content) {
        imageUrl = this.evaluateTemplate(template.content, item, context);
      }
    } else if (template?.content) {
      imageUrl = template.content;
    }

    if (!imageUrl) return "No image URL provided.";

    const title = template?.title ? `**${template.title}**\n\n` : "";
    return `${title}![Image](${imageUrl})`;
  }

  private formatAsVideo(data: any[], template: any, context: ExecutionContext): string {
    // For video, we expect the data or template to contain the URL
    // If data is array, take first item as URL if string, or field from template
    let videoUrl = "";
    
    if (data.length > 0) {
      const item = data[0];
      if (typeof item === 'string') {
        videoUrl = item;
      } else if (template?.content) {
        videoUrl = this.evaluateTemplate(template.content, item, context);
      }
    } else if (template?.content) {
      // Static URL in template
      videoUrl = template.content;
    }

    if (!videoUrl) return "No video URL provided.";

    // Return Markdown link (Frontend should detect this or use metadata)
    return `🎥 **Watch Video:**\n\n[Display Video](${videoUrl})`;
  }

  private formatAsList(data: any[], template: any, context: ExecutionContext): string {
    // If generating buttons, the text content might just be a header or summary
    // If itemAction is present, we might want less verbose text, or still show details?
    // FAQHandler behavior: Shows title + content as text, AND buttons.
    return data
      .map((item, index) => {
        const title = template?.title
          ? this.evaluateTemplate(template.title, item, context)
          : `Item ${index + 1}`;
        const content = template?.content
          ? this.evaluateTemplate(template.content, item, context)
          : ""; // JSON.stringify(item); // Don't dump JSON if content missing, keep clean

        if (template?.itemAction) {
             // If buttons are generated, maybe just show simple list in text?
             // Or mimic FAQHandler: "1. Question..."
             return `${index + 1}. **${title}**\n   ${content}`;
        }

        return `${index + 1}. **${title}**\n   ${content}`;
      })
      .join("\n\n");
  }

  private formatAsTable(data: any[], template: any, context: ExecutionContext): string {
    if (data.length === 0) return "";

    // Get keys from first item
    const keys = Object.keys(data[0]);

    // Create header
    let table = `| ${keys.join(" | ")} |\n`;
    table += `| ${keys.map(() => "---").join(" | ")} |\n`;

    // Create rows
    data.forEach((item) => {
      const row = keys.map((key) => item[key] || "-").join(" | ");
      table += `| ${row} |\n`;
    });

    return table;
  }

  private formatAsCards(data: any[], template: any, context: ExecutionContext): string {
    return data
      .map((item, index) => {
        const title = template?.title
          ? this.evaluateTemplate(template.title, item, context)
          : `Card ${index + 1}`;
        const content = template?.content
          ? this.evaluateTemplate(template.content, item, context)
          : JSON.stringify(item);

        return `📋 **${title}**\n${content}\n${"─".repeat(40)}`;
      })
      .join("\n\n");
  }

  private formatAsAccordion(
    data: any[],
    template: any,
    context: ExecutionContext
  ): string {
    return data
      .map((item, index) => {
        const title = template?.title
          ? this.evaluateTemplate(template.title, item, context)
          : `Section ${index + 1}`;
        const content = template?.content
          ? this.evaluateTemplate(template.content, item, context)
          : JSON.stringify(item);

        return `▸ **${title}**\n  ${content}`;
      })
      .join("\n\n");
  }

  /**
   * Evaluate template string with item data
   * Example: "{{item.name}}" => "John"
   */
  private evaluateTemplate(
    template: string,
    item: any,
    context: ExecutionContext
  ): string {
    // Temporarily store item in context
    const tempVar = `__temp_item_${Date.now()}`;
    context.setVariable(tempVar, item);

    // Replace {{item.field}} with actual values
    const result = template.replace(/\{\{item\.([^}]+)\}\}/g, (match, field) => {
      return item[field] !== undefined ? item[field] : match;
    });

    // Clean up temp variable
    context.setVariable(tempVar, undefined);

    return context.evaluateExpression(result);
  }
}
