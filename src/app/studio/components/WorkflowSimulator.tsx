"use client";
import React, { useRef, useEffect, useState } from "react";
import { useSimulator } from "../hooks/useSimulator";
import { StudioWorkflow } from "../types";

interface Props { workflow:StudioWorkflow; onHighlightNode:(id:string|null)=>void; }

export default function WorkflowSimulator({ workflow, onHighlightNode }: Props) {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const { messages, status, highlightNodeId, startSimulation, sendMessage, handleButton, reset } = useSimulator(workflow);

  useEffect(()=>{ endRef.current?.scrollIntoView({behavior:"smooth"}); },[messages]);
  useEffect(()=>{ onHighlightNode(highlightNodeId); },[highlightNodeId,onHighlightNode]);

  const send = ()=>{ if(!input.trim()||status!=="awaiting") return; sendMessage(input.trim()); setInput(""); };

  return (
    <div className="ws-sim">
      {/* Header */}
      <div className="ws-sim__hd">
        <div className="ws-sim__title">🤖 Workflow Simulator</div>
        <div className={`ws-sim-status ws-sim--${status}`}>
          <div className="ws-sim-dot"/>
          <span style={{fontSize:10,color:"var(--text3)"}}>
            {status==="idle"?"Ready":status==="running"?"Running…":status==="awaiting"?"Awaiting input":status==="completed"?"Completed":"Error"}
          </span>
        </div>
      </div>

      {/* Messages / Empty */}
      {status==="idle" ? (
        <div className="ws-sim-empty">
          <div className="ws-sim-empty__ic">▶️</div>
          <div className="ws-sim-empty__t">Click Start to test your workflow live</div>
          <button className="ws-sim-start" onClick={startSimulation}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="5,3 19,12 5,21"/></svg>
            Start Simulation
          </button>
        </div>
      ) : (
        <div className="ws-sim__msgs">
          {messages.map(msg=>(
            <div key={msg.id} className={`ws-sim-msg ws-sim-msg--${msg.role}`}>
              <div className="ws-sim-av">{msg.role==="bot"?"🤖":"👤"}</div>
              <div>
                <div className="ws-sim-bubble">
                  {msg.content && <div style={{whiteSpace:"pre-wrap"}}>{msg.content}</div>}
                </div>
                {msg.buttons && msg.buttons.length>0 && (
                  <div className="ws-sim-btns">
                    {msg.buttons.map(b=>(
                      <button key={b.action} className="ws-sim-btn-opt" disabled={status!=="awaiting"} onClick={()=>handleButton(b.action,b.label)}>{b.label}</button>
                    ))}
                  </div>
                )}
                {msg.nodeId && <div style={{fontSize:8,color:"var(--text3)",marginTop:2,marginLeft:3}}>node: {msg.nodeId.slice(-8)}</div>}
              </div>
            </div>
          ))}
          {status==="running" && (
            <div className="ws-sim-msg ws-sim-msg--bot">
              <div className="ws-sim-av">🤖</div>
              <div className="ws-sim-bubble">
                <div className="ws-sim-typing"><span/><span/><span/></div>
              </div>
            </div>
          )}
          <div ref={endRef}/>
        </div>
      )}

      {/* Input */}
      {status!=="idle" && (
        <div className="ws-sim__inp">
          <input
            placeholder={status==="awaiting"?"Type your message…":status==="completed"?"Workflow ended":"Waiting…"}
            value={input} disabled={status!=="awaiting"}
            onChange={e=>setInput(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter")send();}}
          />
          <button className="ws-sim-send" disabled={status!=="awaiting"||!input.trim()} onClick={send}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22,2 15,22 11,13 2,9"/></svg>
          </button>
        </div>
      )}

      {/* Actions */}
      {status!=="idle" && (
        <div className="ws-sim__acts">
          <button className="ws-btn ws-btn--ghost" style={{flex:1,justifyContent:"center"}} onClick={reset}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
            Reset
          </button>
          <button className="ws-btn ws-btn--primary" style={{flex:1,justifyContent:"center"}} onClick={startSimulation}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="5,3 19,12 5,21"/></svg>
            Restart
          </button>
        </div>
      )}
    </div>
  );
}
