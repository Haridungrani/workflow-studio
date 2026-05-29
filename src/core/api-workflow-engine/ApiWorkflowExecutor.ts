/**
 * ApiWorkflowExecutor
 *
 * Thin server-side wrapper around the existing WorkflowExecutor.
 * Handles start and continue (respond) operations, returning messages
 * and the new serialized state to persist between requests.
 *
 * The existing WorkflowExecutor and all 17 handlers are untouched.
 */

import { WorkflowExecutor } from "@/core/workflow-engine/WorkflowExecutor";
import { ExecutionResult, WorkflowExecutorState } from "./types";
import { Session } from "next-auth";

export class ApiWorkflowExecutor {
  /**
   * Start a workflow from the trigger node.
   * Called by POST /api/v2/workflow/start
   */
  async startWorkflow(
    workflowData: any,
    sessionId: string,
    session: Session | null,
    sessionStatus?: string,
    departmentId?: string,
    initialVariables?: Record<string, any>,
    platform?: string
  ): Promise<ExecutionResult> {
    const executor = new WorkflowExecutor(
      workflowData,
      session || undefined,
      sessionId,
      sessionStatus || "active",
      departmentId,
      platform ?? "web"
    );

    // Set any transferred variables before starting (used for workflow transfers)
    if (initialVariables && Object.keys(initialVariables).length > 0) {
      executor.getContext().setVariables(initialVariables);
    }

    const result = await executor.start();
    const messages = Array.isArray(result) ? result : result ? [result] : [];

    const newState: WorkflowExecutorState = executor.saveState();
    const awaitingInput = this._isAwaitingInput(messages);
    const workflowCompleted = this._isWorkflowCompleted(executor, messages);

    return { messages, newState, awaitingInput, workflowCompleted };
  }

  /**
   * Continue an existing workflow with user input.
   * Called by POST /api/v2/workflow/respond
   *
   * Works for ALL input types: button click, text, "back", file ref, side-button.
   * Back navigation is handled automatically by the existing edge routing in the workflow JSON.
   */
  async continueWorkflow(
    workflowData: any,
    savedState: WorkflowExecutorState,
    input: any,
    session: Session | null,
    sessionStatus?: string,
    departmentId?: string,
    platform?: string
  ): Promise<ExecutionResult> {
    // Re-create executor with the same workflow
    const executor = new WorkflowExecutor(
      workflowData,
      session || undefined,
      savedState.context.sessionId as string,
      sessionStatus || "active",
      departmentId,
      platform ?? "web"
    );

    // Restore exact execution state (currentNodeId + all variables + history)
    // restoreState() is already built into WorkflowExecutor — no new code needed
    executor.restoreState(savedState);

    // Continue from where we left off
    const result = await executor.handleUserResponse(input);
    const messages = Array.isArray(result) ? result : result ? [result] : [];

    const newState: WorkflowExecutorState = executor.saveState();
    const awaitingInput = this._isAwaitingInput(messages);
    const workflowCompleted = this._isWorkflowCompleted(executor, messages);

    return { messages, newState, awaitingInput, workflowCompleted };
  }

  /**
   * Determine if the last message is awaiting user input.
   * Checks the last message's metadata.awaitingInput flag.
   */
  private _isAwaitingInput(messages: any[]): boolean {
    if (!messages.length) return false;
    const last = messages[messages.length - 1];
    return !!(last?.metadata?.awaitingInput);
  }

  /**
   * Determine if the workflow has reached an end node.
   */
  private _isWorkflowCompleted(executor: WorkflowExecutor, messages: any[]): boolean {
    // Check metadata flag on last message
    const last = messages[messages.length - 1];
    if (last?.metadata?.workflowCompleted) return true;

    // Check if current node is null (workflow ended naturally)
    try {
      return executor.getCurrentNode() === null;
    } catch {
      return false;
    }
  }
}

export const apiWorkflowExecutor = new ApiWorkflowExecutor();
