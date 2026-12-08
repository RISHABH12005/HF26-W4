"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertCircle, BarChart3, ArrowDown, ArrowLeft, BookOpen, Bot, Check, CheckCircle2, ChevronDown, ChevronRight, Copy,
  CircleDot, Clock3, ExternalLink, FolderGit2,
  GitBranch, Github, LayoutDashboard, ListTodo, LoaderCircle, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw,
  Search, Send, Settings2, ShieldAlert, Sparkles, Star, Trash2, X,
} from "lucide-react";
import { deviceComplete, deviceOrganize, loadDeviceEngineeringEvidence, readDevice, readDeviceSettings, writeDevice, deviceKey, type DeviceSettings } from "@/lib/ai/device-ai";
import { ANALYSIS_VERSION, PORTFOLIO_BATCH_SIZE, evidenceCoverage, summaryPrompt } from "@/lib/ai/engineering-analysis";
import { attachChatEvidence, buildChatMessages, CHAT_QUESTION_LIMIT, retrievalQuestion, splitChatReply } from "@/lib/ai/chat-grounding";
import { HEALTH_CHECK_VERSION, type CheckState } from "@/lib/engineering/health-check";
import { normalizeOrganizationMode, resetOrganizationStatuses, type OrganizationMode } from "@/lib/workspace/organization-state";
import { SIDEBAR_WIDTH, decodeSidebarPreference, encodeSidebarPreference, sidebarPreferenceKey } from "@/lib/ui/sidebar-preference";
import { parseChatMarkdown } from "@/lib/ui/chat-markdown";
import { PROVIDERS, type ConnectionStatus } from "@/lib/ai/provider-types";
import GithubGraph from "@/components/dashboard/github-graph";
import { portfolioSignature, restorePortfolio, runPortfolio, type PortfolioCheckpoint } from "@/lib/ai/portfolio-run";
import type { EngineeringSuggestion } from "@/lib/ai/engineering-analysis";
import OllamaKeySettings from "@/components/settings/ollama-key-settings";
import type { ProjectStatus, Repository, RepositoryImportResponse } from "@/types/github/repository";

type AiRepositorySummary = { summary: string; model: string; generatedAt: string; source: string; analysisVersion?: string; limitations?: string[]; error?: string };
type AiProjectSuggestion = { id: number; status: ProjectStatus; priority: number; reason: string; confidence?: string; coverage?: string; source?: "ai" | "evidence-only" };
type AiOrganization = { projects: AiProjectSuggestion[]; model: string; generatedAt: string; analysisVersion?: string };
type RepositoryAssessment = { status: ProjectStatus; confidence: string; assessedAt: string; evidence: Array<{ kind: string; detail: string; url?: string; observedAt?: string; label?: string; state?: CheckState; action?: string }>; limitations?: string[]; healthVersion?: string; repositoryId?: number; error?: string };
const STATUS_OPTIONS: ProjectStatus[] = ["Not assessed", "Needs review", "In progress", "Needs attention", "Completed", "On hold"];
const STATUS_STYLES: Record<ProjectStatus, string> = {
  "Not assessed": "border-[#6e7681]/60 bg-[#6e7681]/10 text-[#aab2bd]",
  "Needs review": "border-[#8957e5]/60 bg-[#8957e5]/12 text-[#d2a8ff]",
  "In progress": "border-[#1f6feb]/70 bg-[#1f6feb]/12 text-[#79c0ff]",
  "Needs attention": "border-[#da3633]/65 bg-[#da3633]/12 text-[#ff7b72]",
  Completed: "border-[#238636]/65 bg-[#238636]/12 text-[#3fb950]",
  "On hold": "border-[#9e6a03]/65 bg-[#9e6a03]/12 text-[#e3b341]",
};
const STATUS_DOT_STYLES: Record<ProjectStatus, string> = {
  "Not assessed": "bg-[#8b949e]",
  "Needs review": "bg-[#a371f7]",
  "In progress": "bg-[#58a6ff]",
  "Needs attention": "bg-[#f85149]",
  Completed: "bg-[#3fb950]",
  "On hold": "bg-[#d29922]",
};
const navItems = [
  { label: "Dashboard", icon: LayoutDashboard, path:"/dashboard" },
  { label: "AI Talk", icon: Sparkles, path:"/ai-talk" },
  { label: "Graph", icon: BarChart3, path:"/graph" },
  { label: "Settings", icon: Settings2, path:"/settings" },
];


function renderInlineMarkdown(value: string): React.ReactNode[] {
  const pattern = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|\`[^\`]+\`)/g;
  const parts = value.split(pattern).filter(Boolean);
  return parts.map((part, index) => {
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link) return <a key={index} href={link[2]} target="_blank" rel="noreferrer" className="text-[#79c0ff] underline decoration-[#79c0ff]/40 underline-offset-2 hover:decoration-[#79c0ff]">{link[1]}</a>;
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) return <strong key={index} className="font-semibold text-[#f0f6fc]">{part.slice(2,-2)}</strong>;
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) return <em key={index}>{part.slice(1,-1)}</em>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-[#30363d] px-1.5 py-0.5 font-mono text-[0.9em] text-[#e6edf3]">{part.slice(1,-1)}</code>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function MarkdownContent({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let paragraph: string[] = [];
  let listItems: string[] = [];
  let listType: "ul" | "ol" | null = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(<p key={`p-${blocks.length}`} className="my-3 leading-7 text-[#d1d9e0]">{renderInlineMarkdown(paragraph.join(" "))}</p>);
    paragraph = [];
  };
  const flushList = () => {
    if (!listItems.length || !listType) return;
    const items = listItems.map((item, index) => <li key={index} className="pl-1 leading-7 text-[#d1d9e0]">{renderInlineMarkdown(item)}</li>);
    blocks.push(listType === "ol"
      ? <ol key={`ol-${blocks.length}`} className="my-3 list-decimal space-y-1 pl-6 marker:text-[#8b949e]">{items}</ol>
      : <ul key={`ul-${blocks.length}`} className="my-3 list-disc space-y-1 pl-6 marker:text-[#8b949e]">{items}</ul>);
    listItems = [];
    listType = null;
  };
  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line) { flushParagraph(); flushList(); return; }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length;
      const className = level === 1 ? "mt-5 mb-2 text-lg font-semibold text-[#f0f6fc]" : level === 2 ? "mt-5 mb-2 text-base font-semibold text-[#f0f6fc]" : "mt-4 mb-1.5 text-sm font-semibold text-[#e6edf3]";
      blocks.push(level === 1
        ? <h3 key={`h-${blocks.length}`} className={className}>{renderInlineMarkdown(heading[2])}</h3>
        : <h4 key={`h-${blocks.length}`} className={className}>{renderInlineMarkdown(heading[2])}</h4>);
      return;
    }
    const unordered = line.match(/^(?:[-*+]\s+)(.+)$/);
    const ordered = line.match(/^\d+[.)]\s+(.+)$/);
    const nextType = unordered ? "ul" : ordered ? "ol" : null;
    if (nextType) {
      flushParagraph();
      if (listType && listType !== nextType) flushList();
      listType = nextType;
      listItems.push((unordered || ordered)![1]);
      return;
    }
    flushList();
    paragraph.push(line);
  });
  flushParagraph(); flushList();
  return <div className="break-words text-sm">{blocks}</div>;
}

function ChatMarkdown({content}:{content:string}) {
  return <div className="ai-talk-markdown min-w-0 text-sm leading-relaxed text-[#d1d9e0]">{parseChatMarkdown(content).map((block,index)=>{
    if(block.kind==="heading")return <h3 key={index} className={block.level<=2?"text-base font-semibold text-[#f0f6fc]":"text-sm font-semibold text-[#e6edf3]"}>{renderInlineMarkdown(block.text)}</h3>;
    if(block.kind==="code")return <div key={index} className="overflow-hidden rounded-lg border border-[#30363d] bg-[#090d13]"><div className="border-b border-[#30363d] px-3 py-1.5 font-mono text-[11px] text-[#8b949e]">{block.language||"Code"}</div><pre className="max-h-96 overflow-auto whitespace-pre p-3 font-mono text-xs leading-5 text-[#e6edf3]"><code>{block.text}</code></pre></div>;
    if(block.kind==="table")return <div key={index} className="overflow-x-auto rounded-lg border border-[#30363d]"><table className="w-full border-collapse text-left text-xs leading-5"><thead className="bg-[#21262d] text-[#f0f6fc]"><tr>{block.headers.map((cell,i)=><th key={i} className="border-b border-[#30363d] px-3 py-2 font-semibold">{renderInlineMarkdown(cell)}</th>)}</tr></thead><tbody>{block.rows.map((row,i)=><tr key={i} className="border-b border-[#30363d] last:border-0">{block.headers.map((_,j)=><td key={j} className="px-3 py-2 align-top">{renderInlineMarkdown(row[j]||"")}</td>)}</tr>)}</tbody></table></div>;
    if(block.kind==="list"){
      const List=block.ordered?"ol":"ul";
      return <List key={index} className={`space-y-1 pl-5 marker:text-[#8b949e] ${block.ordered?"list-decimal":"list-disc"}`}>{block.items.map((item,i)=><li key={i} value={item.number} style={{marginLeft:item.indent*14}} className="pl-0.5">{renderInlineMarkdown(item.text)}</li>)}</List>;
    }
    if(block.kind==="quote")return <blockquote key={index} className="whitespace-pre-wrap border-l-2 border-[#8957e5]/60 pl-3 text-[#8b949e]">{renderInlineMarkdown(block.text)}</blockquote>;
    if(block.kind==="rule")return <hr key={index} className="border-[#30363d]"/>;
    return <p key={index} className="whitespace-pre-line">{renderInlineMarkdown(block.text)}</p>;
  })}</div>;
}

function relativeDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

const HEALTH_STYLES: Record<CheckState, {label:string; color:string}> = {
  attention:{label:"Attention",color:"text-[#ff7b72] bg-[#da3633]/10 border-[#da3633]/35"},
  review:{label:"Review",color:"text-[#e3b341] bg-[#d29922]/10 border-[#d29922]/35"},
  observed:{label:"Observed",color:"text-[#79c0ff] bg-[#1f6feb]/10 border-[#1f6feb]/35"},
  unknown:{label:"Unknown",color:"text-[#8b949e] bg-[#21262d] border-[#30363d]"},
};

function HealthAssessmentPanel({assessment,onApply,onDismiss,canApply}:{assessment:RepositoryAssessment;onApply:()=>void;onDismiss:()=>void;canApply:boolean}) {
  const current=assessment.healthVersion===HEALTH_CHECK_VERSION;
  const checks=assessment.evidence;
  const counts={attention:checks.filter(c=>c.state==="attention").length,review:checks.filter(c=>c.state==="review").length,observed:checks.filter(c=>c.state==="observed").length,unknown:checks.filter(c=>c.state==="unknown").length};
  const ordered=[...checks].sort((a,b)=>["attention","review","unknown","observed"].indexOf(a.state||"unknown")-["attention","review","unknown","observed"].indexOf(b.state||"unknown"));
  return <section aria-label="Repository engineering health check" className="w-full rounded-lg border border-[#30363d] bg-[#010409] p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="flex items-center gap-2 text-sm font-semibold text-[#e6edf3]"><ShieldAlert size={15} className="text-[#79c0ff]"/> {current?"Engineering health check":"Repository assessment"}</h3><p className="mt-1 text-xs text-[#8b949e]">GitHub evidence · No AI · Checked {relativeDate(assessment.assessedAt)}</p></div>
      <button type="button" aria-label="Dismiss assessment" title="Dismiss assessment" onClick={onDismiss} className="rounded-md p-1.5 text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"><X size={16}/></button>
    </div>
    {assessment.error?<p role="alert" className="mt-3 text-sm text-[#ff7b72]">{assessment.error}</p>:<>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#30363d] bg-[#0d1117] px-3 py-2.5">
        <div><p className="text-xs text-[#8b949e]">Suggested project status</p><div className="mt-1 flex flex-wrap items-center gap-2"><StatusPill status={assessment.status}/><span className="text-xs text-[#8b949e]">{assessment.confidence} confidence</span></div></div>
        <button type="button" disabled={!canApply||assessment.status==="Not assessed"} onClick={onApply} title="Save suggested status to manual organization" className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-[#238636] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2ea043] disabled:cursor-not-allowed disabled:opacity-50"><Check size={13}/> Apply status</button>
      </div>
      {current?<div className="mt-3 flex flex-wrap gap-2 text-xs">{(Object.keys(counts) as CheckState[]).map(state=><span key={state} className={`rounded-md border px-2 py-1 ${HEALTH_STYLES[state].color}`}>{counts[state]} {HEALTH_STYLES[state].label.toLowerCase()}</span>)}</div>:<p className="mt-3 text-xs text-[#8b949e]">Previous assessment. Run Assess again for the expanded engineering checks.</p>}
      {ordered.length>0&&<details className="mt-3 border-t border-[#21262d] pt-3" open={counts.attention>0||counts.review>0}>
        <summary className="cursor-pointer text-xs font-semibold text-[#c9d1d9]">View {ordered.length} {current?"engineering checks":"evidence items"}</summary>
        <div className="mt-2 grid gap-2 md:grid-cols-2">{ordered.map((check,index)=>{
          const style=check.state?HEALTH_STYLES[check.state]:undefined;
          return <article key={index} className="min-w-0 rounded-md border border-[#21262d] bg-[#0d1117] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5"><h4 className="text-xs font-medium text-[#c9d1d9]">{check.label||check.kind.replaceAll("_"," ")}</h4>{style&&<span className={`rounded border px-1.5 py-0.5 text-[10px] ${style.color}`}>{style.label}</span>}</div>
            <p className="mt-1 break-words text-xs leading-5 text-[#8b949e]">{check.url?<a href={check.url} target="_blank" rel="noreferrer" className="text-[#79c0ff] hover:underline">{check.detail}</a>:check.detail}</p>
            {check.action&&<p className="mt-1 text-xs leading-5 text-[#c9d1d9]">{check.action}</p>}
          </article>;
        })}</div>
      </details>}
      {assessment.limitations?.length?<details className="mt-3 text-xs text-[#8b949e]"><summary className="cursor-pointer text-[#8b949e]">Scope & limitations</summary><ul className="mt-2 list-disc space-y-1 pl-4">{assessment.limitations.map((item,i)=><li key={i}>{item}</li>)}</ul></details>:null}
    </>}
  </section>;
}

function StatusPill({ status }: { status: ProjectStatus }) {
  const Icon = status === "Completed" ? CheckCircle2 : status === "Needs attention" ? ShieldAlert : status === "In progress" ? CircleDot : status === "On hold" ? Clock3 : CircleDot;
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLES[status]}`}><Icon size={12} />{status}</span>;
}

function StatusSelector({
  status,
  repositoryName,
  onChange,
}: {
  status: ProjectStatus;
  repositoryName: string;
  onChange: (status: ProjectStatus) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, STATUS_OPTIONS.indexOf(status)));
  const rootRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, activeIndex]);

  return (
    <div ref={rootRef} className="relative inline-flex max-w-full max-sm:col-span-2 max-sm:w-full">
      <button
        type="button"
        aria-label={"Change status for " + repositoryName}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={"Change status: " + status}
        onClick={() => {
          setActiveIndex(Math.max(0, STATUS_OPTIONS.indexOf(status)));
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={"inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border px-2.5 max-sm:w-full max-sm:justify-between sm:min-h-9 py-1.5 text-xs font-semibold shadow-sm transition duration-150 hover:-translate-y-px hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8957e5]/70 focus-visible:ring-offset-1 focus-visible:ring-offset-[#0d1117] " + STATUS_STYLES[status]}
      >
        <span aria-hidden="true" className={"h-2 w-2 shrink-0 rounded-full " + STATUS_DOT_STYLES[status]} />
        <span className="truncate">{status}</span>
        <ChevronDown size={13} className={"shrink-0 opacity-80 transition-transform duration-150 " + (open ? "rotate-180" : "")} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={"Choose status for " + repositoryName}
          className="absolute right-0 top-[calc(100%+7px)] z-40 w-52 max-sm:left-0 max-sm:w-full overflow-hidden rounded-xl border border-[#3d444d] bg-[#161b22] p-1.5 shadow-[0_16px_42px_rgba(0,0,0,.55)]"
        >
          <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[#8b949e]">Set project status</p>
          {STATUS_OPTIONS.map((option, index) => {
            const selected = option === status;
            return (
              <button
                key={option}
                ref={(element) => { optionRefs.current[index] = element; }}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={activeIndex === index ? 0 : -1}
                onMouseEnter={() => setActiveIndex(index)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setActiveIndex((current) => (current + 1) % STATUS_OPTIONS.length);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setActiveIndex((current) => (current - 1 + STATUS_OPTIONS.length) % STATUS_OPTIONS.length);
                  } else if (event.key === "Home") {
                    event.preventDefault();
                    setActiveIndex(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    setActiveIndex(STATUS_OPTIONS.length - 1);
                  }
                }}
                onClick={() => {
                  onChange(option);
                  setActiveIndex(index);
                  setOpen(false);
                }}
                className={"flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8957e5] " + (selected ? STATUS_STYLES[option] + " bg-white/[.04]" : "text-[#c9d1d9] hover:bg-[#21262d]")}
              >
                <span aria-hidden="true" className={"h-2.5 w-2.5 shrink-0 rounded-full " + STATUS_DOT_STYLES[option]} />
                <span className="min-w-0 flex-1">{option}</span>
                {selected && <Check size={13} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function RepoPilotDashboard() {
  const pathname = usePathname();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All projects");
  const [username, setUsername] = useState("");
  const [device, setDevice] = useState<DeviceSettings>({mode:"api",model:""});
  const [deviceAccount,setDeviceAccount] = useState("");
  const changeDevice = (settings: DeviceSettings) => {
    if (!username) throw new Error("Wait for GitHub to finish loading.");
    if (workspaceClearing || organizing || summarizingId !== null || aiChatSending) throw new Error("Wait for the current workspace action to finish before switching modes.");
    if (device.mode === "api" && settings.mode !== device.mode && workspaceHydrated && workspaceSaveStatus === "saving") throw new Error("Wait for your workspace to finish saving.");
    if (device.mode === "local" && settings.mode !== device.mode && workspaceHydrated) writeDevice(username,"workspace",{...buildWorkspacePayload(),aiUsage});
    writeDevice(username,"settings",settings);
    if (settings.mode !== device.mode) {setWorkspaceHydrated(false);setAiChatMessages([]);}
    setDevice(settings);
  };
  useEffect(()=>{setDevice(readDeviceSettings(username));setDeviceAccount(username);},[username]);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastSynced, setLastSynced] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState("Overview");
  const [activePanel, setActivePanel] = useState<"help" | "notifications" | "activity" | "settings" | null>(null);
  const [activity, setActivity] = useState<Array<{ id: string; message: string; time: string }>>([]);
  const [assessments, setAssessments] = useState<Record<number, RepositoryAssessment>>({});
  const [assessingId, setAssessingId] = useState<number | null>(null);
  const [githubUser, setGithubUser] = useState<{ login: string; avatarUrl?: string | null } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [aiSummaries, setAiSummaries] = useState<Record<number, AiRepositorySummary>>({});
  const [summarizingId, setSummarizingId] = useState<number | null>(null);
  const [organizationMode, setOrganizationMode] = useState<OrganizationMode>("manual");
  const [aiOrganization, setAiOrganization] = useState<AiOrganization | null>(null);
  const [organizing, setOrganizing] = useState(false);
  const [organizationProgress, setOrganizationProgress] = useState({done:0,total:0});
  const [organizationError, setOrganizationError] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarWidth=sidebarCollapsed?SIDEBAR_WIDTH.collapsed:SIDEBAR_WIDTH.expanded;
  const mobileMenuTriggerRef=useRef<HTMLButtonElement>(null);
  const mobileMenuCloseRef=useRef<HTMLButtonElement>(null);
  const sidebarRef=useRef<HTMLElement>(null);
  const sidebarAccount=(githubUser?.login||username).toLowerCase();
  useLayoutEffect(()=>{
    if(!sidebarAccount)return;
    try {setSidebarCollapsed(decodeSidebarPreference(localStorage.getItem(sidebarPreferenceKey(sidebarAccount))));}
    catch {setSidebarCollapsed(false);}
    try {setAiSidebarOpen(localStorage.getItem(`repopilot-ai-sidebar:${sidebarAccount.toLowerCase()}`)==="true");}
    catch {setAiSidebarOpen(false);}
  },[sidebarAccount]);
  useEffect(()=>{
    const media=window.matchMedia("(min-width: 1024px)");
    const onResize=()=>{if(media.matches)setMobileMenuOpen(false);};
    media.addEventListener("change",onResize);
    return ()=>media.removeEventListener("change",onResize);
  },[]);
  useEffect(()=>{
    if(!mobileMenuOpen)return;
    const oldOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    mobileMenuCloseRef.current?.focus();
    const handleKey=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){event.preventDefault();setMobileMenuOpen(false);requestAnimationFrame(()=>mobileMenuTriggerRef.current?.focus());}
      if(event.key==="Tab"){
        const controls=Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]")||[]).filter(el=>el.getClientRects().length>0);
        if(!controls.length)return;
        const first=controls[0],last=controls[controls.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    };
    document.addEventListener("keydown",handleKey);
    return ()=>{document.body.style.overflow=oldOverflow;document.removeEventListener("keydown",handleKey);};
  },[mobileMenuOpen]);
  const [aiChatWidth, setAiChatWidth] = useState(460);
  const [aiSidebarOpen, setAiSidebarOpen] = useState(false);
  const [aiChatRepositoryId, setAiChatRepositoryId] = useState<number | null>(null);
  const [aiRepoPickerOpen, setAiRepoPickerOpen] = useState(false);
  const [aiRepoSearch, setAiRepoSearch] = useState("");
  const [aiChatMessages, setAiChatMessages] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [aiChatInput, setAiChatInput] = useState("");
  const [aiChatSending, setAiChatSending] = useState(false);
  const [aiChatHistoryLoading, setAiChatHistoryLoading] = useState(false);
  const [aiChatError, setAiChatError] = useState("");
  const [chatConnection, setChatConnection] = useState<ConnectionStatus | null>(null);
  const [chatConnectionError, setChatConnectionError] = useState(false);
  const chatSharingConsent = useRef(new Set<string>());
  const chatOpen = aiSidebarOpen || pathname === "/ai-talk";
  useEffect(() => {
    if (!chatOpen || !username || deviceAccount !== username || device.mode !== "api") return;
    const controller = new AbortController();
    setChatConnection(null);
    setChatConnectionError(false);
    void fetch("/api/settings/ai?status=1", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not read connection");
        const data = await response.json() as ConnectionStatus;
        if (!controller.signal.aborted) setChatConnection(data);
      })
      .catch(() => { if (!controller.signal.aborted) setChatConnectionError(true); });
    return () => controller.abort();
  }, [chatOpen, username, deviceAccount, device.mode]);
  const [copiedChatIndex, setCopiedChatIndex] = useState<number | null>(null);
  const aiChatScrollRef = useRef<HTMLDivElement>(null);
  const aiChatLatestAnswerRef = useRef<HTMLDivElement>(null);
  const aiChatNearBottomRef = useRef(true);
  const aiChatPreviousCountRef = useRef(0);
  const [aiChatShowJump,setAiChatShowJump] = useState(false);
  const aiChatComposerRef = useRef<HTMLTextAreaElement>(null);
  const [aiUsage, setAiUsage] = useState({ total: 0, chats: 0, summaries: 0, organization: 0 });
  const [workspaceHydrated, setWorkspaceHydrated] = useState(false);
  const [workspaceSaveStatus, setWorkspaceSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [workspaceSaveError, setWorkspaceSaveError] = useState("");
  const [workspaceSaveRetry, setWorkspaceSaveRetry] = useState(0);
  const [workspaceClearing, setWorkspaceClearing] = useState(false);
  const workspaceSaveQueue = useRef<Promise<void>>(Promise.resolve());

  const buildWorkspacePayload = useCallback(() => ({
    activity: activity.slice(0, 50),
    aiSummaries,
    aiOrganization,
    assessments,
    workspace: {
      organizationMode,
      statuses: Object.fromEntries(repositories.map((repository) => [String(repository.id), repository.status])),
    },
  }), [activity, aiSummaries, aiOrganization, assessments, repositories, organizationMode]);

  useEffect(() => {
    if (!username || deviceAccount !== username) {
      setWorkspaceHydrated(false);
      return;
    }
    let active = true;
    setWorkspaceHydrated(false);
    setWorkspaceSaveStatus("idle");
    setWorkspaceSaveError("");
    void (async () => {
      try {
        type Saved = {
          exists?: boolean;
          error?: string;
          aiUsage?: Partial<typeof aiUsage>;
          activity?: typeof activity;
          aiSummaries?: Record<number, AiRepositorySummary>;
          aiOrganization?: AiOrganization | null;
          assessments?: Record<number, RepositoryAssessment>;
          workspace?: { organizationMode?: "manual" | "ai"; statuses?: Record<string, ProjectStatus>; aiChatMessages?: Array<{ role: "user" | "assistant"; content: string }> };
        };
        let saved: Saved;
        if (device.mode === "local") { saved = readDevice<Saved>(username,"workspace",{}); } else {
          const response = await fetch("/api/workspace", { cache: "no-store" });
          saved = await response.json() as Saved;
          if (!response.ok) throw new Error(saved.error || "Could not load saved workspace data.");
        }
        if (!active) return;
        const usage = saved.aiUsage || {};
        let organization = saved.aiOrganization && Array.isArray(saved.aiOrganization.projects) ? saved.aiOrganization : null;
        const statuses: Record<string, ProjectStatus> = { ...(saved.workspace?.statuses || {}) };
        if (saved.exists === false) {
          try {
            const legacyStatuses = JSON.parse(localStorage.getItem(`repopilot-statuses:${username.toLowerCase()}`) || "{}") as Record<string, ProjectStatus>;
            Object.assign(statuses, legacyStatuses);
            const legacyOrganization = JSON.parse(localStorage.getItem(`repopilot-ai-organization:${username.toLowerCase()}`) || "null") as AiOrganization | null;
            if (!organization && legacyOrganization && Array.isArray(legacyOrganization.projects)) organization = legacyOrganization;
          } catch { /* Ignore malformed legacy browser data and use the database defaults. */ }
        }
        setAiUsage({
          total: Number(usage.total) || 0,
          chats: Number(usage.chats) || 0,
          summaries: Number(usage.summaries) || 0,
          organization: Number(usage.organization) || 0,
        });
        setActivity(Array.isArray(saved.activity) ? saved.activity : []);
        setAiSummaries(saved.aiSummaries && typeof saved.aiSummaries === "object" ? saved.aiSummaries : {});
        setAiOrganization(organization);
        setOrganizationMode(normalizeOrganizationMode(saved.workspace?.organizationMode, Boolean(organization?.projects.length)));
        setOrganizationError("");
        setAssessments(saved.assessments && typeof saved.assessments === "object" ? saved.assessments : {});
        setRepositories((items) => items.map((repository) => ({
          ...repository,
          status: statuses[String(repository.id)] || (repository.archived ? "On hold" : "Not assessed"),
        })));
        // Repository chat history loads separately from the persistent chat-history API.
        setWorkspaceHydrated(true);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load saved workspace data.");
      }
    })();
    return () => { active = false; };
  }, [username, deviceAccount, device.mode]);

  useEffect(() => {
    if (!username || !workspaceHydrated || deviceAccount !== username) return;
    setWorkspaceSaveStatus("saving");
    let active = true;
    const timer = window.setTimeout(() => {
      setWorkspaceSaveError("");
      if (device.mode === "local") {
        try {writeDevice(username,"workspace",{...buildWorkspacePayload(),aiUsage});setWorkspaceSaveStatus("saved");}
        catch {setWorkspaceSaveStatus("error");setWorkspaceSaveError("Could not save on this device; browser storage may be full.");}
        return;
      }
      const payload = JSON.stringify(buildWorkspacePayload());
      workspaceSaveQueue.current = workspaceSaveQueue.current.catch(()=>{}).then(async () => {
        if (!active) return;
        await fetch("/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(30_000),
      }).then(async (response) => {
        const result = await response.json().catch(() => ({})) as { error?: string; errorCode?: string; errorDetail?: string };
        if (!response.ok) {
          const details = [result.error, result.errorCode, result.errorDetail].filter(Boolean).join(" — ");
          throw new Error(details || "Workspace save failed.");
        }
        const account = username.toLowerCase();
        localStorage.removeItem(`repopilot-ai-usage:${account}`);
        localStorage.removeItem(`repopilot-statuses:${account}`);
        localStorage.removeItem(`repopilot-ai-organization:${account}`);
        if (active) setWorkspaceSaveStatus("saved");
      }).catch((cause) => {
        if (!active) return;
        const message = cause instanceof Error ? cause.message : "Workspace save failed.";
        console.error("[workspace] Autosave failed:", cause);
        setWorkspaceSaveError(message);
        setWorkspaceSaveStatus("error");
      });
      });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [username, deviceAccount, device.mode, workspaceHydrated, buildWorkspacePayload, aiUsage, workspaceSaveRetry]);

  const clearAllWorkspaceData = async () => {
    if(!workspaceHydrated||workspaceClearing||workspaceSaveStatus==="saving"||organizing||summarizingId!==null||assessingId!==null||aiChatSending||aiChatHistoryLoading||signingOut||loading)return;
    const local=device.mode==="local";
    const scope=local?"this browser on this device":"your GitHub account’s cloud workspace";
    if(!window.confirm(`Permanently clear RepoPilot data in ${scope}? Project statuses, AI recommendations, summaries, assessments, chats, activity and usage history will be reset. GitHub repositories, your account, AI connection and other workspace mode will remain unchanged.`))return;
    setWorkspaceClearing(true);
    setWorkspaceSaveStatus("saving");
    setWorkspaceSaveError("");
    try {
      if(local){
        Object.keys(localStorage).filter(key=>key.startsWith(deviceKey(username,""))&&key!==deviceKey(username,"settings")&&key!==deviceKey(username,"organization-checkpoint:api")).forEach(key=>localStorage.removeItem(key));
      }else{
        await workspaceSaveQueue.current;
        const response=await fetch("/api/workspace",{method:"DELETE"});
        const result=await response.json().catch(()=>({})) as {error?:string};
        if(!response.ok)throw new Error(result.error||"Could not clear the saved workspace.");
        // Preserve navigation preferences, AI settings, local-mode data and other accounts.
        try {
          for(const kind of ["ai-usage","statuses","ai-organization"])localStorage.removeItem(`repopilot-${kind}:${username.toLowerCase()}`);
        }catch{/* Cloud reset has already succeeded. */}
      }
      clearOrganizationCheckpoint();
      setRepositories(resetOrganizationStatuses);
      setAiOrganization(null);
      setOrganizationMode("manual");
      setAiSummaries({});
      setAssessments({});
      setAiChatMessages([]);
      setAiChatInput("");
      setAiChatError("");
      setAiUsage({total:0,chats:0,summaries:0,organization:0});
      setActivity([]);
      setOrganizationError("");
      setQuery("");
      setFilter("All projects");
      setWorkspaceSaveStatus("saved");
    }catch(cause){
      setWorkspaceSaveError(cause instanceof Error?cause.message:"Could not clear the saved workspace.");
      setWorkspaceSaveStatus("error");
    }finally{setWorkspaceClearing(false);}
  };

  const navigateTo = (label: string) => {
    const routes: Record<string, string> = {
      "Dashboard": "/dashboard",
      "Repositories": "/repositories",
      "Work board": "/work-board",
      "Priorities": "/priorities",
      "Activity history": "/activity",
      "Graph": "/graph",
      "Settings": "/settings",
    };
    setMobileMenuOpen(false);
    router.push(routes[label] || "/dashboard");
  };

  useEffect(() => {
    const page = pathname === "/repositories" ? "Repositories"
      : pathname === "/work-board" ? "Work board"
      : pathname === "/priorities" ? "Priorities"
      : pathname === "/graph" ? "Graph"
      : pathname === "/activity" ? "Activity history"
      : pathname === "/settings" ? "Settings"
      : pathname === "/ai-talk" ? "AI Talk" : "Dashboard";
    setActiveNav(page);
    setFilter(page === "Work board" ? "In progress" : page === "Priorities" ? "Needs attention" : "All projects");
    if (page === "Dashboard") setQuery("");
  }, [pathname]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try {
      if (username && workspaceHydrated && device.mode === "local") {
        writeDevice(username,"workspace",{...buildWorkspacePayload(),aiUsage});
      } else if (username && workspaceHydrated) {
        await workspaceSaveQueue.current;
        const saveResponse = await fetch("/api/workspace", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildWorkspacePayload()),
        });
        if (!saveResponse.ok) throw new Error("Could not save your workspace before signing out. Please try again.");
      }
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Please try again.");
      setWorkspaceHydrated(false);
      setGithubUser(null);
      setRepositories([]);
      setUsername("");
      setAiChatMessages([]);
      setAiChatRepositoryId(null);
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign out failed.");
      setSigningOut(false);
    }
  };

  const importRepositories = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/repositories", { cache: "no-store" });
      const data = (await response.json()) as RepositoryImportResponse;
      if (!response.ok) {
        const retryAt = data.rateLimit?.retryAt ? ` Retry after ${new Date(data.rateLimit.retryAt).toLocaleTimeString()}.` : "";
        throw new Error((data.error || "Could not import repositories.") + retryAt);
      }
      setRepositories((current) => data.repositories.map((repository) => ({
        ...repository,
        status: current.find((item) => item.id === repository.id)?.status || (repository.archived ? "On hold" : "Not assessed"),
        note: "",
      })));
      setUsername(data.username);
      setLastSynced(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Repository import failed.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store" });
        const session = await response.json() as { authenticated: boolean; user?: { login: string; avatarUrl?: string | null } };
        if (!active) return;
        if (session.authenticated && session.user) {
          setGithubUser(session.user);
          await importRepositories();
        } else {
          setGithubUser(null);
          setUsername("");
          setRepositories([]);
          setLoading(false);
        }
      } catch {
        if (active) setError("Unable to check your GitHub session. Please refresh and sign in again.");
      }
    })();
    return () => { active = false; };
  }, [importRepositories]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    if (authError) {
      const messages: Record<string, string> = {
        oauth_not_configured: "GitHub OAuth is not configured yet. Add the GitHub OAuth credentials and AUTH_SECRET to the deployment environment.",
        oauth_state_invalid: "GitHub sign-in could not be verified. Please try again.",
        oauth_exchange_failed: "GitHub sign-in failed while exchanging the authorization code. Please try again.",
        github_profile_failed: "GitHub sign-in succeeded, but the profile could not be loaded.",
      };
      setError(messages[authError] || "GitHub sign-in failed.");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const checkpointKind = "organization-checkpoint:"+device.mode;
  const clearOrganizationCheckpoint = () => {try {localStorage.removeItem(deviceKey(username,checkpointKind));}catch{}};
  const organizeAllRepositories = async () => {
    if (!repositories.length || organizing || !workspaceHydrated) return;
    if (device.mode === "api" && !window.confirm("Analyze "+repositories.length+" repositories? API mode sends sampled code, documentation and project activity (including private repositories) to your selected AI provider. Obvious credentials are redacted, but this is not a full secret scan.")) return;
    setOrganizationProgress({done:0,total:repositories.length});
    setOrganizing(true);
    setOrganizationError("");
    try {
      const local=device.mode==="local";
      let model=device.model;
      let provider="local";
      if(!local){
        const response=await fetch("/api/settings/ai?status=1",{cache:"no-store",signal:AbortSignal.timeout(15000)});
        const status=await response.json().catch(()=>null) as ConnectionStatus|null;
        if(!response.ok||!status?.model||!status.provider)throw new Error("Check your selected AI model in Settings before organizing.");
        model=status.model;provider=status.provider;
      }
      const signature=portfolioSignature(repositories,provider+":"+model);
      const checkpoint=readDevice<PortfolioCheckpoint|null>(username,checkpointKind,null);
      const initial=restorePortfolio(checkpoint,signature,repositories);
      const projects=await runPortfolio(repositories,local?2:PORTFOLIO_BATCH_SIZE,initial,async(batch,final)=>{
        if(local)return deviceOrganize(model,batch);
        const response=await fetch("/api/ai/organize-repositories",{
          method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(95000),
          body:JSON.stringify({repositories:batch.map(({id,fullName,status})=>({id,fullName,status})),allowSourceAnalysis:true,finalBatch:final,expectedModel:model,expectedProvider:provider}),
        });
        const result=await response.json().catch(()=>({})) as AiOrganization & {error?:string;aiUsage?:typeof aiUsage};
        if(!response.ok)throw new Error(result.error || ([502,503,504].includes(response.status)?"The server or AI provider interrupted this batch (HTTP "+response.status+").":"AI organization failed (HTTP "+response.status+")."));
        if(result.analysisVersion!==ANALYSIS_VERSION||result.model!==model)throw new Error("The active analysis version or model changed. Retry.");
        if(result.aiUsage)setAiUsage(result.aiUsage);
        return result.projects as EngineeringSuggestion[];
      },projects=>{
        setOrganizationProgress({done:projects.length,total:repositories.length});
        try{writeDevice(username,checkpointKind,{signature,projects});}catch{}
      });
      setAiOrganization({projects,model,generatedAt:new Date().toISOString(),analysisVersion:ANALYSIS_VERSION});
      setOrganizationMode("ai");
      if(local)setAiUsage(u=>({...u,total:u.total+1,organization:u.organization+1}));
      clearOrganizationCheckpoint();
    } catch (cause) {
      setOrganizationError(cause instanceof Error ? (cause.name==="TimeoutError"?"This batch timed out.":cause.message) : "AI organization failed.");
    } finally { setOrganizing(false); }
  };

  const resetOrganization = () => {
    if (organizing || !workspaceHydrated) return;
    if (!window.confirm("Reset organization in this workspace? All manual project statuses and AI recommendations will be cleared. Chats, summaries and assessments will be kept.")) return;
    clearOrganizationCheckpoint();
    setRepositories(resetOrganizationStatuses);
    setAiOrganization(null);
    setOrganizationMode("manual");
    setOrganizationError("");
    setOrganizationProgress({done:0,total:0});
    setFilter("All projects");
    setActivity(items=>[{id:`organization-reset-${Date.now()}`,message:"Reset project organization",time:new Date().toLocaleString()},...items].slice(0,50));
  };

  const applyAllAiSuggestions = () => {
    if (!aiOrganization) return;
    const suggestions = new Map(aiOrganization.projects.filter(item=>item.source!=="evidence-only" || item.status!=="Not assessed").map((item) => [item.id, item.status]));
    const updated = repositories.map((repository) => ({
      ...repository,
      status: suggestions.get(repository.id) || repository.status,
    }));
    setRepositories(updated);
    setActivity((items) => [{ id: `ai-apply-${Date.now()}`, message: `Applied organization suggestions to ${suggestions.size} repositories`, time: new Date().toLocaleString() }, ...items].slice(0, 50));
    setOrganizationMode("manual");
  };

  const summarizeRepository = async (repository: Repository) => {
    const [owner, name] = repository.fullName.split("/");
    if (!owner || !name) return;
    if (device.mode === "api" && !window.confirm("Analyze "+repository.fullName+"? API mode sends limited code and documentation excerpts and GitHub activity to your selected AI provider. Obvious credentials are redacted, but this is not a full secret scan. Local mode keeps inference on your device.")) return;
    setSummarizingId(repository.id);
    setAiSummaries((items) => { const next = { ...items }; delete next[repository.id]; return next; });
    try {
      if (device.mode === "local") {
        const evidence=await loadDeviceEngineeringEvidence(repository,"detail");
        if(!evidence)throw new Error("Repository evidence is not accessible. Sync GitHub and retry.");
        const summary=await deviceComplete(device.model,[{role:"user",content:summaryPrompt(evidence)}],false,fetch,{num_ctx:16384,num_predict:3500});
        setAiSummaries(items=>({...items,[repository.id]:{summary,model:device.model,generatedAt:new Date().toISOString(),source:evidenceCoverage(evidence),limitations:evidence.limitations,analysisVersion:ANALYSIS_VERSION}}));setAiUsage(u=>({...u,total:u.total+1,summaries:u.summaries+1}));return;
      }
      const response = await fetch("/api/ai/repository-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, repo: name, allowSourceAnalysis:true }),
      });
      const result = await response.json().catch(()=>({})) as AiRepositorySummary & { error?: string; aiUsage?: typeof aiUsage };
      if (!response.ok) throw new Error(result.error || `AI summary failed (HTTP ${response.status}). Please retry.`);
      if (!result.summary?.trim()) throw new Error("The AI model returned no summary. Please retry.");
      const { aiUsage: usage, ...summary } = result;
      setAiSummaries((items) => ({ ...items, [repository.id]: summary }));
      if (usage) setAiUsage(usage);
    } catch (error) {
      setAiSummaries((items) => ({ ...items, [repository.id]: { summary: "", model: "", generatedAt: new Date().toISOString(), source: "", error: error instanceof Error ? error.message : "AI summary failed." } }));
    } finally { setSummarizingId(null); }
  };

  const sendAiChatMessage = async (prompt?: string) => {
    const message = (prompt ?? aiChatInput).trim();
    const selectedRepository = aiChatRepositories.find((item) => item.id === aiChatRepositoryId) || aiChatRepositories[0];
    if (!message || !selectedRepository || aiChatSending || aiChatHistoryLoading || deviceAccount !== username) return;
    if(message.length>CHAT_QUESTION_LIMIT){setAiChatError("Keep each question under "+CHAT_QUESTION_LIMIT+" characters.");return;}
    if(device.mode==="api"){
      const consentKey=JSON.stringify([username,selectedRepository.id,chatConnection?.provider,chatConnection?.model]);
      if(!chatSharingConsent.current.has(consentKey)){
        if(!window.confirm("Use engineering evidence in AI Talk for "+selectedRepository.fullName+"? Your question, recent chat history, sampled code and GitHub activity will be sent to your selected AI provider for this chat. Obvious credentials are redacted, but this is not a full secret scan. Choose Local mode to keep inference on this device."))return;
        chatSharingConsent.current.add(consentKey);
      }
    }
    aiChatNearBottomRef.current=true;
    setAiChatMessages((items) => [...items, { role: "user", content: message }]);
    setAiChatInput("");
    setAiChatError("");
    setAiChatSending(true);
    const [owner, repoName] = selectedRepository.fullName.split("/");
    try {
      if (device.mode === "local") {
        const evidence=await loadDeviceEngineeringEvidence(selectedRepository,"detail",retrievalQuestion(aiChatMessages,message));
        if(!evidence)throw new Error("Repository evidence is not accessible. Sync GitHub and retry.");
        const answer=await deviceComplete(device.model,buildChatMessages(evidence,aiChatMessages,message),false,fetch,{num_ctx:16384,num_predict:3500});
        const reply=attachChatEvidence(answer,evidence);
        const messages=[...aiChatMessages,{role:"user" as const,content:message},{role:"assistant" as const,content:reply}];
        setAiChatMessages(messages);setAiUsage(u=>({...u,total:u.total+1,chats:u.chats+1}));
        try { writeDevice(username,"chat:"+selectedRepository.fullName.toLowerCase(),messages); }
        catch { setAiChatError("AI replied, but browser storage could not save this conversation."); }
        return;
      }
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, repo: repoName, message, allowSourceAnalysis:true }),
      });
      const result = await response.json().catch(() => ({})) as { reply?: string; model?: string; error?: string; aiUsage?: typeof aiUsage };
      if (!response.ok) throw new Error(result.error || `AI Talk request failed (HTTP ${response.status}). Please retry.`);
      if (!result.reply?.trim()) throw new Error("AI returned no text. Try again or choose another model in Settings.");
      setAiChatMessages((items) => [...items, { role: "assistant", content: result.reply! }]);
      if (result.aiUsage) setAiUsage(result.aiUsage);
    } catch (cause) {
      setAiChatMessages((items) => items.length && items[items.length - 1]?.role === "user" ? items.slice(0, -1) : items);
      setAiChatInput(message);
      setAiChatError(cause instanceof Error ? cause.message : "AI Talk failed. Please try again.");
    } finally {
      setAiChatSending(false);
    }
  };

  const openAiSettings = () => {
    setAiSidebarOpen(false);
    try { localStorage.setItem(`repopilot-ai-sidebar:${username.toLowerCase()}`, "false"); } catch { /* Navigation still works. */ }
    router.push("/settings");
  };

  const copyAiChatMessage = async (message: string, index: number) => {
    try {
      await navigator.clipboard.writeText(message);
      setCopiedChatIndex(index);
      window.setTimeout(() => setCopiedChatIndex((current) => current === index ? null : current), 1600);
    } catch {
      setAiChatError("Clipboard access was blocked by your browser. Select the answer and copy it manually.");
    }
  };

  const startNewAiChat = async () => {
    if (aiChatSending || aiChatHistoryLoading || !selectedAiRepository) return;
    const confirmed = window.confirm("Start a new chat? This permanently clears the saved conversation for this repository.");
    if (!confirmed) return;
    const [owner, repoName] = selectedAiRepository.fullName.split("/");
    try {
      if (device.mode === "local") {writeDevice(username,"chat:"+selectedAiRepository.fullName.toLowerCase(),[]);setAiChatMessages([]);setAiChatInput("");setAiChatError("");return;}
      const params = new URLSearchParams({ owner, repo: repoName });
      const response = await fetch(`/api/ai/chat?${params.toString()}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not clear this conversation.");
      setAiChatMessages([]);
      setAiChatInput("");
      setAiChatError("");
      setCopiedChatIndex(null);
      aiChatComposerRef.current?.focus();
    } catch (cause) {
      setAiChatError(cause instanceof Error ? cause.message : "Could not clear this conversation.");
    }
  };

  const assessRepository = async (repository: Repository) => {
    const [owner, name] = repository.fullName.split("/");
    if (!owner || !name || !workspaceHydrated || assessingId !== null) return;
    setAssessingId(repository.id);
    try {
      const response = await fetch(`/api/repositories/assessment?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(name)}`, { cache: "no-store" });
      const result = (await response.json()) as RepositoryAssessment;
      if (!response.ok) throw new Error(result.error || "Could not assess repository.");
      if(result.repositoryId!==repository.id)throw new Error("Repository identity changed. Sync GitHub and retry.");
      setAssessments((items) => ({ ...items, [repository.id]: result }));
    } catch (error) {
      setAssessments((items) => ({ ...items, [repository.id]: { status: "Not assessed", confidence: "low", assessedAt: new Date().toISOString(), evidence: [], error: error instanceof Error ? error.message : "Assessment failed." } }));
    } finally { setAssessingId(null); }
  };

  const applyAssessment = (repository: Repository, assessment: RepositoryAssessment) => {
    if (assessment.status === "Not assessed") return;
    updateStatus(repository.id, assessment.status);
  };

  const updateStatus = (id: number, status: ProjectStatus) => {
    if (!workspaceHydrated) return;
    const previous = repositories.find((repository) => repository.id === id);
    const updated = repositories.map((repository) => repository.id === id ? { ...repository, status } : repository);
    if (previous && previous.status !== status) setActivity((items) => [{ id: `${id}-${Date.now()}`, message: `${previous.name}: ${previous.status} → ${status}`, time: new Date().toLocaleString() }, ...items].slice(0, 50));
    setRepositories(updated);
    // The account-scoped workspace autosave persists status changes to the account workspace database.
  };

  const aiChatRepositories = useMemo(
    () => repositories.filter((repository) => repository.fullName.split("/")[0]?.toLowerCase() === username.toLowerCase()),
    [repositories, username],
  );
  const selectedAiRepository = aiChatRepositories.find((repository) => repository.id === aiChatRepositoryId) || aiChatRepositories[0] || null;
  const matchingAiRepositories = useMemo(() => {
    const search = aiRepoSearch.trim().toLowerCase();
    return aiChatRepositories.filter((repository) => !search || repository.fullName.toLowerCase().includes(search));
  }, [aiChatRepositories, aiRepoSearch]);

  const selectedAiRepositoryFullName = selectedAiRepository?.fullName || "";
  useEffect(() => {
    if (!username || deviceAccount !== username || !selectedAiRepositoryFullName) {
      setAiChatMessages([]);
      setAiChatHistoryLoading(false);
      return;
    }

    if (device.mode === "local") {setAiChatMessages(readDevice<typeof aiChatMessages>(username,"chat:"+selectedAiRepositoryFullName.toLowerCase(),[]));setAiChatError("");setAiChatHistoryLoading(false);return;}
    let active = true;
    const [owner, repoName] = selectedAiRepositoryFullName.split("/");
    setAiChatMessages([]);
    setAiChatError("");
    setAiChatHistoryLoading(true);
    const params = new URLSearchParams({ owner, repo: repoName });
    void fetch(`/api/ai/chat?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({})) as { messages?: Array<{ role: "user" | "assistant"; content: string }>; error?: string };
        if (!response.ok) throw new Error(result.error || "Could not load saved chat history.");
        if (active) setAiChatMessages(Array.isArray(result.messages) ? result.messages : []);
      })
      .catch((cause) => {
        if (active) setAiChatError(cause instanceof Error ? cause.message : "Could not load saved chat history.");
      })
      .finally(() => {
        if (active) setAiChatHistoryLoading(false);
      });

    return () => { active = false; };
  }, [username, deviceAccount, device.mode, selectedAiRepositoryFullName]);

  const jumpToLatest = () => {
    const scroll=aiChatScrollRef.current;
    if(scroll){scroll.scrollTo({top:scroll.scrollHeight,behavior:"smooth"});aiChatNearBottomRef.current=true;}
  };
  useLayoutEffect(()=>{
    const scroll=aiChatScrollRef.current;
    if(!chatOpen||!scroll)return;
    aiChatNearBottomRef.current=true;
    aiChatPreviousCountRef.current=0;
    setAiChatShowJump(false);
    scroll.scrollTop=scroll.scrollHeight;
  },[chatOpen,selectedAiRepositoryFullName,device.mode,aiChatHistoryLoading]);
  useLayoutEffect(() => {
    const scroll=aiChatScrollRef.current;
    if(!chatOpen||!scroll||aiChatHistoryLoading)return;
    const previous=aiChatPreviousCountRef.current;
    aiChatPreviousCountRef.current=aiChatMessages.length;
    if(!aiChatNearBottomRef.current)return;
    const latest=aiChatLatestAnswerRef.current;
    // Show the start of a newly generated long answer instead of jumping past it.
    if(previous>0&&aiChatMessages.length===previous+1&&aiChatMessages.at(-1)?.role==="assistant"&&latest&&latest.offsetHeight>scroll.clientHeight-24){
      scroll.scrollTop+=latest.getBoundingClientRect().top-scroll.getBoundingClientRect().top-12;
    }else scroll.scrollTop=scroll.scrollHeight;
  }, [chatOpen,aiChatMessages,aiChatSending,aiChatError,aiChatHistoryLoading]);
  useLayoutEffect(()=>{
    const input=aiChatComposerRef.current;
    if(!input||!chatOpen)return;
    input.style.height="auto";
    input.style.height=Math.min(input.scrollHeight,112)+"px";
  },[aiChatInput,chatOpen]);

  const filteredRepositories = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const filtered = repositories.filter((repository) => {
      const matchesQuery = !normalizedQuery || [repository.name, repository.fullName, repository.description, repository.language, repository.defaultBranch, repository.topics.join(" ")].join(" ").toLowerCase().includes(normalizedQuery);
      const aiStatus = organizationMode === "ai" ? aiOrganization?.projects.find((item) => item.id === repository.id)?.status : undefined;
      return matchesQuery && (filter === "All projects" || (organizationMode === "ai" && aiStatus ? aiStatus : repository.status) === filter);
    });
    if (organizationMode === "ai" && aiOrganization) {
      const ranking = new Map(aiOrganization.projects.map((item) => [item.id, item]));
      return [...filtered].sort((a, b) => {
        const aSuggestion = ranking.get(a.id);
        const bSuggestion = ranking.get(b.id);
        return (aSuggestion?.priority ?? 6) - (bSuggestion?.priority ?? 6) ||
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
    }
    return filtered;
  }, [query, filter, repositories, organizationMode, aiOrganization]);



  useEffect(() => {
    if (!githubUser) return;
    const interval = window.setInterval(() => void importRepositories(), 60_000);
    return () => window.clearInterval(interval);
  }, [githubUser, importRepositories]);

  const toggleSidebar = () => {
    const collapsed=!sidebarCollapsed;
    setSidebarCollapsed(collapsed);
    if(!sidebarAccount)return;
    try {localStorage.setItem(sidebarPreferenceKey(sidebarAccount),encodeSidebarPreference(collapsed));}
    catch { /* Preference remains usable in memory. */ }
  };
  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
    requestAnimationFrame(()=>mobileMenuTriggerRef.current?.focus());
  };
  const resizeAiChat = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.buttons !== 1) return;
    setAiChatWidth(Math.max(320, Math.min(760, window.innerWidth - event.clientX)));
  };

  const toggleAiSidebar = () => {
    setAiSidebarOpen((current) => {
      const next = !current;
      try { localStorage.setItem(`repopilot-ai-sidebar:${username.toLowerCase()}`, String(next)); } catch {}
      return next;
    });
  };

  const statusCounts = useMemo(() => {
    const counts = Object.fromEntries(STATUS_OPTIONS.map((status) => [status, 0])) as Record<ProjectStatus, number>;
    for (const repository of repositories) {
      const suggestedStatus = organizationMode === "ai"
        ? aiOrganization?.projects.find((item) => item.id === repository.id)?.status
        : undefined;
      counts[suggestedStatus || repository.status] += 1;
    }
    return counts;
  }, [repositories, organizationMode, aiOrganization]);
  const attentionCount = statusCounts["Needs attention"];
  const inProgressCount = statusCounts["In progress"];
  const completedCount = statusCounts.Completed;
  const isOverviewPage = pathname === "/dashboard" || pathname === "/";
  const isRepositoryPage = isOverviewPage || ["/repositories", "/work-board", "/priorities"].includes(pathname);
  const isActivityPage = pathname === "/activity";
  const isSettingsPage = pathname === "/settings";
  const usageItems=[
    {label:"AI chats",count:aiUsage.chats,color:"#a371f7",icon:Bot},
    {label:"Summaries",count:aiUsage.summaries,color:"#58a6ff",icon:BookOpen},
    {label:"Organize runs",count:aiUsage.organization,color:"#3fb950",icon:ListTodo},
  ];
  const usageCategorized=usageItems.reduce((sum,item)=>sum+Math.max(0,item.count),0);
  const usageDenominator=Math.max(aiUsage.total,usageCategorized);
  const canClearWorkspace=workspaceHydrated&&!workspaceClearing&&workspaceSaveStatus!=="saving"&&!organizing&&summarizingId===null&&assessingId===null&&!aiChatSending&&!aiChatHistoryLoading&&!signingOut&&!loading;



  return (
    <div style={{"--sidebar-width":`${sidebarWidth}px`} as React.CSSProperties} className="min-h-screen bg-[#0d1117] text-[#e6edf3]">
      {mobileMenuOpen&&<button type="button" tabIndex={-1} aria-label="Close navigation" className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={closeMobileMenu}/>}
      <aside ref={sidebarRef} id="workspace-sidebar" aria-label="Workspace navigation" role={mobileMenuOpen?"dialog":undefined} aria-modal={mobileMenuOpen?true:undefined} data-open={mobileMenuOpen} data-collapsed={sidebarCollapsed} className="workspace-sidebar fixed inset-y-0 left-0 z-40 flex h-[100dvh] flex-col border-r border-[#30363d] bg-[#10151d]">
        <div className="workspace-sidebar-inner flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-4">
          <div className="workspace-brand flex min-w-0 items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#8957e5]/40 bg-[#8957e5]/15 text-[#d2a8ff]"><FolderGit2 size={23}/></span>
            <div className="workspace-sidebar-label min-w-0 flex-1">
              <p className="truncate text-base font-bold tracking-tight text-[#f0f6fc]">RepoPilot<span className="text-[#a371f7]">.</span></p>
              <p className="truncate text-[11px] text-[#8b949e]">Repository workspace</p>
            </div>
            <button ref={mobileMenuCloseRef} type="button" onClick={closeMobileMenu} aria-label="Close navigation menu" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] focus-visible:ring-2 focus-visible:ring-[#58a6ff] lg:hidden"><X size={18}/></button>
          </div>
          <div className="mx-2 my-4 border-t border-[#30363d]"/>
          <p className="workspace-sidebar-label mb-2 px-2 text-[10px] font-semibold uppercase tracking-widest text-[#8b949e]">Workspace</p>
          <nav aria-label="Workspace pages" className="space-y-1">
            {navItems.map(({label,icon:Icon,path})=>{
              const current=pathname===path||(label==="Dashboard"&&pathname==="/");
              return <button key={label} type="button" onClick={()=>{if(mobileMenuOpen)closeMobileMenu();if(pathname!==path)router.push(path);}} title={label} aria-label={label} aria-current={current?"page":undefined} className={`workspace-nav-item relative flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58a6ff] ${current?"bg-[#21283a] font-semibold text-[#f0f6fc]":"text-[#8b949e] hover:bg-[#161b22] hover:text-[#e6edf3]"}`}>
                {current&&<span aria-hidden="true" className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-[#a371f7]"/>}
                <Icon size={18} className={`shrink-0 ${current||label==="AI Talk"?"text-[#d2a8ff]":""}`}/>
                <span className="workspace-sidebar-label min-w-0 truncate">{label}</span>
              </button>;
            })}
          </nav>

        </div>
        <div className="hidden shrink-0 border-t border-[#30363d] p-3 lg:block">
          <button type="button" onClick={toggleSidebar} aria-label={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!sidebarCollapsed} aria-controls="workspace-sidebar" title={sidebarCollapsed?"Expand sidebar":"Collapse sidebar"} className="workspace-nav-item flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-[#8b949e] transition-colors hover:bg-[#21262d] hover:text-[#e6edf3] focus-visible:ring-2 focus-visible:ring-[#58a6ff]">
            {sidebarCollapsed?<PanelLeftOpen size={18} className="shrink-0"/>:<PanelLeftClose size={18} className="shrink-0"/>}<span className="workspace-sidebar-label truncate">Collapse sidebar</span>
          </button>
        </div>
      </aside>

      <main inert={mobileMenuOpen?true:undefined} className="workspace-main min-h-screen min-w-0">
        {(aiSidebarOpen || pathname === "/ai-talk") && <>
          {pathname !== "/ai-talk" && <button aria-label="Close AI Talk" onClick={toggleAiSidebar} className="fixed inset-0 z-30 bg-black/40" />}
          <aside style={{ width: pathname === "/ai-talk" ? "100%" : aiChatWidth, maxWidth: "100vw" }} className={`ai-talk-panel fixed z-50 flex h-[100dvh] max-w-full min-w-0 flex-col bg-[#0d1117] ${pathname === "/ai-talk" ? "inset-0" : "inset-y-0 right-0 border-l border-[#30363d] shadow-2xl"}`}>
            {pathname !== "/ai-talk" && <div role="separator" aria-orientation="vertical" aria-label="Resize AI chat" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); resizeAiChat(event); }} onPointerMove={resizeAiChat} className="absolute left-[-4px] top-0 z-50 hidden h-full w-2 cursor-col-resize touch-none bg-transparent hover:bg-[#8957e5]/50 sm:block" />}

            <header className="relative z-20 shrink-0 border-b border-[#30363d] bg-[#10151d]">
              <div className="mx-auto w-full max-w-5xl px-3 py-2 sm:px-5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#8957e5]/40 bg-[#8957e5]/15 text-[#d2a8ff]"><Sparkles size={17}/></span>
                    <h2 className="shrink-0 text-sm font-semibold text-[#f0f6fc]">AI Talk</h2>
                    <span className="hidden truncate rounded-full border border-[#238636]/35 bg-[#238636]/10 px-2 py-0.5 text-[10px] font-medium text-[#3fb950] min-[560px]:inline">Repository-aware</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button type="button" onClick={startNewAiChat} aria-label="New chat" title="New chat" disabled={!aiChatMessages.length || aiChatSending || aiChatHistoryLoading} className="inline-flex h-11 min-w-[44px] justify-center sm:h-8 sm:min-w-0 items-center gap-1.5 rounded-lg border border-[#30363d] px-2 text-xs font-medium text-[#c9d1d9] transition hover:border-[#8957e5]/60 hover:bg-[#8957e5]/10 disabled:cursor-not-allowed disabled:opacity-40"><Plus size={14}/><span className="hidden min-[480px]:inline">New chat</span></button>
                    <button type="button" onClick={() => pathname === "/ai-talk" ? router.push("/dashboard") : toggleAiSidebar()} aria-label={pathname === "/ai-talk" ? "Back to dashboard" : "Close AI Talk"} title={pathname === "/ai-talk" ? "Back to dashboard" : "Close AI Talk"} className="inline-flex h-11 min-w-[44px] justify-center sm:h-8 sm:min-w-0 items-center gap-1.5 rounded-lg border border-[#30363d] px-2 text-xs text-[#c9d1d9] transition hover:bg-[#21262d]">{pathname === "/ai-talk" ? <><ArrowLeft size={14}/><span className="hidden min-[480px]:inline">Dashboard</span></> : <X size={16}/>}</button>
                  </div>
                </div>
                <div className={`mt-2 grid min-w-0 grid-cols-1 gap-1.5 ${pathname==="/ai-talk"?"min-[720px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]":""}`}>
                  <div className="min-w-0">
                    <div className="relative">
                      <button type="button" aria-label="Select conversation repository" title={selectedAiRepository?`${selectedAiRepository.fullName} · ${selectedAiRepository.defaultBranch} · ${selectedAiRepository.language||"Repository"}`:"Select conversation repository"} aria-haspopup="listbox" aria-expanded={aiRepoPickerOpen} onClick={() => { setAiRepoPickerOpen((open) => !open); setAiRepoSearch(""); }} disabled={!aiChatRepositories.length || aiChatSending} className="flex min-h-11 sm:min-h-9 w-full items-center justify-between gap-2 rounded-lg border border-[#30363d] bg-[#161b22] px-2.5 text-left text-xs text-[#e6edf3] shadow-sm transition hover:border-[#8957e5]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8957e5] disabled:cursor-not-allowed disabled:opacity-50">
                        <span className="flex min-w-0 items-center gap-2.5"><Github size={15} className="shrink-0 text-[#8b949e]"/><span className="truncate">{selectedAiRepository?.fullName || "No personal repositories found"}</span></span>
                        <span className="flex shrink-0 items-center gap-1.5">{selectedAiRepository&&<span className="hidden max-w-[90px] truncate text-[10px] text-[#8b949e] min-[850px]:inline">{selectedAiRepository.defaultBranch}</span>}<ChevronDown size={15} className={`shrink-0 text-[#8b949e] transition-transform ${aiRepoPickerOpen ? "rotate-180" : ""}`}/></span>
                      </button>
                      {aiRepoPickerOpen && <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-40 overflow-hidden rounded-xl border border-[#30363d] bg-[#161b22] shadow-2xl">
                        <div className="border-b border-[#30363d] p-2.5">
                          <div className="flex items-center gap-2 rounded-lg border border-[#30363d] bg-[#0d1117] px-3 transition-colors focus-within:border-[#8957e5]/70 focus-within:ring-2 focus-within:ring-[#8957e5]/15"><Search size={14} className="shrink-0 text-[#8b949e]"/><input autoFocus value={aiRepoSearch} onChange={(event) => setAiRepoSearch(event.target.value)} placeholder="Search your repositories…" className="h-9 min-w-0 flex-1 bg-transparent text-sm text-[#e6edf3] outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 placeholder:text-[#6e7681]"/></div>
                          <p className="mt-2 px-1 text-[11px] text-[#8b949e]">{matchingAiRepositories.length} of {aiChatRepositories.length} personal repositories</p>
                        </div>
                        <div role="listbox" aria-label="Your GitHub repositories" className="max-h-[min(16rem,40dvh)] overflow-y-auto overscroll-contain p-1.5">
                          {matchingAiRepositories.length ? matchingAiRepositories.map((repository) => <button key={repository.id} type="button" role="option" disabled={aiChatSending} aria-selected={selectedAiRepository?.id === repository.id} onClick={() => { setAiChatRepositoryId(repository.id); setAiChatMessages([]); setAiChatError(""); setAiRepoPickerOpen(false); setAiRepoSearch(""); }} className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${selectedAiRepository?.id === repository.id ? "bg-[#8957e5]/15 text-[#e6d5ff]" : "text-[#c9d1d9] hover:bg-[#21262d]"}`}>
                            <span className="min-w-0"><span className="block truncate">{repository.name}</span><span className="mt-0.5 block truncate text-[11px] text-[#8b949e]">{repository.fullName}</span></span>
                            {selectedAiRepository?.id === repository.id && <Check size={15} className="shrink-0 text-[#d2a8ff]"/>}
                          </button>) : <p className="px-3 py-6 text-center text-xs text-[#8b949e]">No matching repositories. Try another search.</p>}
                        </div>
                      </div>}
                    </div>
                  </div>
                  <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs" role="status">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${deviceAccount===username&&(device.mode==="local"?Boolean(device.model):Boolean(chatConnection?.model))?"bg-[#3fb950]":"bg-[#d29922]"}`}/>
                    <span className="min-w-0 flex-1 truncate text-[#c9d1d9]" title={device.mode==="local"?device.model:chatConnection?.model||undefined}>
                      {deviceAccount !== username ? "Loading AI preference…" : device.mode === "local" ? (device.model ? `Local · ${device.model}` : "Local · choose a model") : chatConnectionError ? "Connection unavailable" : !chatConnection ? "Checking AI…" : chatConnection.model ? `${chatConnection.provider ? PROVIDERS[chatConnection.provider].name : "API"} · ${chatConnection.model}` : chatConnection.configured ? "Choose an AI model" : "No API key connected"}
                    </span>
                    <button type="button" onClick={openAiSettings} aria-label="AI Settings" title="AI Settings" className="inline-flex shrink-0 items-center gap-1 rounded-md px-1 py-1 text-[#79c0ff] hover:bg-[#21262d]"><Settings2 size={14}/><span className="hidden min-[480px]:inline">Settings</span></button>
                  </div>
                </div>
              </div>
            </header>

            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div ref={aiChatScrollRef} onScroll={(event)=>{const el=event.currentTarget;const near=el.scrollHeight-el.scrollTop-el.clientHeight<96;aiChatNearBottomRef.current=near;setAiChatShowJump(!near);}} className="ai-talk-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label="Conversation messages" tabIndex={0}>
              <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col px-3 py-3 sm:px-5 sm:py-4">
                {aiChatHistoryLoading ? <div className="my-auto flex items-center justify-center gap-2 py-8 text-sm text-[#8b949e]" role="status"><LoaderCircle size={16} className="animate-spin text-[#d2a8ff]"/> Loading your saved conversation…</div> : !aiChatRepositories.length ? <div className="my-auto rounded-2xl border border-dashed border-[#30363d] bg-[#161b22]/60 p-6 text-center">
                  <Github size={24} className="mx-auto text-[#8b949e]"/>
                  <h3 className="mt-3 text-sm font-semibold text-[#f0f6fc]">No repositories available</h3>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[#8b949e]">Sync GitHub or check your repository access. AI Talk can answer questions after at least one repository is loaded.</p>
                  <button type="button" onClick={() => void importRepositories()} className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-[#30363d] px-3 text-xs font-medium text-[#c9d1d9] transition hover:border-[#8957e5]/60 hover:bg-[#8957e5]/10"><RefreshCw size={13}/> Sync repositories</button>
                </div> : aiChatMessages.length === 0 ? <section className="my-auto w-full py-2">
                  <div className="mx-auto max-w-3xl text-center">
                    <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl border border-[#8957e5]/40 bg-[#8957e5]/10 text-[#d2a8ff] shadow-[0_0_45px_rgba(137,87,229,.13)]"><Bot size={21}/></span>
                    <p className="mt-3 text-[11px] font-semibold uppercase tracking-[.18em] text-[#b794f6]">Your repository copilot</p>
                    <h3 className="mt-1.5 text-xl font-semibold tracking-tight text-[#f0f6fc] sm:text-2xl">What are we working on today?</h3>
                    <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[#8b949e]">Ask RepoPilot to explore the project, investigate delivery risks, understand recent activity, or plan your next engineering task.</p>
                    {selectedAiRepository && <div className="mt-2 inline-flex max-w-full items-center gap-2 rounded-full border border-[#30363d] bg-[#161b22] px-3 py-1.5 text-xs text-[#c9d1d9]"><Github size={13} className="shrink-0 text-[#8b949e]"/><span className="truncate">{selectedAiRepository.fullName}</span></div>}
                  </div>
                  <div className="mx-auto mt-4 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      { title: "Understand this project", description: "Purpose, structure and technology", prompt: "Give me a clear overview of this repository, its purpose, main technologies, and current state.", icon: BookOpen },
                      { title: "Find what needs attention", description: "Issues, blockers and delivery risks", prompt: "Review the available repository data and identify what needs attention first. Explain the evidence.", icon: ShieldAlert },
                      { title: "Investigate workflow failures", description: "Recent GitHub Actions runs", prompt: "Explain the recent workflow failures in this repository and recommend how to investigate and fix them.", icon: GitBranch },
                      { title: "Plan my next steps", description: "A practical engineering action plan", prompt: "Based on the available repository activity, what should I work on next? Give me a prioritized action plan.", icon: ListTodo },
                    ].map(({ title, description, prompt, icon: Icon }) => <button key={title} type="button" disabled={!selectedAiRepository || aiChatSending || aiChatHistoryLoading || deviceAccount !== username} onClick={() => void sendAiChatMessage(prompt)} className="group flex min-h-[72px] items-start gap-3 rounded-xl border border-[#30363d] bg-[#161b22]/85 p-3 text-left transition duration-150 hover:-translate-y-0.5 hover:border-[#8957e5]/65 hover:bg-[#211638]/65 hover:shadow-[0_10px_30px_rgba(0,0,0,.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8957e5] disabled:cursor-not-allowed disabled:opacity-50">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#8957e5]/30 bg-[#8957e5]/10 text-[#d2a8ff] transition group-hover:bg-[#8957e5]/20"><Icon size={17}/></span>
                      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-[#e6edf3]">{title}</span><span className="mt-1 block text-xs leading-5 text-[#8b949e]">{description}</span></span>
                      <ChevronRight size={15} className="mt-1 shrink-0 text-[#6e7681] transition group-hover:translate-x-0.5 group-hover:text-[#d2a8ff]"/>
                    </button>)}
                  </div>
                  <p className="mt-3 text-center text-[10px] text-[#6e7681]">Choose a prompt to start instantly, or write your own question below.</p>
                </section> : <section aria-label="AI conversation" className="w-full space-y-4 pb-2">
                  <div className="flex items-center gap-3 text-[11px] text-[#8b949e]"><span className="h-px flex-1 bg-[#21262d]"/><span className="min-w-0 truncate">Conversation · {selectedAiRepository?.name || "Repository"}</span><span className="h-px flex-1 bg-[#21262d]"/></div>
                  {aiChatMessages.map((message, index) => message.role === "user" ? <div key={index} className="flex justify-end">
                    <div className="min-w-0 max-w-[90%] sm:max-w-[80%]">
                      <p className="mb-1.5 pr-1 text-right text-[10px] font-medium uppercase tracking-[.12em] text-[#8b949e]">You</p>
                      <div className="rounded-xl rounded-br-sm border border-[#315783]/70 bg-[#1b304c] px-3 py-2 text-sm leading-6 text-[#f0f6fc] shadow-sm"><p className="select-text whitespace-pre-wrap break-words">{message.content}</p></div>
                    </div>
                  </div> : <div key={index} ref={index===aiChatMessages.length-1?aiChatLatestAnswerRef:undefined} className="flex min-w-0 items-start gap-2 sm:gap-2.5">
                    <span className="mt-1 hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#8957e5]/35 bg-[#8957e5]/10 text-[#d2a8ff]"><Bot size={16}/></span>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex items-center gap-2"><p className="text-xs font-semibold text-[#d2a8ff]">RepoPilot AI</p><button type="button" onClick={() => void copyAiChatMessage(message.content, index)} className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[10px] text-[#8b949e] transition hover:bg-[#21262d] hover:text-[#e6edf3]" aria-label="Copy AI answer">{copiedChatIndex === index ? <Check size={12}/> : <Copy size={12}/>}<span>{copiedChatIndex === index ? "Copied" : "Copy"}</span></button></div>
                      <div className="rounded-xl rounded-tl-sm border border-[#30363d] bg-[#131a23] px-3 py-3 sm:px-4"><ChatMarkdown content={splitChatReply(message.content).answer}/>{splitChatReply(message.content).evidence&&<details className="mt-3 border-t border-[#30363d] pt-3"><summary className="cursor-pointer rounded-md py-1 text-xs font-medium text-[#b794f6] hover:text-[#e6d5ff]">Repository evidence retrieved</summary><div className="mt-2"><ChatMarkdown content={splitChatReply(message.content).evidence}/></div></details>}</div>
                    </div>
                  </div>)}
                  {aiChatSending && <div className="flex items-start gap-3" role="status" aria-live="polite">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#8957e5]/35 bg-[#8957e5]/10 text-[#d2a8ff]"><Bot size={16}/></span>
                    <div className="rounded-2xl rounded-tl-md border border-[#30363d] bg-[#161b22] px-4 py-3"><div className="flex items-center gap-2 text-xs text-[#c9d1d9]"><LoaderCircle size={13} className="animate-spin text-[#d2a8ff]"/> Retrieving relevant engineering evidence and preparing your answer…</div><div className="mt-2 flex gap-1"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8957e5]"/><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8957e5] [animation-delay:160ms]"/><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8957e5] [animation-delay:320ms]"/></div></div>
                  </div>}
                </section>}
                {aiChatError && <div role="alert" className="mt-4 flex flex-col gap-2 rounded-xl border border-[#da3633]/40 bg-[#da3633]/10 p-3 text-xs text-[#ff7b72] sm:flex-row sm:items-center sm:justify-between"><span className="min-w-0 break-words">{aiChatError}</span><div className="flex shrink-0 flex-wrap gap-2"><button type="button" onClick={openAiSettings} className="rounded-lg border border-[#30363d] px-2.5 py-1.5 text-[#c9d1d9]">AI Settings</button><button type="button" onClick={() => void sendAiChatMessage()} disabled={!aiChatInput.trim() || aiChatSending} className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-[#da3633]/50 px-2.5 font-medium transition hover:bg-[#da3633]/10 disabled:opacity-40 sm:self-auto"><RefreshCw size={12}/> Retry</button></div></div>}
              </div>
            </div>
            {aiChatShowJump&&<button type="button" onClick={jumpToLatest} aria-label="Jump to latest message" className="absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[#484f58] bg-[#1b222c] px-3 py-1.5 text-xs font-medium text-[#e6edf3] shadow-lg hover:border-[#8957e5]"><ArrowDown size={14}/> Latest</button>}
            </div>

            <footer className="shrink-0 border-t border-[#30363d] bg-[#10151d] px-3 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] sm:px-5">
              <form onSubmit={(event)=>{event.preventDefault();void sendAiChatMessage();}} className="mx-auto w-full max-w-4xl">
                <div className="flex min-w-0 items-end gap-2 rounded-xl border border-[#30363d] bg-[#161b22] p-1.5 transition focus-within:border-[#8957e5]/75 focus-within:ring-2 focus-within:ring-[#8957e5]/15">
                  <textarea ref={aiChatComposerRef} value={aiChatInput} onChange={(event)=>{setAiChatInput(event.target.value);if(aiChatError)setAiChatError("");}} onKeyDown={(event)=>{if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void sendAiChatMessage();}}} aria-label="Ask about selected repository" placeholder={selectedAiRepository?`Ask about ${selectedAiRepository.name}…`:"Choose a repository to start…"} rows={1} maxLength={CHAT_QUESTION_LIMIT} disabled={!aiChatRepositories.length||aiChatSending||aiChatHistoryLoading||deviceAccount!==username} className="min-h-11 sm:min-h-9 max-h-[112px] min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-sm leading-5 text-[#e6edf3] outline-none placeholder:text-[#8b949e] disabled:opacity-50"/>
                  <button type="submit" aria-label="Send message" disabled={!aiChatInput.trim()||!aiChatRepositories.length||aiChatSending||aiChatHistoryLoading||deviceAccount!==username} className="inline-flex h-11 min-w-[44px] justify-center sm:h-9 sm:min-w-0 shrink-0 items-center gap-1.5 rounded-lg bg-[#8957e5] px-3 text-xs font-semibold text-white transition hover:bg-[#a371f7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c4a1ff] disabled:cursor-not-allowed disabled:bg-[#30363d] disabled:text-[#8b949e]">{aiChatSending?<LoaderCircle size={15} className="animate-spin"/>:<Send size={15}/>}<span className="hidden min-[480px]:inline">{aiChatSending?"Sending":"Send"}</span></button>
                </div>
                <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2 px-0.5 text-[11px] leading-4 text-[#8b949e]">
                  <span className="min-w-0 truncate" title={device.mode==="local"?"Inference runs locally; repository evidence is sampled.":"API mode shares sampled repository evidence with your selected AI provider after confirmation."}><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#3fb950]"/>{device.mode==="local"?"Local inference":"Repository evidence"} · <span className="hidden min-[540px]:inline">Verify important answers.</span><span className="min-[540px]:hidden">Verify answers.</span></span>
                  <span className="shrink-0"><span className="hidden min-[720px]:inline">Enter to send · Shift + Enter for new line</span>{aiChatInput.length>0&&<span className="ml-2 tabular-nums">{aiChatInput.length}/{CHAT_QUESTION_LIMIT}</span>}</span>
                </div>
              </form>
            </footer>
          </aside>
        </>}
        {activePanel && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="presentation"><section role="dialog" aria-modal="true" aria-labelledby="panel-title" className="w-full max-w-lg rounded-xl border border-[#30363d] bg-[#0d1117] p-5 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-medium text-[#8b949e]">REPOPILOT WORKSPACE</p><h2 id="panel-title" className="mt-2 text-xl font-semibold">{activePanel === "help" ? "How to use RepoPilot" : activePanel === "notifications" ? "Notifications" : activePanel === "activity" ? "Activity history" : "Settings"}</h2></div><button onClick={() => setActivePanel(null)} aria-label="Close dialog" className="rounded-md p-1.5 text-[#8b949e] hover:bg-[#21262d]"><X size={17} /></button></div>
          {activePanel === "help" ? <div className="mt-5 space-y-3 text-sm leading-6 text-[#c9d1d9]"><p><strong>Import repositories:</strong> sign in with GitHub; your repositories load automatically.</p><p><strong>Search and filter:</strong> search by repository name, description, language, branch, or topic.</p><p><strong>Track progress:</strong> change a repository status. It is saved to your GitHub account workspace.</p><p><strong>AI summaries:</strong> use the AI summary action on a repository to request an AI analysis with your selected provider. It uses sampled source, tests, documentation, activity, CI/CD and accessible security alerts.</p></div> : activePanel === "notifications" ? <div className="mt-5"><p className="text-sm text-[#8b949e]">{attentionCount ? `${attentionCount} project(s) marked for attention.` : "You have no projects marked as needing attention."}</p><div className="mt-3 max-h-64 space-y-2 overflow-y-auto">{repositories.filter((repo) => repo.status === "Needs attention").map((repo) => <a key={repo.id} href={repo.url} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-md border border-[#30363d] p-3 text-sm hover:bg-[#161b22]">{repo.name}<ExternalLink size={14} /></a>)}</div><button onClick={() => { setActivePanel(null); navigateTo("Priorities"); }} className="mt-4 rounded-md bg-[#238636] px-3 py-2 text-sm font-medium text-white hover:bg-[#2ea043]">View priorities</button></div> : activePanel === "activity" ? <div className="mt-5">{activity.length ? <ol className="max-h-80 space-y-3 overflow-y-auto">{activity.map((item) => <li key={item.id} className="border-l border-[#30363d] pl-3"><p className="text-sm">{item.message}</p><p className="mt-1 text-xs text-[#8b949e]">{item.time}</p></li>)}</ol> : <p className="rounded-md border border-dashed border-[#30363d] p-5 text-sm text-[#8b949e]">No saved status changes for this account yet.</p>}</div> : <div className="mt-5 space-y-4"><div className="rounded-md border border-[#30363d] p-3"><p className="text-sm font-medium">Connected GitHub account</p><p className="mt-1 text-xs text-[#8b949e]">{githubUser ? `Signed in as @${githubUser.login}. Repositories load automatically from this account.` : "Not connected. Sign in with GitHub to load your repositories automatically."}</p></div><div className="rounded-md border border-[#30363d] p-3"><p className="text-sm font-medium">Reset saved statuses</p><p className="mt-1 text-xs text-[#8b949e]">Remove saved status preferences for @{username}.</p><button onClick={() => { try { localStorage.removeItem(`repopilot-statuses:${username.toLowerCase()}`); } catch {} setRepositories((items) => items.map((repo) => ({ ...repo, status: repo.archived ? "On hold" : "Not assessed" }))); setActivity((items) => [{ id: `reset-${Date.now()}`, message: `Reset saved statuses for @${username}`, time: new Date().toLocaleString() }, ...items].slice(0, 50)); setActivePanel(null); }} className="mt-3 rounded-md border border-[#da3633]/60 px-3 py-1.5 text-xs text-[#ff7b72] hover:bg-[#da3633]/10">Reset statuses</button></div></div>}
          <div className="mt-6 flex justify-end border-t border-[#30363d] pt-4"><button onClick={() => setActivePanel(null)} className="rounded-md border border-[#30363d] px-3 py-1.5 text-sm hover:bg-[#21262d]">Close</button></div></section></div>}

        <div className="mx-auto max-w-[1480px] px-3 py-4 sm:py-6 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 border-b border-[#30363d] pb-5 md:flex-row md:items-start md:justify-between">
            <div className="flex min-w-0 items-start gap-3"><button ref={mobileMenuTriggerRef} type="button" onClick={() => setMobileMenuOpen(true)} aria-label="Open navigation menu" aria-controls="workspace-sidebar" aria-expanded={mobileMenuOpen} className="mt-0 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#30363d] bg-[#161b22] text-[#c9d1d9] transition hover:border-[#58a6ff] hover:bg-[#21262d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58a6ff] lg:hidden"><Menu size={19}/></button><div className="min-w-0"><h1 className="mt-0 text-2xl font-semibold tracking-tight sm:text-[28px]">{activeNav === "Dashboard" ? "Dashboard" : activeNav === "Repositories" ? "Your repositories" : activeNav}</h1><p className="mt-1 max-w-2xl text-xs leading-5 sm:mt-2 sm:text-sm sm:leading-6 text-[#8b949e]">{activeNav === "Overview" || activeNav === "Dashboard" ? "Review your repositories, assess project health, and decide what to work on next." : activeNav === "Repositories" ? "Browse, search, categorize, and update your GitHub repositories." : activeNav === "Work board" ? "Track projects currently in progress." : activeNav === "Priorities" ? "Focus on repositories that need attention first." : activeNav === "Graph" ? "Explore your GitHub contributions, organizations and profile milestones." : activeNav === "Activity history" ? "Review your recent workspace changes." : "Manage your GitHub account and workspace preferences."}</p></div></div>
            
          </div>

          {error && <div role="alert" className="mt-4 flex items-start gap-2 rounded-md border border-[#da3633]/50 bg-[#da3633]/10 p-3 text-sm text-[#ff7b72]"><AlertCircle size={17} className="mt-0.5 shrink-0" /><div className="flex-1">{error}</div><button onClick={() => void importRepositories()} className="font-medium underline underline-offset-4">Retry</button></div>}

          {isOverviewPage && <section aria-label="Repository status filters" className="mt-4 grid grid-cols-2 items-center gap-1.5 sm:flex sm:flex-wrap rounded-md border border-[#30363d] bg-[#0d1117] p-2">
            {([
              { label: "Repositories", value: repositories.length, icon: FolderGit2, filter: "All projects", textClass: "text-[#79c0ff]", activeClass: "border-[#1f6feb]/65 bg-[#1f3a5f]/45 text-[#79c0ff]" },
              { label: "Not assessed", value: statusCounts["Not assessed"], icon: CircleDot, filter: "Not assessed", textClass: "text-[#aab2bd]", activeClass: "border-[#6e7681]/65 bg-[#6e7681]/15 text-[#aab2bd]" },
              { label: "Needs review", value: statusCounts["Needs review"], icon: BookOpen, filter: "Needs review", textClass: "text-[#d2a8ff]", activeClass: "border-[#8957e5]/65 bg-[#2b1f45]/60 text-[#d2a8ff]" },
              { label: "In progress", value: inProgressCount, icon: GitBranch, filter: "In progress", textClass: "text-[#79c0ff]", activeClass: "border-[#1f6feb]/65 bg-[#1f3a5f]/50 text-[#79c0ff]" },
              { label: "Needs attention", value: attentionCount, icon: ShieldAlert, filter: "Needs attention", textClass: "text-[#ff7b72]", activeClass: "border-[#da3633]/65 bg-[#3b171b]/65 text-[#ff7b72]" },
              { label: "Completed", value: completedCount, icon: Check, filter: "Completed", textClass: "text-[#3fb950]", activeClass: "border-[#238636]/65 bg-[#12351f]/65 text-[#3fb950]" },
              { label: "On hold", value: statusCounts["On hold"], icon: Clock3, filter: "On hold", textClass: "text-[#e3b341]", activeClass: "border-[#9e6a03]/65 bg-[#3d2e12]/55 text-[#e3b341]" },
            ] as const).map((item) => {
              const selected = filter === item.filter;
              return <button key={item.label} type="button" aria-pressed={selected} onClick={() => { setFilter(selected && item.filter !== "All projects" ? "All projects" : item.filter); setQuery(""); }} className={`inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-md border px-2 py-2 text-left text-xs sm:min-h-10 sm:gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58a6ff] sm:px-3 sm:text-sm ${selected ? item.activeClass : `border-transparent ${item.textClass} hover:border-[#30363d] hover:bg-[#161b22]`}`}>
                <item.icon size={15} className="shrink-0"/>
                <span className="min-w-0 flex-1 sm:flex-none">{item.label}</span>
                <span className="font-semibold tabular-nums">{item.value}</span>
              </button>;
            })}
            <span className="ml-auto hidden px-2 text-xs text-[#8b949e] lg:inline">{lastSynced ? `Last synced at ${lastSynced}` : "Waiting for import"}</span>
          </section>}

          {isRepositoryPage && <section id="repositories" className="mt-5 sm:mt-7 scroll-mt-24">
            <div className="flex flex-col justify-between gap-3 border-b border-[#30363d] pb-4 sm:flex-row sm:items-center">
              <h2 className="text-lg font-semibold">Repositories</h2>
            </div>
            <section aria-label="Project organization" className="mt-3 rounded-xl border border-[#30363d] bg-[#0d1117] p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[#e6edf3]">Project organization</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8b949e]">
                    <span role="status" className={workspaceSaveStatus==="saved"?"text-[#3fb950]":workspaceSaveStatus==="error"?"text-[#ff7b72]":""}>{!workspaceHydrated?"Loading…":workspaceSaveStatus==="saved"?<span className="inline-flex items-center gap-1"><CheckCircle2 size={12}/> Saved</span>:workspaceSaveStatus==="error"?"Save failed":workspaceSaveStatus==="saving"?"Saving…":"Ready"}</span>
                    {workspaceSaveStatus==="error"&&<button type="button" onClick={()=>setWorkspaceSaveRetry(n=>n+1)} className="text-[#79c0ff] hover:underline">Retry save</button>}
                    {organizationMode==="ai"&&aiOrganization&&<span>· {aiOrganization.projects.filter(p=>p.source!=="evidence-only").length} AI assessed{aiOrganization.projects.some(p=>p.source==="evidence-only")&&` · ${aiOrganization.projects.filter(p=>p.source==="evidence-only").length} evidence-only`}</span>}
                  </div>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div role="group" aria-label="Repository organization mode" className="flex w-full flex-1 basis-full sm:w-auto sm:basis-auto items-center gap-1 rounded-lg border border-[#30363d] bg-[#010409] p-1 sm:flex-none">
                    <button type="button" aria-pressed={organizationMode==="manual"} disabled={!workspaceHydrated||organizing} onClick={()=>{setOrganizationMode("manual");setOrganizationError("");}} className={`inline-flex min-h-11 sm:min-h-9 flex-1 items-center justify-center gap-2 rounded-md px-3 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-[#58a6ff] disabled:opacity-50 ${organizationMode==="manual"?"bg-[#30363d] text-white":"text-[#8b949e] hover:bg-[#161b22]"}`}><ListTodo size={15}/> Manual</button>
                    <button type="button" aria-pressed={organizationMode==="ai"} disabled={!workspaceHydrated||organizing||!repositories.length} onClick={()=>{if(aiOrganization){setOrganizationMode("ai");setOrganizationError("");}else void organizeAllRepositories();}} className={`inline-flex min-h-11 sm:min-h-9 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-[#c4a1ff] disabled:opacity-50 ${organizationMode==="ai"?"bg-[#39245d] text-[#e6d5ff]":"text-[#8b949e] hover:bg-[#211638]"}`}><Sparkles size={15}/> AI organized</button>
                  </div>
                  <button type="button" disabled={!workspaceHydrated||organizing} onClick={resetOrganization} title="Reset statuses and organization suggestions" className="inline-flex min-h-11 sm:min-h-9 max-sm:w-full max-sm:justify-center items-center gap-1.5 rounded-md border border-[#30363d] px-3 text-xs text-[#8b949e] hover:border-[#da3633]/60 hover:text-[#ff7b72] focus-visible:ring-2 focus-visible:ring-[#ff7b72] disabled:opacity-50"><RefreshCw size={13}/> Reset</button>
                </div>
              </div>
              {organizationMode==="ai"&&aiOrganization&&<div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#30363d] pt-3">
                <span className="mr-auto text-xs text-[#8b949e]">Updated {relativeDate(aiOrganization.generatedAt)}{aiOrganization.projects.some(p=>p.source==="evidence-only")?" · Evidence-only where AI could not respond":""}</span>
                <button type="button" onClick={()=>void organizeAllRepositories()} disabled={organizing||!workspaceHydrated||!repositories.length} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[#8957e5]/40 px-2.5 text-xs text-[#d2a8ff] hover:bg-[#8957e5]/10 disabled:opacity-50"><RefreshCw size={13}/> Regenerate</button>
                <button type="button" onClick={applyAllAiSuggestions} disabled={organizing||!workspaceHydrated||!aiOrganization.projects.some(p=>p.source!=="evidence-only"||p.status!=="Not assessed")} title="Copy suggestions into manual statuses" className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[#238636]/50 px-2.5 text-xs text-[#3fb950] hover:bg-[#238636]/10 disabled:opacity-50"><Check size={13}/> Apply all</button>
              </div>}
              {organizing&&<div role="status" className="mt-3 text-xs text-[#d2a8ff]"><div className="flex items-center gap-2"><LoaderCircle size={13} className="animate-spin"/> Assessing {organizationProgress.done} / {organizationProgress.total} repositories</div><progress aria-label="Repository assessment progress" value={organizationProgress.done} max={organizationProgress.total||1} className="mt-2 h-1.5 w-full accent-[#8957e5]"/></div>}
              {organizationError&&<div role="alert" className="mt-3 rounded-md border border-[#da3633]/40 bg-[#da3633]/10 p-3"><p className="flex items-start gap-2 text-xs leading-5 text-[#ff7b72]"><AlertCircle size={15} className="mt-0.5 shrink-0"/><span>{organizationError}{organizationProgress.done>0&&<> {organizationProgress.done} of {organizationProgress.total} assessed. Retry resumes if the repositories and model are unchanged.</>}</span></p><div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={()=>navigateTo("Settings")} className="rounded-md border border-[#30363d] px-2.5 py-1.5 text-xs text-[#79c0ff] hover:bg-[#21262d]">AI Settings</button><button type="button" disabled={organizing||!workspaceHydrated} onClick={()=>void organizeAllRepositories()} className="rounded-md border border-[#30363d] px-2.5 py-1.5 text-xs text-[#c9d1d9] hover:bg-[#21262d] disabled:opacity-50">Retry</button></div></div>}
            </section>
            <div className="mt-3">
              <label className="flex min-h-10 w-full items-center gap-2 rounded-md border border-[#30363d] bg-[#010409] px-3 transition-colors focus-within:border-[#8957e5]/70 focus-within:ring-2 focus-within:ring-[#8957e5]/15"><Search size={16} className="shrink-0 text-[#8b949e]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a repository…" className="min-w-0 w-full bg-transparent text-sm outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 placeholder:text-[#6e7681]" aria-label="Search repositories" />{query && <button onClick={() => setQuery("")} aria-label="Clear search" className="text-[#8b949e] hover:text-[#e6edf3]"><X size={14} /></button>}</label>
            </div>

            {loading && repositories.length === 0 ? <div className="mt-4 flex items-center justify-center gap-3 rounded-md border border-[#30363d] px-6 py-16 text-sm text-[#8b949e]"><LoaderCircle className="animate-spin" size={18} />Loading your authorized GitHub repositories…</div> : filteredRepositories.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                {filteredRepositories.map((repository) => <article key={repository.id} className="rounded-xl border border-[#30363d] bg-[#0d1117] p-3 transition-colors hover:border-[#484f58] sm:p-4">
                  <div className="flex flex-col gap-3">
                    <div className="flex min-w-0 gap-3">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#30363d] bg-[#161b22] text-[#8b949e]"><FolderGit2 size={18} /></div>
                      <div className="w-full min-w-0">
                        <div className="flex flex-wrap items-center gap-2"><a href={repository.url} target="_blank" rel="noreferrer" className="min-w-0 [overflow-wrap:anywhere] text-sm font-semibold text-[#58a6ff] hover:underline sm:text-base">{repository.name}</a>{repository.archived && <span className="rounded-full border border-[#6e7681]/60 px-2 py-0.5 text-xs text-[#8b949e]">Archived</span>}{repository.private && <span className="rounded-full border border-[#d29922]/60 px-2 py-0.5 text-xs text-[#e3b341]">Private</span>}{organizationMode === "ai" && aiOrganization ? (() => { const suggestion = aiOrganization.projects.find((item) => item.id === repository.id); return suggestion ? <><StatusPill status={suggestion.status} /><span title={suggestion.reason} className="rounded-full border border-[#8957e5]/50 bg-[#8957e5]/10 px-2 py-0.5 text-xs text-[#d2a8ff]">{suggestion.source==="evidence-only"?"Evidence":"AI"} · P{suggestion.priority}</span></> : <StatusPill status={repository.status}/>; })() : null}</div>
                        {repository.description&&<p className="mt-1 max-w-3xl break-words text-sm leading-5 text-[#8b949e]">{repository.description}</p>}
                        {repository.topics.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{repository.topics.slice(0, 6).map((topic) => <a key={topic} href={`https://github.com/topics/${encodeURIComponent(topic)}`} target="_blank" rel="noreferrer" className="max-w-full [overflow-wrap:anywhere] rounded-full bg-[#1f6feb]/15 px-2.5 py-0.5 text-xs font-medium text-[#58a6ff] hover:bg-[#1f6feb]/25">{topic}</a>)}</div>}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#8b949e]">
                          {repository.language && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#8b949e]" />{repository.language}</span>}
                          <a href={`${repository.url}/stargazers`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-[#58a6ff]"><Star size={13} />{repository.stars.toLocaleString()}</a>
                          <span className="inline-flex min-w-0 [overflow-wrap:anywhere] items-center gap-1"><GitBranch size={13} />{repository.defaultBranch}</span>
                          <a href={`${repository.url}/issues`} target="_blank" rel="noreferrer" className="hover:text-[#58a6ff]">{repository.openIssues} open issues</a>
                          <span>Updated {relativeDate(repository.updatedAt)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="grid w-full grid-cols-2 items-center gap-2 border-t border-[#21262d] pt-2.5 sm:flex sm:flex-wrap sm:justify-end">
                      <button type="button" title="Generate a detailed engineering report from sampled repository evidence" aria-busy={summarizingId === repository.id} onClick={() => void summarizeRepository(repository)} disabled={summarizingId !== null} className="group inline-flex min-h-11 sm:min-h-9 justify-center items-center gap-1.5 rounded-lg border border-[#8957e5]/50 bg-[#8957e5]/10 px-3 text-xs font-medium text-[#d2a8ff] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-[#a371f7] hover:bg-[#8957e5]/20 hover:shadow-[0_4px_16px_rgba(137,87,229,.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c4a1ff] active:translate-y-0 active:scale-[.97] disabled:cursor-wait disabled:opacity-50">{summarizingId === repository.id ? <LoaderCircle size={13} className="animate-spin" /> : <Sparkles size={13} className="transition-transform group-hover:rotate-12" />}{summarizingId === repository.id ? "Generating…" : "AI summary"}</button>
                      <button type="button" title="Check engineering health using GitHub evidence — no AI required" aria-busy={assessingId === repository.id} onClick={() => void assessRepository(repository)} disabled={assessingId !== null || !workspaceHydrated} className="inline-flex min-h-11 sm:min-h-9 justify-center items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#161b22] px-3 text-xs font-medium text-[#c9d1d9] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8b949e] hover:bg-[#21262d] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58a6ff] active:translate-y-0 active:scale-[.97] disabled:cursor-wait disabled:opacity-50">{assessingId === repository.id ? <LoaderCircle size={13} className="animate-spin" /> : <ShieldAlert size={13} />}{assessingId === repository.id ? "Assessing…" : "Assess"}</button>
                      {organizationMode === "manual" ? <>
                        <StatusSelector status={repository.status} repositoryName={repository.fullName} onChange={(status) => updateStatus(repository.id, status)} />
                      </> : (() => { const suggestion = aiOrganization?.projects.find((item) => item.id === repository.id); return suggestion ? <button type="button" disabled={!workspaceHydrated||(suggestion.source==="evidence-only"&&suggestion.status==="Not assessed")} onClick={() => updateStatus(repository.id, suggestion.status)} title={`Apply suggestion: ${suggestion.status}`} className="inline-flex min-h-11 sm:min-h-9 justify-center items-center gap-1.5 rounded-lg border border-[#238636]/50 bg-[#238636]/10 px-3 text-xs font-medium text-[#3fb950] transition hover:bg-[#238636]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3fb950] disabled:cursor-not-allowed disabled:opacity-50"><Check size={13}/> Apply suggestion</button> : <span className="text-xs text-[#8b949e]">No AI suggestion</span>; })()}
                    </div>
                    {organizationMode==="ai" && (()=>{const suggestion=aiOrganization?.projects.find(item=>item.id===repository.id);return suggestion?<div className="rounded-lg border border-[#8957e5]/30 bg-[#8957e5]/5 p-3 text-xs leading-5"><p className="font-medium text-[#d2a8ff]">{suggestion.source==="evidence-only"?"Evidence-only assessment":"AI recommendation"} {suggestion.confidence? "· "+suggestion.confidence+" confidence":""}</p><p className="mt-1 text-[#c9d1d9]">{suggestion.reason}</p>{suggestion.coverage&&<p className="mt-1 text-[#8b949e]">{suggestion.coverage}</p>}</div>:null;})()}
                    {aiSummaries[repository.id] && <div className="mt-4 w-full rounded-lg border border-[#8957e5]/40 bg-[#161326] p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#d2a8ff]"><Sparkles size={13} /> {aiSummaries[repository.id].analysisVersion===ANALYSIS_VERSION?"Engineering analysis":"AI analysis"}</p><span className="min-w-0 [overflow-wrap:anywhere] text-xs text-[#8b949e]">{aiSummaries[repository.id].model}</span></div>{aiSummaries[repository.id].error ? <p className="mt-2 text-sm text-[#ff7b72]">{aiSummaries[repository.id].error}</p> : <><div className="mt-2"><MarkdownContent content={aiSummaries[repository.id].summary} /></div><p className="mt-3 text-xs text-[#8b949e]">Generated {relativeDate(aiSummaries[repository.id].generatedAt)} · {aiSummaries[repository.id].analysisVersion===ANALYSIS_VERSION?aiSummaries[repository.id].source:"Previous metadata-only analysis. Generate a new summary for engineering evidence."}</p>{aiSummaries[repository.id].limitations?.length ? <details className="mt-3 text-xs text-[#8b949e]"><summary className="cursor-pointer text-[#d2a8ff]">Evidence limitations</summary><ul className="mt-2 list-disc space-y-1 pl-4">{aiSummaries[repository.id].limitations?.map((item,index)=><li key={index}>{item}</li>)}</ul></details>:null}</>}</div>}{assessments[repository.id]&&<HealthAssessmentPanel assessment={assessments[repository.id]} canApply={workspaceHydrated} onApply={()=>applyAssessment(repository,assessments[repository.id])} onDismiss={()=>setAssessments(items=>{const next={...items};delete next[repository.id];return next;})}/>}
                  </div>
                </article>)}
              </div>
            ) : <div className="mt-4 rounded-md border border-dashed border-[#30363d] px-6 py-14 text-center"><Search size={23} className="mx-auto text-[#6e7681]" /><h3 className="mt-3 font-semibold">{repositories.length ? "No matching repositories" : "No repositories imported yet"}</h3><p className="mt-1 text-sm text-[#8b949e]">{repositories.length ? "Try another search term or clear the status filter." : githubUser ? "No repositories were returned for this GitHub account." : "Sign in with GitHub above. RepoPilot will automatically load the repositories your account can access."}</p>{repositories.length > 0 && <button onClick={() => { setQuery(""); setFilter("All projects"); }} className="mt-4 rounded-md border border-[#30363d] px-3 py-1.5 text-sm hover:bg-[#21262d]">Clear filters</button>}</div>}
          </section>}

          {pathname === "/graph" && githubUser && <GithubGraph key={githubUser.login} />}

          {isActivityPage && <section className="mt-7 rounded-lg border border-[#30363d] bg-[#0d1117] p-5">
            <h1 className="text-2xl font-semibold">Activity history</h1><p className="mt-2 text-sm text-[#8b949e]">Saved account-wide across sign-ins and devices.</p>
            {activity.length ? <ol className="mt-6 space-y-4">{activity.map((item) => <li key={item.id} className="border-l-2 border-[#30363d] pl-4"><p className="text-sm">{item.message}</p><p className="mt-1 text-xs text-[#8b949e]">{item.time}</p></li>)}</ol> : <p className="mt-6 rounded-md border border-dashed border-[#30363d] p-6 text-sm text-[#8b949e]">No saved activity has been recorded for this account yet.</p>}
          </section>}

          {isSettingsPage && <section className="settings-content mt-5 space-y-4 sm:mt-7 sm:space-y-5">
            <OllamaKeySettings key={username} device={device} onDeviceChange={changeDevice} />
            <div className="grid gap-4 2xl:grid-cols-2">
              <section aria-label="GitHub connection" className="min-w-0 rounded-xl border border-[#30363d] bg-[#0d1117] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#1f6feb]/30 bg-[#1f6feb]/10 text-[#79c0ff]"><Github size={22}/></span><div><h2 className="font-semibold text-[#f0f6fc]">GitHub connection</h2><p className="mt-0.5 text-xs text-[#8b949e]">Repository access</p></div></div>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${githubUser?"border-[#238636]/40 bg-[#238636]/10 text-[#3fb950]":"border-[#30363d] text-[#8b949e]"}`}>{githubUser?<CheckCircle2 size={12}/>:<CircleDot size={12}/>} {githubUser?"Connected":"Not connected"}</span>
                </div>
                {githubUser?<div className="mt-4 rounded-lg border border-[#30363d] bg-[#161b22] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-2.5"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#21262d] text-sm font-bold text-[#c9d1d9]">{githubUser.login.slice(0,2).toUpperCase()}</span><div className="min-w-0"><p className="break-all text-sm font-semibold text-[#e6edf3]">@{githubUser.login}</p><a href={`https://github.com/${githubUser.login}`} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs text-[#79c0ff] hover:underline">View profile <ExternalLink size={11}/></a></div></div><div className="text-xs text-[#8b949e]"><p className="font-semibold tabular-nums text-[#c9d1d9]">{repositories.length.toLocaleString()} repositories</p><p className="mt-1">{lastSynced?`Synced ${lastSynced}`:"Waiting for sync"}</p></div></div>
                </div>:<p className="mt-4 text-sm text-[#8b949e]">Connect your GitHub account to import repositories.</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  {githubUser?<><button type="button" onClick={()=>void importRepositories()} disabled={loading||signingOut||workspaceClearing} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-[#1f6feb]/50 bg-[#1f6feb]/10 px-3 text-sm font-medium text-[#79c0ff] transition hover:bg-[#1f6feb]/20 disabled:cursor-wait disabled:opacity-50 sm:flex-none"><RefreshCw size={15} className={loading?"animate-spin":""}/>{loading?"Syncing…":"Sync GitHub"}</button>
                  <button type="button" onClick={()=>void handleSignOut()} disabled={signingOut||loading||workspaceClearing} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-[#30363d] px-3 text-sm font-medium text-[#ff7b72] transition hover:border-[#da3633]/50 hover:bg-[#da3633]/10 disabled:opacity-50 sm:ml-auto sm:flex-none"><LogOut size={15}/>{signingOut?"Signing out…":"Sign out"}</button></>:<a href="/api/auth/github" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#30363d] px-3 text-sm text-[#79c0ff] hover:border-[#58a6ff]"><Github size={15}/> Connect GitHub</a>}
                </div>
              </section>
              <section aria-label="AI usage" className="min-w-0 rounded-xl border border-[#30363d] bg-[#0d1117] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#8957e5]/30 bg-[#8957e5]/10 text-[#d2a8ff]"><Sparkles size={20}/></span><div><h2 className="font-semibold text-[#f0f6fc]">AI usage</h2><p className="mt-0.5 text-xs text-[#8b949e]">{device.mode==="local"?"On this device":"Across connected API providers"}</p></div></div><span className="rounded-full border border-[#30363d] px-2.5 py-1 text-xs text-[#8b949e]">{device.mode==="local"?"Local":"API"}</span></div>
                <div className="mt-4 flex items-baseline gap-2"><span className="text-3xl font-semibold tracking-tight tabular-nums text-[#f0f6fc]">{aiUsage.total.toLocaleString()}</span><span className="text-xs text-[#8b949e]">completed actions</span></div>
                <div aria-hidden="true" className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[#21262d]">{usageItems.map(item=><span key={item.label} style={{width:`${usageDenominator?Math.max(0,item.count)/usageDenominator*100:0}%`,backgroundColor:item.color}}/>)}</div>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">{usageItems.map(({label,count,color,icon:Icon})=><div key={label} className="min-w-0 rounded-lg border border-[#30363d] bg-[#161b22] p-3"><div className="flex items-center gap-1.5 text-xs text-[#8b949e]"><Icon size={14} style={{color}} className="shrink-0"/><span className="truncate">{label}</span></div><div className="mt-2 flex flex-wrap items-baseline gap-x-2"><p style={{color}} className="text-xl font-semibold tabular-nums">{count.toLocaleString()}</p><p className="text-xs tabular-nums text-[#8b949e]">{usageDenominator?Math.round(Math.max(0,count)/usageDenominator*100):0}%</p></div></div>)}</div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#30363d] pt-3"><p className="text-xs leading-5 text-[#8b949e]">Action counts, not token or billing usage.</p><span role="status" aria-live="polite" className={`inline-flex items-center gap-1 text-xs ${workspaceSaveStatus==="saved"?"text-[#3fb950]":workspaceSaveStatus==="error"?"text-[#ff7b72]":"text-[#8b949e]"}`}>{workspaceSaveStatus==="saved"?<><CheckCircle2 size={13}/> Saved</>:workspaceSaveStatus==="saving"?<><LoaderCircle size={13} className="animate-spin"/> Saving…</>:workspaceSaveStatus==="error"?"Save failed":"Waiting for changes"}</span></div>
                {workspaceSaveStatus==="error"&&<div className="mt-2 flex flex-wrap items-start justify-between gap-2"><p role="alert" className="min-w-0 flex-1 break-words text-xs text-[#ff7b72]">{workspaceSaveError||"Workspace could not be saved."}</p><button type="button" disabled={!workspaceHydrated||workspaceClearing} onClick={()=>setWorkspaceSaveRetry(n=>n+1)} className="text-xs text-[#79c0ff] hover:underline disabled:opacity-50">Retry save</button></div>}
              </section>
            </div>
            <section aria-label="Clear workspace data" className="rounded-xl border border-[#da3633]/35 bg-[#da3633]/[0.04] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#da3633]/30 bg-[#da3633]/10 text-[#ff7b72]"><Trash2 size={20}/></span><div><h2 className="font-semibold text-[#f0f6fc]">Clear workspace data</h2><p className="mt-0.5 text-xs text-[#8b949e]">{device.mode==="local"?"Local workspace · this browser":"Cloud workspace · this GitHub account"}</p></div></div><span className="rounded-full border border-[#da3633]/40 px-2.5 py-1 text-xs text-[#ff7b72]">Permanent action</span></div>
              <div className="mt-4 rounded-lg border border-[#da3633]/20 bg-[#0d1117] p-3"><p className="text-xs font-medium text-[#c9d1d9]">What will be cleared</p><div className="mt-2 flex flex-wrap gap-1.5">{["Project statuses","AI recommendations & summaries","Assessments","Chat history","Activity & usage"].map(item=><span key={item} className="rounded-md border border-[#30363d] bg-[#161b22] px-2 py-1 text-xs text-[#8b949e]">{item}</span>)}</div><p className="mt-3 flex items-start gap-1.5 text-xs leading-5 text-[#8b949e]"><ShieldAlert size={14} className="mt-0.5 shrink-0 text-[#3fb950]"/> Your GitHub repositories, account, AI connection and other workspace mode stay unchanged.</p></div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[#8b949e]">{workspaceClearing?"Clearing workspace…":canClearWorkspace?"Confirmation required":"Wait for current workspace operations to finish."}</span><button type="button" onClick={()=>void clearAllWorkspaceData()} disabled={!canClearWorkspace} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#da3633]/60 bg-[#da3633]/10 px-4 text-sm font-medium text-[#ff7b72] transition hover:bg-[#da3633]/20 focus-visible:ring-2 focus-visible:ring-[#ff7b72] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">{workspaceClearing?<LoaderCircle size={15} className="animate-spin"/>:<Trash2 size={15}/>} {workspaceClearing?"Clearing…":"Clear workspace data"}</button></div>
            </section>
          </section>}

          <footer className="mt-10 flex flex-col gap-2 border-t border-[#30363d] py-5 text-xs text-[#8b949e] sm:flex-row sm:items-center sm:justify-between"><span>RepoPilot · Ghost-Machine</span><span className="inline-flex items-center gap-1.5"><BookOpen size={13} />{lastSynced ? "GitHub repositories synchronized" : "Waiting for repository import"}</span></footer>
        </div>
      </main>
    </div>
  );
}
