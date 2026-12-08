"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle2, KeyRound, LoaderCircle, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { PROVIDERS, isModel, percentage, resolveProvider, type ModelOption, type ConnectionStatus, type ProviderQuota, type ModelUsage } from "@/lib/ai/provider-types";

import type { DeviceSettings } from "@/lib/ai/device-ai";
import LocalAiSetup from "./local-ai-setup";

type Snapshot = ConnectionStatus & { quota: ProviderQuota[]; usage: ModelUsage[] };
const endpoint = "/api/settings/ai";
const empty: Snapshot = { configured:false, provider:null, model:null, models:[], quota:[], usage:[] };
const button = "min-h-11 sm:min-h-0 max-w-full rounded-md border border-[#30363d] px-3 py-2 text-sm font-medium hover:bg-[#21262d] disabled:opacity-50";
const primary = "min-h-11 sm:min-h-0 max-w-full rounded-md border border-[#238636] bg-[#238636] px-3 py-2 text-sm font-semibold text-white hover:bg-[#2ea043] disabled:opacity-50";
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
  const [editing,setEditing] = useState(false);
  const [adding,setAdding] = useState(false);
  const [candidates,setCandidates] = useState<ModelOption[]>([]);
  const [query,setQuery] = useState("");
  const [catalogLoading,setCatalogLoading] = useState(false);
  const [catalogError,setCatalogError] = useState(false);
  const [catalogVersion,setCatalogVersion] = useState(0);
  const [modelError,setModelError] = useState("");
  const [busy,setBusy] = useState("");
  const [message,setMessage] = useState("");
  const [error,setError] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const busyRef = useRef(false);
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
  useEffect(() => { if (device.mode !== "api") return; const c=new AbortController(); const first=setTimeout(()=>void load(c.signal),0); const timer=setInterval(()=>{if (!busyRef.current) void load(c.signal);},60000); return ()=>{c.abort(); clearTimeout(first); clearInterval(timer);}; },[load,device.mode]);
  async function mutate(method:string, body:object) {
    const response=await fetch(endpoint,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"same-origin"});
    const data=await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.error || `Could not update AI settings (HTTP ${response.status}).`);
    return data;
  }
  async function action(name:string, fn:()=>Promise<void>) {
    if (busyRef.current) return;
    busyRef.current=true;generation.current++; setBusy(name);setMessage("");setError(false);
    try { await fn(); } catch(e) { setError(true);setMessage(e instanceof Error ? e.message : "Could not complete the action."); }
    finally {busyRef.current=false;setBusy("");}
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
      setCandidates([]);setQuery("");setModelError("");setAdding(true);setCatalogVersion(v=>v+1);
      setMessage("");
      await load();
    });
  }
  // A connected key is not an AI-ready connection until a model is selected.
  // Open the model picker automatically on first setup; changing an existing model is optional.
  const showPicker = snapshot.configured && (!snapshot.model || adding);
  useEffect(() => {
    if (device.mode !== "api" || !showPicker || !snapshot.provider) return;
    const controller = new AbortController();
    const timer=setTimeout(()=>{
    setCatalogLoading(true);setCatalogError(false);setCandidates([]);
    void fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"discover"}),cache:"no-store",credentials:"same-origin",signal:controller.signal})
      .then(async response=>{
        const data=await response.json();
        if (!response.ok) throw new Error("Catalog unavailable");
        if (!controller.signal.aborted) setCandidates(Array.isArray(data.candidates)?data.candidates:[]);
      })
      .catch(()=>{if(!controller.signal.aborted)setCatalogError(true);})
      .finally(()=>{if(!controller.signal.aborted)setCatalogLoading(false);});
    },0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[device.mode,showPicker,snapshot.provider,catalogVersion]);
  const active=snapshot.models.find(m=>m.id===snapshot.model);
  const modelId=query.trim();
  const availableModels=[...snapshot.models,...candidates.filter(m=>!snapshot.models.some(saved=>saved.id===m.id))];
  const exactModel=availableModels.some(m=>m.id===modelId);
  const filtered=availableModels
    .filter(m=>m.id.toLowerCase().includes(modelId.toLowerCase()) || m.billing.toLowerCase().includes(modelId.toLowerCase())).slice(0,8);
  const activateModel=()=>action("activate-model",async()=>{
    setModelError("");
    try {
      const data=await mutate("POST",{action:"test",model:modelId});
      setSnapshot(before=>({...before,...data}));setAdding(false);setQuery("");
      setMessage("AI is ready to use in AI Talk, Summary and Organize.");
    } catch(e) {
      setModelError(e instanceof Error ? e.message : "Could not activate this model. Try another model.");
    }
  });
  const retestModel=()=>action("retest-model",async()=>{
    if (!snapshot.model) return;
    const data=await mutate("POST",{action:"test",model:snapshot.model});
    setSnapshot(before=>({...before,...data}));
    setMessage("Model connection test passed. Longer requests still depend on provider permissions and quota.");
  });
  const remove=()=>action("remove",async()=>{if (!window.confirm("Disconnect this API key? AI will be unavailable until you reconnect.")) return;const data=await mutate("DELETE",{});setSnapshot(before=>({...before,...data,quota:[]}));setEditing(false);setAdding(false);setQuery("");setModelError("");setCandidates([]);setMessage("API key disconnected.");});
  const total=snapshot.usage.reduce((n,m)=>n+m.requests,0);
  const current=snapshot.usage.find(m=>m.provider===snapshot.provider && m.model===snapshot.model);
  const tokenReports=snapshot.usage.reduce((n,m)=>n+m.tokenReports,0);
  const inputs=snapshot.usage.reduce((n,m)=>n+m.inputTokens,0);
  const outputs=snapshot.usage.reduce((n,m)=>n+m.outputTokens,0);
  return <section className="rounded-xl border border-[#30363d] bg-[#0d1117] p-3 sm:p-5 space-y-4 sm:space-y-5" aria-labelledby="ai-settings-heading">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-3"><span className="rounded-lg bg-[#238636]/15 p-2.5 text-[#3fb950]"><KeyRound size={20}/></span><div><h2 id="ai-settings-heading" className="font-semibold text-[#f0f6fc]">AI connection</h2><p className="mt-1 text-sm text-[#8b949e]">Choose an API key or run AI locally on your device.</p></div></div>
      <button className={button} aria-label="Refresh AI settings" disabled={!!busy || device.mode === "local"} onClick={()=>void action("refresh",()=>load())}><RefreshCw size={16} className={busy==="refresh"?"animate-spin":""}/></button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#30363d] p-3">
      <div><p className="text-sm font-semibold">AI mode</p><p className="text-xs text-[#8b949e]">{device.mode==="local"?"Local device · no API key":"API key · cloud provider"}</p></div>
      <button type="button" role="switch" aria-label="Use local AI mode" aria-checked={device.mode==="local"} disabled={!!busy} onClick={()=>{try {onDeviceChange({...device,mode:device.mode==="api"?"local":"api"});setMessage("");setError(false);}catch(e){setError(true);setMessage(e instanceof Error?e.message:"Device storage is unavailable.");}}} className={button+" inline-flex items-center gap-2"}><span>API</span><span className={`relative h-6 w-11 rounded-full ${device.mode==="local"?"bg-[#238636]":"bg-[#30363d]"}`}><span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${device.mode==="local"?"translate-x-6":"translate-x-1"}`} style={{left:0}}/></span><span>Local</span></button>
    </div>
    {device.mode==="local" ? <LocalAiSetup device={device} busy={busy} action={action} onDeviceChange={onDeviceChange} onMessage={setMessage}/> : <>
    {snapshot.configured && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#238636]/40 bg-[#238636]/10 p-3"><div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-[#3fb950]"><CheckCircle2 size={17}/><strong>{snapshot.provider && PROVIDERS[snapshot.provider].name}</strong><span className="text-[#8b949e]">· API key connected</span></div><div className="flex w-full flex-wrap gap-2 sm:w-auto"><button className={button} disabled={!!busy} onClick={()=>{if(snapshot.provider)setProvider(PROVIDERS[snapshot.provider].name);setEditing(!editing);}}>Change provider / key</button><button className={button+" text-[#ff7b72]"} disabled={!!busy} onClick={()=>void remove()}>Disconnect</button></div></div>}
    {(!snapshot.configured || editing) && <form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();void connectKey();}} autoComplete="off">
      <label className="min-w-0 space-y-1 text-sm text-[#c9d1d9]">Provider<input className={inputStyle} value={provider} disabled={!!busy} onChange={e=>setProvider(e.target.value)} placeholder="Type provider name" required maxLength={80}/></label>
      <label className="min-w-0 space-y-1 text-sm text-[#c9d1d9]">API key<input ref={key} className={inputStyle} type="password" autoComplete="new-password" spellCheck={false} maxLength={512} required disabled={!!busy || !loaded} placeholder="Paste your personal key"/></label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><button className={primary} disabled={!!busy || !loaded}>{busy==="connect"?"Connecting…":"Connect key"}</button>{editing&&<button type="button" className={button} onClick={()=>setEditing(false)}>Cancel</button>}</div>
    </form>}
    {snapshot.configured && <section aria-labelledby="model-heading" className="rounded-xl border border-[#30363d] p-3 sm:p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="model-heading" className="font-semibold text-[#f0f6fc]">AI model</h3>
          <p className="mt-1 text-xs leading-5 text-[#8b949e]">{snapshot.model ? "This model powers every AI feature. Provider access and quota can change after testing." : "Your API key is connected. Choose one model to start using AI."}</p>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${snapshot.model?"bg-[#238636]/15 text-[#3fb950]":"bg-[#d29922]/15 text-[#e3b341]"}`}>{snapshot.model?<CheckCircle2 size={13}/>:<AlertCircle size={13}/>} {snapshot.model?"Previously tested":"Model needed"}</span>
      </div>
      {snapshot.model && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#30363d] bg-[#161b22] p-3">
        <div className="min-w-0 flex-1 basis-full sm:basis-auto"><p className="text-[11px] font-medium text-[#8b949e]">Current model</p><p className="mt-1 break-all text-sm font-semibold text-[#f0f6fc]">{snapshot.model}</p>{active&&<span className="mt-1 inline-block text-xs text-[#8b949e]">{active.billing}</span>}</div>
        {!showPicker&&<div className="flex w-full flex-wrap gap-2 sm:w-auto"><button type="button" className={button} disabled={!!busy} onClick={()=>void retestModel()}>{busy==="retest-model"?"Testing…":"Test connection"}</button><button type="button" className={button} disabled={!!busy} onClick={()=>{setQuery("");setModelError("");setAdding(true);}}>Change model</button></div>}
      </div>}
      {showPicker && <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(isModel(modelId)&&modelId!==snapshot.model)void activateModel();}}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="ai-model-search" className="text-sm font-medium text-[#c9d1d9]">Search or paste a model ID</label>
          {snapshot.model&&<button type="button" className="rounded p-1 text-[#8b949e] hover:bg-[#21262d]" aria-label="Cancel changing model" disabled={!!busy} onClick={()=>{setAdding(false);setQuery("");setModelError("");}}><X size={17}/></button>}
        </div>
        <div className="flex items-center gap-2 rounded-md border border-[#30363d] bg-[#161b22] px-3 focus-within:ring-2 focus-within:ring-[#58a6ff]">
          <Search size={16} className="shrink-0 text-[#8b949e]"/>
          <input id="ai-model-search" value={query} onChange={e=>{setQuery(e.target.value);setModelError("");}} className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-[#f0f6fc] outline-none placeholder:text-[#6e7681]" placeholder="Search models or enter the exact model ID" maxLength={200} spellCheck={false} disabled={!!busy}/>
          {query&&<button type="button" aria-label="Clear model search" className="shrink-0 rounded p-1 text-[#8b949e] hover:bg-[#21262d]" disabled={!!busy} onClick={()=>{setQuery("");setModelError("");}}><X size={15}/></button>}
        </div>
        {catalogLoading&&<p role="status" className="flex items-center gap-2 text-xs text-[#8b949e]"><LoaderCircle size={14} className="animate-spin"/> Loading available models… You can still enter a model ID.</p>}
        {catalogError&&<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#e3b341]"><span>Could not load model list. Enter the exact ID, or retry.</span><button type="button" className="inline-flex items-center gap-1 text-[#79c0ff]" onClick={()=>setCatalogVersion(v=>v+1)} disabled={!!busy}><RefreshCw size={13}/> Retry list</button></div>}
        {!!filtered.length&&<div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-[#30363d] bg-[#0d1117] p-1.5" aria-label="Available models">
          {filtered.map(m=><button key={m.id} type="button" aria-pressed={modelId===m.id} disabled={!!busy} onClick={()=>{setQuery(m.id);setModelError("");}} className={`flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-left transition ${modelId===m.id?"border-[#58a6ff] bg-[#1f6feb]/15":"border-transparent hover:bg-[#161b22]"}`}>
            <span className="min-w-0 flex-1"><span className="block break-all text-xs font-medium text-[#e6edf3] sm:text-sm">{m.id}</span><span className={`mt-1 block text-[11px] ${m.billing==="Free model"?"text-[#3fb950]":"text-[#8b949e]"}`}>{m.billing}{m.id===snapshot.model?" · Current model":snapshot.models.some(v=>v.id===m.id)?" · Previously used":""}</span></span>
            {modelId===m.id?<Check size={16} className="shrink-0 text-[#79c0ff]"/>:<span className="h-4 w-4 shrink-0 rounded-full border border-[#484f58]"/>}
          </button>)}
        </div>}
        {!catalogLoading&&!catalogError&&!filtered.length&&<p className="text-xs text-[#8b949e]">{modelId?"No matching model in the list. You can use an exact model ID.":"The provider returned no models. Paste a model ID to continue."}</p>}
        {modelError&&<div role="alert" className="flex items-start gap-2 rounded-lg border border-[#da3633]/40 bg-[#da3633]/10 p-3 text-xs leading-5 text-[#ff7b72]"><AlertCircle size={16} className="mt-0.5 shrink-0"/><span className="min-w-0 break-words">{modelError}{snapshot.model?" Your current model is unchanged.":""}</span></div>}
        {modelId&& !isModel(modelId)&&!filtered.length&&<p className="text-xs text-[#e3b341]">Enter an exact model ID or select one from the list.</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={primary+" inline-flex items-center justify-center gap-2"} disabled={!!busy||!isModel(modelId)||modelId===snapshot.model}>{busy==="activate-model"?<><LoaderCircle size={15} className="animate-spin"/> Activating…</>:modelId===snapshot.model?"Already in use":modelId&&!exactModel?"Use entered ID":"Use model"}</button>
          {snapshot.model&&<button type="button" className={button} disabled={!!busy} onClick={()=>{setAdding(false);setQuery("");setModelError("");}}>Cancel</button>}
        </div>
        <p className="text-xs leading-5 text-[#8b949e]">Models are checked with a short prompt whenever selected; this may use provider quota or incur a small charge. No repository data is sent.</p>
      </form>}
    </section>}
    {snapshot.configured && <div className="grid gap-3 sm:grid-cols-2">
      <div className="min-w-0 rounded-lg border border-[#30363d] bg-[#161b22] p-3 sm:p-4 space-y-3"><h3 className="font-semibold text-[#f0f6fc]">Provider quota</h3>{snapshot.quota.length?snapshot.quota.map(q=><div key={q.label} className="space-y-2"><div className="flex justify-between gap-2 text-sm"><span className="text-[#8b949e]">{q.label}</span><strong className="text-[#79c0ff]">{percentLabel(q.percent)}</strong></div><Progress value={q.percent}/><p className="text-xs text-[#8b949e]">{q.detail}</p></div>):<p className="text-sm text-[#8b949e]">Not reported by this provider. Check its billing dashboard for account limits.</p>}<p className="text-xs text-[#8b949e]">Provider quota may include other apps.</p></div>
      <div className="min-w-0 rounded-lg border border-[#30363d] bg-[#161b22] p-3 sm:p-4 space-y-3"><h3 className="flex items-center gap-2 font-semibold text-[#f0f6fc]"><Sparkles size={16} className="text-[#d2a8ff]"/> RepoPilot usage</h3><div className="flex items-baseline gap-2"><strong className="text-3xl text-[#f0f6fc]">{format(total)}</strong><span className="text-xs text-[#8b949e]">successful AI calls</span></div><div className="flex justify-between text-sm"><span className="text-[#8b949e]">Active model’s share of calls</span><strong className="text-[#79c0ff]">{total ? percentLabel(percentage(current?.requests??0,total)):"0%"}</strong></div><Progress value={percentage(current?.requests??0,total)??0}/><p className="text-xs text-[#8b949e]">{tokenReports? `${format(inputs)} input · ${format(outputs)} output tokens (${tokenReports}/${total} calls reported both)`:"Tokens not reported yet."}</p><p className="text-xs text-[#8b949e]">Website-only since this update. Includes organization batches; excludes verification tests.</p></div>
    </div>}
    <p className="text-xs leading-5 text-[#8b949e]">Your key is encrypted server-side and never returned. Repository context is sent only to the active provider when you use AI. Disconnecting does not revoke the provider’s key.</p>
    </>}
    {message&&<p role={error?"alert":"status"} className={`text-sm ${error?"text-[#ff7b72]":"text-[#3fb950]"}`}>{message}</p>}
  </section>;
}
