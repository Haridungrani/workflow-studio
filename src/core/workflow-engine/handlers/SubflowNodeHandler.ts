import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";
import { BaseNodeHandler, NodeResult } from "./BaseNodeHandler";
import { WorkflowLoader } from "../WorkflowLoader";
import { WorkflowExecutor } from "../WorkflowExecutor";

interface SubflowNodeData {
  workflowId: string;
  workflowName?: string;
  allowedUserTypes?: string[];
  passVariables?: string[];
  returnVariables?: string[];
  inputs?: Record<string, any>;
  returnAction?: string;
  returnNodeId?: string;
  transferMessage?: string;
}

export class SubflowNodeHandler extends BaseNodeHandler {
  validate(_node: WorkflowNode): { isValid: boolean; error?: string } {
    // Subflow nodes should have data, but we'll be lenient
    return { isValid: true };
  }

  async execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult> {
    const data = node.data as SubflowNodeData || {} as SubflowNodeData;

    // Track journey
    context.trackJourneyStep(`Subflow: ${data.workflowName || data.workflowId}`);

    try {
      // Load subflow
      const loader = new WorkflowLoader();
      // Use context.getUserType() for consistent user type detection
      const userType = context.getUserType();
      const subflowWorkflow = await loader.loadWorkflow(data.workflowId, userType);

      if (!subflowWorkflow) {
        return this.error(`Subflow "${data.workflowId}" not found.`);
      }

      // Check access control if specified
      if (data.allowedUserTypes && data.allowedUserTypes.length > 0) {
        const currentUserType = context.getUserType();
        if (!data.allowedUserTypes.includes(currentUserType)) {
          return this.error(`You do not have permission to access this workflow.`);
        }
      }

      console.log(`[SubflowNodeHandler] Transferring to workflow: ${data.workflowId}`);

      // Save current workflow name as previousWorkflowName before transferring
      const currentWorkflowName = context.workflowName || context.getWorkflowId() || '';
      context.setVariable('previousWorkflowName', currentWorkflowName);
      console.log(`[SubflowNodeHandler] Saved previousWorkflowName = "${currentWorkflowName}"`);

      // For workflow transfer, we need to pass current variables to the new workflow
      // Create a map of all current variables (excluding internal ones)
      const currentVars = context.getAllVariables();
      const variablesToPass: Record<string, any> = {};
      Object.entries(currentVars).forEach(([key, value]) => {
        if (!key.startsWith('__')) {
          variablesToPass[key] = value;
        }
      });

      // Add to history
      context.addToHistory(node.id, node.type, null, {
        subflowId: data.workflowId,
        subflowName: data.workflowName,
        transferred: true,
        variablesPassed: Object.keys(variablesToPass)
      });

      // Return transfer signal with message
      return this.success(
        {
          type: "bot",
          content: "",
          metadata: {
            transferWorkflow: true,
            workflowId: data.workflowId,
            variables: variablesToPass,
            awaitingInput: false // Mark as not awaiting input
          }
        },
        undefined,
        false
      );
    } catch (error: any) {
      console.error("Subflow execution error:", error);
      return this.error(`Failed to execute subflow: ${error.message}`);
    }
  }
}
