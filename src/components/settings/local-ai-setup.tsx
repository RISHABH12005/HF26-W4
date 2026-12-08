"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, Download, Laptop, LoaderCircle, Monitor, RefreshCw, ShieldCheck, Terminal, Wifi, WifiOff } from "lucide-react";
import { discoverLocalModels, testLocalModel, isLocalModel, type DeviceSettings, type LocalModel } from "@/lib/ai/device-ai";

type OS = "windows" | "mac" | "linux";
const button = "min-h-11 sm:min-h-0 max-w-full inline-flex items-center justify-center gap-2 rounded-md border border-[#30363d] px-3 py-2 text-sm font-medium text-[#c9d1d9] hover:bg-[#21262d] disabled:opacity-50";
const primary = "min-h-11 sm:min-h-0 max-w-full inline-flex items-center justify-center gap-2 rounded-md border border-[#238636] bg-[#238636] px-3 py-2 text-sm font-semibold text-white hover:bg-[#2ea043] disabled:opacity-50";
const field = "w-full rounded-md border border-[#30363d] bg-[#161b22] px-3 py-2.5 text-sm text-[#f0f6fc] focus:outline-none focus:ring-2 focus:ring-[#58a6ff]";
const origin = "https://repopilot-9tal.onrender.com";
const download = "ollama pull llama3.2";
const unixCommand = [`OLLAMA_ORIGINS="${origin}"`, "OLLAMA_NO_CLOUD=1", "OLLAMA_HOST=127.0.0.1:11434", "ollama serve"].join(" \\\n  ");
const commands: Record<OS,string> = {
  windows: '$env:OLLAMA_ORIGINS = "'+origin+'"\n$env:OLLAMA_NO_CLOUD = "1"\n$env:OLLAMA_HOST = "127.0.0.1:11434"\nollama serve',
  mac: unixCommand,
  linux: unixCommand,
};
function Command({value}: {value:string}) {
  const [result,setResult] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    let width = -1;
    const fit = () => {
      if (width === element.clientWidth) return;
      width = element.clientWidth;
      element.style.height = "auto";
      element.style.height = `${element.scrollHeight + 1}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value]);
  return <div className="min-w-0 rounded-lg border border-[#30363d] bg-[#010409]">
    <div className="flex items-center justify-between border-b border-[#30363d] px-3 py-1.5"><span className="flex items-center gap-1.5 text-xs text-[#8b949e]"><Terminal size={14}/> Command</span><button type="button" className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs text-[#79c0ff] hover:bg-[#21262d]" onClick={async()=>{try {await navigator.clipboard.writeText(value);setResult("Copied!");}catch{setResult("Select the command and copy it manually.");}}}><Copy size={13}/>{result==="Copied!"?"Copied!":"Copy"}</button></div>
    <textarea ref={input} readOnly rows={1} value={value} aria-label="Command to copy" spellCheck={false} onFocus={e=>e.target.select()} className="block w-full min-w-0 resize-none overflow-hidden rounded-b-lg border-0 bg-transparent p-3 font-mono text-xs leading-5 text-[#79c0ff] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#58a6ff]" />
    {result&&<p role="status" className="px-3 pb-2 text-xs text-[#8b949e]">{result}</p>}
  </div>;
}
function Step({number,title,children,done=false}: {number:number;title:string;children:React.ReactNode;done?:boolean}) {
  return <div className="flex items-start gap-3"><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done?"bg-[#238636]/25 text-[#3fb950]":"bg-[#1f6feb]/15 text-[#79c0ff]"}`}>{done?<CheckCircle2 size={16}/>:number}</span><div className="min-w-0 flex-1 space-y-2"><h4 className="font-semibold text-sm text-[#f0f6fc]">{title}</h4>{children}</div></div>;
}
export default function LocalAiSetup({device,busy,action,onDeviceChange,onMessage}: {device:DeviceSettings;busy:string;action:(name:string,fn:()=>Promise<void>)=>Promise<void>;onDeviceChange:(settings:DeviceSettings)=>void;onMessage:(message:string)=>void}) {
  const [os,setOs] = useState<OS>("windows");
  const [models,setModels] = useState<LocalModel[]>([]);
  const [connection,setConnection] = useState<"unchecked"|"connected"|"failed">("unchecked");
  const [model,setModel] = useState(device.model);
  const [tested,setTested] = useState("");
  const [testError,setTestError] = useState("");
  const [expanded,setExpanded] = useState(!device.model);
  const chosen = model.trim();
  const size = models.find(m=>m.name===chosen)?.size;
  const detect = () => action("local-detect",async()=>{
    setConnection("unchecked");setModels([]);setTestError("");
    try {
      const found=await discoverLocalModels();
      setModels(found);setConnection("connected");
      if (!chosen && found.length) setModel(found[0].name);
      onMessage(found.length ? `Ollama is reachable. Found ${found.length} local model(s). Select one and test it.`:"Ollama is running, but no downloaded local models were found. Use Step 3.");
    } catch (error) {setConnection("failed");setExpanded(true);throw error;}
  });
  const test = () => action("local-test",async()=>{
    setTested("");setTestError("");
    try {
      await testLocalModel(chosen);
      onDeviceChange({...device,model:chosen});setTested(chosen);setConnection("connected");
      onMessage("Local AI passed the short test and is selected for AI Talk, Summary and Organize.");
    } catch (error) {
      setTestError(error instanceof Error ? error.message : "Could not test the local model.");
    }
  });
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#30363d] bg-[#161b22] p-3">
      <div className="flex min-w-0 items-center gap-3"><span className={`shrink-0 rounded-lg p-2 ${connection==="connected"?"bg-[#238636]/20 text-[#3fb950]":connection==="failed"?"bg-[#da3633]/15 text-[#ff7b72]":"bg-[#1f6feb]/15 text-[#79c0ff]"}`}>{connection==="failed"?<WifiOff size={19}/>:<Wifi size={19}/>}</span><div className="min-w-0"><p className="text-sm font-semibold">{connection==="connected"?"Ollama is reachable":connection==="failed"?"Ollama not reachable":"Connect your computer"}</p><p className="text-xs text-[#8b949e]">{device.model?`Saved model: ${device.model}`:"No API key needed · runs on your device"}</p></div></div>
      <button type="button" className={button} disabled={!!busy} onClick={()=>void detect()}>{busy==="local-detect"?<LoaderCircle className="animate-spin" size={15}/>:<RefreshCw size={15}/>} {busy==="local-detect"?"Checking…":"Find installed models"}</button>
    </div>
    <div className="rounded-xl border border-[#30363d] p-4 space-y-3">
      <button type="button" onClick={()=>setExpanded(!expanded)} aria-expanded={expanded} aria-controls="local-setup-steps" className="flex w-full items-center justify-between gap-2 text-left"><span className="flex items-center gap-2 font-semibold"><Laptop size={18} className="text-[#79c0ff]"/> First-time setup</span><ChevronDown size={18} className={expanded?"rotate-180 transition-transform":"transition-transform"}/></button>
      {expanded&&<div id="local-setup-steps" className="space-y-5 pt-1">
        <div className="flex flex-wrap gap-2" aria-label="Choose your operating system">{(["windows","mac","linux"] as const).map(item=><button key={item} type="button" aria-pressed={os===item} onClick={()=>setOs(item)} className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium ${os===item?"border-[#58a6ff] bg-[#1f6feb]/15 text-[#79c0ff]":"border-[#30363d] text-[#8b949e] hover:bg-[#21262d]"}`}><Monitor size={14}/>{item==="windows"?"Windows":item==="mac"?"macOS":"Linux"}</button>)}</div>
        <Step number={1} title="Install Ollama"><p className="text-sm text-[#8b949e]">Ollama is the app that runs AI models locally. Already installed? Skip this step.</p><a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer" className={button}><Download size={15}/> Download Ollama ↗</a></Step>
        <Step number={2} title="Start Ollama with RepoPilot access" done={connection==="connected"}><p className="text-sm text-[#8b949e]">{os==="windows"?"Quit Ollama from the system tray (near the clock), then open PowerShell.":os==="mac"?"Quit Ollama from the menu bar, then open Terminal.":"If Ollama is already running as a system service, configure it or stop that service before opening Terminal."} Copy and run this command. Keep the terminal open.</p><Command key={os} value={commands[os]}/><p className="text-xs text-[#8b949e]">This allows RepoPilot to connect on your own computer, disables Ollama cloud features, and keeps the server on loopback.</p></Step>
        <Step number={3} title="Download a model (skip if you have one)" done={models.length>0}><p className="text-sm text-[#8b949e]">Open a second {os==="windows"?"PowerShell":"Terminal"} window. For a small starter model, run:</p><Command value={download}/><p className="text-xs text-[#8b949e]">Wait for the download to finish. You can also use any locally installed text model.</p></Step>
        <Step number={4} title="Return here and find your models" done={connection==="connected"&&models.length>0}><p className="text-sm text-[#8b949e]">Press the button below. If your browser requests local network access, choose Allow. Then select a model and test it.</p><button type="button" className={button} disabled={!!busy} onClick={()=>void detect()}><RefreshCw size={15} className={busy==="local-detect"?"animate-spin":""}/> Find installed models</button></Step>
      </div>}
    </div>
    <div className="space-y-3 rounded-lg border border-[#30363d] p-4">
      <h3 className="text-sm font-semibold text-[#f0f6fc]">Choose and test your model</h3>
      {models.length>0&&<div className="space-y-1.5"><label htmlFor="local-model-list" className="text-xs text-[#8b949e]">Installed on this computer</label><select id="local-model-list" className={field} value={models.some(m=>m.name===model)?model:""} onChange={e=>{setModel(e.target.value);setTested("");setTestError("");}} disabled={!!busy}><option value="" disabled>Select an installed model</option>{models.map(m=><option key={m.name} value={m.name}>{m.name}{m.size? ` · ${(m.size/1e9).toFixed(1)} GB`:""}</option>)}</select></div>}
      <label className="block space-y-1.5 text-sm text-[#c9d1d9]">{models.length?"Or enter a model name manually":"Local model name"}<input className={field} value={model} onChange={e=>{setModel(e.target.value);setTested("");setTestError("");}} placeholder="e.g. llama3.2" maxLength={200} disabled={!!busy} spellCheck={false}/></label>
      {!!size && size >= 8e9 && <p className="flex items-start gap-2 rounded-md border border-[#d29922]/30 bg-[#d29922]/5 p-3 text-xs leading-5 text-[#e3b341]"><AlertTriangle size={16} className="mt-0.5 shrink-0"/><span><strong>Large model · {(size/1e9).toFixed(1)} GB on disk.</strong> Running it also needs available RAM or GPU memory for the model and its context. If it fails to load, try a smaller or quantized model.</span></p>}
      <button type="button" className={primary} disabled={!!busy || !isLocalModel(chosen)} onClick={()=>void test()}>{busy==="local-test"?<LoaderCircle size={16} className="animate-spin"/>:<CheckCircle2 size={16}/>} {busy==="local-test"?"Testing model (this may take a few minutes)…":"Test and use local model"}</button>
      {tested===chosen&&tested&&<p role="status" className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-[#3fb950]"><CheckCircle2 size={16}/> Short test passed. Selected for all AI features; larger requests may need more memory.</p>}
      {testError&&<div className="min-w-0 space-y-3 rounded-lg border border-[#f85149]/30 bg-[#f85149]/5 p-3">
        <div role="alert" className="space-y-1"><p className="flex items-center gap-2 text-sm font-semibold text-[#ff7b72]"><AlertTriangle size={16} className="shrink-0"/> Model test failed</p><p className="break-words text-sm leading-6 text-[#ff7b72]">{testError}</p></div>
        <p className="text-xs leading-5 text-[#8b949e]">Open a second terminal on your computer and run the same model directly. If it fails there too, check the Ollama server terminal for the cause.</p>
        {isLocalModel(chosen)&&<Command key={chosen} value={'ollama run '+chosen+' "Reply with OK."'}/>}
        <p className="text-xs leading-5 text-[#8b949e]">Try a smaller starter model, then click Find installed models and test it.</p><Command value={download}/>
      </div>}
      <details className="text-sm text-[#8b949e]"><summary className="cursor-pointer font-medium text-[#79c0ff]">Having trouble connecting?</summary><ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-5"><li>Check that the setup terminal is still running.</li><li>If you see “address already in use”, quit the existing Ollama instance and run Step 2 again.</li><li>Allow local network access in your browser, if prompted. Try a regular desktop browser if the embedded browser cannot connect.</li><li>If there are no models, download one and click Find installed models again.</li><li>Use an installed local text model, not a cloud model. Larger models can take longer to respond.</li></ul></details>
    </div>
    <div className="flex items-start gap-2 rounded-lg border border-[#238636]/30 bg-[#238636]/5 p-3 text-xs leading-5 text-[#8b949e]"><ShieldCheck size={18} className="shrink-0 text-[#3fb950]"/><p><strong className="text-[#c9d1d9]">Local mode privacy:</strong> prompts go from your browser to Ollama on this computer, and workspace data stays in this browser. Use the setup command to disable Ollama cloud features. GitHub login and repository sync still use the internet.</p></div>
  </div>;
}
