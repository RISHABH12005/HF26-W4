"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, KeyRound, RefreshCw, Plus, Sparkles, X } from "lucide-react";
import { PROVIDERS, percentage, resolveProvider, type ModelOption, type ConnectionStatus, type ProviderQuota, type ModelUsage } from "@/lib/ai/provider-types";

import { deviceComplete, isLocalModel, type DeviceSettings } from "@/lib/ai/device-ai";

type Snapshot = ConnectionStatus & { quota: ProviderQuota[]; usage: ModelUsage[] };
const endpoint = "/api/settings/ai";
const empty: Snapshot = { configured:false, provider:null, model:null, models:[], quota:[], usage:[] };
const button = "rounded-md border border-[#30363d] px-3 py-2 text-sm font-medium hover:bg-[#21262d] disabled:opacity-50";
const primary = "rounded-md border border-[#238636] bg-[#238636] px-3 py-2 text-sm font-semibold text-white hover:bg-[#2ea043] disabled:opacity-50";
const inputStyle = "w-full rounded-md border border-[#30363d] bg-[#161b22] px-3 py-2 text-sm text-[#f0f6fc] focus:outline-none focus:ring-2 focus:ring-[#58a6ff]";
const format = (n: number) => n.toLocaleString();
const percentLabel = (n: number | null) => n === null ? "Not reported" : `${n.toFixed(n === 0 || n === 100 ? 0 : 1)}%`;
function Progress({value}: {value:number|null}) {
  return <div className="h-2 overflow-hidden rounded-full bg-[#30363d]" role="progressbar" aria-label="Usage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined}><div className="h-full rounded-full bg-[#58a6ff] transition-all" style={{width:`${value ?? 0}%`}}/></div>;
}
export default function AiProviderSettings({ device, onDeviceChange }: { device: DeviceSettings; onDeviceChange: (settings: DeviceSettings) => void }) {
  const [snapshot,setSnapshot] = useState<Snapshot>(empty);
  const [loaded,setLoaded] = useState(false);
  const [provider,setProvider] = useState("");
  const [localModel,setLocalModel] = useState(device.model);
  const [editing,setEditing] = useState(false);
  const [adding,setAdding] = useState(false);
  const [candidates,setCandidates] = useState<ModelOption[]>([]);
  const [query,setQuery] = useState("");
  const [candidate,setCandidate] = useState("");
  const [busy,setBusy] = useState("");
  const [message,setMessage] = useState("");
  const [error,setError] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const load = useCallback(async (signal?:AbortSignal) => {
    const epoch = ++generation.current;
    try {
      const response = await fetch(endpoint,{cache:"no-store",signal});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load AI settings.");
      if (epoch !== generation.current || signal?.aborted) return;
      setSnapshot(data); setLoaded(true);
    } catch (e) {
      if (!signal?.aborted && epoch === generation.current) { setError(true); setMessage(e instanceof Error ? e.message : "Could not load AI settings."); }
    }
  },[]);
  useEffect(() => { if (device.mode !== "api") return; const c=new AbortController(); const first=setTimeout(()=>void load(c.signal),0); const timer=setInterval(()=>void load(c.signal),60000); return ()=>{c.abort(); clearTimeout(first); clearInterval(timer);}; },[load,device.mode]);
  async function mutate(method:string, body:object) {
    const response=await fetch(endpoint,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"same-origin"});
    const data=await response.json();
    if (!response.ok) throw new Error(data.error || "Could not update AI settings.");
    return data;
  }
  async function action(name:string, fn:()=>Promise<void>) {
    if (busy) return;
    generation.current++; setBusy(name);setMessage("");setError(false);
    try { await fn(); } catch(e) { setError(true);setMessage(e instanceof Error ? e.message : "Could not complete the action."); }
    finally {setBusy("");}
  }
  async function connectKey() {
    const normalizedProvider = resolveProvider(provider);
    if (!normalizedProvider) {setError(true);setMessage("Enter a supported API provider name (for example OpenAI or Ollama Cloud).");return;}
    const apiKey=key.current?.value.trim() || "";
    if (!apiKey) {setError(true);setMessage("Enter your API key.");return;}
    
    await action("connect",async()=>{
      const data=await mutate("PUT",{provider:normalizedProvider,apiKey});
      if (key.current) key.current.value="";
      setSnapshot(before=>({...before,...data,quota:[]}));setEditing(false);
      setCandidates([]);setCandidate("");setQuery("");setAdding(true);
      setMessage("Key connected. Test a model to start using AI.");
      try {const result=await mutate("POST",{action:"discover"});setCandidates(result.candidates || []);} catch {/* Manual model ID remains available. */}
      await load();
    });
  }
  const openAdd=()=>action("discover",async()=>{setAdding(true);setQuery("");setCandidate("");const data=await mutate("POST",{action:"discover"});setCandidates(data.candidates || []);});
  const testModel=()=>action("test",async()=>{
    const model=candidate || query.trim();
    const data=await mutate("POST",{action:"test",model});
    setSnapshot(before=>({...before,...data}));setAdding(false);setMessage("Model verified and selected for all AI features.");await load();
  });
  const switchModel=(model:string)=>action("select",async()=>{const data=await mutate("POST",{action:"select",model});setSnapshot(before=>({...before,...data}));setMessage("Active model updated.");});
  const remove=()=>action("remove",async()=>{if (!window.confirm("Disconnect this API key? AI will be unavailable until you reconnect.")) return;const data=await mutate("DELETE",{});setSnapshot(before=>({...before,...data,quota:[]}));setEditing(false);setAdding(false);setMessage("API key disconnected.");});
  const active=snapshot.models.find(m=>m.id===snapshot.model);
  const total=snapshot.usage.reduce((n,m)=>n+m.requests,0);
  const current=snapshot.usage.find(m=>m.provider===snapshot.provider && m.model===snapshot.model);
  const filtered=candidates.filter(m=>!snapshot.models.some(v=>v.id===m.id) && m.id.toLowerCase().includes(query.toLowerCase())).slice(0,8);
  const tokenReports=snapshot.usage.reduce((n,m)=>n+m.tokenReports,0);
  const inputs=snapshot.usage.reduce((n,m)=>n+m.inputTokens,0);
  const outputs=snapshot.usage.reduce((n,m)=>n+m.outputTokens,0);
  return <section className="rounded-xl border border-[#30363d] bg-[#0d1117] p-5 space-y-5" aria-labelledby="ai-settings-heading">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-3"><span className="rounded-lg bg-[#238636]/15 p-2.5 text-[#3fb950]"><KeyRound size={20}/></span><div><h2 id="ai-settings-heading" className="font-semibold text-[#f0f6fc]">AI connection</h2><p className="mt-1 text-sm text-[#8b949e]">Choose an API key or run AI locally on your device.</p></div></div>
      <button className={button} aria-label="Refresh AI settings" disabled={!!busy || device.mode === "local"} onClick={()=>void action("refresh",()=>load())}><RefreshCw size={16} className={busy==="refresh"?"animate-spin":""}/></button>
    </div>
    <div className="flex items-center justify-between gap-4 rounded-lg border border-[#30363d] p-3">
      <div><p className="text-sm font-semibold">AI mode</p><p className="text-xs text-[#8b949e]">{device.mode==="local"?"Local device · no API key":"API key · cloud provider"}</p></div>
      <button type="button" role="switch" aria-label="Use local AI mode" aria-checked={device.mode==="local"} disabled={!!busy} onClick={()=>{try {onDeviceChange({...device,mode:device.mode==="api"?"local":"api"});setMessage("");setError(false);}catch(e){setError(true);setMessage(e instanceof Error?e.message:"Device storage is unavailable.");}}} className={button+" inline-flex items-center gap-2"}><span>API</span><span className={`relative h-6 w-11 rounded-full ${device.mode==="local"?"bg-[#238636]":"bg-[#30363d]"}`}><span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${device.mode==="local"?"translate-x-6":"translate-x-1"}`} style={{left:0}}/></span><span>Local</span></button>
    </div>
    {device.mode==="local" ? <div className="space-y-3">
      <label className="block space-y-1 text-sm">Local model<input className={inputStyle} value={localModel} onChange={e=>setLocalModel(e.target.value)} placeholder={device.model || "e.g. llama3.2"} maxLength={200}/></label>
      <p className="text-xs leading-5 text-[#8b949e]">Start Ollama on your device, download a model, and set OLLAMA_ORIGINS to the RepoPilot website origin (https://repopilot-9tal.onrender.com) before starting Ollama. Set OLLAMA_NO_CLOUD=1 to disable cloud inference. Allow local network access in your browser if prompted. Local mode uses the repository metadata already loaded from GitHub; no inference requests go to Render.</p>
      <button className={primary} disabled={!!busy || !isLocalModel((localModel || device.model).trim())} onClick={()=>void action("local",async()=>{const model=(localModel || device.model).trim();await deviceComplete(model,[{role:"user",content:"Reply OK."}]);onDeviceChange({...device,model});setMessage("Local model tested and saved on this device.");})}>{busy==="local"?"Testing local model…":"Test and use local model"}</button>
      {device.model&&<p className="text-sm text-[#3fb950]">Saved local model: {device.model}</p>}
      <p className="text-xs text-[#8b949e]">Local workspace data and chat history are stored in this browser, separately from cloud workspace data.</p>
    </div> : <>
    {snapshot.configured && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#238636]/40 bg-[#238636]/10 p-3"><div className="flex items-center gap-2 text-sm text-[#3fb950]"><CheckCircle2 size={17}/><strong>{snapshot.provider && PROVIDERS[snapshot.provider].name}</strong><span className="text-[#8b949e]">· {snapshot.model ? "ready" : "key connected — select a model"}</span></div><div className="flex gap-2"><button className={button} disabled={!!busy} onClick={()=>{if(snapshot.provider)setProvider(PROVIDERS[snapshot.provider].name);setEditing(!editing);}}>Change provider / key</button><button className={button+" text-[#ff7b72]"} disabled={!!busy} onClick={()=>void remove()}>Disconnect</button></div></div>}
    {(!snapshot.configured || editing) && <form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();void connectKey();}} autoComplete="off">
      <label className="space-y-1 text-sm text-[#c9d1d9]">Provider<input className={inputStyle} value={provider} disabled={!!busy} onChange={e=>setProvider(e.target.value)} placeholder="Type provider name" required maxLength={80}/></label>
      <label className="space-y-1 text-sm text-[#c9d1d9]">API key<input ref={key} className={inputStyle} type="password" autoComplete="new-password" spellCheck={false} maxLength={512} required disabled={!!busy || !loaded} placeholder="Paste your personal key"/></label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><button className={primary} disabled={!!busy || !loaded}>{busy==="connect"?"Connecting…":"Connect key"}</button>{editing&&<button type="button" className={button} onClick={()=>setEditing(false)}>Cancel</button>}</div>
    </form>}
    {snapshot.configured && <div className="rounded-lg border border-[#30363d] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold text-[#f0f6fc]">Active model</h3><p className="text-xs text-[#8b949e] mt-1">Only successfully tested models appear here.</p></div>{active&&<span className="rounded-full bg-[#d29922]/15 text-[#e3b341] px-2.5 py-1 text-xs">{active.billing}</span>}</div>
      <select aria-label="Active AI model" value={snapshot.model || ""} disabled={!!busy || !snapshot.models.length} onChange={e=>void switchModel(e.target.value)} className={inputStyle}>
        <option value="" disabled>{snapshot.models.length?"Select a model":"No verified model yet"}</option>{snapshot.models.map(m=><option key={m.id} value={m.id}>{m.id} · {m.billing}</option>)}
      </select>
      <button className={button+" inline-flex items-center gap-2"} disabled={!!busy} onClick={()=>void openAdd()}><Plus size={15}/> {busy==="discover"?"Finding models…":"Add / test a model"}</button>
      {adding&&<div className="space-y-3 rounded-lg bg-[#161b22] p-3 border border-[#30363d]">
        <div className="flex items-center justify-between"><p className="text-sm font-semibold">Find a model to verify</p><button aria-label="Close model tester" onClick={()=>setAdding(false)} disabled={!!busy}><X size={17}/></button></div>
        <input aria-label="Search or enter model ID" value={query} onChange={e=>{setQuery(e.target.value);setCandidate("");}} className={inputStyle} placeholder="Search or enter exact model ID" maxLength={200}/>
        {!!filtered.length&&<div className="grid gap-1 sm:grid-cols-2">{filtered.map(m=><button key={m.id} disabled={!!busy} onClick={()=>{setCandidate(m.id);setQuery(m.id);}} className={`rounded-md border px-2.5 py-2 text-left text-xs break-all ${candidate===m.id?"border-[#58a6ff] bg-[#1f6feb]/15":"border-[#30363d] hover:border-[#58a6ff]"}`}><span className="block text-[#f0f6fc]">{m.id}</span><span className="text-[#8b949e]">{m.billing} · not tested</span></button>)}</div>}
        <p className="text-xs text-[#8b949e]">Testing sends one tiny prompt, may consume quota or incur a small provider charge, and never sends repository data. Access can change after a successful test.</p>
        <button className={primary} disabled={!!busy || !(candidate||query.trim())} onClick={()=>void testModel()}>{busy==="test"?"Testing model…":"Test and use model"}</button>
      </div>}
    </div>}
    {snapshot.configured && <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4 space-y-3"><h3 className="font-semibold text-[#f0f6fc]">Provider quota</h3>{snapshot.quota.length?snapshot.quota.map(q=><div key={q.label} className="space-y-2"><div className="flex justify-between gap-2 text-sm"><span className="text-[#8b949e]">{q.label}</span><strong className="text-[#79c0ff]">{percentLabel(q.percent)}</strong></div><Progress value={q.percent}/><p className="text-xs text-[#8b949e]">{q.detail}</p></div>):<p className="text-sm text-[#8b949e]">Not reported by this provider. Check its billing dashboard for account limits.</p>}<p className="text-xs text-[#8b949e]">Provider quota may include other apps.</p></div>
      <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4 space-y-3"><h3 className="flex items-center gap-2 font-semibold text-[#f0f6fc]"><Sparkles size={16} className="text-[#d2a8ff]"/> RepoPilot usage</h3><div className="flex items-baseline gap-2"><strong className="text-3xl text-[#f0f6fc]">{format(total)}</strong><span className="text-xs text-[#8b949e]">successful AI calls</span></div><div className="flex justify-between text-sm"><span className="text-[#8b949e]">Active model’s share of calls</span><strong className="text-[#79c0ff]">{total ? percentLabel(percentage(current?.requests??0,total)):"0%"}</strong></div><Progress value={percentage(current?.requests??0,total)??0}/><p className="text-xs text-[#8b949e]">{tokenReports? `${format(inputs)} input · ${format(outputs)} output tokens (${tokenReports}/${total} calls reported both)`:"Tokens not reported yet."}</p><p className="text-xs text-[#8b949e]">Website-only since this update. Includes organization batches; excludes verification tests.</p></div>
    </div>}
    <p className="text-xs leading-5 text-[#8b949e]">Your key is encrypted server-side and never returned. Repository context is sent only to the active provider when you use AI. Disconnecting does not revoke the provider’s key.</p>
    </>}
    {message&&<p role={error?"alert":"status"} className={`text-sm ${error?"text-[#ff7b72]":"text-[#3fb950]"}`}>{message}</p>}
  </section>;
}
