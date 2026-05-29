/**
 * WorkflowApiClient
 *
 * Drop-in replacement for WorkflowExecutor that calls the server-side API
 * instead of running the engine in the browser.
 *
 * Exposes the same interface used by workflow-test pages so that all
 * rendering code, button handlers, side-button handlers, audit logging etc.
 * work without changes.
 *
 * Key difference from WorkflowExecutor:
 *  - handleUserResponse() → POST /api/v2/workflow/respond  (server executes)
 *  - No local ExecutionContext — context data is server-side in DB
 *  - getContext() returns a lightweight MockContext with last-known values
 */

// ─── MockContext — lightweight mirror of ExecutionContext API ─────────────────

export class MockContext {
  variables: Record<string, any> = {};
  history: any[] = [];
  userJourney: string[] = [];

  getAllVariables(): Record<string, any> {
    return this.variables;
  }

  getVariable(key: string): any {
    return this.variables[key];
  }

  setVariables(vars: Record<string, any>): void {
    this.variables = { ...this.variables, ...vars };
  }

  setVariable(key: string, value: any): void {
    this.variables[key] = value;
  }
}

// ─── WorkflowApiClient ────────────────────────────────────────────────────────

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

export class WorkflowApiClient {
  private _workflowId: string;
  private _sessionId: string;
  private _context: MockContext;
  private _currentNode: any = null;
  private _currentNodeId: string | null = null;

  constructor(
    workflowId: string,
    sessionId: string,
    initialVariables?: Record<string, any>
  ) {
    this._workflowId = workflowId;
    this._sessionId = sessionId;
    this._context = new MockContext();
    if (initialVariables) {
      this._context.setVariables(initialVariables);
    }
  }

  // ─── Interface parity with WorkflowExecutor ────────────────────────────────

  getWorkflowId(): string {
    return this._workflowId;
  }

  getCurrentNodeId(): string | null {
    return this._currentNodeId;
  }

  getCurrentNode(): any {
    return this._currentNode;
  }

  getContext(): MockContext {
    return this._context;
  }

  /**
   * Send user input to the server and get the next messages.
   *
   * Handles ALL input types: button action, text, "back", file ref, side-button string.
   * Returns the messages array in the same format as WorkflowExecutor.handleUserResponse().
   */
  async handleUserResponse(input: any): Promise<any> {
    const res = await fetch(`${BASE_PATH}/api/v2/workflow/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: this._sessionId,
        workflowId: this._workflowId,
        input,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(
        err.error || `Workflow respond failed: ${res.status}`
      );
    }

    const data = await res.json();

    // Store latest node info for audit logging
    const msgs: any[] = Array.isArray(data.messages) ? data.messages : [];
    const last = msgs[msgs.length - 1];
    if (last?.metadata?.nodeId) {
      this._currentNodeId = last.metadata.nodeId;
      this._currentNode = { type: last.metadata.nodeType, id: last.metadata.nodeId };
    }

    return msgs;
  }

  /**
   * End the workflow session (cleanup).
   * Called on reset or workflow completion.
   */
  async endSession(): Promise<void> {
    try {
      await fetch(`${BASE_PATH}/api/v2/workflow/end`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: this._sessionId,
          workflowId: this._workflowId,
        }),
      });
    } catch {
      // Cleanup errors are non-critical
    }
  }

  // ─── Stubs for unused WorkflowExecutor methods ─────────────────────────────
  // These are called in some places but not critical for API mode.

  saveState(): any {
    return { workflowId: this._workflowId, currentNodeId: this._currentNodeId, context: {} };
  }

  restoreState(_state: any): void {
    // No-op — state is on the server
  }
}
