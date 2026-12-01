"use client";

import { useEffect, useState } from "react";
import { BarChart3, RefreshCw } from "lucide-react";
import { requestShare, type OllamaUsageSnapshot, type UsageRange } from "@/lib/ai/ollama-usage";

const usd = (value: number | null | undefined) => value == null ? "Unavailable" : new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
}).format(value);
const number = (value: number | null | undefined) => value == null ? "Unavailable" : value.toLocaleString();
const pct = (value: number) => value.toFixed(1).replace(/\.0$/, "") + "%";
const time = (value: string | null) => value ? new Date(value).toLocaleString() : "Unavailable";

function Progress({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium text-[#f0f6fc]">{label}</span><span className="font-medium text-[#79c0ff]">{value === null ? "N/A" : pct(value) + " used"}</span></div>
    {value !== null && <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#30363d]" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}><div className={`h-full rounded-full ${value >= 90 ? "bg-[#f85149]" : value >= 70 ? "bg-[#d29922]" : "bg-[#3fb950]"}`} style={{ width: `${value}%` }}/></div>}
    <p className="mt-2 text-xs leading-5 text-[#8b949e]">{detail}</p>
  </div>;
}

export default function OllamaUsagePanel() {
  const [range, setRange] = useState<UsageRange>("7d");
  const [snapshot, setSnapshot] = useState<OllamaUsageSnapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [nextRefresh, setNextRefresh] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const load = async () => {
      if (controller.signal.aborted || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      setLoading(true);
      setNextRefresh(Date.now() + 15000);
      setNow(Date.now());
      setError("");
      try {
        const response = await fetch(`/api/settings/ollama-usage?range=${range}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
          credentials: "same-origin", cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Ollama reporting is unavailable.");
        if (!controller.signal.aborted) setSnapshot(data);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Ollama reporting is unavailable.");
      } finally {
        inFlight = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    const poll = window.setInterval(() => void load(), 60000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { controller.abort(); window.clearInterval(poll); window.clearInterval(clock); };
  }, [range, refresh]);

  const balance = snapshot?.balance;
  const included = balance?.included;
  const usage = snapshot?.range === range ? snapshot.usage : null;
  const models = usage?.models || [];
  const rows = [...models, ...(usage?.remainder ? [{ model: "Other models", ...usage.remainder }] : [])];

  return <section className="mt-6 border-t border-[#30363d] pt-5" aria-labelledby="ollama-usage-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 id="ollama-usage-heading" className="flex items-center gap-2 font-semibold text-[#f0f6fc]"><BarChart3 size={18} className="text-[#79c0ff]"/> Cloud models &amp; usage</h3>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[#8b949e]">Live Ollama account data, not just RepoPilot requests. Usage may include other apps and keys on your Ollama account, and can be delayed.</p>
      </div>
      <button type="button" onClick={() => setRefresh(value => value + 1)} disabled={loading || now < nextRefresh} className="inline-flex items-center gap-2 rounded-md border border-[#30363d] px-3 py-2 text-xs text-[#c9d1d9] hover:bg-[#21262d] disabled:opacity-50"><RefreshCw size={13} className={loading ? "animate-spin" : ""}/> {loading ? "Loading…" : "Refresh"}</button>
    </div>
    <div className="mt-4 rounded-lg border border-[#30363d] bg-[#161b22] p-3 text-xs leading-5">
      <p className="font-medium text-[#f0f6fc]">Free vs paid</p>
      <p className="mt-1 text-[#8b949e]"><span className="font-medium text-[#3fb950]">Local models:</span> free to run on your own hardware (not connected to this cloud deployment). <span className="font-medium text-[#e3b341]">Cloud models:</span> metered per token; included plan credits or purchased credits pay for usage. A listed model is not a guarantee of free access. Ollama does not report your subscription name or per-model entitlement in these API responses.</p>
      <div className="mt-2 flex flex-wrap gap-3"><a href="https://ollama.com/pricing" target="_blank" rel="noopener noreferrer" className="text-[#79c0ff] underline">Official plans &amp; model rates ↗</a><a href="https://ollama.com/settings" target="_blank" rel="noopener noreferrer" className="text-[#79c0ff] underline">Ollama account ↗</a></div>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-[#ff7b72]">{error}{snapshot ? " Showing last available data." : ""}</p>}
    {snapshot?.unavailable.length ? <p role="status" className="mt-3 text-xs text-[#e3b341]">Unavailable from Ollama: {snapshot.unavailable.join(", ")}. Missing values are not estimated.</p> : null}
    {snapshot && <p className="mt-3 text-xs text-[#8b949e]">Last checked: {time(snapshot.fetchedAt)} · Refreshes every minute while open</p>}

    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {included?.kind === "monthly" && <Progress label="Included monthly credits" value={included.usedPercent} detail={included.allowanceUsd === 0 ? "No included credits reported. Purchased credits may be required." : `${usd(included.remainingUsd)} remaining of ${usd(included.allowanceUsd)} · Resets ${time(included.resetsAt)}`}/>}
      {included?.kind === "legacy" && <>
        <Progress label="Legacy session limit" value={included.session.usedPercent} detail={`Resets ${time(included.session.resetsAt)}`}/>
        <Progress label="Legacy weekly limit" value={included.weekly.usedPercent} detail={`Resets ${time(included.weekly.resetsAt)}`}/>
      </>}
      {!included && <Progress label="Included credits" value={null} detail="Ollama has not reported a credit allowance or usage limit."/>}
      <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-3"><p className="text-sm font-medium text-[#f0f6fc]">Purchased credits remaining</p><p className="mt-2 text-xl font-semibold text-[#f0f6fc]">{usd(balance?.purchasedUsd)}</p><p className="mt-1 text-xs text-[#8b949e]">Provider-reported balance</p></div>
    </div>

    <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-[#f0f6fc]">Account usage by model</h4>
      <label className="flex items-center gap-2 text-xs text-[#8b949e]">Time range <select value={range} onChange={event => setRange(event.target.value as UsageRange)} className="rounded-md border border-[#30363d] bg-[#161b22] px-2 py-1.5 text-[#f0f6fc]"><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option></select></label>
    </div>
    {usage ? <>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Requests", number(usage.totals.requests)], ["Usage value", usd(usage.totals.usageUsd)],
          ["Input tokens", number(usage.totals.inputTokens)], ["Output tokens", number(usage.totals.outputTokens)],
        ].map(([label, value]) => <div key={label} className="rounded-md border border-[#30363d] bg-[#161b22] p-3"><p className="text-xs text-[#8b949e]">{label}</p><p className="mt-1 break-all text-sm font-semibold text-[#f0f6fc]">{value}</p></div>)}
      </div>
      <p className="mt-2 text-xs text-[#8b949e]">Usage value includes usage covered by included or purchased credits, not necessarily an extra charge. Legacy plans may report requests only.</p>
      {rows.length ? <div className="mt-3 overflow-x-auto rounded-lg border border-[#30363d]"><table className="w-full min-w-[595px] text-left text-xs"><thead className="bg-[#161b22] text-[#8b949e]"><tr>{["Model", "Billing", "Requests", "Request share", "Usage value", "Input / output tokens"].map(label => <th key={label} className="p-3 font-medium">{label}</th>)}</tr></thead><tbody>{rows.map((row, index) => {
        const share = requestShare(row.requests, usage.totals.requests);
        return <tr key={row.model + index} className="border-t border-[#30363d] text-[#c9d1d9]"><td className="max-w-48 break-words p-3 font-medium text-[#f0f6fc]">{row.model}</td><td className="p-3 text-[#e3b341]">Paid / credits</td><td className="p-3">{number(row.requests)}</td><td className="p-3">{share === null ? "N/A" : pct(share)}</td><td className="p-3 tabular-nums">{usd(row.usageUsd)}</td><td className="p-3 tabular-nums">{number(row.inputTokens)} / {number(row.outputTokens)}</td></tr>;
      })}</tbody></table></div> : <p className="mt-3 rounded-lg border border-dashed border-[#30363d] p-4 text-xs text-[#8b949e]">No per-model usage reported for this range.</p>}
      <p className="mt-2 text-xs text-[#8b949e]">Request share is a model&apos;s proportion of recorded requests, not its quota remaining.</p>
    </> : <p className="mt-3 text-xs text-[#8b949e]">{loading ? "Loading account usage…" : "Account usage is unavailable."}</p>}

    <div className="mt-5 rounded-lg border border-[#30363d] p-3">
      <h4 className="text-sm font-semibold text-[#f0f6fc]">Available cloud model catalog</h4>
      <p className="mt-1 text-xs text-[#8b949e]">RepoPilot preferred model: <span className="font-medium text-[#c9d1d9]">{snapshot?.preferredModel || "Automatic selection / fallback"}</span>. The actual model used is reflected in AI results and the account usage above.</p>
      {snapshot?.catalog?.length ? <ul className="mt-3 grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">{snapshot.catalog.map(model => <li key={model} className="flex items-start justify-between gap-2 rounded-md bg-[#161b22] px-2 py-1.5 text-xs"><span className="break-all text-[#c9d1d9]">{model}</span><span className="shrink-0 text-[#e3b341]">Paid / credits</span></li>)}</ul> : <p className="mt-3 text-xs text-[#8b949e]">{snapshot?.catalog ? "No models listed." : "Model catalog unavailable."}</p>}
    </div>
  </section>;
}
