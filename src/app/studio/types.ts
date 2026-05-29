// ═══════════════════════════════════════════════════════════════════════════
// Workflow Studio — All UI Types
// ═══════════════════════════════════════════════════════════════════════════

// ─── NLU ────────────────────────────────────────────────────────────────────
export interface TrainingPhrase { id: string; text: string; }
export interface NLUIntent {
  id: string; name: string; description?: string;
  trainingPhrases: TrainingPhrase[];
  triggerAction?: string; confidenceThreshold?: number;
  color?: string; createdAt: string; updatedAt: string;
}
export type EntityType = "list" | "regex" | "free-form";
export interface EntityValue { id: string; value: string; synonyms?: string[]; }
export interface NLUEntity {
  id: string; name: string; type: EntityType; description?: string;
  values?: EntityValue[]; pattern?: string;
  color?: string; createdAt: string; updatedAt: string;
}
export interface NLUConfig { intents: NLUIntent[]; entities: NLUEntity[]; }
export interface NLUResult {
  text: string;
  intents: Array<{ intent: NLUIntent; confidence: number }>;
  entities: Array<{ entity: NLUEntity; value: string; start: number; end: number; confidence: number }>;
  topIntent?: NLUIntent;
}

// ─── Studio Nodes ────────────────────────────────────────────────────────────
export type StudioNodeType =
  | "trigger" | "message" | "button_list" | "question"
  | "condition" | "apiCall" | "end" | "nlu" | "variable_transfer";

export interface StudioNodeData {
  label: string; nodeType: StudioNodeType;
  config: Record<string, any>; isActive?: boolean;
  [key: string]: any;
}
export interface StudioNode {
  id: string; type: string;
  position: { x: number; y: number };
  data: StudioNodeData;
}
export interface StudioEdge {
  id: string; source: string; target: string;
  sourceHandle?: string | null; targetHandle?: string | null;
  label?: string;
}

// ─── Workflow ────────────────────────────────────────────────────────────────
export interface StudioVariable {
  id: string; name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  defaultValue?: any; description?: string;
}
export interface StudioWorkflow {
  id: string; name: string; description?: string;
  nodes: StudioNode[]; edges: StudioEdge[];
  nlu: NLUConfig; variables: StudioVariable[];
  createdAt: string; updatedAt: string;
}

// ─── Palette ─────────────────────────────────────────────────────────────────
export interface NodePaletteItem {
  type: StudioNodeType; label: string; description: string;
  icon: string; gradient: string;
  category: "flow" | "message" | "logic" | "data" | "nlu";
}

// ─── Simulator ───────────────────────────────────────────────────────────────
export interface SimulatorMessage {
  id: string; role: "bot" | "user"; content: string; timestamp: Date;
  buttons?: { label: string; action: string }[];
  metadata?: Record<string, any>; nodeId?: string;
}
export type SimulatorStatus = "idle" | "running" | "awaiting" | "completed" | "error";

// ─── UI State ─────────────────────────────────────────────────────────────────
export type RightPanel = "properties" | "nlu" | "simulator" | "variables";
export type StudioMode = "design" | "test";
