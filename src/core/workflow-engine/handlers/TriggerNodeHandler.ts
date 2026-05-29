import { WorkflowNode, TriggerNodeData } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";

export class TriggerNodeHandler extends BaseNodeHandler {
  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    // Trigger nodes don't require data - they just mark the start of a workflow
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext
  ): Promise<NodeResult> {
    const data = node.data as TriggerNodeData || {} as TriggerNodeData;

    console.log(`[TriggerNodeHandler] Executing trigger node: ${node.id} (${node.name})`, data);

    // Track journey
    context.trackJourneyStep(data.label || "Start");

    // Add to history
    context.addToHistory(node.id, node.type, null, {
      triggered: true,
      action: data.triggerAction,
    });

    // Trigger nodes don't display anything, just pass control to next node
    return this.success(undefined, undefined, false);
  }
}
