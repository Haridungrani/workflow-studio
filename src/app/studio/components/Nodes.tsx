"use client";
import React, { memo } from "react";
import { Handle, Position, NodeProps } from "@xyflow/react";
import { StudioNodeData } from "../types";

function Shell({ icon, badge, type, label, selected, hasSource=true, hasTarget=true, children, extra }: any) {
  return (
    <div className={`ws-node ws-node--${type} ${selected?"ws-node--sel":""}`}>
      {hasTarget && <Handle type="target" position={Position.Top} style={{top:-5}} />}
      <div className="ws-node__hd">
        <div className="ws-node__ic">{icon}</div>
        <div className="ws-node__title">{label}</div>
        <div className="ws-node__badge">{badge}</div>
      </div>
      {children && <div className="ws-node__body">{children}</div>}
      {extra}
      {hasSource && <Handle type="source" position={Position.Bottom} style={{bottom:-5}} />}
    </div>
  );
}

export const TriggerNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  const t: string[] = d.config?.triggers ?? [];
  return (
    <Shell icon="⚡" badge="TRIGGER" type="trigger" label={d.label} selected={selected} hasTarget={false}>
      <div className="ws-node__preview">{t.length ? t.slice(0,2).join(" · ") : "No triggers set"}</div>
    </Shell>
  );
});
TriggerNode.displayName = "TriggerNode";

export const MessageNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  return (
    <Shell icon="💬" badge="MSG" type="message" label={d.label} selected={selected}>
      <div className="ws-node__preview">{d.config?.content ?? "No content"}</div>
    </Shell>
  );
});
MessageNode.displayName = "MessageNode";

export const ButtonListNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  const btns: any[] = d.config?.buttons ?? [];
  return (
    <Shell icon="🔘" badge="BTNS" type="button_list" label={d.label} selected={selected} hasSource={false}
      extra={btns.map((b,i) => (
        <Handle key={b.action} type="source" position={Position.Right} id={b.action}
          style={{top:`${32+i*20}px`, right:-5, background:"var(--cyan)"}} />
      ))}
    >
      <div className="ws-node__preview">{d.config?.message ?? ""}</div>
      <div style={{display:"flex",flexDirection:"column",gap:3,marginTop:6}}>
        {btns.slice(0,3).map(b => (
          <div key={b.action} style={{fontSize:9,padding:"2px 7px",borderRadius:4,background:"rgba(6,182,212,.12)",border:"1px solid rgba(6,182,212,.25)",color:"var(--cyan)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{b.label}</div>
        ))}
        {btns.length > 3 && <div style={{fontSize:9,color:"var(--text3)"}}>+{btns.length-3} more</div>}
      </div>
    </Shell>
  );
});
ButtonListNode.displayName = "ButtonListNode";

export const QuestionNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  return (
    <Shell icon="❓" badge="Q" type="question" label={d.label} selected={selected}>
      <div className="ws-node__preview">{d.config?.questionText ?? "No question"}</div>
      <div style={{display:"flex",alignItems:"center",gap:5,marginTop:5}}>
        <span style={{fontSize:8,padding:"2px 5px",borderRadius:3,background:"rgba(168,85,247,.2)",color:"var(--purple)"}}>{d.config?.inputType ?? "text"}</span>
        {d.config?.saveAs && <span style={{fontSize:8,color:"var(--text3)",fontFamily:"monospace"}}>→ {d.config.saveAs}</span>}
      </div>
    </Shell>
  );
});
QuestionNode.displayName = "QuestionNode";

export const ConditionNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  return (
    <Shell icon="🔀" badge="IF" type="condition" label={d.label} selected={selected} hasSource={false}
      extra={<>
        <Handle type="source" position={Position.Bottom} id="true" style={{bottom:-5,left:"35%",background:"var(--green)"}} />
        <Handle type="source" position={Position.Bottom} id="false" style={{bottom:-5,left:"65%",background:"var(--red)"}} />
      </>}
    >
      <div className="ws-node__preview" style={{fontFamily:"monospace",fontSize:9}}>{d.config?.expression ?? "No expression"}</div>
      <div style={{display:"flex",gap:7,marginTop:5}}>
        <span style={{fontSize:8,padding:"2px 5px",borderRadius:3,background:"rgba(34,197,94,.15)",color:"var(--green)"}}>✓ True</span>
        <span style={{fontSize:8,padding:"2px 5px",borderRadius:3,background:"rgba(244,63,94,.15)",color:"var(--red)"}}>✗ False</span>
      </div>
    </Shell>
  );
});
ConditionNode.displayName = "ConditionNode";

export const ApiCallNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  const m = d.config?.method ?? "GET";
  const mc: any = {GET:"var(--green)",POST:"var(--accent2)",PUT:"var(--yellow)",DELETE:"var(--red)",PATCH:"var(--orange)"};
  return (
    <Shell icon="🌐" badge="API" type="apiCall" label={d.label} selected={selected} hasSource={false}
      extra={<>
        <Handle type="source" position={Position.Bottom} id="success" style={{bottom:-5,left:"35%",background:"var(--green)"}} />
        <Handle type="source" position={Position.Bottom} id="failure" style={{bottom:-5,left:"65%",background:"var(--red)"}} />
      </>}
    >
      <div className="ws-node__preview">{d.config?.url || "No URL"}</div>
      <div style={{marginTop:5}}>
        <span style={{fontSize:8,padding:"2px 6px",borderRadius:3,fontWeight:700,background:`${mc[m]}22`,color:mc[m]}}>{m}</span>
      </div>
    </Shell>
  );
});
ApiCallNode.displayName = "ApiCallNode";

export const NLUNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  return (
    <Shell icon="🧠" badge="NLU" type="nlu" label={d.label} selected={selected} hasTarget={false}>
      <div className="ws-node__preview">Intent & Entity Detection</div>
      {d.config?.saveIntentAs && <div style={{fontSize:9,color:"var(--text3)",fontFamily:"monospace",marginTop:4}}>→ {d.config.saveIntentAs}</div>}
    </Shell>
  );
});
NLUNode.displayName = "NLUNode";

export const EndNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  return <Shell icon="🏁" badge="END" type="end" label={d.label} selected={selected} hasSource={false} />;
});
EndNode.displayName = "EndNode";

export const VarTransferNode = memo(({ data, selected }: NodeProps) => {
  const d = data as StudioNodeData;
  const preview = d.config?.targetVariable ? `${d.config.targetVariable} = ${d.config.sourceTemplate}` : "Not configured";
  return (
    <Shell icon="📦" badge="VAR" type="variable_transfer" label={d.label} selected={selected}>
      <div className="ws-node__preview" style={{fontFamily:"monospace",fontSize:9}}>{preview}</div>
    </Shell>
  );
});
VarTransferNode.displayName = "VarTransferNode";

export const NODE_TYPES = {
  trigger: TriggerNode, message: MessageNode, button_list: ButtonListNode,
  question: QuestionNode, condition: ConditionNode, apiCall: ApiCallNode,
  nlu: NLUNode, end: EndNode, variable_transfer: VarTransferNode,
} as const;
