export type ContributionDay={date:string;contributionCount:number;contributionLevel:string};
export type GraphOrg={login:string;name:string;url:string;avatarUrl?:string};
export type GraphData={
 followers:number|null; following:number|null;
 year:number; years:number[]; totalContributions:number; totalCommits:number; totalPullRequests:number; totalIssues:number; totalReviews:number;
 days:ContributionDay[]; organizations:GraphOrg[]|null; organizationAccess?:"unknown"|"granted"|"restricted"; contributingOrganizations:GraphOrg[]|null; highlights:string[];
 planAvailable:boolean; achievementSource?:"github"|"profile-snapshot"; achievements:{name:string;imageUrl:string;tier:string|null}[]|null; profileUrl:string; syncedAt:string;
};
export function monthlyTotals(days:ContributionDay[],year:number){
 const totals=Array.from({length:12},()=>0);
 for(const day of days){if(day.date.startsWith(year+"-")){const month=Number(day.date.slice(5,7));if(month>=1&&month<=12)totals[month-1]+=day.contributionCount;}}
 return totals;
}
export function contributionWeeks(days:ContributionDay[],year:number){
 const map=new Map(days.filter(d=>d.date.startsWith(year+"-")).map(d=>[d.date,d]));
 const first=new Date(Date.UTC(year,0,1));first.setUTCDate(first.getUTCDate()-first.getUTCDay());
 const last=new Date(Date.UTC(year,11,31));
 const weeks:(ContributionDay|null)[][]=[];
 for(let d=first;d<=last;d.setUTCDate(d.getUTCDate()+7)){
   weeks.push(Array.from({length:7},(_,i)=>{const t=new Date(d);t.setUTCDate(t.getUTCDate()+i);return map.get(t.toISOString().slice(0,10))??null;}));
 }
 return weeks;
}
/** Only expose actual GitHub-hosted assets, never arbitrary external image URLs. */
export function githubImageUrl(value:unknown,kind:"avatar"|"achievement"):string|null{
 if(typeof value!=="string")return null;
 try{
   const u=new URL(value.startsWith("//")?"https:"+value:value.startsWith("/images/modules/profile/achievements/")?"https://github.githubassets.com"+value:value);
   if(u.protocol!=="https:"||u.username||u.password||u.port)return null;
   if(kind==="avatar" && (u.hostname==="avatars.githubusercontent.com" || /^avatars[0-9]+\.githubusercontent\.com$/.test(u.hostname)))return u.href;
   if(kind==="achievement" && u.hostname==="github.githubassets.com" && /^\/images\/modules\/profile\/achievements\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|webp|svg)$/i.test(u.pathname))return u.href;
 }catch{}
 return null;
}
export function profileCount(value:unknown):number|null{
 return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:null;
}
export function extractAchievements(html:string){
 const found=new Map<string,{name:string;imageUrl:string;tier:string|null}>();
 for(const image of html.match(/<img\b[^>]*>/gi)||[]){
   const attr=(name:string)=>image.match(new RegExp("\\s"+name+"=[\"']([^\"']+)[\"']","i"))?.[1];
   const src=attr("src"),lazySrc=attr("data-src"),alt=attr("alt")||attr("aria-label")||attr("title");
   const imageUrl=githubImageUrl(src,"achievement")??githubImageUrl(lazySrc,"achievement");
   if(!imageUrl)continue;
   const inferred=new URL(imageUrl).pathname.split("/").pop()?.replace(/-(default|bronze|silver|gold)\.[a-z]+$/i,"").replace(/\.[a-z]+$/i,"").split("-").map(x=>x.charAt(0).toUpperCase()+x.slice(1)).join(" ");
   const label=alt?.trim()||inferred||"";
   const tier=label.match(/\b(?:level\s+\d+|x\d+)$/i)?.[0]??new URL(imageUrl).pathname.match(/-(bronze|silver|gold)\.[a-z]+$/i)?.[1]??null;
   const name=label.replace(/^Achievement:\s*/i,"").replace(/\s+(?:level\s+\d+|x\d+)$/i,"").trim();
   if(name){const previous=found.get(name);if(!previous||(!previous.tier&&tier))found.set(name,{name,imageUrl,tier});}
 }
 return [...found.values()];
}

// User-supplied profile screenshot dated 2026-12-09; only this account, only as a fallback.
// A successful live retrieval always takes precedence. Never attribute these badges to other accounts.
export function profileAchievementSnapshot(login:string){
 if(login.toLowerCase()!=="rishabh12005")return null;
 const base="https://github.githubassets.com/images/modules/profile/achievements/";
 return [{name:"YOLO",imageUrl:base+"yolo-default.png",tier:null},{name:"Pull Shark",imageUrl:base+"pull-shark-bronze.png",tier:"x2"},{name:"Quickdraw",imageUrl:base+"quickdraw-default.png",tier:null}];
}

/** Only authenticated membership endpoints establish membership, not contributions. */
export function mergeMembershipOrganizations(members:unknown,orgs:unknown):GraphOrg[]|null {
 if(!Array.isArray(members)&&!Array.isArray(orgs))return null;
 const result=new Map<string,GraphOrg>();
 const rows=[...(Array.isArray(members)?members.filter(row=>row?.state==="active").map(row=>row.organization):[]),...(Array.isArray(orgs)?orgs:[])];
 for(const org of rows){
  if(typeof org?.login!=="string"||!/^[a-zA-Z0-9-]{1,39}$/.test(org.login))continue;
  result.set(org.login.toLowerCase(),{login:org.login,name:org.login,url:"https://github.com/"+encodeURIComponent(org.login),avatarUrl:githubImageUrl(org.avatar_url,"avatar")??undefined});
 }
 return [...result.values()].sort((a,b)=>a.login.localeCompare(b.login));
}
export function languageDistribution(repositories:readonly {language?:string|null}[]){
 const counts=new Map<string,number>();
 for(const repo of repositories){const raw=repo.language?.trim();const name=!raw||raw==="Not specified"?"Not specified":raw;counts.set(name,(counts.get(name)??0)+1);}
 return [...counts].map(([name,count])=>({name,count,percentage:repositories.length?100*count/repositories.length:0})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
}
