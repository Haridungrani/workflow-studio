"use client";
import React, { useState, useRef } from "react";
import { useNLU } from "../hooks/useNLU";
import { NLUConfig } from "../types";

interface Props { nlu: NLUConfig; onChange: (cfg:NLUConfig)=>void; }

export default function NLUPanel({ nlu, onChange }: Props) {
  const [tab, setTab] = useState<"intents"|"entities"|"test">("intents");
  const [newIntent, setNewIntent] = useState("");
  const [newEntity, setNewEntity] = useState("");
  const [openId, setOpenId] = useState<string|null>(null);
  const [testText, setTestText] = useState("");
  const nluHook = useNLU(nlu, onChange);

  return (
    <div className="ws-prop-pad" style={{paddingBottom:20}}>
      <div style={{fontSize:11,fontWeight:700,color:"var(--text)",marginBottom:11}}>🧠 NLU Configuration</div>
      <div className="ws-nlu-tabs">
        {(["intents","entities","test"] as const).map(t=>(
          <button key={t} className={`ws-nlu-tab ${tab===t?"ws-nlu-tab--on":""}`} onClick={()=>setTab(t)}>
            {t==="intents"?"💡 Intents":t==="entities"?"🏷 Entities":"🧪 Test"}
          </button>
        ))}
      </div>

      {tab==="intents" && (
        <>
          <div style={{fontSize:10,color:"var(--text3)",marginBottom:10}}>
            {nluHook.intents.length} intent{nluHook.intents.length!==1?"s":""} configured
          </div>
          {nluHook.intents.map(intent=>(
            <div key={intent.id} className={`ws-nlu-card ${openId===intent.id?"ws-nlu-card--open":""}`}>
              <div className="ws-nlu-card__hd" onClick={()=>setOpenId(openId===intent.id?null:intent.id)}>
                <div className="ws-nlu-card__dot" style={{background:intent.color}}/>
                <div className="ws-nlu-card__name">{intent.name}</div>
                <div className="ws-nlu-card__cnt">{intent.trainingPhrases.length}</div>
                <button className="ws-nlu-card__del" onClick={e=>{e.stopPropagation();nluHook.deleteIntent(intent.id);}}>×</button>
                <div className="ws-nlu-card__arrow">▼</div>
              </div>
              {openId===intent.id && (
                <div className="ws-nlu-card__body">
                  <div className="ws-field" style={{marginTop:8}}>
                    <label className="ws-label">Trigger Action</label>
                    <input className="ws-input" value={intent.triggerAction??""} onChange={e=>nluHook.updateIntent(intent.id,{triggerAction:e.target.value})} style={{fontFamily:"monospace"}} />
                    <div className="ws-hint">Connect edges from NLU node using this action key</div>
                  </div>
                  <div className="ws-field">
                    <label className="ws-label">Confidence Threshold</label>
                    <input className="ws-input" type="number" min="0" max="1" step="0.05" value={intent.confidenceThreshold??0.6}
                      onChange={e=>nluHook.updateIntent(intent.id,{confidenceThreshold:parseFloat(e.target.value)})} />
                  </div>
                  <div className="ws-label" style={{marginTop:8}}>Training Phrases</div>
                  <div className="ws-phrase-list">
                    {intent.trainingPhrases.map(p=>(
                      <div key={p.id} className="ws-phrase-item">
                        <div className="ws-phrase-item__t">{p.text}</div>
                        <button className="ws-phrase-item__del" onClick={()=>nluHook.removePhrase(intent.id,p.id)}>×</button>
                      </div>
                    ))}
                    {intent.trainingPhrases.length===0&&<div style={{fontSize:10,color:"var(--text3)"}}>No phrases yet. Add some below.</div>}
                  </div>
                  <PhraseInput onAdd={t=>nluHook.addPhrase(intent.id,t)} />
                </div>
              )}
            </div>
          ))}
          <div className="ws-nlu-add">
            <input placeholder="New intent name…" value={newIntent} onChange={e=>setNewIntent(e.target.value)}
              onKeyDown={e=>{if(e.key==="Enter"&&newIntent.trim()){nluHook.addIntent(newIntent.trim());setNewIntent("");}}} />
            <button onClick={()=>{if(newIntent.trim()){nluHook.addIntent(newIntent.trim());setNewIntent("");}}} >+ Add Intent</button>
          </div>
        </>
      )}

      {tab==="entities" && (
        <>
          <div style={{fontSize:10,color:"var(--text3)",marginBottom:10}}>
            {nluHook.entities.length} entit{nluHook.entities.length!==1?"ies":"y"} configured
          </div>
          {nluHook.entities.map(entity=>(
            <div key={entity.id} className={`ws-nlu-card ${openId===entity.id?"ws-nlu-card--open":""}`}>
              <div className="ws-nlu-card__hd" onClick={()=>setOpenId(openId===entity.id?null:entity.id)}>
                <div className="ws-nlu-card__dot" style={{background:entity.color}}/>
                <div className="ws-nlu-card__name">{entity.name}</div>
                <div className="ws-nlu-card__cnt" style={{fontSize:8}}>{entity.type}</div>
                <button className="ws-nlu-card__del" onClick={e=>{e.stopPropagation();nluHook.deleteEntity(entity.id);}}>×</button>
                <div className="ws-nlu-card__arrow">▼</div>
              </div>
              {openId===entity.id && (
                <div className="ws-nlu-card__body">
                  <div className="ws-field" style={{marginTop:8}}>
                    <label className="ws-label">Type</label>
                    <select className="ws-select" value={entity.type} onChange={e=>nluHook.updateEntity(entity.id,{type:e.target.value as any})}>
                      <option value="list">List</option>
                      <option value="regex">Regex</option>
                      <option value="free-form">Free Form</option>
                    </select>
                  </div>
                  {entity.type==="list" && (
                    <>
                      <div className="ws-label">Values</div>
                      {(entity.values??[]).map(v=>(
                        <div key={v.id} className="ws-item-row">
                          <input value={v.value} readOnly style={{flex:1,background:"none",border:"none",outline:"none",color:"var(--text)",fontSize:10}} />
                          <button className="ws-item-del" onClick={()=>nluHook.removeEntityValue(entity.id,v.id)}>×</button>
                        </div>
                      ))}
                      <PhraseInput placeholder="Add value…" onAdd={v=>nluHook.addEntityValue(entity.id,v)} />
                    </>
                  )}
                  {entity.type==="regex" && (
                    <div className="ws-field">
                      <label className="ws-label">Regex Pattern</label>
                      <input className="ws-input" value={entity.pattern??""} onChange={e=>nluHook.updateEntity(entity.id,{pattern:e.target.value})} style={{fontFamily:"monospace"}} placeholder="e.g. \d{4}" />
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          <div className="ws-nlu-add">
            <input placeholder="New entity name…" value={newEntity} onChange={e=>setNewEntity(e.target.value)}
              onKeyDown={e=>{if(e.key==="Enter"&&newEntity.trim()){nluHook.addEntity(newEntity.trim());setNewEntity("");}}} />
            <button onClick={()=>{if(newEntity.trim()){nluHook.addEntity(newEntity.trim());setNewEntity("");}}} >+ Add Entity</button>
          </div>
        </>
      )}

      {tab==="test" && (
        <div className="ws-nlu-tester">
          <div className="ws-label" style={{marginBottom:5}}>Test your NLU</div>
          <textarea placeholder="Type a sentence to test intent/entity detection…" value={testText} rows={3} onChange={e=>setTestText(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();nluHook.testNLU(testText);}}} />
          <button className="ws-nlu-tester-btn" disabled={!testText.trim()||nluHook.isTesting} onClick={()=>nluHook.testNLU(testText)}>
            {nluHook.isTesting?"⏳ Analyzing…":"🔍 Run NLU Test"}
          </button>
          {nluHook.testResult && (
            <div className="ws-nlu-result">
              {/* Intents */}
              <div className="ws-nlu-result__lbl">Intents Detected</div>
              {nluHook.testResult.intents.length===0 && <div className="ws-nlu-empty">No intents matched</div>}
              {nluHook.testResult.intents.slice(0,4).map(s=>(
                <div key={s.intent.id} className="ws-intent-row" style={{borderColor:s.intent.id===nluHook.testResult?.topIntent?.id?"var(--accent)":"transparent"}}>
                  <span className="ws-intent-name">{s.intent.name}</span>
                  <div className="ws-conf">
                    <div className="ws-conf-bar"><div className="ws-conf-fill" style={{width:`${Math.round(s.confidence*100)}%`}}/></div>
                    <span className="ws-conf-pct">{Math.round(s.confidence*100)}%</span>
                  </div>
                </div>
              ))}
              {/* Entities */}
              <div className="ws-nlu-result__lbl" style={{marginTop:10}}>Entities Extracted</div>
              {nluHook.testResult.entities.length===0 && <div className="ws-nlu-empty">No entities found</div>}
              {nluHook.testResult.entities.map((e,i)=>(
                <div key={i} className="ws-entity-row" style={{background:`${e.entity.color??'#6366f1'}18`}}>
                  <span className="ws-entity-name" style={{color:e.entity.color}}>{e.entity.name}</span>
                  <span style={{color:"var(--text3)"}}>→</span>
                  <span className="ws-entity-val">"{e.value}"</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PhraseInput({ onAdd, placeholder="Add phrase…" }: {onAdd:(t:string)=>void;placeholder?:string}) {
  const [v, setV] = useState("");
  const add = ()=>{ if(v.trim()){onAdd(v.trim());setV("");} };
  return (
    <div className="ws-phrase-add">
      <input value={v} onChange={e=>setV(e.target.value)} placeholder={placeholder} onKeyDown={e=>{if(e.key==="Enter")add();}} />
      <button onClick={add}>+</button>
    </div>
  );
}
