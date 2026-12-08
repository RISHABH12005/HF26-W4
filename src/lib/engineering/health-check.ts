import type { EngineeringEvidence } from "../ai/engineering-analysis.ts";
import type { ProjectStatus } from "../../types/github/repository.ts";

export const HEALTH_CHECK_VERSION = "health-v1";
export type CheckState = "attention" | "review" | "observed" | "unknown";
export type HealthCheck = { kind:string; label:string; state:CheckState; detail:string; url?:string; action?:string };
export type HealthReport = {
  status:ProjectStatus; confidence:"high"|"medium"|"low"; assessedAt:string;
  evidence:HealthCheck[]; limitations:string[]; healthVersion:string; source:string;
};

/** Rule-based, read-only assessment. No AI calls, guesses about code quality or completion. */
export function evaluateRepositoryHealth(e:EngineeringEvidence, now=new Date()):HealthReport {
  const evidence:HealthCheck[]=[];
  const add=(kind:string,label:string,state:CheckState,detail:string,action?:string,url?:string)=>evidence.push({kind,label,state,detail,action,url});
  const root=e.repository.url;
  const age=(date:string|null|undefined)=>{
    if(!date)return null;
    const difference=now.getTime()-Date.parse(date);
    return Number.isFinite(difference)&&difference>=0?Math.floor(difference/86_400_000):null;
  };
  const paths=(items:string[])=>items.slice(0,3).join(", ");
  // Only a complete eligible-path tree supports a statement about no matching files.
  const fileCheck=(kind:string,label:string,items:string[],found:string,missing:string,action:string)=>{
    if(items.length)add(kind,label,"observed",found+": "+paths(items)+".");
    else if(e.tree?.complete)add(kind,label,"review",missing,action);
    else add(kind,label,"unknown","Repository tree is unavailable or incomplete; this signal cannot be verified.");
  };

  const alerts=e.alerts;
  const urgent=alerts?.filter(a=>/^(critical|high)$/i.test(a.severity))??[];
  const other=alerts?.filter(a=>/^(moderate|medium|low)$/i.test(a.severity))??[];
  if(alerts===null)add("security","Dependency security","unknown","Dependabot alerts are unavailable.","Check visibility, permissions or whether Dependabot is enabled.",root+"/security/dependabot");
  else if(urgent.length){
    const alert=urgent.find(a=>a.severity.toLowerCase()==="critical")??urgent[0];
    add("security","Dependency security","attention",urgent.length+" high/critical open alert(s) in the sample; #"+alert.number+" ("+alert.package+", "+alert.severity+").","Review and update vulnerable dependencies.",root+"/security/dependabot/"+alert.number);
  } else if(other.length||alerts.length)add("security","Dependency security","review",alerts.length+" open Dependabot alert(s) reported in the sample.","Review the outstanding alerts.",root+"/security/dependabot");
  else add("security","Dependency security","observed","No open Dependabot alerts returned; not proof of security.",undefined,root+"/security/dependabot");

  const workflows=e.workflows?.filter(w=>w.branch===e.repository.branch)??[];
  const failed=workflows.filter(w=>w.status==="completed"&&["failure","timed_out","startup_failure","action_required"].includes(w.conclusion||""));
  const active=workflows.filter(w=>["in_progress","queued","requested","waiting","pending"].includes(w.status));
  const successful=workflows.filter(w=>w.status==="completed"&&w.conclusion==="success");
  const unresolved=workflows.filter(w=>!failed.includes(w)&&!active.includes(w)&&!successful.includes(w));
  if(failed.length)add("ci","CI/CD workflows","attention",failed.length+" latest sampled default-branch workflow(s) unsuccessful; "+failed[0].name+" ("+failed[0].conclusion+").","Investigate the workflow logs.",failed[0].url);
  else if(active.length)add("ci","CI/CD workflows","observed",active.length+" workflow(s) queued or running; results are pending.",undefined,active[0].url);
  else if(unresolved.length)add("ci","CI/CD workflows","review",unresolved.length+" latest workflow(s) have a non-success or inconclusive result.","Review the workflow results.",unresolved[0].url);
  else if(successful.length)add("ci","CI/CD workflows","observed",successful.length+" latest sampled default-branch workflow(s) succeeded.",undefined,successful[0].url);
  else if(e.workflows===null)add("ci","CI/CD workflows","unknown","Workflow results are unavailable.");
  else if(e.tree?.workflows.length)add("ci","CI/CD workflows","unknown","Workflow configuration found, but no default-branch runs were returned.","Confirm the configured workflow has run.",root+"/actions");
  else add("ci","CI/CD workflows","unknown","No default-branch workflow runs returned.", "Verify whether CI is configured.",root+"/actions");

  const deployments=e.deployments??[];
  const production=deployments.filter(d=>/^(?:prod|production)(?:$|[-_/\s])/i.test(d.environment));
  const deployFailure=production.find(d=>["error","failure"].includes(d.state||""));
  const deploySuccess=production.find(d=>d.state==="success");
  if(deployFailure)add("deployment","Deployment","attention","Latest sampled "+deployFailure.environment+" deployment failed.","Investigate the deployment logs.",root+"/deployments");
  else if(production.length&&production.every(d=>d.state==="success"))add("deployment","Deployment","observed","Latest sampled production deployment record(s) succeeded.",undefined,root+"/deployments");
  else if(production.length)add("deployment","Deployment","unknown",deploySuccess?"Some sampled production deployments succeeded; others are pending or inconclusive.":"Production deployment record found; result is pending or unavailable.",undefined,root+"/deployments");
  else if(deployments.length)add("deployment","Deployment","observed","Deployment records found; no production result was identified in the sample.",undefined,root+"/deployments");
  else if(e.tree?.deployment.length)add("deployment","Deployment","unknown","Deployment configuration found: "+paths(e.tree.deployment)+". Runtime health is not verified.");
  else add("deployment","Deployment","unknown","No deployment records or matching configuration available.");

  fileCheck("tests","Testing",e.tree?.tests??[],"Test files found (not executed)","No recognized test files in the accessible tree.","Check project-specific test locations and add tests where appropriate.");
  fileCheck("documentation","Documentation",e.tree?.docs??[],"Documentation found","No recognized README or documentation files in the accessible tree.","Document setup, usage and project requirements.");
  const directories=e.tree?.directories??[];
  const manifests=e.tree?.manifests??[];
  if(manifests.length||directories.length)add("structure","Architecture & configuration","observed",[manifests.length?"Manifests: "+paths(manifests):"",directories.length?"Directories: "+paths(directories):""].filter(Boolean).join(" · ")+". Structure is not proof of code quality.");
  else add("structure","Architecture & configuration","unknown","No recognized configuration or directory structure available; architecture and maintainability not verified.");

  const review=e.pulls?.filter(p=>!p.draft&&p.reviewRequested)??[];
  const blockers=e.issues?.filter(i=>i.labels.some(label=>/^(?:blocker|blocked|critical|priority[: -]*p0|p0)$/i.test(label.trim())))??[];
  if(blockers.length)add("issues","Issues & risk","review",blockers.length+" open issue(s) labeled as blockers or critical in the sample; #"+blockers[0].number+".","Review its impact and priority.",root+"/issues/"+blockers[0].number);
  else if(e.issues===null)add("issues","Issues & risk","unknown","Open issue details unavailable.");
  else add("issues","Issues & risk","observed",e.issues.length+" open issue(s) in the sample; no explicit blocker label found.",undefined,root+"/issues");
  if(review.length)add("pulls","Pull requests","review",review.length+" open PR(s) request review; #"+review[0].number+".","Review or assign the pull request.",root+"/pull/"+review[0].number);
  else if(e.pulls===null)add("pulls","Pull requests","unknown","Pull request data unavailable.");
  else add("pulls","Pull requests","observed",e.pulls.length+" open PR(s) in the sample; none explicitly requesting review.",undefined,root+"/pulls");

  const lastCommit=e.commits?.map(c=>({commit:c,days:age(c.date)})).filter(c=>c.days!==null).sort((a,b)=>a.days!-b.days!)[0];
  const pushAge=age(e.repository.pushedAt);
  const recentCommit=lastCommit!==undefined&&lastCommit.days!<=14;
  if(recentCommit)add("activity","Development activity","observed","Sampled default-branch commit "+lastCommit.commit.sha+" was "+lastCommit.days+" day(s) ago.",undefined,root+"/commits/"+encodeURIComponent(e.repository.branch));
  else if(pushAge!==null&&pushAge<=14)add("activity","Development activity","observed","GitHub records a repository push "+pushAge+" day(s) ago. This is activity, not proof of progress.");
  else if(lastCommit||pushAge!==null)add("activity","Development activity","observed","No recent push or sampled default-branch commit within 14 days. Inactivity is not completion.");
  else add("activity","Development activity","unknown","No usable activity timestamps returned.");
  const release=e.releases?.[0];
  if(release)add("release","Release management","observed","Latest sampled release: "+release.tag+(release.prerelease?" (prerelease).":".")+" A release does not establish project completion.",undefined,root+"/releases");
  else if(e.releases===null)add("release","Release management","unknown","Release data unavailable.");
  else add("release","Release management","unknown","No release records returned; releases may not be needed for this project.",undefined,root+"/releases");

  let status:ProjectStatus="Not assessed",confidence:HealthReport["confidence"]="low";
  if(e.repository.archived){status="On hold";confidence="high";add("repository","Repository state","observed","GitHub marks this repository as archived.");}
  else if(urgent.length||failed.length||deployFailure){status="Needs attention";confidence="high";}
  else if(review.length||blockers.length||(alerts?.length??0)>0||unresolved.length){status="Needs review";confidence="medium";}
  else if(active.length||recentCommit||(pushAge!==null&&pushAge<=14)){status="In progress";confidence="medium";}
  return {status,confidence,assessedAt:now.toISOString(),source:"GitHub evidence (no AI)",healthVersion:HEALTH_CHECK_VERSION,evidence,
    limitations:[...new Set([...e.limitations,"Recognized file paths and bounded GitHub samples only; absence of a recognizable file is not proof a practice is missing.","Confidence is confidence in the status signal, not a quality score. Requirements, code quality, coverage, technical debt, actual runtime health and completion require further verification."])]};
}
