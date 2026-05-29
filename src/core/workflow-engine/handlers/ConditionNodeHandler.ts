import { WorkflowNode, ConditionNodeData } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";
import { ConditionEvaluator } from "../ConditionEvaluator";

export class ConditionNodeHandler extends BaseNodeHandler {
  private evaluator = new ConditionEvaluator();

  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // Condition nodes should have data, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext
  ): Promise<NodeResult> {
    const data = node.data as ConditionNodeData || {} as ConditionNodeData;

    // Track journey
    context.trackJourneyStep("Condition");

    // Handle expression-based conditions (e.g., "{{var}} == '1'")
    if (data.conditionType === "expression" && data.expression) {
      const result = this.evaluator.evaluateExpression(data.expression, context);
      const resultValue = result ? "true" : "false";

      console.log(`[ConditionNodeHandler] Expression "${data.expression}" evaluated to ${result}, action: ${resultValue}`);

      context.addToHistory(node.id, node.type, null, {
        expression: data.expression,
        result: result,
        matched: resultValue,
      });

      // For expression-based conditions, use action for edge routing
      // The edge sourceHandle will be "true" or "false"
      return this.success(undefined, undefined, false, resultValue);
    }

    // Handle variable-based conditions (legacy)
    const variableValue = context.getVariable(data.variable || "");

    // Find matching condition
    const matchingTarget = this.evaluator.findMatchingTarget(
      variableValue,
      data.conditions || [],
      context
    );

    if (matchingTarget) {
      context.addToHistory(node.id, node.type, null, {
        variable: data.variable,
        value: variableValue,
        matched: matchingTarget,
      });

      // Route to matching target node
      return this.success(undefined, matchingTarget, false);
    }

    // No condition matched, use default node if available
    if (data.defaultNode) {
      context.addToHistory(node.id, node.type, null, {
        variable: data.variable,
        value: variableValue,
        matched: "default",
      });

      return this.success(undefined, data.defaultNode, false);
    }

    // No match and no default - error
    return this.error(
      `No matching condition found for variable: ${data.variable} = ${variableValue}`
    );
  }
}
