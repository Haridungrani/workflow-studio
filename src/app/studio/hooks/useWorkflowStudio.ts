"use client";
import { useState, useCallback, useRef } from "react";
import { applyNodeChanges, applyEdgeChanges, NodeChange, EdgeChange } from "@xyflow/react";
import { StudioWorkflow, StudioNode, StudioEdge, StudioNodeType, StudioNodeData, RightPanel, StudioMode } from "../types";

function makeId(p = "n") { return `${p}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`; }

function defaultLabel(t: StudioNodeType) {
  return ({trigger:"Trigger",message:"Message",button_list:"Buttons",question:"Question",condition:"Condition",apiCall:"API Call",end:"End",nlu:"NLU Router",variable_transfer:"Set Variable"} as any)[t] ?? t;
}
function defaultConfig(t: StudioNodeType): Record<string,any> {
  switch(t) {
    case "trigger":   return { triggers:[], description:"" };
    case "message":   return { content:"Hello! How can I help?", contentType:"text" };
    case "button_list": return { message:"Please choose:", buttons:[{label:"Option 1",action:"option_1"},{label:"Option 2",action:"option_2"}] };
    case "question":  return { questionText:"What is your answer?", inputType:"text", saveAs:"userAnswer" };
    case "condition": return { expression:"{{variable}} === 'value'" };
    case "apiCall":   return { url:"", method:"GET", responseMapping:{saveAs:"apiResponse"} };
    case "end":       return {};
    case "nlu":       return { saveIntentAs:"detectedIntent", saveEntitiesAs:"detectedEntities" };
    case "variable_transfer": return { targetVariable:"", sourceTemplate:"" };
    default:          return {};
  }
}

function emptyWorkflow(): StudioWorkflow {
  return { id:makeId("wf"), name:"Untitled Workflow", description:"", nodes:[], edges:[], nlu:{intents:[],entities:[]}, variables:[], createdAt:new Date().toISOString(), updatedAt:new Date().toISOString() };
}

export { defaultLabel, defaultConfig };

export function useWorkflowStudio() {
  const [workflow, setWorkflow] = useState<StudioWorkflow>(emptyWorkflow);
  const [selectedNodeId, setSelectedNodeId] = useState<string|null>(null);
  const [rightPanel, setRightPanel] = useState<RightPanel>("properties");
  const [mode, setMode] = useState<StudioMode>("design");
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const historyRef = useRef<StudioWorkflow[]>([]);
  const redoRef    = useRef<StudioWorkflow[]>([]);

  const mutate = useCallback((fn: (w:StudioWorkflow)=>StudioWorkflow) => {
    setWorkflow(prev => {
      historyRef.current = [...historyRef.current.slice(-29), prev];
      redoRef.current = [];
      const next = fn(prev);
      setIsDirty(true);
      return { ...next, updatedAt: new Date().toISOString() };
    });
  }, []);

  const undo = useCallback(() => {
    if (!historyRef.current.length) return;
    const prev = historyRef.current[historyRef.current.length-1];
    historyRef.current = historyRef.current.slice(0,-1);
    setWorkflow(cur => { redoRef.current=[...redoRef.current,cur]; return prev; });
  },[]);
  const redo = useCallback(() => {
    if (!redoRef.current.length) return;
    const next = redoRef.current[redoRef.current.length-1];
    redoRef.current = redoRef.current.slice(0,-1);
    setWorkflow(cur => { historyRef.current=[...historyRef.current,cur]; return next; });
  },[]);

  const addNode = useCallback((type:StudioNodeType, position:{x:number;y:number}) => {
    const id = makeId("node");
    const node:StudioNode = { id, type, position, data:{ label:defaultLabel(type), nodeType:type, config:defaultConfig(type), isActive:true } };
    mutate(w => ({ ...w, nodes:[...w.nodes, node] }));
    setSelectedNodeId(id);
    return id;
  },[mutate]);

  const updateNodeData = useCallback((id:string, upd:Partial<StudioNodeData>) => {
    mutate(w => ({ ...w, nodes:w.nodes.map(n => n.id===id ? {...n,data:{...n.data,...upd}} : n) }));
  },[mutate]);

  const updateNodeConfig = useCallback((id:string, cfg:Record<string,any>) => {
    mutate(w => ({ ...w, nodes:w.nodes.map(n => n.id===id ? {...n,data:{...n.data,config:{...n.data.config,...cfg}}} : n) }));
  },[mutate]);

  const deleteNode = useCallback((id:string) => {
    mutate(w => ({ ...w, nodes:w.nodes.filter(n=>n.id!==id), edges:w.edges.filter(e=>e.source!==id&&e.target!==id) }));
    setSelectedNodeId(cur => cur===id?null:cur);
  },[mutate]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    const removes = changes.filter(c => c.type === "remove");
    if (removes.length > 0) {
      removes.forEach(c => deleteNode(c.id));
    } else {
      setWorkflow(w => {
        const nextNodes = applyNodeChanges(changes, w.nodes as any) as any;
        return { ...w, nodes: nextNodes };
      });
    }
  }, [deleteNode]);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    const removes = changes.filter(c => c.type === "remove");
    if (removes.length > 0) {
      mutate(w => {
        const removedIds = new Set(removes.map(c => c.id));
        return { ...w, edges: w.edges.filter(e => !removedIds.has(e.id)) };
      });
    } else {
      setWorkflow(w => {
        const nextEdges = applyEdgeChanges(changes, w.edges as any) as any;
        return { ...w, edges: nextEdges };
      });
    }
  }, [mutate]);

  const onNodeDragStop = useCallback(() => {
    mutate(w => ({ ...w }));
  }, [mutate]);



  const addEdge = useCallback((edge:Omit<StudioEdge,"id">) => {
    const id = makeId("edge");
    mutate(w => ({ ...w, edges:[...w.edges.filter(e=>!(e.source===edge.source&&e.sourceHandle===(edge.sourceHandle??null))), {...edge,id}] }));
  },[mutate]);

  const deleteEdge = useCallback((id:string) => { mutate(w => ({...w, edges:w.edges.filter(e=>e.id!==id)})); },[mutate]);

  const updateNLU = useCallback((nlu:StudioWorkflow["nlu"]) => { mutate(w => ({...w, nlu})); },[mutate]);
  const setWorkflowName = useCallback((name:string) => { mutate(w=>({...w,name})); },[mutate]);

  const newWorkflow = useCallback(() => {
    setWorkflow(emptyWorkflow()); setSelectedNodeId(null); setIsDirty(false);
    historyRef.current=[]; redoRef.current=[];
  },[]);

  const loadWorkflow = useCallback((w:StudioWorkflow) => {
    setWorkflow(w); setSelectedNodeId(null); setIsDirty(false);
    historyRef.current=[]; redoRef.current=[];
  },[]);

  const saveWorkflow = useCallback(async () => {
    setIsSaving(true);
    try { localStorage.setItem(`ws_${workflow.id}`, JSON.stringify(workflow)); setIsDirty(false); }
    finally { setIsSaving(false); }
  },[workflow]);

  const exportWorkflow = useCallback(() => {
    const blob = new Blob([JSON.stringify(workflow, null, 2)], { type:"application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href=url; a.download=`${workflow.name.replace(/\s+/g,"_")}.json`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  },[workflow]);

  return {
    workflow, selectedNode: workflow.nodes.find(n=>n.id===selectedNodeId)??null,
    selectedNodeId, setSelectedNodeId, rightPanel, setRightPanel, mode, setMode,
    isSaving, isDirty,
    addNode, updateNodeData, updateNodeConfig, deleteNode,
    addEdge, deleteEdge, updateNLU, setWorkflowName, newWorkflow, loadWorkflow,
    saveWorkflow, exportWorkflow,
    onNodesChange, onEdgesChange, onNodeDragStop,
    undo, redo, canUndo:historyRef.current.length>0, canRedo:redoRef.current.length>0,
  };
}
