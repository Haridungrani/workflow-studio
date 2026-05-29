"use client";
import React, { useState, useCallback } from "react";
import "./studio.css";
import { useWorkflowStudio } from "./hooks/useWorkflowStudio";
import { StudioNodeType, RightPanel, StudioVariable } from "./types";
import NodePalette         from "./components/NodePalette";
import WorkflowCanvas      from "./components/WorkflowCanvas";
import NodeProperties      from "./components/NodeProperties";
import NLUPanel            from "./components/NLUPanel";
import WorkflowSimulator   from "./components/WorkflowSimulator";

function makeId(){ return `var_${Date.now()}`; }

export default function WorkflowStudioPage() {
  const studio = useWorkflowStudio();
  const [highlight, setHighlight]     = useState<string|null>(null);
  const [execPath,  setExecPath]      = useState<string[]>([]);
  const [nameEdit,  setNameEdit]      = useState(false);
  const [nameVal,   setNameVal]       = useState(studio.workflow.name);
  const [newVar,    setNewVar]        = useState("");

  // When switching to Test mode, open simulator panel
  const switchMode = (m:"design"|"test") => {
    studio.setMode(m);
    if (m==="test") studio.setRightPanel("simulator");
  };

  const commitName = () => {
    if (nameVal.trim()) studio.setWorkflowName(nameVal.trim());
    setNameEdit(false);
  };

  const handleHighlight = useCallback((id:string|null) => {
    setHighlight(id);
    if (id) setExecPath(p=>[...p, id]);
  },[]);

  // Variables helpers
  const addVar = () => {
    if (!newVar.trim()) return;
    const v: StudioVariable = { id:makeId(), name:newVar.trim(), type:"string" };
    studio.loadWorkflow({ ...studio.workflow, variables:[...studio.workflow.variables, v] });
    setNewVar("");
  };
  const delVar = (id:string) => {
    studio.loadWorkflow({ ...studio.workflow, variables:studio.workflow.variables.filter(v=>v.id!==id) });
  };

  const PANEL_TABS: {key:RightPanel;icon:string;label:string}[] = [
    {key:"properties",icon:"⚙️",label:"Props"},
    {key:"nlu",       icon:"🧠",label:"NLU"},
    {key:"simulator", icon:"▶", label:"Test"},
    {key:"variables", icon:"📦",label:"Vars"},
  ];

  return (
    <div className="ws">
      {/* ═══ TOOLBAR ═══════════════════════════════════════════ */}
      <div className="ws-toolbar">
        {/* Left */}
        <div className="ws-toolbar__l">
          <div className="ws-logo">
            <span className="ws-logo__icon">⚡</span>
            <span className="ws-logo__text">Workflow Studio</span>
          </div>
          <div className="ws-divider"/>
          {nameEdit ? (
            <input className="ws-name-input" autoFocus value={nameVal} onChange={e=>setNameVal(e.target.value)}
              onBlur={commitName} onKeyDown={e=>{if(e.key==="Enter")commitName();if(e.key==="Escape"){setNameEdit(false);setNameVal(studio.workflow.name);}}} />
          ) : (
            <button className="ws-name-btn" onClick={()=>{setNameVal(studio.workflow.name);setNameEdit(true);}}>
              <span>{studio.workflow.name}</span>
              {studio.isDirty && <span className="ws-dirty"/>}
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
          )}
          <div className="ws-divider"/>
          <div className="ws-btn-grp">
            <button className="ws-icon-btn" title="Undo" disabled={!studio.canUndo} onClick={studio.undo}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>
            </button>
            <button className="ws-icon-btn" title="Redo" disabled={!studio.canRedo} onClick={studio.redo}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg>
            </button>
          </div>
        </div>

        {/* Center — Mode */}
        <div className="ws-toolbar__c">
          <div className="ws-modes">
            <button className={`ws-mode ${studio.mode==="design"?"ws-mode--on":""}`} onClick={()=>switchMode("design")}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              Design
            </button>
            <button className={`ws-mode ${studio.mode==="test"?"ws-mode--on":""}`} onClick={()=>switchMode("test")}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="5,3 19,12 5,21"/></svg>
              Test
            </button>
          </div>
        </div>

        {/* Right */}
        <div className="ws-toolbar__r">
          <div className="ws-btn-grp">
            {PANEL_TABS.map(t=>(
              <button key={t.key} className={`ws-ptoggle ${studio.rightPanel===t.key?"ws-ptoggle--on":""}`} onClick={()=>studio.setRightPanel(t.key)}>
                <span>{t.icon}</span><span>{t.label}</span>
              </button>
            ))}
          </div>
          <div className="ws-divider"/>
          <button className="ws-btn ws-btn--ghost" onClick={studio.newWorkflow}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
            New
          </button>
          <button className="ws-btn ws-btn--ghost" onClick={studio.exportWorkflow}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7,10 12,15 17,10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            Export
          </button>
          <button className="ws-btn ws-btn--primary" onClick={studio.saveWorkflow} disabled={studio.isSaving}>
            {studio.isSaving ? <span className="ws-spinner"/> : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17,21 17,13 7,13 7,21"/><polyline points="7,3 7,8 15,8"/></svg>}
            {studio.isSaving?"Saving…":"Save"}
          </button>
        </div>
      </div>

      {/* ═══ BODY ══════════════════════════════════════════════ */}
      <div className="ws-body">
        {/* Left – Palette */}
        <NodePalette
          onDragStart={()=>{}}
          onAdd={type=>{
            const cx = studio.workflow.nodes.length ? Math.max(...studio.workflow.nodes.map(n=>n.position.x))+220 : 200;
            const cy = 200;
            studio.addNode(type,{x:cx,y:cy});
          }}
        />

        {/* Center – Canvas */}
        <WorkflowCanvas
          nodes={studio.workflow.nodes}
          edges={studio.workflow.edges}
          selectedNodeId={studio.selectedNodeId}
          highlightNodeId={highlight}
          executionPath={execPath}
          onNodeSelect={studio.setSelectedNodeId}
          onAddNode={studio.addNode}
          onAddEdge={studio.addEdge}
          onDeleteNode={studio.deleteNode}
          onNodesChange={studio.onNodesChange}
          onEdgesChange={studio.onEdgesChange}
          onNodeDragStop={studio.onNodeDragStop}
        />

        {/* Right – Panel */}
        <div className="ws-panel">
          <div className="ws-panel-tabs">
            {PANEL_TABS.map(t=>(
              <button key={t.key} className={`ws-panel-tab ${studio.rightPanel===t.key?"ws-panel-tab--on":""}`} onClick={()=>studio.setRightPanel(t.key)}>
                <span className="ws-panel-tab__ic">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="ws-panel-body">
            {studio.rightPanel==="properties" && (
              <NodeProperties
                node={studio.selectedNode}
                onUpdateLabel={label=>studio.updateNodeData(studio.selectedNodeId!,{label})}
                onUpdateConfig={cfg=>studio.updateNodeConfig(studio.selectedNodeId!,cfg)}
                onDelete={()=>studio.deleteNode(studio.selectedNodeId!)}
              />
            )}

            {studio.rightPanel==="nlu" && (
              <NLUPanel nlu={studio.workflow.nlu} onChange={studio.updateNLU} />
            )}

            {studio.rightPanel==="simulator" && (
              <WorkflowSimulator workflow={studio.workflow} onHighlightNode={id=>{handleHighlight(id);if(!id)setExecPath([]);}} />
            )}

            {studio.rightPanel==="variables" && (
              <div className="ws-prop-pad">
                <div style={{fontSize:11,fontWeight:700,color:"var(--text)",marginBottom:11}}>📦 Variables</div>
                <div style={{fontSize:10,color:"var(--text3)",marginBottom:12}}>
                  Use <span className="ws-code">{"{{"+"variableName"+"}}"}</span> in any node to reference these.
                </div>

                {studio.workflow.variables.length===0 && (
                  <div style={{textAlign:"center",padding:"18px 0",color:"var(--text3)",fontSize:11}}>No variables yet</div>
                )}
                {studio.workflow.variables.map(v=>(
                  <div key={v.id} className="ws-var-item">
                    <span className="ws-var-type">{v.type}</span>
                    <span className="ws-var-name">{`{{${v.name}}}`}</span>
                    <button className="ws-var-del" onClick={()=>delVar(v.id)}>×</button>
                  </div>
                ))}

                <div className="ws-nlu-add" style={{marginTop:10}}>
                  <input placeholder="Variable name…" value={newVar} onChange={e=>setNewVar(e.target.value)} style={{fontFamily:"monospace"}}
                    onKeyDown={e=>{if(e.key==="Enter")addVar();}} />
                  <button onClick={addVar}>+ Add</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
