"use client";

import { useEffect, useRef, useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import OllamaUsagePanel from "./ollama-usage-panel";

const endpoint = "/api/settings/ollama-key";

export default function OllamaKeySettings() {
  const input = useRef<HTMLInputElement>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load API key status.");
        setConfigured(data.configured === true);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(true);
          setMessage(reason instanceof Error ? reason.message : "Unable to load API key status.");
        }
      });
    return () => controller.abort();
  }, []);

  async function update(method: "PUT" | "DELETE") {
    if (busy) return;
    const apiKey = input.current?.value.trim() || "";
    if (input.current) input.current.value = "";
    if (method === "PUT" && !apiKey) { setError(true); setMessage("Enter your Ollama API key."); return; }
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const response = await fetch(endpoint, {
        method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify(method === "PUT" ? { apiKey } : {}),
        cache: "no-store", credentials: "same-origin",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update your key.");
      setConfigured(data.configured === true);
      setMessage(method === "PUT" ? "Your API key is connected securely." : "Your API key has been removed.");
    } catch (reason) {
      setError(true);
      setMessage(reason instanceof Error ? reason.message : "Unable to update your key.");
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-xl border border-[#30363d] bg-[#0d1117] p-5" aria-labelledby="ollama-key-heading">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#238636]/15 text-[#3fb950]"><KeyRound size={20}/></div>
        <div className="min-w-0 flex-1">
          <h2 id="ollama-key-heading" className="font-semibold text-[#f0f6fc]">Ollama Cloud API key</h2>
          <p className="mt-1 text-sm text-[#8b949e]">Use your own Ollama account for AI Talk, summaries and repository organization. Your Ollama account limits and billing apply.</p>
          <p className="mt-3 flex items-center gap-2 text-sm text-[#c9d1d9]">
            <ShieldCheck size={16} className={configured ? "text-[#3fb950]" : "text-[#8b949e]"}/>
            {configured === null ? "Status unavailable or loading" : configured ? "Connected · ••••••••••••" : "Not connected"}
          </p>
          <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void update("PUT"); }} autoComplete="off">
            <label htmlFor="ollama-key" className="block text-sm font-medium text-[#c9d1d9]">{configured ? "Replacement API key" : "Your API key"}</label>
            <input ref={input} id="ollama-key" type="password" autoComplete="new-password" spellCheck={false} autoCapitalize="none" maxLength={512} required disabled={busy} placeholder="Enter your Ollama Cloud API key" className="w-full max-w-lg rounded-md border border-[#30363d] bg-[#161b22] px-3 py-2 text-sm text-[#f0f6fc] focus:outline-none focus:ring-2 focus:ring-[#58a6ff]"/>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="rounded-md border border-[#238636] bg-[#238636]/20 px-3 py-2 text-sm font-medium text-[#3fb950] hover:bg-[#238636]/30 disabled:opacity-50">{busy ? "Working…" : configured ? "Replace key" : "Verify and save key"}</button>
              {configured && <button type="button" disabled={busy} onClick={() => void update("DELETE")} className="rounded-md border border-[#da3633]/60 px-3 py-2 text-sm text-[#ff7b72] hover:bg-[#da3633]/10 disabled:opacity-50">Remove key</button>}
              <a href="https://ollama.com/settings/keys" target="_blank" rel="noopener noreferrer" className="rounded-md border border-[#30363d] px-3 py-2 text-sm text-[#79c0ff]">Get an API key ↗</a>
            </div>
          </form>
          {message && <p role={error ? "alert" : "status"} className={`mt-3 text-sm ${error ? "text-[#ff7b72]" : "text-[#3fb950]"}`}>{message}</p>}
          <p className="mt-4 max-w-2xl text-xs leading-5 text-[#8b949e]">Keys are encrypted on the server and are never returned to this page. Repository context is sent to Ollama Cloud when you use AI. Removing a key here does not revoke it at Ollama; revoke it there if it may have been exposed.</p>
        </div>
      </div>
      {configured === true && !busy && <OllamaUsagePanel />}
    </section>
  );
}
