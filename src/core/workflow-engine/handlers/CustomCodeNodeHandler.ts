import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

/**
 * Handles the "customCode" node type.
 *
 * Substitutes {{variable}} placeholders in the code string with values from
 * the execution context, then returns the resolved code as a bot message
 * with contentType "customCode". The node auto-advances (no awaitingInput).
 */
export class CustomCodeNodeHandler extends BaseNodeHandler {
  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    _userInput?: any
  ): Promise<NodeResult> {
    const { code = "", language = "html", label = "Code Component" } =
      node.data || {};

    // Substitute {{variableName}} placeholders with context variable values
    const resolvedCode = this.resolveVariables(code, context);

    const message = this.createMessage("", [], {
      contentType: "customCode",
      code: resolvedCode,
      language,
      label,
      nodeId: node.id,
    });

    // Content field carries the label so audit logs have a readable summary
    message.content = label || "Custom Component";
    message.contentType = "customCode";

    return this.success(message);
  }

  /**
   * Replace all {{variableName}} occurrences with their current context values.
   * Falls back to the original placeholder when the variable is not defined.
   */
  private resolveVariables(code: string, context: ExecutionContext): string {
    return code.replace(/\{\{([^}]+)\}\}/g, (_match: string, varPath: string) => {
      const trimmed = varPath.trim();
      const value = this.getNestedValue(context.getAllVariables(), trimmed);
      if (value === undefined || value === null) {
        return `{{${trimmed}}}`;
      }
      return typeof value === "object" ? JSON.stringify(value) : String(value);
    });
  }

  /**
   * Traverse a dot-notation path (e.g. "user.name") on an object.
   */
  private getNestedValue(obj: Record<string, any>, path: string): any {
    return path.split(".").reduce((acc: any, key: string) => {
      if (acc && typeof acc === "object") return acc[key];
      return undefined;
    }, obj);
  }
}
