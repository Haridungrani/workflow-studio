"use client";
import { useState, useCallback } from "react";
import { NLUIntent, NLUEntity, NLUConfig, NLUResult, EntityType } from "../types";

const COLORS = ["#6366f1","#8b5cf6","#ec4899","#f43f5e","#f97316","#eab308","#22c55e","#14b8a6","#06b6d4","#3b82f6"];
let ci = 0;
const nextColor = () => COLORS[ci++ % COLORS.length];
function makeId() { return `nlu_${Date.now()}_${Math.random().toString(36).slice(2,6)}`; }

function clientNLU(text: string, intents: NLUIntent[], entities: NLUEntity[]): NLUResult {
  const lower = text.toLowerCase();
  const scored = intents.map(intent => {
    if (!intent.trainingPhrases.length) return { intent, confidence: 0 };
    let best = 0;
    for (const p of intent.trainingPhrases) {
      const pl = p.text.toLowerCase();
      if (lower.includes(pl)) { best = Math.max(best, 0.95); continue; }
      const pw = pl.split(/\s+/), tw = lower.split(/\s+/);
      const overlap = pw.filter(w => tw.includes(w)).length;
      best = Math.max(best, overlap / Math.max(pw.length, tw.length));
    }
    const t = intent.confidenceThreshold ?? 0.3;
    return { intent, confidence: best >= t ? best : 0 };
  }).filter(s => s.confidence > 0).sort((a,b) => b.confidence - a.confidence);

  const detectedEntities: NLUResult["entities"] = [];
  for (const entity of entities) {
    if (entity.type === "list" && entity.values) {
      for (const ev of entity.values) {
        const vl = ev.value.toLowerCase(), idx = lower.indexOf(vl);
        if (idx !== -1) detectedEntities.push({ entity, value: ev.value, start: idx, end: idx+ev.value.length, confidence: 0.95 });
        for (const syn of ev.synonyms??[]) {
          const sl = syn.toLowerCase(), si = lower.indexOf(sl);
          if (si !== -1) detectedEntities.push({ entity, value: ev.value, start: si, end: si+syn.length, confidence: 0.85 });
        }
      }
    } else if (entity.type === "regex" && entity.pattern) {
      try {
        const re = new RegExp(entity.pattern, "gi"); let m;
        while ((m = re.exec(text)) !== null)
          detectedEntities.push({ entity, value: m[0], start: m.index, end: m.index+m[0].length, confidence: 1 });
      } catch {}
    }
  }
  return { text, intents: scored, entities: detectedEntities, topIntent: scored[0]?.intent };
}

export function useNLU(initial?: NLUConfig, onChange?: (cfg: NLUConfig) => void) {
  const [intents, setIntents] = useState<NLUIntent[]>(initial?.intents ?? []);
  const [entities, setEntities] = useState<NLUEntity[]>(initial?.entities ?? []);
  const [testResult, setTestResult] = useState<NLUResult|null>(null);
  const [isTesting, setIsTesting] = useState(false);

  const emit = useCallback((i: NLUIntent[], e: NLUEntity[]) => { onChange?.({ intents:i, entities:e }); }, [onChange]);

  const addIntent = useCallback((name: string) => {
    const intent: NLUIntent = { id:makeId(), name, trainingPhrases:[], triggerAction:name.toLowerCase().replace(/\s+/g,"_"), confidenceThreshold:0.6, color:nextColor(), createdAt:new Date().toISOString(), updatedAt:new Date().toISOString() };
    setIntents(prev => { const n=[...prev,intent]; emit(n,entities); return n; });
    return intent;
  },[entities,emit]);

  const updateIntent = useCallback((id:string, upd:Partial<NLUIntent>) => {
    setIntents(prev => { const n=prev.map(i=>i.id===id?{...i,...upd,updatedAt:new Date().toISOString()}:i); emit(n,entities); return n; });
  },[entities,emit]);

  const deleteIntent = useCallback((id:string) => {
    setIntents(prev => { const n=prev.filter(i=>i.id!==id); emit(n,entities); return n; });
  },[entities,emit]);

  const addPhrase = useCallback((intentId:string, text:string) => {
    const phrase = { id:makeId(), text };
    setIntents(prev => { const n=prev.map(i=>i.id===intentId?{...i,trainingPhrases:[...i.trainingPhrases,phrase]}:i); emit(n,entities); return n; });
  },[entities,emit]);

  const removePhrase = useCallback((intentId:string, phraseId:string) => {
    setIntents(prev => { const n=prev.map(i=>i.id===intentId?{...i,trainingPhrases:i.trainingPhrases.filter(p=>p.id!==phraseId)}:i); emit(n,entities); return n; });
  },[entities,emit]);

  const addEntity = useCallback((name:string, type:EntityType="list") => {
    const entity:NLUEntity = { id:makeId(), name, type, values:type==="list"?[]:undefined, color:nextColor(), createdAt:new Date().toISOString(), updatedAt:new Date().toISOString() };
    setEntities(prev => { const n=[...prev,entity]; emit(intents,n); return n; });
    return entity;
  },[intents,emit]);

  const updateEntity = useCallback((id:string, upd:Partial<NLUEntity>) => {
    setEntities(prev => { const n=prev.map(e=>e.id===id?{...e,...upd}:e); emit(intents,n); return n; });
  },[intents,emit]);

  const deleteEntity = useCallback((id:string) => {
    setEntities(prev => { const n=prev.filter(e=>e.id!==id); emit(intents,n); return n; });
  },[intents,emit]);

  const addEntityValue = useCallback((entityId:string, value:string) => {
    const ev = { id:makeId(), value };
    setEntities(prev => { const n=prev.map(e=>e.id===entityId?{...e,values:[...(e.values??[]),ev]}:e); emit(intents,n); return n; });
  },[intents,emit]);

  const removeEntityValue = useCallback((entityId:string, valueId:string) => {
    setEntities(prev => { const n=prev.map(e=>e.id===entityId?{...e,values:(e.values??[]).filter(v=>v.id!==valueId)}:e); emit(intents,n); return n; });
  },[intents,emit]);

  const testNLU = useCallback(async (text:string) => {
    setIsTesting(true);
    await new Promise(r=>setTimeout(r,250));
    const result = clientNLU(text,intents,entities);
    setTestResult(result); setIsTesting(false);
    return result;
  },[intents,entities]);

  return { intents, entities, testResult, isTesting, addIntent, updateIntent, deleteIntent, addPhrase, removePhrase, addEntity, updateEntity, deleteEntity, addEntityValue, removeEntityValue, testNLU };
}
