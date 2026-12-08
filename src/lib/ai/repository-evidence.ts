import { queryTerms, rankChatPaths } from "./chat-grounding.ts";
import { ProviderError } from "./provider-client.ts";
import { type EngineeringEvidence, type FileSample, validRepoName } from "./engineering-analysis.ts";

type RecordValue = Record<string,unknown>;
const obj=(v:unknown):RecordValue => v&&typeof v==="object"&&!Array.isArray(v)?v as RecordValue:{};
const list=(v:unknown):RecordValue[]|null => Array.isArray(v)?v.map(obj):null;
// Remove obvious credentials and credential-bearing assignments. This is defense in
// depth, not a secret scanner; users explicitly consent to cloud source sampling.
export function redactEvidence(value:string) {
  return value.replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\n]*PRIVATE KEY-----/g,"[redacted private key]")
    .replace(/\b(?:gh[pousr]_[a-zA-Z0-9_]{15,}|github_pat_[a-zA-Z0-9_]{15,}|sk-[a-zA-Z0-9_-]{15,}|AKIA[A-Z0-9]{16}|AIza[a-zA-Z0-9_-]{30,}|eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)\b/g,"[redacted token]")
    .replace(/(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s/@:]+:[^\s/@]+@/gi,"[redacted credentials]@")
    .replace(/^.*\b(?:password|passwd|api[_-]?key|access[_-]?token|client[_-]?secret|private[_-]?key|authorization|database[_-]?url)\s*["']?\s*[:=].*$/gim,"[redacted credential-related line]");
}
const str=(v:unknown,max=160):string => typeof v==="string"?redactEvidence(v).slice(0,max):"";
const num=(v:unknown):number => typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:0;
const nullable=(v:unknown,max=80):string|null => typeof v==="string"?str(v,max):null;
const safePath=(p:string) => p.length<=180 && !/(?:^|\/)(?:\.git|node_modules|vendor|dist|build|coverage|\.next|\.venv|venv|__pycache__|generated|secrets?|credentials?|certs?|keys?)(?:\/|$)/i.test(p) &&
  !/(?:^|\/)(?:\.env[^/]*|[^/]*(?:secret|credential|password|token|private[-_]?key)[^/]*|id_rsa|id_ed25519)(?:\/|$)/i.test(p) && !/\.(?:pem|p12|pfx|key|crt|jks|keystore|lock|map)$/i.test(p);
function kind(path:string) {
  if (/^readme(?:\.|$)/i.test(path)) return "README";
  if (/^(?:package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|composer\.json|Gemfile|.*\.csproj)$/i.test(path)) return "manifest";
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(path)) return "workflow";
  if (/^(?:Dockerfile|render\.yaml|vercel\.json|compose\.ya?ml|docker-compose\.ya?ml)$/i.test(path)) return "deployment";
  if (/(?:^|\/)(?:test[s]?|__tests__|spec[s]?)(?:\/|$)|\.(?:test|spec)\./i.test(path) && /\.(?:ts|tsx|js|jsx|mjs|py|java|kt|go|rs|rb|cs|cpp|c|php)$/i.test(path)) return "test";
  if (/^(?:docs\/[^/]+|CONTRIBUTING|CHANGELOG|ARCHITECTURE|SECURITY|REQUIREMENTS)(?:\.(?:md|rst|txt))$/i.test(path)) return "documentation";
  if (!/\.(?:config|d)\.[^.]+$/i.test(path) && !/^(?:next-env|vite-env)\./i.test(path) && /^(?:src\/|app\/|lib\/|server\/|client\/|backend\/|frontend\/|[a-zA-Z0-9_-]+\.)/i.test(path) && /\.(?:ts|tsx|js|jsx|mjs|py|java|kt|go|rs|rb|cs|cpp|c|php|swift)$/i.test(path) && !/\.min\./i.test(path)) return "source";
  return null;
}
type TreeFile={path:string;sha:string;size:number;kind:string};
function eligibleFiles(tree:unknown,chat=false):TreeFile[] {
  return (list(tree)||[]).flatMap(f=>{
    const path=typeof f.path==="string"?f.path:"";
    const category=kind(path) || (chat && /\.(?:md|rst|txt|json|ya?ml|toml|ini|conf|xml|sql|kt|kts|swift|vue|svelte|sh|ps1|dart|html|css|h|hpp|cxx|ex|exs|scala)$/i.test(path) ? "related file" : null);
    return f.type==="blob" && (f.mode==="100644"||f.mode==="100755") && safePath(path) && category && typeof f.sha==="string" && /^[0-9a-f]{40}$/i.test(f.sha) && typeof f.size==="number" && f.size>0 && f.size<=65_536 ? [{path,sha:f.sha,size:f.size,kind:category}]:[];
  }).sort((a,b)=>{const rank=(p:string)=>/^(?:src|app|lib|server|client|backend|frontend)\//i.test(p)?0:1;return rank(a.path)-rank(b.path)||a.path.split("/").length-b.path.split("/").length||a.path.localeCompare(b.path);});
}
export function chooseFileSamples(tree:unknown,depth:"portfolio"|"detail",question="",requestedPaths?:string[]):TreeFile[] {
  const eligible=eligibleFiles(tree,Boolean(question)||requestedPaths!==undefined);
  const chosen:TreeFile[]=[];
  const selected=requestedPaths??(question?rankChatPaths(eligible.map(f=>f.path),question):[]);
  for(const path of selected.slice(0,4)){
    const item=eligible.find(f=>f.path===path);
    if(item&&!chosen.includes(item))chosen.push(item);
  }
  const categories=depth==="portfolio"?["README","manifest","source","test"]:["README","manifest","source","test","workflow","deployment","documentation","source"];
  for(const category of categories) {const item=eligible.find(f=>f.kind===category&&!chosen.includes(f));if(item && chosen.length<(depth==="detail"?8:4))chosen.push(item);}
  return chosen;
}

async function readGitHub(url:string,token:string,fetcher:typeof fetch,required=false):Promise<unknown> {
  let response:Response;
  try {response=await fetcher(url,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"RepoPilot"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});}
  catch {if(required)throw new ProviderError(502,"Could not reach GitHub to collect repository evidence.");return null;}
  if(!response.ok){if(required)throw new ProviderError(response.status===401?401:response.status===404?404:502,"Repository evidence is not accessible from GitHub (HTTP "+response.status+").");return null;}
  try{return await response.json();}catch{if(required)throw new ProviderError(502,"Invalid GitHub repository response.");return null;}
}
/** Send only eligible repository paths to the signed-in browser for private local ranking. */
export async function collectEngineeringFileIndex(owner:string,repo:string,token:string,fetcher:typeof fetch=fetch){
  if(!validRepoName(owner,repo))throw new ProviderError(400,"Invalid repository owner or name.");
  const root="https://api.github.com/repos/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repo);
  const meta=obj(await readGitHub(root,token,fetcher,true));
  const branch=str(meta.default_branch,180);
  if(!num(meta.id)||!branch)throw new ProviderError(502,"GitHub did not return valid repository identity.");
  const tree=obj(await readGitHub(root+"/git/trees/"+encodeURIComponent(branch)+"?recursive=1",token,fetcher));
  const files=eligibleFiles(tree.tree,true);
  // Exclude path names that redaction would alter; never transmit them as hints.
  const paths=files.map(f=>f.path).filter(p=>str(p,180)===p).slice(0,5000);
  return {id:num(meta.id),paths};
}
export async function collectEngineeringEvidence(owner:string,repo:string,token:string,depth:"portfolio"|"detail",fetcher:typeof fetch=fetch,question="",requestedPaths?:string[],options:{includeFileSamples?:boolean}={}):Promise<EngineeringEvidence> {
  if(!validRepoName(owner,repo))throw new ProviderError(400,"Invalid repository owner or name.");
  const root="https://api.github.com/repos/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repo);
  const get=(path:string,required=false)=>readGitHub(root+path,token,fetcher,required);
  const meta=obj(await get("",true));
  const branch=str(meta.default_branch,180);
  if(!num(meta.id)||!branch)throw new ProviderError(502,"GitHub did not return valid repository identity.");
  const detail=depth==="detail";
  const limit=detail?10:3;
  // Bounded fixed endpoints only; never follow repository-supplied URLs.
  const [treeRaw,issuesRaw,pullsRaw,runsRaw,commitsRaw,releasesRaw,deployRaw,alertsRaw]=await Promise.all([
    get("/git/trees/"+encodeURIComponent(branch)+"?recursive=1"),
    get("/issues?state=open&per_page="+limit),get("/pulls?state=open&per_page="+limit),
    get("/actions/runs?branch="+encodeURIComponent(branch)+"&per_page="+(detail?15:8)),
    get("/commits?sha="+encodeURIComponent(branch)+"&per_page="+limit),get("/releases?per_page="+(detail?5:2)),
    get("/deployments?per_page="+(detail?3:1)),get("/dependabot/alerts?state=open&per_page="+(detail?30:10)),
  ]);
  const entries=list(obj(treeRaw).tree);
  const paths=(entries||[]).filter(f=>f.type==="blob"&&typeof f.path==="string"&&safePath(f.path)).map(f=>str(f.path,180));
  const pick=(check:(p:string)=>boolean)=>paths.filter(check).slice(0,detail?10:3);
  const samples=options.includeFileSamples===false?[]:chooseFileSamples(entries,depth,question,requestedPaths);
  const files:FileSample[]=[];
  // Fetch at most eight immutable blobs, with a small sample from each.
  await Promise.all(samples.map(async sample=>{
    const data=obj(await get("/git/blobs/"+sample.sha));
    if(data.encoding!=="base64"||typeof data.content!=="string"||data.content.length>100000)return;
    const raw=Buffer.from(data.content.replace(/\s/g,""),"base64").toString("utf8");
    if(raw.includes("\u0000")||raw.includes("\uFFFD"))return;
    const clean=redactEvidence(raw);
    const max=detail?(question||requestedPaths!==undefined?1800:1100):350;
    // For chat, center the excerpt around a matching symbol or term when possible.
    // Do not claim exact line numbers: redaction can change source length.
    const terms=question?queryTerms(question):[];
    const lower=clean.toLowerCase();
    let match=-1;
    for(const term of terms){const index=lower.indexOf(term);if(index>=0){match=index;break;}}
    const start=match>max/2?Math.max(0,match-Math.floor(max/3)):0;
    files.push({path:str(sample.path,180),kind:sample.kind,excerpt:clean.slice(start,start+max),truncated:start>0||clean.length>start+max});
  }));
  files.sort((a,b)=>samples.findIndex(s=>str(s.path,180)===a.path)-samples.findIndex(s=>str(s.path,180)===b.path));
  const runs=list(obj(runsRaw).workflow_runs);
  const seen=new Set<string>();
  const latest=(runs||[]).filter(r=>r.head_branch===branch).sort((a,b)=>{const first=Date.parse(String(a.created_at||"")),second=Date.parse(String(b.created_at||""));return Number.isFinite(first)&&Number.isFinite(second)?second-first:0;}).filter(r=>{const name=String(r.workflow_id||r.name);if(seen.has(name))return false;seen.add(name);return true;});
  const deps=list(deployRaw);
  const deployments=deps===null?null:await Promise.all(deps.filter((d,i)=>deps.findIndex(other=>other.environment===d.environment)===i).slice(0,detail?3:1).map(async d=>{
    const id=num(d.id);const statuses=id?list(await get("/deployments/"+id+"/statuses?per_page=1")):null;
    return {environment:str(d.environment,80),state:nullable(statuses?.[0]?.state)};
  }));
  const alerts=list(alertsRaw);
  const limitations=["Read-only sample; code and tests are not executed; coverage and full security audit are not measured.","Only default-branch tree and bounded recent records; file excerpts may omit relevant implementation."];
  if(question||requestedPaths!==undefined)limitations.push("Question-related file paths are ranked before general engineering samples; this is not a full-text search, and workflow job logs are not included.");
  if(!entries)limitations.push("File tree unavailable.");else if(obj(treeRaw).truncated===true)limitations.push("GitHub returned a truncated tree.");
  if(files.length<samples.length)limitations.push("Some selected file samples could not be read.");
  if(options.includeFileSamples===false)limitations.push("Health check inspects file paths and GitHub records, not source file contents.");
  else if(!files.length)limitations.push("No eligible source or documentation sample was read.");
  if(alerts===null)limitations.push("Dependabot alerts unavailable (permissions, disabled or API error).");
  const optional=[["Issues",issuesRaw],["Pull requests",pullsRaw],["Workflow runs",runsRaw],["Commits",commitsRaw],["Releases",releasesRaw],["Deployments",deployRaw]] as const;
  for(const [label,value] of optional)if(value===null)limitations.push(label+" unavailable.");
  if(alerts?.length===(detail?30:10))limitations.push("Dependabot list reached sample limit; more alerts may exist.");
  return {
    repository:{id:num(meta.id),name:str(meta.full_name,200),description:str(meta.description,detail?500:220),language:str(meta.language,80),branch,archived:meta.archived===true,private:meta.private===true,pushedAt:nullable(meta.pushed_at),openIssues:num(meta.open_issues_count),url:"https://github.com/"+owner+"/"+repo},
    tree:entries?{count:entries.length,complete:obj(treeRaw).truncated===false,directories:[...new Set(paths.filter(p=>p.includes("/")).map(p=>p.split("/")[0]))].slice(0,detail?15:5),
      tests:pick(p=>kind(p)==="test"),workflows:pick(p=>kind(p)==="workflow"),manifests:pick(p=>kind(p)==="manifest"),docs:pick(p=>["README","documentation"].includes(kind(p)||"")),deployment:pick(p=>kind(p)==="deployment"),security:pick(p=>/SECURITY\.md$|^\.github\/dependabot\.ya?ml$/i.test(p))}:null,
    files,
    issues:list(issuesRaw)?.filter(i=>!i.pull_request).map(i=>({number:num(i.number),title:str(i.title,100),labels:(list(i.labels)||[]).slice(0,3).map(l=>str(l.name,50))}))??null,
    pulls:list(pullsRaw)?.map(p=>({number:num(p.number),title:str(p.title,100),draft:p.draft===true,reviewRequested:(list(p.requested_reviewers)?.length||0)>0||(list(p.requested_teams)?.length||0)>0}))??null,
    workflows:runs===null?null:latest.slice(0,limit).map(r=>({name:str(r.name,100),status:str(r.status,50),conclusion:nullable(r.conclusion),branch:str(r.head_branch,180),url:"https://github.com/"+owner+"/"+repo+"/actions/runs/"+num(r.id)})),
    commits:list(commitsRaw)?.map(c=>({sha:str(c.sha,12),date:str(obj(obj(c.commit).committer).date,50),message:str(obj(c.commit).message,100)}))??null,
    releases:list(releasesRaw)?.map(r=>({tag:str(r.tag_name,80),publishedAt:nullable(r.published_at),prerelease:r.prerelease===true}))??null,
    deployments,alerts:alerts?.map(a=>({number:num(a.number),severity:str(obj(a.security_advisory).severity,30),package:str(obj(obj(a.dependency).package).name,80)}))??null,
    limitations
  };
}
