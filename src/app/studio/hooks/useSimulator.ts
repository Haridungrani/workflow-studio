"use client";
import { useState, useCallback, useRef } from "react";
import { SimulatorMessage, SimulatorStatus, StudioWorkflow } from "../types";
import { WorkflowEngine } from "@/engine";

function makeId() { return `msg_${Date.now()}_${Math.random().toString(36).slice(2,6)}`; }

function toEngineWorkflow(sw: StudioWorkflow): any {
  return {
    id: sw.id, name: sw.name, description: sw.description ?? "",
    nodes: sw.nodes.map(n => ({
      id: n.id, name: n.data.label, type: n.type,
      position: n.position,
      data: { ...n.data.config, label: n.data.label, active: n.data.isActive !== false },
    })),
    edges: sw.edges.map(e => ({
      id: e.id, source: e.source, target: e.target,
      sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null,
      label: e.label ?? "",
    })),
  };
}

function toNLUConfig(sw: StudioWorkflow): any {
  return {
    intents: sw.nlu.intents.map(i => ({
      id: i.id, name: i.name, triggerAction: i.triggerAction,
      trainingPhrases: i.trainingPhrases,
      confidenceThreshold: i.confidenceThreshold ?? 0.6,
    })),
    entities: sw.nlu.entities.map(e => ({
      id: e.id, name: e.name, type: e.type,
      values: e.values, pattern: e.pattern,
    })),
  };
}

export function useSimulator(workflow: StudioWorkflow) {
  const [messages, setMessages] = useState<SimulatorMessage[]>([]);
  const [status, setStatus]     = useState<SimulatorStatus>("idle");
  const [highlightNodeId, setHighlightNodeId] = useState<string|null>(null);
  const engineRef = useRef<WorkflowEngine|null>(null);

  const push = useCallback((msg: SimulatorMessage) => setMessages(p=>[...p,msg]),[]);

  const processResult = useCallback((result: any) => {
    if (!result) return;
    const list: any[] = Array.isArray(result) ? result : [result];
    let awaiting = false;
    for (const r of list) {
      if (!r) continue;
      if (r.metadata?.workflowCompleted) {
        push({ id:makeId(), role:"bot", content: r.content ?? "✅ Workflow completed.", timestamp:new Date(), metadata:r.metadata });
        setStatus("completed"); return;
      }
      const msg: SimulatorMessage = {
        id: makeId(), role:"bot", content: r.content ?? "",
        timestamp: new Date(), metadata: r.metadata, nodeId: r.metadata?.nodeId,
        buttons: r.buttons?.map((b:any)=>({label:b.label,action:b.action})),
      };
      push(msg);
      if (r.metadata?.nodeId) setHighlightNodeId(r.metadata.nodeId);
      if (r.metadata?.awaitingInput) awaiting = true;
    }
    setStatus(awaiting ? "awaiting" : "completed");
  },[push]);

  const startSimulation = useCallback(async () => {
    setMessages([]); setHighlightNodeId(null); setStatus("running"); engineRef.current = null;
    try {
      const engineWf = toEngineWorkflow(workflow);
      const nluConfig = toNLUConfig(workflow);
      if (!engineWf.nodes.some((n:any) => n.type === "trigger" || n.type === "nlu")) {
        push({ id:makeId(), role:"bot", content:"⚠️ Add a Trigger node to start the workflow.", timestamp:new Date() });
        setStatus("error"); return;
      }
      engineRef.current = new WorkflowEngine(engineWf, nluConfig);
      const result = await engineRef.current.start();
      processResult(result);
    } catch(err:any) {
      push({ id:makeId(), role:"bot", content:`❌ ${err?.message ?? "Error starting workflow"}`, timestamp:new Date() });
      setStatus("error");
    }
  },[workflow, processResult, push]);

  const sendMessage = useCallback(async (text: string) => {
    if (!engineRef.current) return;
    push({ id:makeId(), role:"user", content:text, timestamp:new Date() });
    setStatus("running");
    try {
      const result = await engineRef.current.handleUserResponse(text);
      processResult(result);
    } catch(err:any) {
      push({ id:makeId(), role:"bot", content:`❌ ${err?.message}`, timestamp:new Date() });
      setStatus("error");
    }
  },[processResult,push]);

  const handleButton = useCallback(async (action:string, label:string) => {
    await sendMessage(label);
  },[sendMessage]);

  const reset = useCallback(() => {
    engineRef.current = null; setMessages([]); setStatus("idle"); setHighlightNodeId(null);
  },[]);

  return { messages, status, highlightNodeId, startSimulation, sendMessage, handleButton, reset };
}
