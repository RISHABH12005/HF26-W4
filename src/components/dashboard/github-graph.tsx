"use client";
import Image from "next/image";
import { useEffect,useRef,useState } from "react";
import { Activity, Award, Building2, GitCommit, GitPullRequest, CircleDot, MessageSquare, LoaderCircle, Users, UserPlus, Cpu, Star } from "lucide-react";
import { contributionWeeks,monthlyTotals,githubImageUrl,languageDistribution,type GraphData,type GraphOrg } from "@/lib/ui/github-graph";
import { createGraphSync } from "@/lib/ui/graph-sync";
const months=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const colors:Record<string,string>={NONE:"#21262d",FIRST_QUARTILE:"#244f52",SECOND_QUARTILE:"#287b78",THIRD_QUARTILE:"#35a99b",FOURTH_QUARTILE:"#76e2c6"};
function ActivityRadar({data,selected,setSelected,hovered,setHovered}:{data:GraphData;selected:number;setSelected:(n:number)=>void;hovered:number|null;setHovered:(n:number|null)=>void}) {
 const values=[data.totalReviews,data.totalIssues,data.totalPullRequests,data.totalCommits];
 const total=values.reduce((a,b)=>a+b,0);
 const labels=["Code reviews","Issues","Pull requests","Commits"];
 const colors=["#ff9bce","#e3b341","#d2a8ff","#79c0ff"];
 const active=hovered??selected;
 const shares=values.map(v=>total?v/total*100:0);
 const points=values.map((v,i)=>{const angle=-Math.PI/2+i*Math.PI/2;const ratio=total?v/total:0;return {x:180+82*ratio*Math.cos(angle),y:120+82*ratio*Math.sin(angle)};});
 const endpoints=[{x:180,y:38},{x:262,y:120},{x:180,y:202},{x:98,y:120}];
 const labelPositions=[{x:180,y:13},{x:306,y:113},{x:180,y:218},{x:54,y:113}];
 const formatShare=(n:number)=>n>0&&n<0.1?"<0.1%":n.toFixed(1)+"%";
 return <section id="activity-overview" className="min-w-0 rounded-xl border border-[#30363d] bg-[#0d1117] p-3 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Activity overview</h2><p className="mt-1 text-xs text-[#8b949e]">Select a statistic above or a chart label to explore activity.</p></div><span className="rounded-lg border border-[#30363d] bg-[#161b22] px-3 py-2 text-xs tabular-nums text-[#8b949e]">{total.toLocaleString()} activities across four categories</span></div><div className="mt-3"><svg viewBox="-4 -6 368 258" className="mx-auto block h-auto w-full max-w-[420px]" role="group" aria-label="Interactive GitHub activity chart">{[.25,.5,.75,1].map(scale=><polygon key={scale} points={endpoints.map(p=>`${180+(p.x-180)*scale},${120+(p.y-120)*scale}`).join(" ")} fill="none" stroke="#30363d" strokeDasharray="3 3"/>)}{endpoints.map((p,i)=><line key={i} x1={180} y1={120} x2={p.x} y2={p.y} stroke={(active===i||active===-1)?colors[i]:"#484f58"} strokeWidth={(active===i||active===-1)?2.5:1.2}/>)}<polygon points={points.map(p=>p.x+","+p.y).join(" ")} fill="#3fb950" fillOpacity=".2" stroke="#56d364" strokeWidth="2" strokeLinejoin="round"/>{points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={(active===i||active===-1)?5:3} fill={colors[i]} stroke="#0d1117" strokeWidth="1.5"/>)}{labelPositions.map((p,i)=><g key={i} role="button" tabIndex={0} aria-pressed={selected===i} aria-label={labels[i]+": "+values[i].toLocaleString()+", "+formatShare(shares[i])} onPointerEnter={()=>setHovered(i)} onPointerLeave={()=>setHovered(null)} onFocus={()=>setHovered(i)} onBlur={()=>setHovered(null)} onClick={()=>setSelected(i)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setSelected(i);}}} className="cursor-pointer"><title>{labels[i]+": "+values[i].toLocaleString()+" ("+formatShare(shares[i])+")"}</title><rect x={p.x-45} y={p.y-12} width="90" height="35" rx="6" fill={(active===i||active===-1)?"#21262d":"transparent"} stroke={(active===i||active===-1)?colors[i]:"transparent"}/><text x={p.x} y={p.y} textAnchor="middle" fontSize="11" fontWeight="600" fill={(active===i||active===-1)?colors[i]:"#e6edf3"}>{formatShare(shares[i])}</text><text x={p.x} y={p.y+14} textAnchor="middle" fontSize="10" fill="#8b949e">{labels[i]}</text></g>)}</svg></div></section>;
}
const card="min-w-0 rounded-xl border border-[#30363d] bg-[#0d1117] p-3 sm:p-5";
function GithubAsset({src,kind,label}:{src:unknown;kind:"avatar"|"achievement";label:string}){
 const url=githubImageUrl(src,kind);
 const [failed,setFailed]=useState<string|null>(null);
 const size=kind==="avatar"?36:64;
 const Icon=kind==="avatar"?Building2:Award;
 return <span className={`relative flex shrink-0 items-center justify-center overflow-hidden ${kind==="avatar"?"h-9 w-9 rounded-lg border border-[#30363d] bg-[#21262d]":"h-16 w-16 rounded-full"}`}>
  {url&&failed!==url?<Image unoptimized src={url} width={size} height={size} alt={label} onError={()=>setFailed(url)} className="h-full w-full object-contain" referrerPolicy="no-referrer"/>:<Icon aria-label={label+" image unavailable"} size={kind==="avatar"?19:30} className="text-[#8b949e]"/>}
 </span>;
}
function Organizations({items}:{items:GraphOrg[]|null}){
 return items===null?<p className="text-sm text-[#8b949e]">Organization data is unavailable with the current access.</p>:items.length?<div className="flex flex-wrap gap-2">{items.map(org=><a key={org.login} href={org.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-2.5 rounded-lg border border-[#30363d] bg-[#161b22] p-2 pr-3 text-sm text-[#c9d1d9] hover:border-[#58a6ff]"><GithubAsset src={org.avatarUrl} kind="avatar" label={org.login+" logo"}/><span className="min-w-0 break-all font-medium">{org.login}</span></a>)}</div>:<p className="text-sm text-[#8b949e]">No organizations returned for this section.</p>;
}
function LanguageGraph({repositories}:{repositories:readonly {language?:string|null}[]}){
 const rows=languageDistribution(repositories);
 const palette=["#58a6ff","#a371f7","#3fb950","#e3b341","#f778ba","#39c5cf","#ffa657","#8b949e"];
 return <section className={card}><h2 className="font-semibold">Programming languages</h2><p className="mt-1 text-xs text-[#8b949e]">Primary language by repository · {repositories.length} synchronized repositories · all years</p>{rows.length?<><div className="mt-4 flex h-4 overflow-hidden rounded-full bg-[#21262d]" aria-hidden="true">{rows.map((row,i)=><span key={row.name} title={row.name+": "+row.count} style={{width:row.percentage+"%",background:row.name==="Not specified"?"#6e7681":palette[i%palette.length]}}/>)}</div><div className="mt-4 grid gap-x-5 gap-y-3 sm:grid-cols-2">{rows.map((row,i)=><div key={row.name} className="min-w-0"><div className="flex items-center gap-2 text-xs"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{background:row.name==="Not specified"?"#6e7681":palette[i%palette.length]}}/><span className="min-w-0 flex-1 break-all">{row.name}</span><span className="shrink-0 tabular-nums text-[#8b949e]">{row.count} · {row.percentage.toFixed(1)}%</span></div><div className="mt-1.5 h-1.5 rounded-full bg-[#21262d]"><div className="h-full rounded-full" style={{width:row.percentage+"%",background:row.name==="Not specified"?"#6e7681":palette[i%palette.length]}}/></div></div>)}</div></>:<p className="mt-3 text-sm text-[#8b949e]">No synchronized repositories available.</p>}</section>;
}
export default function GithubGraph({repositories=[]}:{repositories?:readonly {language?:string|null}[]}){
 const current=new Date().getFullYear();
 const [year,setYear]=useState(current),[data,setData]=useState<GraphData|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[selected,setSelected]=useState<string|null>(null);
 const [metric,setMetric]=useState(-1),[hoverMetric,setHoverMetric]=useState<number|null>(null);
 const syncRef=useRef<ReturnType<typeof createGraphSync>|null>(null);
 useEffect(()=>{
  const controller=new AbortController();
  const sync=createGraphSync({
   visible:()=>document.visibilityState==="visible"&&navigator.onLine,
   load:async()=>{
    setLoading(true);
    try{
     const r=await fetch("/api/dashboard/insights?year="+year,{signal:controller.signal,cache:"no-store"});
     const body=await r.json();
     if(!r.ok){if(!controller.signal.aborted)setError(body.error||"Could not load activity.");return r.status;}
     if(!controller.signal.aborted){setData(body as GraphData);setError("");}
     return r.status;
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Could not load activity.");return 0;}
    finally{if(!controller.signal.aborted)setLoading(false);}
   },
  });
  syncRef.current=sync;
  const tick=()=>void sync.refresh();
  const first=window.setTimeout(tick,0);
  const timer=window.setInterval(tick,5_000);
  document.addEventListener("visibilitychange",tick);
  window.addEventListener("focus",tick);
  window.addEventListener("online",tick);
  return()=>{sync.stop();controller.abort();syncRef.current=null;window.clearTimeout(first);window.clearInterval(timer);document.removeEventListener("visibilitychange",tick);window.removeEventListener("focus",tick);window.removeEventListener("online",tick);};
 },[year]);
 const reload=()=>void syncRef.current?.refresh(true);
 const visible=data?.year===year?data:null;
 const years=data?.years??[current,year];
 const day=visible?.days.find(d=>d.date===selected);
 const totals=visible?monthlyTotals(visible.days,year):[];
 return <section className="mt-5 space-y-4">
 <div className="flex flex-wrap items-center justify-between gap-3">
  <div className="min-w-0"><p className="flex items-center gap-2 text-sm font-medium"><Activity size={16} className="text-[#76e2c6]"/> GitHub activity</p><p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#8b949e]"><span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${error?"bg-[#d29922]":loading?"animate-pulse bg-[#79c0ff]":"bg-[#3fb950]"}`}/>{error?"Auto sync paused / backing off":loading?"Syncing…":"Auto sync · 1 min"}</span>{visible&&<span>· Updated {new Date(visible.syncedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</span>}</p></div>
  <div className="flex min-w-0 gap-2"><label className="sr-only" htmlFor="graph-year">Contribution year</label><select id="graph-year" value={year} onChange={e=>{setYear(Number(e.target.value));setLoading(true);setError("");setSelected(null);}} className="min-h-11 flex-1 rounded-lg border border-[#30363d] bg-[#161b22] px-3 py-2 text-sm sm:min-h-9">{[...new Set(years)].map(y=><option key={y}>{y}</option>)}</select></div>
 </div>
 {loading&&!visible&&<p role="status" className="flex items-center gap-2 text-sm text-[#8b949e]"><LoaderCircle size={16} className="animate-spin"/> Loading GitHub activity…</p>}
 {error&&<div role="alert" className="rounded-lg border border-[#da3633]/50 bg-[#da3633]/10 p-3 text-sm text-[#ff7b72]">{error}{visible&&" Showing the last successful sync."} <button onClick={reload} disabled={loading} className="ml-2 underline">Retry</button></div>}
 {visible&&<>
 <div className="grid grid-cols-2 gap-3">
  {([{label:"Followers",count:visible.followers,icon:Users,tab:"followers"},{label:"Following",count:visible.following,icon:UserPlus,tab:"following"}]).map(item=><a key={item.tab} href={visible.profileUrl+"?tab="+item.tab} target="_blank" rel="noreferrer" className={card+" flex items-center gap-2 sm:gap-3 transition-colors hover:border-[#58a6ff]"}><span className="flex h-8 w-8 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg bg-[#1f6feb]/15 text-[#79c0ff]"><item.icon size={20}/></span><div className="min-w-0 flex-1"><p className="text-lg sm:text-xl font-semibold tabular-nums">{item.count==null?"—":item.count.toLocaleString()}</p><p className="text-xs text-[#8b949e]">{item.label}{item.count==null?" · unavailable":""}</p></div></a>)}
 </div>
 <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{([{label:"Contributions",axis:-1,value:visible.totalContributions,icon:Activity,color:"#76e2c6"},{label:"Commits",axis:3,value:visible.totalCommits,icon:GitCommit,color:"#79c0ff"},{label:"Pull requests",axis:2,value:visible.totalPullRequests,icon:GitPullRequest,color:"#d2a8ff"},{label:"Issues",axis:1,value:visible.totalIssues,icon:CircleDot,color:"#e3b341"},{label:"Reviews",axis:0,value:visible.totalReviews,icon:MessageSquare,color:"#ff9bce"}]).map(m=><button type="button" key={m.label} aria-pressed={metric===m.axis} aria-controls="activity-overview" onClick={()=>setMetric(m.axis)} onPointerEnter={()=>setHoverMetric(m.axis)} onPointerLeave={()=>setHoverMetric(null)} onFocus={()=>setHoverMetric(m.axis)} onBlur={()=>setHoverMetric(null)} className="min-w-0 rounded-xl border bg-[#0d1117] p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[#58a6ff]" style={{borderColor:(hoverMetric??metric)===m.axis?m.color:"#30363d",background:metric===m.axis?"#161b22":undefined}}><m.icon size={18} style={{color:m.color}}/><p className="mt-2 text-lg font-semibold tabular-nums">{m.value.toLocaleString()}</p><p className="mt-1 text-xs text-[#8b949e]">{m.label}</p></button>)}</div>
 <ActivityRadar data={visible} selected={metric} setSelected={setMetric} hovered={hoverMetric} setHovered={setHoverMetric}/><div className={card}><h2 className="font-semibold">Contribution calendar</h2><p className="mt-1 text-xs text-[#8b949e]">Select a day to see its activity. <span className="lg:hidden">Swipe to explore more dates.</span></p><div tabIndex={0} role="region" aria-label="Scrollable contribution calendar" className="graph-calendar mt-4 overflow-x-auto pb-2"><div className="grid w-full min-w-[680px] items-center gap-[3px]" style={{gridTemplateColumns:`30px repeat(${contributionWeeks(visible.days,year).length}, minmax(0,1fr))`,gridTemplateRows:"18px repeat(7,auto)"}}><span style={{gridColumn:1,gridRow:1}}/>{contributionWeeks(visible.days,year).map((week,i)=>{const first=week.find(d=>d&&d.date.slice(8)==="01");return first?<span key={"month-"+i} className="whitespace-nowrap text-[10px] text-[#8b949e]" style={{gridColumn:`${i+2} / span 3`,gridRow:1}}>{months[Number(first.date.slice(5,7))-1]}</span>:null;})}{["","Mon","","Wed","","Fri",""].map((label,i)=><span key={"day-"+i} className="whitespace-nowrap text-[10px] leading-3 text-[#8b949e]" style={{gridColumn:1,gridRow:i+2}}>{label}</span>)}{contributionWeeks(visible.days,year).flatMap((week,i)=>week.map((d,j)=>d?<button type="button" key={d.date} title={d.date+": "+d.contributionCount+" contributions"} aria-label={d.date+": "+d.contributionCount+" contributions"} aria-pressed={selected===d.date} onClick={()=>setSelected(d.date)} className="aspect-square w-full min-w-0 rounded-[2px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f0f6fc] aria-pressed:ring-2 aria-pressed:ring-white" style={{gridColumn:i+2,gridRow:j+2,background:colors[d.contributionLevel]||colors.NONE}}/>:<span key={i+"-"+j} className="aspect-square w-full min-w-0" style={{gridColumn:i+2,gridRow:j+2}}/>))}</div></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8b949e]"><span aria-live="polite">{day?day.date+" · "+day.contributionCount+" contributions":"Select any available day"}</span><span className="flex items-center gap-1.5">Less {Object.values(colors).map(c=><span key={c} className="h-3 w-3 rounded-sm" style={{background:c}}/>)} More</span></div></div>
 <div className={card}><h2 className="font-semibold">Monthly activity</h2><div className="mt-4 grid grid-cols-6 items-end gap-x-2 gap-y-4 sm:grid-cols-12 sm:gap-3" role="img" aria-label={months.map((m,i)=>m+": "+totals[i]).join(", ")}>{totals.map((value,i)=><div key={i} className="flex min-w-0 flex-col items-center gap-2"><span className="text-[10px] tabular-nums text-[#8b949e]">{value}</span><div className="flex h-20 sm:h-28 w-full items-end rounded-md bg-[#161b22]"><div className="w-full rounded-md bg-[#35a99b]" style={{height:value?Math.max(4,value/Math.max(1,...totals)*100)+"%":"0"}}/></div><span className="text-[10px] text-[#8b949e]">{months[i]}</span></div>)}</div></div>
 <LanguageGraph repositories={repositories}/>
 <div className="grid gap-4 lg:grid-cols-2"><div className={card}><h2 className="mb-3 flex items-center gap-2 font-semibold"><Building2 size={17} className="text-[#79c0ff]"/> Contributed organizations</h2><Organizations items={visible.contributingOrganizations}/></div><div className={card}><h2 className="mb-3 flex items-center gap-2 font-semibold"><Building2 size={17} className="text-[#79c0ff]"/> Organization memberships</h2><Organizations items={visible.organizations}/>{(!visible.organizations?.length||visible.organizationAccess==="restricted")&&<p className="mt-3 text-xs text-[#8b949e]">Memberships may be hidden by OAuth permissions or organization access restrictions. <a href="https://github.com/settings/connections/applications" target="_blank" rel="noreferrer" className="text-[#79c0ff] underline">Review GitHub access</a> or <a href="/api/auth/github" className="text-[#79c0ff] underline">reauthorize</a>.</p>}</div>
 <div className={card}><h2 className="mb-4 flex items-center gap-2 font-semibold"><Award size={17} className="text-[#d2a8ff]"/> Highlights</h2>{visible.highlights.length?<div className="flex flex-wrap gap-2">{visible.highlights.map(h=><span key={h} className="inline-flex items-center gap-2 rounded-full border border-[#8957e5]/50 bg-[#8957e5]/10 px-3 py-1 text-xs text-[#d2a8ff]">{h==="Developer Program Member"?<Cpu size={14} aria-hidden="true"/>:h==="PRO"?<Star size={14} aria-hidden="true"/>:<Award size={14} aria-hidden="true"/>}{h}</span>)}</div>:<p className="text-sm text-[#8b949e]">No highlights returned.</p>}{!visible.planAvailable&&<p className="mt-3 text-xs text-[#8b949e]">GitHub did not expose your plan.</p>}</div>
 <div className={card}><h2 className="mb-4 flex items-center gap-2 font-semibold"><Award size={17} className="text-[#e3b341]"/> Achievements</h2>{visible.achievements?<div className="flex flex-wrap gap-3" title={visible.achievementSource==="profile-snapshot"?"Previously observed badges; live achievement sync is unavailable.":undefined}>{visible.achievements.map(a=><a key={a.name} href={visible.profileUrl+"?tab=achievements"} target="_blank" rel="noreferrer" className="relative flex min-w-0 flex-col items-center gap-2 p-2 text-center hover:opacity-80"><GithubAsset src={a.imageUrl} kind="achievement" label={a.name+" badge"}/><div><p className="text-xs font-medium">{a.name}</p>{a.tier&&<span className="absolute right-0 top-12 rounded-full border border-[#0d1117] bg-[#f2c5a5] px-1.5 py-0.5 text-[10px] font-bold text-[#432b20]">{a.tier==="bronze"?"x2":a.tier}</span>}</div></a>)}</div>:<p className="text-sm text-[#8b949e]">Public achievements could not be verified. GitHub may hide them.</p>}</div></div>

 </>}
 </section>;
}
