import { WorkflowNode } from "@/app/workflow-builder/types";
import { ExecutionContext } from "../ExecutionContext";

export interface NodeResult {
  success: boolean;
  message?: any; // Message object to display to user
  nextNodeId?: string; // Next node to execute
  awaitingInput?: boolean; // Does this node need user input?
  error?: string;
  action?: string; // Action to use for edge routing (e.g., "Success", "Failure")
}

export abstract class BaseNodeHandler {
  /**
   * Execute the node logic
   */
  abstract execute(
    node: WorkflowNode,
    context: ExecutionContext,
    userInput?: any
  ): Promise<NodeResult>;

  /**
   * Validate node data
   */
  validate(node: WorkflowNode): { isValid: boolean; error?: string } {
    if (!node.data) {
      return { isValid: false, error: "Node data is missing" };
    }
    return { isValid: true };
  }

  /**
   * Helper to create message object for chatbot
   */
  protected createMessage(
    content: string,
    buttons?: any[],
    metadata?: any
  ): any {
    return {
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type: "bot",
      content,
      timestamp: new Date(),
      buttons: buttons || [],
      metadata: metadata || {},
    };
  }

  /**
   * Helper to create success result
   */
  protected success(
    message?: any,
    nextNodeId?: string,
    awaitingInput = false,
    action?: string
  ): NodeResult {
    // If message exists and we're awaiting input, add it to metadata
    if (message && awaitingInput && typeof message === 'object') {
      message.metadata = {
        ...message.metadata,
        awaitingInput: true,
      };
    }

    return {
      success: true,
      message,
      nextNodeId,
      awaitingInput,
      action,
    };
  }

  /**
   * Helper to create error result
   */
  protected error(errorMessage: string): NodeResult {
    return {
      success: false,
      error: errorMessage,
      message: this.createMessage(`Error: ${errorMessage}`),
    };
  }

  /**
   * Get next node from edges
   */
  protected getNextNode(
    currentNodeId: string,
    edges: any[],
    context: ExecutionContext
  ): string | null {
    const edge = edges.find((e) => e.source === currentNodeId);
    return edge ? edge.target : null;
  }
}
