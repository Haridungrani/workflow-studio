// ═══════════════════════════════════════════════════════════════════════════
// Workflow Engine — Types
// Self-contained, no external project dependencies
// ═══════════════════════════════════════════════════════════════════════════

export type NodeType =
  | "trigger" | "message" | "button_list" | "question" | "condition"
  | "apiCall" | "end" | "variable_transfer" | "nlu";

export interface WorkflowNode {
  id: string;
  name: string;
  type: NodeType;
  position: { x: number; y: number };
  data: Record<string, any>;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string;
}

export interface Workflow {
  id: string;
  name: string;
  description?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface NodeResult {
  success: boolean;
  message?: any;
  nextNodeId?: string;
  awaitingInput?: boolean;
  error?: string;
  action?: string;
}
