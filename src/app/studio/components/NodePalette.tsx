"use client";
import React, { useState } from "react";
import { StudioNodeType } from "../types";

const CATEGORIES = ["flow","message","logic","data","nlu"] as const;
const PALETTE: {type:StudioNodeType;label:string;desc:string;icon:string;cat:string}[] = [
  {type:"trigger",       label:"Trigger",       desc:"Start the workflow",         icon:"⚡", cat:"flow"},
  {type:"end",           label:"End",           desc:"Finish the workflow",        icon:"🏁", cat:"flow"},
  {type:"nlu",           label:"NLU Router",    desc:"Detect intent & entities",   icon:"🧠", cat:"nlu"},
  {type:"message",       label:"Message",       desc:"Send text/media to user",    icon:"💬", cat:"message"},
  {type:"button_list",   label:"Button List",   desc:"Show choice buttons",        icon:"🔘", cat:"message"},
  {type:"question",      label:"Question",      desc:"Collect user input",         icon:"❓", cat:"message"},
  {type:"condition",     label:"Condition",     desc:"Branch on true/false",       icon:"🔀", cat:"logic"},
  {type:"apiCall",       label:"API Call",      desc:"Call an external API",       icon:"🌐", cat:"data"},
  {type:"variable_transfer",label:"Set Variable",desc:"Assign/transform variables",icon:"📦", cat:"data"},
];

interface Props { onDragStart:(t:StudioNodeType)=>void; onAdd?:(t:StudioNodeType)=>void; }

export default function NodePalette({ onDragStart, onAdd }: Props) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");

  const filtered = PALETTE.filter(item => {
    const qm = !q || item.label.toLowerCase().includes(q.toLowerCase()) || item.desc.toLowerCase().includes(q.toLowerCase());
    const cm = cat === "all" || item.cat === cat;
    return qm && cm;
  });

  const groups: Record<string,typeof PALETTE> = {};
  for (const item of filtered) { (groups[item.cat]??=[]).push(item); }

  return (
    <div className="ws-palette">
      <div className="ws-palette__head">
        <div className="ws-palette__title">Node Library</div>
        <div className="ws-palette__search">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input placeholder="Search nodes…" value={q} onChange={e=>setQ(e.target.value)} />
          {q && <button style={{background:"none",border:"none",color:"var(--text3)",fontSize:12}} onClick={()=>setQ("")}>×</button>}
        </div>
        <div style={{display:"flex",gap:3,marginTop:8,flexWrap:"wrap"}}>
          {["all",...CATEGORIES].map(c=>(
            <button key={c} onClick={()=>setCat(c)} style={{background:cat===c?"var(--accent)":"var(--surface2)",border:"1px solid var(--border)",borderRadius:5,padding:"2px 7px",color:cat===c?"#fff":"var(--text3)",fontSize:9,fontWeight:600,textTransform:"capitalize",transition:"var(--t)"}}>
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="ws-palette__body">
        {Object.entries(groups).map(([cat, items])=>(
          <div key={cat}>
            <div className="ws-cat-label">{cat}</div>
            {items.map(item=>(
              <div
                key={item.type}
                className="ws-pitem"
                draggable
                onDragStart={e=>{ e.dataTransfer.setData("application/ws-node-type", item.type); onDragStart(item.type); }}
                onDoubleClick={()=>onAdd?.(item.type)}
                title={`Drag to canvas or double-click to add: ${item.desc}`}
              >
                <div className="ws-pitem__icon" style={{background:`rgba(255,255,255,0.05)`}}>{item.icon}</div>
                <div>
                  <div className="ws-pitem__label">{item.label}</div>
                  <div className="ws-pitem__desc">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        ))}
        {filtered.length===0 && (
          <div style={{textAlign:"center",padding:"24px 0",color:"var(--text3)",fontSize:11}}>No nodes found</div>
        )}
      </div>

      <div style={{padding:"9px 12px",borderTop:"1px solid var(--border)",fontSize:9,color:"var(--text3)",textAlign:"center"}}>
        Drag to canvas · Double-click to add at center
      </div>
    </div>
  );
}
