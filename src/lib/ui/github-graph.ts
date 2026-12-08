export type ContributionDay={date:string;contributionCount:number;contributionLevel:string};
export type GraphOrg={login:string;name:string;url:string;avatarUrl?:string};
export type GraphData={
 year:number; years:number[]; totalContributions:number; totalCommits:number; totalPullRequests:number; totalIssues:number; totalReviews:number;
 days:ContributionDay[]; organizations:GraphOrg[]|null; contributingOrganizations:GraphOrg[]|null; highlights:string[];
 planAvailable:boolean; achievements:{name:string;imageUrl:string;tier:string|null}[]|null; profileUrl:string; syncedAt:string;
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
export function extractAchievements(html:string){
 const found=new Map<string,{name:string;imageUrl:string;tier:string|null}>();
 for(const image of html.match(/<img\b[^>]*>/gi)||[]){
   const src=image.match(/\bsrc=["']([^"']+)["']/i)?.[1];
   const alt=image.match(/\balt=["']([^"']+)["']/i)?.[1];
   if(!src||!alt)continue;
   let url:URL;try{url=new URL(src.startsWith("//")?"https:"+src:src);}catch{continue;}
   if(url.protocol!=="https:"||url.hostname!=="github.githubassets.com"||!url.pathname.startsWith("/images/modules/profile/achievements/"))continue;
   const tier=alt.match(/\b(?:level\s+\d+|x\d+)$/i)?.[0]??null;
   const name=alt.replace(/^Achievement:\s*/i,"").replace(/\s+(?:level\s+\d+|x\d+)$/i,"").trim();
   if(name)found.set(name,{name,imageUrl:url.href,tier});
 }
 return [...found.values()];
}
