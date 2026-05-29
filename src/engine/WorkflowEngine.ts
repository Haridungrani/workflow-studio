// ═══════════════════════════════════════════════════════════════════════════
// Self-Contained Workflow Engine
// Handles: trigger, message, button_list, question, condition, apiCall,
//          variable_transfer, nlu, end
// ═══════════════════════════════════════════════════════════════════════════
import { Workflow, WorkflowNode, WorkflowEdge, NodeResult } from "./types";
import { ExecutionContext } from "./ExecutionContext";

// ── NLU Helper ──────────────────────────────────────────────────────────────
export interface NLUConfig {
  intents: Array<{
    id: string; name: string; triggerAction?: string;
    trainingPhrases: Array<{ id: string; text: string }>;
    confidenceThreshold?: number;
  }>;
  entities: Array<{
    id: string; name: string; type: "list" | "regex" | "free-form";
    values?: Array<{ id: string; value: string; synonyms?: string[] }>;
    pattern?: string;
  }>;
}

function detectIntent(text: string, nlu: NLUConfig): { name: string; action: string; confidence: number } | null {
  const lower = text.toLowerCase();
  let best: { name: string; action: string; confidence: number } | null = null;
  for (const intent of nlu.intents) {
    let score = 0;
    for (const p of intent.trainingPhrases) {
      const pl = p.text.toLowerCase();
      if (lower.includes(pl)) { score = Math.max(score, 0.95); continue; }
      const pw = pl.split(/\s+/); const tw = lower.split(/\s+/);
      const overlap = pw.filter((w) => tw.includes(w)).length;
      score = Math.max(score, overlap / Math.max(pw.length, tw.length));
    }
    if (score >= (intent.confidenceThreshold ?? 0.3)) {
      if (!best || score > best.confidence) {
        best = { name: intent.name, action: intent.triggerAction ?? intent.name, confidence: score };
      }
    }
  }
  return best;
}

// ── Main Executor ───────────────────────────────────────────────────────────
export class WorkflowEngine {
  private workflow: Workflow;
  private context: ExecutionContext;
  private currentNode: WorkflowNode | null = null;
  private lastAction: string | null = null;
  private nluConfig?: NLUConfig;

  constructor(workflow: Workflow, nluConfig?: NLUConfig) {
    this.workflow = workflow;
    this.context = new ExecutionContext();
    this.nluConfig = nluConfig;
  }

  // ── Start from trigger ───────────────────────────────────────────────────
  async start(): Promise<any> {
    const trigger = this.workflow.nodes.find((n) => n.type === "trigger" || n.type === "nlu");
    if (!trigger) throw new Error("No trigger node found in workflow");
    this.currentNode = trigger;
    this.context.currentNodeId = trigger.id;
    return await this.executeCurrentAndCollect(null);
  }

  // ── Handle user input ────────────────────────────────────────────────────
  async handleUserResponse(input: string): Promise<any> {
    if (!this.currentNode) throw new Error("Workflow has ended");

    // NLU processing: if current node is nlu type, detect intent and route
    if (this.currentNode.type === "nlu" && this.nluConfig) {
      const detected = detectIntent(input, this.nluConfig);
      if (detected) {
        this.lastAction = detected.action;
        this.context.setVariable("detectedIntent", detected.name);
        this.context.setVariable("detectedIntentAction", detected.action);
        this.context.setVariable("intentConfidence", detected.confidence);
      }
    }

    this.lastAction = this.lastAction ?? input;

    const handler = this.getHandler(this.currentNode.type);
    const result = await handler(this.currentNode, this.context, input);

    if (!result.success) return this.makeMsg(`❌ ${result.error}`, [], {});

    if (result.awaitingInput) return result.message;

    if (result.action) this.lastAction = result.action;

    const nextId = result.nextNodeId ?? this.getNextNodeId(this.currentNode.id);
    if (!nextId) return result.message ?? this.completionMsg();

    this.currentNode = this.findNode(nextId);
    this.context.currentNodeId = nextId;
    return await this.executeCurrentAndCollect(result.message);
  }

  // ── Auto-execute chain until we need input ───────────────────────────────
  private async executeCurrentAndCollect(prev: any): Promise<any> {
    const collected: any[] = prev ? (Array.isArray(prev) ? prev : [prev]) : [];

    while (this.currentNode) {
      const node = this.currentNode;

      // Skip inactive
      if (node.data?.active === false) {
        const next = this.getNextNodeId(node.id);
        if (!next) break;
        this.currentNode = this.findNode(next);
        this.context.currentNodeId = next;
        continue;
      }

      const handler = this.getHandler(node.type);
      const result = await handler(node, this.context, undefined);

      if (!result.success) {
        collected.push(this.makeMsg(`❌ ${result.error}`, [], {}));
        break;
      }

      if (result.message) {
        const msgs = Array.isArray(result.message) ? result.message : [result.message];
        for (const m of msgs) {
          if (m && !m.metadata) m.metadata = {};
          if (m) { m.metadata.nodeId = node.id; m.metadata.nodeType = node.type; }
          collected.push(m);
        }
      }

      if (result.awaitingInput) {
        // Tag the last message with awaitingInput
        if (collected.length > 0) {
          const last = collected[collected.length - 1];
          if (last?.metadata) last.metadata.awaitingInput = true;
        }
        return collected.length === 1 ? collected[0] : collected;
      }

      if (result.action) this.lastAction = result.action;

      const nextId = result.nextNodeId ?? this.getNextNodeId(node.id);
      this.lastAction = null;

      if (!nextId) {
        // Workflow ended
        collected.push(this.completionMsg());
        this.currentNode = null;
        return collected.length === 1 ? collected[0] : collected;
      }

      this.currentNode = this.findNode(nextId);
      this.context.currentNodeId = nextId;
    }

    return collected.length === 0
      ? this.completionMsg()
      : collected.length === 1 ? collected[0] : collected;
  }

  // ── Node routing ─────────────────────────────────────────────────────────
  private getNextNodeId(nodeId: string): string | null {
    const edges = this.workflow.edges.filter((e) => e.source === nodeId || e.source === this.findNodeName(nodeId));
    if (!edges.length) return null;

    // If we have a lastAction, try to match an edge by sourceHandle or label
    if (this.lastAction) {
      const action = this.lastAction.toLowerCase();
      const match = edges.find((e) =>
        (e.sourceHandle ?? "").toLowerCase() === action ||
        (typeof e.label === "string" && e.label.toLowerCase() === action)
      );
      if (match) return this.resolveTarget(match.target);
    }

    // Default: first edge
    return this.resolveTarget(edges[0].target);
  }

  private resolveTarget(target: string): string {
    // target could be node id or node name
    const byId = this.workflow.nodes.find((n) => n.id === target);
    if (byId) return byId.id;
    const byName = this.workflow.nodes.find((n) => n.name === target);
    return byName?.id ?? target;
  }

  private findNode(idOrName: string): WorkflowNode | null {
    return this.workflow.nodes.find((n) => n.id === idOrName || n.name === idOrName) ?? null;
  }

  private findNodeName(id: string): string {
    return this.workflow.nodes.find((n) => n.id === id)?.name ?? id;
  }

  // ── Message helpers ───────────────────────────────────────────────────────
  private makeMsg(content: string, buttons: any[] = [], metadata: any = {}): any {
    return {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
      type: "bot", content, timestamp: new Date(), buttons, metadata,
    };
  }

  private completionMsg(): any {
    return this.makeMsg("✅ Workflow completed.", [], { workflowCompleted: true });
  }

  // ── Node handlers ─────────────────────────────────────────────────────────
  private getHandler(type: string): (node: WorkflowNode, ctx: ExecutionContext, input?: any) => Promise<NodeResult> {
    switch (type) {
      case "trigger":  return this.handleTrigger.bind(this);
      case "nlu":      return this.handleNLU.bind(this);
      case "message":  return this.handleMessage.bind(this);
      case "button_list": return this.handleButtonList.bind(this);
      case "question": return this.handleQuestion.bind(this);
      case "condition":return this.handleCondition.bind(this);
      case "apiCall":  return this.handleAPICall.bind(this);
      case "variable_transfer": return this.handleVarTransfer.bind(this);
      case "end":      return this.handleEnd.bind(this);
      default: return async () => ({ success: true }); // passthrough for unknown types
    }
  }

  // TRIGGER
  private async handleTrigger(node: WorkflowNode, ctx: ExecutionContext): Promise<NodeResult> {
    return { success: true };
  }

  // NLU
  private async handleNLU(node: WorkflowNode, ctx: ExecutionContext, input?: string): Promise<NodeResult> {
    if (!input) return { success: true, awaitingInput: true, message: this.makeMsg("Please tell me what you need:", [], {}) };
    if (this.nluConfig) {
      const detected = detectIntent(input, this.nluConfig);
      if (detected) {
        ctx.setVariable("detectedIntent", detected.name);
        ctx.setVariable("detectedIntentAction", detected.action);
        ctx.setVariable("intentConfidence", detected.confidence);
        return { success: true, action: detected.action };
      }
    }
    return { success: true };
  }

  // MESSAGE
  private async handleMessage(node: WorkflowNode, ctx: ExecutionContext): Promise<NodeResult> {
    const d = node.data;
    const content = ctx.evaluateExpression(d.content ?? "");
    const buttons = (d.buttons ?? []).map((b: any) => ({ label: ctx.evaluateExpression(b.label), action: b.action }));
    const hasInput = d.inputType && d.inputType !== "none";
    const msg = this.makeMsg(content, buttons, { nodeType: "message" });

    if (hasInput) {
      return { success: true, message: msg, awaitingInput: true };
    }

    if (buttons.length > 0) {
      return { success: true, message: msg, awaitingInput: true };
    }

    return { success: true, message: msg };
  }

  // BUTTON LIST
  private async handleButtonList(node: WorkflowNode, ctx: ExecutionContext, input?: string): Promise<NodeResult> {
    const d = node.data;
    if (!input) {
      const content = ctx.evaluateExpression(d.message ?? "Please choose:");
      const buttons = (d.buttons ?? []).map((b: any) => ({ label: ctx.evaluateExpression(b.label), action: b.action, icon: b.icon }));
      const msg = this.makeMsg(content, buttons, { nodeType: "button_list", awaitingInput: true });
      return { success: true, message: msg, awaitingInput: true };
    }
    // Input received — find matching button
    const buttons: any[] = d.buttons ?? [];
    const match = buttons.find((b: any) =>
      b.label.toLowerCase() === input.toLowerCase() || b.action.toLowerCase() === input.toLowerCase()
    );
    this.lastAction = match?.action ?? input;
    ctx.setVariable("userAction", this.lastAction);
    if (d.saveAs) ctx.setVariable(d.saveAs, this.lastAction);
    return { success: true, action: this.lastAction ?? undefined };
  }

  // QUESTION
  private async handleQuestion(node: WorkflowNode, ctx: ExecutionContext, input?: string): Promise<NodeResult> {
    const d = node.data;
    if (!input) {
      const content = ctx.evaluateExpression(d.questionText ?? "Please answer:");
      const msg = this.makeMsg(content, [], { nodeType: "question", inputType: d.inputType, awaitingInput: true });
      return { success: true, message: msg, awaitingInput: true };
    }
    // Validation
    if (d.required && !input.trim()) {
      const msg = this.makeMsg("⚠️ This field is required. Please enter a value.", [], { awaitingInput: true });
      return { success: true, message: msg, awaitingInput: true };
    }
    if (d.saveAs) ctx.setVariable(d.saveAs, input);
    return { success: true };
  }

  // CONDITION
  private async handleCondition(node: WorkflowNode, ctx: ExecutionContext): Promise<NodeResult> {
    const d = node.data;
    const expr = ctx.evaluateExpression(d.expression ?? "false");
    const result = ctx.evaluateCondition(d.expression ?? "false");
    const action = result ? "true" : "false";
    return { success: true, action };
  }

  // API CALL
  private async handleAPICall(node: WorkflowNode, ctx: ExecutionContext): Promise<NodeResult> {
    const d = node.data;
    const url = ctx.evaluateExpression(d.url ?? "");
    if (!url) return { success: false, error: "API Call: URL is empty" };

    try {
      const method = d.method ?? "GET";
      const headers: Record<string, string> = { "Content-Type": "application/json", ...(d.headers ?? {}) };
      const options: RequestInit = { method, headers };

      if (d.body && method !== "GET") {
        const bodyStr = typeof d.body === "string" ? ctx.evaluateExpression(d.body) : JSON.stringify(d.body);
        options.body = bodyStr;
      }

      const resp = await fetch(url, options);
      const data = resp.headers.get("content-type")?.includes("json") ? await resp.json() : await resp.text();

      const saveAs = d.responseMapping?.saveAs ?? "apiResponse";
      ctx.setVariable(saveAs, data);
      ctx.setVariable("apiStatus", resp.status);

      const action = resp.ok ? "success" : "failure";
      return { success: true, action };
    } catch (err: any) {
      ctx.setVariable("apiError", err.message);
      return { success: true, action: "failure" };
    }
  }

  // VARIABLE TRANSFER
  private async handleVarTransfer(node: WorkflowNode, ctx: ExecutionContext): Promise<NodeResult> {
    const d = node.data;
    if (d.targetVariable && d.sourceTemplate !== undefined) {
      const value = ctx.evaluateExpression(d.sourceTemplate);
      ctx.setVariable(d.targetVariable, value);
    }
    const msg = d.message ? this.makeMsg(ctx.evaluateExpression(d.message), [], {}) : null;
    return { success: true, message: msg ?? undefined };
  }

  // END
  private async handleEnd(node: WorkflowNode, ctx: ExecutionContext): Promise<NodeResult> {
    this.currentNode = null;
    return { success: true, message: this.completionMsg() };
  }

  // ── Public helpers ────────────────────────────────────────────────────────
  getContext(): ExecutionContext { return this.context; }
  getCurrentNodeId(): string | null { return this.currentNode?.id ?? null; }
  isCompleted(): boolean { return this.currentNode === null; }
}
