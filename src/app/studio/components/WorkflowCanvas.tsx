"use client";
import React, { useCallback, useRef } from "react";
import { ReactFlow, Background, Controls, MiniMap, addEdge, useNodesState, useEdgesState, BackgroundVariant, Connection, NodePositionChange } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { NODE_TYPES } from "./Nodes";
import { StudioNode, StudioEdge, StudioNodeType } from "../types";
import { defaultLabel, defaultConfig } from "../hooks/useWorkflowStudio";

function makeId(p="n"){return`${p}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`;}

interface Props {
  nodes: StudioNode[]; edges: StudioEdge[];
  selectedNodeId: string|null; highlightNodeId: string|null; executionPath: string[];
  onNodeSelect: (id:string|null)=>void;
  onAddNode: (type:StudioNodeType, pos:{x:number;y:number})=>void;
  onAddEdge: (e:Omit<StudioEdge,"id">)=>void;
  onDeleteNode: (id:string)=>void;
  onNodesChange: (changes: any[]) => void;
  onEdgesChange: (changes: any[]) => void;
  onNodeDragStop?: () => void;
}

export default function WorkflowCanvas({
  nodes, edges, selectedNodeId, highlightNodeId, executionPath,
  onNodeSelect, onAddNode, onAddEdge, onDeleteNode,
  onNodesChange, onEdgesChange, onNodeDragStop
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);

  // Enrich nodes with execution highlight
  const rfNodes = nodes.map(n => ({
    ...n,
    selected: n.id===selectedNodeId,
    style: highlightNodeId===n.id ? {filter:"drop-shadow(0 0 8px #6366f1) drop-shadow(0 0 16px rgba(99,102,241,0.5))"} : executionPath.includes(n.id) ? {filter:"drop-shadow(0 0 4px #22c55e)"} : undefined,
  }));

  const rfEdges = edges.map(e => ({
    ...e,
    type:"smoothstep",
    animated: executionPath.includes(e.source) && executionPath.includes(e.target),
    style:{ stroke: executionPath.includes(e.source)&&executionPath.includes(e.target)?"#22c55e":"rgba(99,102,241,0.45)", strokeWidth:2 },
    markerEnd:{ type:"arrowclosed" as any, color:"rgba(99,102,241,0.6)", width:16, height:16 },
    labelStyle:{fontSize:9,fill:"var(--text2)",fontFamily:"Inter"},
    labelBgStyle:{fill:"var(--surface)",fillOpacity:0.85},
    labelBgPadding:[4,3] as [number,number],
  }));

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const type = e.dataTransfer.getData("application/ws-node-type") as StudioNodeType;
    if (!type || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const pos = { x: e.clientX - rect.left - 100, y: e.clientY - rect.top - 40 };
    onAddNode(type, pos);
  },[onAddNode]);

  const handleConnect = useCallback((conn: Connection) => {
    if (!conn.source || !conn.target) return;
    onAddEdge({ source:conn.source, target:conn.target, sourceHandle:conn.sourceHandle, targetHandle:conn.targetHandle });
  },[onAddEdge]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if ((e.key==="Delete"||e.key==="Backspace") && selectedNodeId) {
      if ((e.target as HTMLElement).tagName !== "INPUT" && (e.target as HTMLElement).tagName !== "TEXTAREA") {
        onDeleteNode(selectedNodeId);
      }
    }
  },[selectedNodeId,onDeleteNode]);

  return (
    <div
      className="ws-canvas" ref={wrapRef} tabIndex={0} onKeyDown={handleKeyDown}
      onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect="copy";}}
      onDrop={handleDrop}
    >
      <ReactFlow
        nodes={rfNodes as any} edges={rfEdges as any}
        nodeTypes={NODE_TYPES as any}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={handleConnect}
        onNodeClick={(_,n)=>onNodeSelect(n.id)}
        onPaneClick={()=>onNodeSelect(null)}
        deleteKeyCode={null}
        fitView fitViewOptions={{padding:0.25}}
        minZoom={0.25} maxZoom={2}
        proOptions={{hideAttribution:true}}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="rgba(255,255,255,0.04)" />
        <Controls showInteractive={false} style={{background:"var(--surface)"}} />
        <MiniMap nodeColor="#21253a" maskColor="rgba(10,11,16,0.85)" style={{background:"var(--surface)"}} />
      </ReactFlow>

      {nodes.length===0 && (
        <div className="ws-empty" style={{pointerEvents:"none"}}>
          <div className="ws-empty__icon">🎨</div>
          <div className="ws-empty__title">Start Building</div>
          <div className="ws-empty__sub">Drag nodes from the left panel, or double-click a node to add it</div>
        </div>
      )}

      {nodes.length>0 && (
        <div className="ws-node-count">{nodes.length} node{nodes.length!==1?"s":""} · {edges.length} edge{edges.length!==1?"s":""}</div>
      )}
    </div>
  );
}
