import { WorkflowNode, VariableTransferNodeData, Workflow } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";
import { processJsonTemplate } from "@/utils/variableReplacer";

export class VariableTransferNodeHandler extends BaseNodeHandler {
  private workflow: Workflow | null = null;

  setWorkflow(workflow: Workflow): void {
    this.workflow = workflow;
  }

  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    const data = node.data as VariableTransferNodeData || {} as VariableTransferNodeData;

    if (!data.targetVariable || typeof data.targetVariable !== 'string') {
      return { isValid: false, error: "Target variable name is required" };
    }

    if (!data.sourceTemplate || typeof data.sourceTemplate !== 'string') {
      return { isValid: false, error: "Source template is required" };
    }

    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as VariableTransferNodeData || {} as VariableTransferNodeData;

    console.log(`[VariableTransferNodeHandler] EXECUTE called for node ${node.id}`);

    if (userInput !== undefined) {
      console.log(`[VariableTransferNodeHandler] Received userInput: "${userInput}" from previous node. Continuing with transfer.`);
      // Store the user input for reference but don't return early
      context.setVariable(`${node.id}_response`, userInput);
      context.addToHistory(node.id, node.type, userInput);
    }

    // Get the target variable name
    const targetVariable = context.evaluateExpression(data.targetVariable || "");

    // Get the source template
    const sourceTemplate = data.sourceTemplate || "";

    console.log(`[VariableTransferNodeHandler] Transferring data to variable: "${targetVariable}"`);
    console.log(`[VariableTransferNodeHandler] Source template:`, sourceTemplate);

    // Process the template to get the actual data
    let transferredData: any;
    try {
      // First, try to evaluate as a simple expression (for {{variable}} patterns)
      const evaluated = context.evaluateExpression(sourceTemplate);

      // If the template contained {{...}} expressions, evaluateExpression already resolved it
      const isExpressionTemplate = /\{\{/.test(sourceTemplate);

      if (isExpressionTemplate) {
        // evaluateExpression already resolved the value — use it directly
        // If it came back as a JSON string (e.g. stringified object), try to parse it
        if (typeof evaluated === 'string' && (evaluated.trim().startsWith('{') || evaluated.trim().startsWith('['))) {
          try {
            transferredData = JSON.parse(evaluated);
            console.log(`[VariableTransferNodeHandler] Parsed JSON string from evaluated expression`);
          } catch {
            transferredData = evaluated;
          }
        } else {
          transferredData = evaluated;
          console.log(`[VariableTransferNodeHandler] Used evaluated expression value directly`);
        }
      } else if (sourceTemplate.trim().startsWith('{') || sourceTemplate.trim().startsWith('[')) {
        // Raw JSON literal (no {{ }}), use processJsonTemplate for variable substitution
        transferredData = await processJsonTemplate(sourceTemplate, context.getAllVariables());
        console.log(`[VariableTransferNodeHandler] Processed raw JSON template`);
      } else {
        // Plain string or number literal
        transferredData = evaluated;
        console.log(`[VariableTransferNodeHandler] Used evaluated value directly`);
      }

      console.log(`[VariableTransferNodeHandler] Transferred data:`, transferredData);
    } catch (error) {
      console.error(`[VariableTransferNodeHandler] Error processing template:`, error);
      const errorMessage = this.createMessage(
        `Error transferring data: ${error instanceof Error ? error.message : 'Unknown error'}`,
        []
      );
      return this.success(errorMessage, undefined, false);
    }

    // Store the transferred data in the target variable
    if (targetVariable) {
      context.setVariable(targetVariable, transferredData);
      console.log(`[VariableTransferNodeHandler] Stored data in variable "${targetVariable}":`, transferredData);
    }

    // Add to history
    context.addToHistory(node.id, node.type, null, {
      targetVariable,
      sourceTemplate,
      transferredData
    });

    // Track journey
    context.trackJourneyStep("Variable Transfer");

    // Create a success message (optional - can be configured to show/hide)
    const showMessage = data.showMessage !== false; // Default to true

    if (showMessage) {
      const message = this.createMessage(
        data.message || '',
        []
      );
      return this.success(message, undefined, false);
    }

    // Don't show message, just continue
    return this.success(undefined, undefined, false);
  }
}
