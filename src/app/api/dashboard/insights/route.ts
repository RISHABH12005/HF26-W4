import { NextRequest, NextResponse } from "next/server";
import { openSession, SESSION_COOKIE } from "@/lib/auth/github-session";
import { profileAchievementSnapshot, mergeMembershipOrganizations, extractAchievements, githubImageUrl, profileCount, type ContributionDay, type GraphOrg, type GraphData } from "@/lib/ui/github-graph";

export const dynamic="force-dynamic";
type Owner=GraphOrg & {__typename:string};
type Groups={repository:{owner:Owner}}[];
type Collection={contributionYears:number[];totalCommitContributions:number;totalIssueContributions:number;totalPullRequestContributions:number;totalPullRequestReviewContributions:number;contributionCalendar:{totalContributions:number;weeks:{contributionDays:ContributionDay[]}[]}; commits:Groups; issues:Groups; pulls:Groups; reviews:Groups};
type Viewer={url:string;followers?:{totalCount:number};following?:{totalCount:number};isDeveloperProgramMember:boolean;isCampusExpert:boolean;isBountyHunter:boolean;isGitHubStar:boolean;contributionsCollection:Collection};
const ownerFields="repository { owner { __typename login url avatarUrl } }";
const query=`query Graph($from:DateTime!,$to:DateTime!){viewer{
 url followers { totalCount } following { totalCount } isDeveloperProgramMember isCampusExpert isBountyHunter isGitHubStar
 contributionsCollection(from:$from,to:$to){
 contributionYears totalCommitContributions totalIssueContributions totalPullRequestContributions totalPullRequestReviewContributions
 contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
 }}}`;
const orgQuery=`query ContributingOrganizations($from:DateTime!,$to:DateTime!){viewer{contributionsCollection(from:$from,to:$to){
 commits:commitContributionsByRepository(maxRepositories:100){${ownerFields}}
 issues:issueContributionsByRepository(maxRepositories:100){${ownerFields}}
 pulls:pullRequestContributionsByRepository(maxRepositories:100){${ownerFields}}
 reviews:pullRequestReviewContributionsByRepository(maxRepositories:100){${ownerFields}}
 }}}`;
export async function GET(request:NextRequest){
 const session=openSession(request.cookies.get(SESSION_COOKIE)?.value);
 if(!session)return NextResponse.json({error:"Sign in with GitHub to view your graph."},{status:401});
 const now=new Date(),currentYear=now.getUTCFullYear();
 const year=Number(request.nextUrl.searchParams.get("year")||currentYear);
 if(!Number.isInteger(year)||year<2008||year>currentYear)return NextResponse.json({error:"Select a valid year."},{status:400});
 const headers={Authorization:"Bearer "+session.accessToken,Accept:"application/vnd.github+json","Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"};
 const opts={headers,cache:"no-store" as const,redirect:"error" as const,signal:AbortSignal.timeout(15000)};
 try{
 const variables={from:new Date(Date.UTC(year,0,1)).toISOString(),to:(year===currentYear?now:new Date(Date.UTC(year,11,31,23,59,59))).toISOString()};
 const profileUrl="https://github.com/"+encodeURIComponent(session.login);
 const publicProfile=(url:string)=>fetch(url,{headers:{"User-Agent":"RepoPilot",Accept:"text/html"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)}).catch(()=>null);
 const [graph,members,profile,account,orgGraph,profileOverview,userOrgs,publicOrgs]=await Promise.all([
 fetch("https://api.github.com/graphql",{...opts,method:"POST",body:JSON.stringify({query,variables})}),
 fetch("https://api.github.com/user/memberships/orgs?state=active&per_page=100",opts).catch(()=>null),
 publicProfile(profileUrl+"?tab=achievements"),
 fetch("https://api.github.com/user",opts).catch(()=>null),
 fetch("https://api.github.com/graphql",{...opts,method:"POST",body:JSON.stringify({query:orgQuery,variables})}).catch(()=>null),
 publicProfile(profileUrl),
 fetch("https://api.github.com/user/orgs?per_page=100",opts).catch(()=>null),
 fetch("https://api.github.com/users/"+encodeURIComponent(session.login)+"/orgs?per_page=100",{headers:{Accept:"application/vnd.github+json","User-Agent":"RepoPilot"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)}).catch(()=>null),
 ]);
 if(!graph.ok)return NextResponse.json({error:graph.status===401?"GitHub authorization expired. Sign in again.":"GitHub analytics are temporarily unavailable."},{status:graph.status===401?401:502});
 const result=await graph.json() as {data?:{viewer?:Viewer};errors?:unknown[]};
 const viewer=result.data?.viewer,collection=viewer?.contributionsCollection;
 if(!viewer||!collection?.contributionCalendar)return NextResponse.json({error:"GitHub did not return contribution history."},{status:502});
 const memberRows=members?.ok?await members.json().catch(()=>null):null;
 const orgRows=userOrgs?.ok?await userOrgs.json().catch(()=>null):null;
 const publicRows=publicOrgs?.ok?await publicOrgs.json().catch(()=>null):null;
 const authenticatedOrganizations=mergeMembershipOrganizations(memberRows,orgRows);
 const organizations=mergeMembershipOrganizations(memberRows,Array.isArray(orgRows)||Array.isArray(publicRows)?[...(Array.isArray(orgRows)?orgRows:[]),...(Array.isArray(publicRows)?publicRows:[])]:null);
 const publicMembershipFallback=(organizations?.length??0)>(authenticatedOrganizations?.length??0);
 const scopeHeader=members?.headers.get("x-oauth-scopes")??userOrgs?.headers.get("x-oauth-scopes");
 const organizationAccess=scopeHeader===null||scopeHeader===undefined?"unknown":scopeHeader.split(",").some(s=>["read:org","write:org","admin:org"].includes(s.trim()))?"granted":"restricted";
 console.info("[graph] Membership lookup",JSON.stringify({membershipStatus:members?.status,orgStatus:userOrgs?.status,organizationAccess,publicStatus:publicOrgs?.status,publicMembershipFallback,count:organizations?.length??null}));
 const orgResult=orgGraph?.ok?await orgGraph.json().catch(()=>null):null;
 const orgCollection=orgResult?.data?.viewer?.contributionsCollection as Collection|undefined;
 const contributed=new Map<string,GraphOrg>();
 for(const group of [orgCollection?.commits,orgCollection?.issues,orgCollection?.pulls,orgCollection?.reviews])for(const item of group||[]){
 const org=item.repository?.owner;
 if(org?.__typename==="Organization")contributed.set(org.login,{login:org.login,name:org.login,url:org.url,avatarUrl:githubImageUrl(org.avatarUrl,"avatar")??undefined});
 }
 const highlights=[viewer.isDeveloperProgramMember?"Developer Program Member":null,viewer.isCampusExpert?"Campus Expert":null,viewer.isBountyHunter?"Security Bug Bounty":null,viewer.isGitHubStar?"GitHub Star":null].filter((x):x is string=>!!x);
 const accountData=account?.ok?await account.json().catch(()=>null):null;
 const plan=accountData?.plan?.name;
 if(typeof plan==="string"&&plan.toLowerCase()==="pro")highlights.push("PRO");
 const html=profile?.ok?await profile.text().catch(()=>""):"";
 const overview=profileOverview?.ok?await profileOverview.text().catch(()=> ""):"";
 const achievements=extractAchievements(html+"\n"+overview);
 const snapshot=achievements.length?null:profileAchievementSnapshot(session.login);
 const data:GraphData={followers:profileCount(accountData?.followers)??profileCount(viewer.followers?.totalCount),following:profileCount(accountData?.following)??profileCount(viewer.following?.totalCount),year,years:[...new Set([currentYear,year,...(collection.contributionYears||[])])].sort((a,b)=>b-a),totalContributions:collection.contributionCalendar.totalContributions,totalCommits:collection.totalCommitContributions,totalPullRequests:collection.totalPullRequestContributions,totalIssues:collection.totalIssueContributions,totalReviews:collection.totalPullRequestReviewContributions,days:collection.contributionCalendar.weeks.flatMap(w=>w.contributionDays),organizations,organizationAccess,contributingOrganizations:orgCollection?[...contributed.values()]:null,highlights,planAvailable:typeof plan==="string",achievementSource:achievements.length?"github":snapshot?"profile-snapshot":undefined,achievements:achievements.length?achievements:snapshot,profileUrl,syncedAt:new Date().toISOString()};
 return NextResponse.json(data,{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({error:"Could not load GitHub activity. Try refreshing the graph."},{status:502});}
}
