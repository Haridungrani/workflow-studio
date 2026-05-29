"use client";
import React, { useState } from "react";
import { StudioNode } from "../types";

interface Props {
  node: StudioNode|null;
  onUpdateLabel: (label:string)=>void;
  onUpdateConfig: (cfg:Record<string,any>)=>void;
  onDelete: ()=>void;
}

export default function NodeProperties({ node, onUpdateLabel, onUpdateConfig, onDelete }: Props) {
  if (!node) return (
    <div className="ws-prop-empty">
      <div className="ws-prop-empty__ic">🖱️</div>
      <div className="ws-prop-empty__t">Click a node on the canvas to edit its properties</div>
    </div>
  );

  return (
    <div className="ws-prop-pad">
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:14}}>
        <div style={{fontSize:11,fontWeight:700,color:"var(--text)"}}>Node Properties</div>
        <button className="ws-btn ws-btn--danger" style={{padding:"3px 8px",fontSize:10}} onClick={onDelete}>🗑 Delete</button>
      </div>

      <div className="ws-field">
        <label className="ws-label">Label</label>
        <input className="ws-input" value={node.data.label} onChange={e=>onUpdateLabel(e.target.value)} />
      </div>

      <div className="ws-toggle-row" style={{marginBottom:12}}>
        <label>Active</label>
        <label className="ws-toggle">
          <input type="checkbox" checked={node.data.isActive!==false} onChange={e=>onUpdateConfig({isActive:e.target.checked} as any)} />
          <div className="ws-toggle__s" />
        </label>
      </div>

      <ConfigEditor type={node.type} config={node.data.config} onChange={onUpdateConfig} />
    </div>
  );
}

function ConfigEditor({ type, config, onChange }: { type:string; config:Record<string,any>; onChange:(c:any)=>void }) {
  const upd = (key:string, val:any) => onChange({ [key]:val });

  switch(type) {
    case "trigger":   return <TriggerCfg config={config} upd={upd} />;
    case "message":   return <MessageCfg config={config} upd={upd} />;
    case "button_list": return <ButtonsCfg config={config} upd={upd} />;
    case "question":  return <QuestionCfg config={config} upd={upd} />;
    case "condition": return <ConditionCfg config={config} upd={upd} />;
    case "apiCall":   return <APICfg config={config} upd={upd} />;
    case "nlu":       return <NLUCfg config={config} upd={upd} />;
    case "variable_transfer": return <VarCfg config={config} upd={upd} />;
    default:          return null;
  }
}

function TriggerCfg({ config, upd }: any) {
  const [txt, setTxt] = useState("");
  const triggers: string[] = config.triggers ?? [];
  return (
    <div className="ws-section">
      <div className="ws-sec-title">Triggers</div>
      {triggers.map((t,i)=>(
        <div key={i} className="ws-item-row">
          <input value={t} onChange={e=>{const n=[...triggers];n[i]=e.target.value;upd("triggers",n);}} />
          <button className="ws-item-del" onClick={()=>upd("triggers",triggers.filter((_:any,j:any)=>j!==i))}>×</button>
        </div>
      ))}
      <div style={{display:"flex",gap:5,marginTop:5}}>
        <input className="ws-input" placeholder="Add trigger keyword…" value={txt} onChange={e=>setTxt(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"&&txt.trim()){upd("triggers",[...triggers,txt.trim()]);setTxt("");}}} style={{flex:1}} />
        <button className="ws-add-btn" style={{width:"auto",padding:"5px 10px",border:"1px solid var(--accent)",borderRadius:"var(--r-sm)",background:"rgba(99,102,241,.12)",color:"var(--accent2)"}}
          onClick={()=>{if(txt.trim()){upd("triggers",[...triggers,txt.trim()]);setTxt("");}}}>+</button>
      </div>
      <div className="ws-field" style={{marginTop:10}}>
        <label className="ws-label">Description</label>
        <input className="ws-input" value={config.description??""} onChange={e=>upd("description",e.target.value)} placeholder="What starts this workflow?" />
      </div>
    </div>
  );
}

function MessageCfg({ config, upd }: any) {
  return (
    <div className="ws-section">
      <div className="ws-sec-title">Message</div>
      <div className="ws-field">
        <label className="ws-label">Content Type</label>
        <select className="ws-select" value={config.contentType??"text"} onChange={e=>upd("contentType",e.target.value)}>
          <option value="text">Text</option>
          <option value="image">Image</option>
          <option value="video">Video</option>
          <option value="card">Card</option>
        </select>
      </div>
      <div className="ws-field">
        <label className="ws-label">Content</label>
        <textarea className="ws-textarea" rows={4} value={config.content??""} onChange={e=>upd("content",e.target.value)}
          placeholder="Enter message... Use {{variable}} for dynamic values" />
        <div className="ws-hint">Use {"{{"} {"}}"}variableName{"{{"} {"}}"} to insert variables</div>
      </div>
    </div>
  );
}

function ButtonsCfg({ config, upd }: any) {
  const btns: any[] = config.buttons ?? [];
  const addBtn = ()=>upd("buttons",[...btns,{label:`Option ${btns.length+1}`,action:`option_${btns.length+1}`}]);
  return (
    <div className="ws-section">
      <div className="ws-sec-title">Button List</div>
      <div className="ws-field">
        <label className="ws-label">Message Prompt</label>
        <textarea className="ws-textarea" rows={2} value={config.message??""} onChange={e=>upd("message",e.target.value)} />
      </div>
      <div className="ws-sec-title" style={{marginTop:8}}>Buttons</div>
      {btns.map((b,i)=>(
        <div key={i} style={{background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:"var(--r-sm)",padding:"8px",marginBottom:5}}>
          <div style={{display:"flex",gap:5,marginBottom:4}}>
            <div style={{flex:1}}>
              <label className="ws-label">Label</label>
              <input className="ws-input" value={b.label} onChange={e=>{const n=[...btns];n[i]={...b,label:e.target.value};upd("buttons",n);}} />
            </div>
            <button className="ws-item-del" style={{alignSelf:"flex-end",height:30,width:30,display:"flex",alignItems:"center",justifyContent:"center"}} onClick={()=>upd("buttons",btns.filter((_:any,j:number)=>j!==i))}>×</button>
          </div>
          <div>
            <label className="ws-label">Action (edge key)</label>
            <input className="ws-input" value={b.action} onChange={e=>{const n=[...btns];n[i]={...b,action:e.target.value};upd("buttons",n);}} style={{fontFamily:"monospace"}} />
          </div>
        </div>
      ))}
      <button className="ws-add-btn" onClick={addBtn}>+ Add Button</button>
      <div className="ws-hint" style={{marginTop:5}}>Each button action should match the edge source handle label</div>
    </div>
  );
}

function QuestionCfg({ config, upd }: any) {
  return (
    <div className="ws-section">
      <div className="ws-sec-title">Question</div>
      <div className="ws-field">
        <label className="ws-label">Question Text</label>
        <textarea className="ws-textarea" rows={2} value={config.questionText??""} onChange={e=>upd("questionText",e.target.value)} />
      </div>
      <div className="ws-field">
        <label className="ws-label">Input Type</label>
        <select className="ws-select" value={config.inputType??"text"} onChange={e=>upd("inputType",e.target.value)}>
          {["text","email","number","phone","date","url"].map(v=><option key={v} value={v}>{v}</option>)}
        </select>
      </div>
      <div className="ws-field">
        <label className="ws-label">Save answer as</label>
        <input className="ws-input" value={config.saveAs??""} onChange={e=>upd("saveAs",e.target.value)} placeholder="variableName" style={{fontFamily:"monospace"}} />
      </div>
      <div className="ws-toggle-row">
        <label>Required</label>
        <label className="ws-toggle">
          <input type="checkbox" checked={config.required??false} onChange={e=>upd("required",e.target.checked)} />
          <div className="ws-toggle__s" />
        </label>
      </div>
    </div>
  );
}

function ConditionCfg({ config, upd }: any) {
  return (
    <div className="ws-section">
      <div className="ws-sec-title">Condition</div>
      <div className="ws-field">
        <label className="ws-label">Expression</label>
        <textarea className="ws-textarea" rows={3} value={config.expression??""} onChange={e=>upd("expression",e.target.value)}
          placeholder="{{variable}} === 'value'" style={{fontFamily:"monospace",fontSize:11}} />
        <div className="ws-hint">Supports: ===, !==, &gt;, &lt;, &gt;=, &lt;=. Use {"{{"}{"}}"} for variables.</div>
      </div>
      <div style={{display:"flex",gap:7,padding:"7px 9px",background:"var(--surface2)",borderRadius:"var(--r-sm)",fontSize:10}}>
        <span style={{color:"var(--green)"}}>✓ True → top-left handle</span>
        <span style={{color:"var(--red)"}}>✗ False → top-right handle</span>
      </div>
    </div>
  );
}

function APICfg({ config, upd }: any) {
  return (
    <div className="ws-section">
      <div className="ws-sec-title">API Call</div>
      <div className="ws-field">
        <label className="ws-label">URL</label>
        <input className="ws-input" value={config.url??""} onChange={e=>upd("url",e.target.value)} placeholder="https://api.example.com/endpoint" />
        <div className="ws-hint">Supports {"{{"} {"}}"}variable{"{{"} {"}}"} interpolation</div>
      </div>
      <div className="ws-field">
        <label className="ws-label">Method</label>
        <select className="ws-select" value={config.method??"GET"} onChange={e=>upd("method",e.target.value)}>
          {["GET","POST","PUT","PATCH","DELETE"].map(m=><option key={m}>{m}</option>)}
        </select>
      </div>
      {config.method!=="GET" && (
        <div className="ws-field">
          <label className="ws-label">Request Body (JSON)</label>
          <textarea className="ws-textarea" rows={4} value={typeof config.body==="string"?config.body:JSON.stringify(config.body??{},null,2)}
            onChange={e=>upd("body",e.target.value)} style={{fontFamily:"monospace",fontSize:10}} />
        </div>
      )}
      <div className="ws-field">
        <label className="ws-label">Save response as</label>
        <input className="ws-input" value={config.responseMapping?.saveAs??"apiResponse"} onChange={e=>upd("responseMapping",{saveAs:e.target.value})} style={{fontFamily:"monospace"}} />
      </div>
      <div style={{display:"flex",gap:7,padding:"7px 9px",background:"var(--surface2)",borderRadius:"var(--r-sm)",fontSize:10}}>
        <span style={{color:"var(--green)"}}>✓ 2xx → success handle</span>
        <span style={{color:"var(--red)"}}>✗ Error → failure handle</span>
      </div>
    </div>
  );
}

function NLUCfg({ config, upd }: any) {
  return (
    <div className="ws-section">
      <div className="ws-sec-title">NLU Router</div>
      <div className="ws-hint" style={{marginBottom:10}}>Routes workflow based on detected intent. Configure intents & entities in the NLU Panel →</div>
      <div className="ws-field">
        <label className="ws-label">Save intent as</label>
        <input className="ws-input" value={config.saveIntentAs??"detectedIntent"} onChange={e=>upd("saveIntentAs",e.target.value)} style={{fontFamily:"monospace"}} />
      </div>
      <div className="ws-field">
        <label className="ws-label">Save entities as</label>
        <input className="ws-input" value={config.saveEntitiesAs??"detectedEntities"} onChange={e=>upd("saveEntitiesAs",e.target.value)} style={{fontFamily:"monospace"}} />
      </div>
      <div className="ws-field">
        <label className="ws-label">Confidence Threshold</label>
        <input className="ws-input" type="number" min="0" max="1" step="0.05" value={config.confidenceThreshold??0.6} onChange={e=>upd("confidenceThreshold",parseFloat(e.target.value))} />
      </div>
    </div>
  );
}

function VarCfg({ config, upd }: any) {
  return (
    <div className="ws-section">
      <div className="ws-sec-title">Set Variable</div>
      <div className="ws-field">
        <label className="ws-label">Variable Name</label>
        <input className="ws-input" value={config.targetVariable??""} onChange={e=>upd("targetVariable",e.target.value)} placeholder="myVariable" style={{fontFamily:"monospace"}} />
      </div>
      <div className="ws-field">
        <label className="ws-label">Value / Template</label>
        <textarea className="ws-textarea" rows={2} value={config.sourceTemplate??""} onChange={e=>upd("sourceTemplate",e.target.value)}
          placeholder='e.g. Hello {{name}}!' />
        <div className="ws-hint">Use {"{{"} {"}}"}variableName{"{{"} {"}}"} to reference other variables</div>
      </div>
      {config.message !== undefined && (
        <div className="ws-field">
          <label className="ws-label">Optional message to send</label>
          <textarea className="ws-textarea" rows={2} value={config.message??""} onChange={e=>upd("message",e.target.value)} placeholder="Leave blank to skip" />
        </div>
      )}
    </div>
  );
}
