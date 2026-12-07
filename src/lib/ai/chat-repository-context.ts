import { ProviderError } from "./provider-client.ts";

type GitHubRepo = {
  full_name: string; description: string | null; language: string | null; html_url: string;
  default_branch: string; stargazers_count: number; open_issues_count: number;
  archived: boolean; private: boolean; created_at: string; updated_at: string;
  pushed_at: string | null; topics?: string[];
};
type Issue = { number: number; title: string; state: string; html_url: string; pull_request?: unknown; labels?: Array<{ name: string }> };
type Pull = { number: number; title: string; state: string; html_url: string; draft: boolean; updated_at: string };
type Run = { name: string; status: string; conclusion: string | null; html_url: string; updated_at: string };
async function githubGet<T>(url: string, token: string, fetcher: typeof fetch): Promise<T> {
  let response: Response;
  try { response = await fetcher(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "RepoPilot-Ghost-Machine" },
    cache: "no-store", signal: AbortSignal.timeout(10000),
  }); } catch { throw new ProviderError(502, "Could not reach GitHub to load repository data. Try again."); }
  if (!response.ok) throw new ProviderError(response.status === 404 ? 404 : response.status === 401 ? 401 : response.status === 403 || response.status === 429 ? 403 : 502, response.status === 404 ? "Repository not found or not accessible to this GitHub account." : response.status === 401 ? "GitHub session expired. Sign in again." : response.status === 403 || response.status === 429 ? "GitHub API rate or permission limit reached." : "GitHub could not provide repository data.");
  return await response.json() as T;
}

/** Repository access is required; optional evidence can be missing without blocking AI. */
async function loadRepositoryContext(owner: string, repoName: string, token: string, fetcher: typeof fetch, mode: "chat" | "summary") {
    const state = mode === "summary" ? "open" : "all";
    const itemLimit = mode === "summary" ? 20 : 15;
    const runLimit = mode === "summary" ? 10 : 8;
    const root = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`;
    const [repository, issues, pulls, runs, readme] = await Promise.all([
      githubGet<GitHubRepo>(root, token, fetcher),
      githubGet<Issue[]>(`${root}/issues?state=${state}&per_page=${itemLimit}`, token, fetcher).catch(() => null),
      githubGet<Pull[]>(`${root}/pulls?state=${state}&per_page=${itemLimit}`, token, fetcher).catch(() => null),
      githubGet<{ workflow_runs: Run[] }>(`${root}/actions/runs?per_page=${runLimit}`, token, fetcher).catch(() => null),
      mode === "chat" ? githubGet<{ content?: string; encoding?: string }>(`${root}/readme`, token, fetcher).catch(() => null) : Promise.resolve(null),
    ]);
    let readmeText = "";
    if (readme?.content && readme.encoding === "base64") {
      try { readmeText = Buffer.from(readme.content.replace(/\n/g, ""), "base64").toString("utf8").slice(0, 10000); } catch { readmeText = ""; }
    }
    const context = {
      repository: {
        name: repository.full_name, description: repository.description, language: repository.language,
        url: repository.html_url, defaultBranch: repository.default_branch, stars: repository.stargazers_count,
        openIssuesCount: repository.open_issues_count, archived: repository.archived, private: repository.private,
        createdAt: repository.created_at, updatedAt: repository.updated_at, pushedAt: repository.pushed_at,
        topics: repository.topics || [],
      },
      issues: Array.isArray(issues) ? issues.filter((item) => !item.pull_request).map(({ number, title, state, html_url, labels }) => ({ number, title, state, url: html_url, labels: labels?.map((label) => label.name) || [] })) : null,
      pullRequests: Array.isArray(pulls) ? pulls.map(({ number, title, state, html_url, draft, updated_at }) => ({ number, title, state, url: html_url, draft, updatedAt: updated_at })) : null,
      recentWorkflowRuns: Array.isArray(runs?.workflow_runs) ? runs.workflow_runs.map(({ name, status, conclusion, html_url, updated_at }) => ({ name, status, conclusion, url: html_url, updatedAt: updated_at })) : null,
      readme: readmeText || null,
    };
    return { repository, context };
}

export function loadChatRepositoryContext(owner: string, repoName: string, token: string, fetcher: typeof fetch = fetch) {
  return loadRepositoryContext(owner, repoName, token, fetcher, "chat");
}
export async function loadSummaryRepositoryContext(owner: string, repoName: string, token: string, fetcher: typeof fetch = fetch) {
  const { context } = await loadRepositoryContext(owner, repoName, token, fetcher, "summary");
  return { repository: context.repository, openIssues: context.issues, openPullRequests: context.pullRequests, recentWorkflowRuns: context.recentWorkflowRuns };
}
