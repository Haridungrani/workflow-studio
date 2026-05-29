/**
 * API-based Workflow Execution Engine — Types
 *
 * Separate from the existing client-side workflow engine.
 * Used by /api/v2/workflow/* routes only.
 */

// ─── Execution State (what gets stored in DB per session) ────────────────────

export interface WorkflowContextState {
  variables: Record<string, any>;
  currentNodeId: string | null;
  history: NodeHistoryEntry[];
  userJourney: string[];
  sessionId: string | number | undefined;
}

export interface WorkflowExecutorState {
  workflowId: string;
  currentNodeId: string | null;
  context: WorkflowContextState;
}

export interface WorkflowSessionRecord {
  sessionId: string;           // 9-digit anonymous/investor session ID
  workflowId: string;          // e.g. "welcome-intent-anonymous"
  userType: string;            // "anonymous" | "investor" | "department_user"
  versionId?: string;          // specific version used when starting (e.g. "v1.0.9")
  state: WorkflowExecutorState; // full executor.saveState() output
  status: "active" | "ended";
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  platform?: string;           // "web" | "whatsapp" | "mobile"
  ttlMinutes?: number;         // session TTL override (default 30, whatsapp uses 1440)
}

export interface NodeHistoryEntry {
  nodeId: string;
  nodeType: string;
  timestamp: string;
  userInput?: any;
  output?: any;
}

// ─── API Request Shapes ──────────────────────────────────────────────────────

export interface StartWorkflowRequest {
  workflowId: string;
  sessionId: string;
  userType?: string;            // defaults to "anonymous"
  versionId?: string;           // specific version to run (workflow-test page only); defaults to active version
  initialVariables?: Record<string, any>; // variables to pre-set before workflow starts (used for workflow transfers)
  platform?: string;            // "web" | "whatsapp" | "mobile" — defaults to "web"
}

export interface RespondWorkflowRequest {
  sessionId: string;
  workflowId: string;
  input: any;                   // button action, text, "back", file ref, side-button string
}

export interface EndWorkflowRequest {
  sessionId: string;
  workflowId: string;
}

// ─── API Response Shape ──────────────────────────────────────────────────────

export interface WorkflowApiResponse {
  success: boolean;
  sessionId: string;
  messages: any[];
  awaitingInput: boolean;
  workflowCompleted: boolean;
  contextVariables?: Record<string, any>;  // server-side variables (investor_id, kyaResults, etc.)
  error?: string;
}

// ─── Execution Result (internal, from ApiWorkflowExecutor) ──────────────────

export interface ExecutionResult {
  messages: any[];
  newState: WorkflowExecutorState;
  awaitingInput: boolean;
  workflowCompleted: boolean;
}
