# Ghost Machine (RepoPilot) — AI-Powered GitHub Repository Intelligence

*This is a submission for the [Hacktoberfest Open-Source AI Challenge Week 4: Ghost in the Machine](https://dev.to/challenges/hacktoberfest-week4-2026-10-26).*

## What I Built

I built **Ghost Machine (RepoPilot)**, an AI-powered GitHub repository assessment and management platform.

Managing multiple GitHub repositories can become difficult. It is easy to overlook failed workflows, unresolved issues, inactive projects and maintenance problems.

RepoPilot helps developers understand the health of their repositories without manually checking every detail.

Key features include:

- **GitHub Integration:** Sign in with GitHub OAuth, synchronize authorized repositories, and access the connected account's profile from Settings.
- **Repository Assessment:** A deterministic engineering health check using GitHub evidence; does not require an AI key or consume AI tokens.
- **AI-Powered Summaries:** Generate understandable project overviews, identify risks and receive recommended next steps.
- **Project Management:** Organize repositories manually or with AI suggestions, using Not assessed, Needs review, In progress, Needs attention, Completed and On hold.
- **Actionable Insights:** Highlight failed workflows, maintenance concerns and other important signals; explore contribution activity, monthly trends, followers, following, organization memberships, achievements and primary programming-language distribution in Graph.

I interpreted the Ghost in the Machine theme as giving developers an intelligent assistant that works behind the scenes, examining repository activity and bringing hidden problems to their attention.

## Demo

**Live Application:** [https://repopilot-9tal.onrender.com](https://repopilot-9tal.onrender.com)

## Code

**GitHub Repository:** [https://github.com/RISHABH12005/HF26-W4](https://github.com/RISHABH12005/HF26-W4)

The project is open source. You can explore the implementation, inspect the API routes and contribute improvements.

## How I Built It

I built RepoPilot using a modern web application stack:

- **Next.js and React** for the application and user interface.
- **TypeScript** for type-safe development.
- **Tailwind CSS** for responsive styling.
- **Supabase PostgreSQL** for per-account workspace state, connected server-side through the Session Pooler.
- **GitHub API and GraphQL API** for repository information, contributions, issues, pull requests and workflow activity.
- **Personal AI provider APIs** for repository summaries, AI organization and repository-aware AI Talk.
- **Verified user-selected text models** through supported cloud providers or local Ollama, rather than a fixed application-wide model.

**Assess** checks dependency security alerts, latest sampled default-branch workflow results, deployment records, recognized test and documentation paths, architecture/configuration indicators, issues, PR review requests, activity, and releases. Results are marked Attention, Review, Observed, or Unknown with links and next steps. High/critical alerts, recent unsuccessful CI, or failed production deployments take precedence in the recommended status; open review/issue signals and recent activity follow. Archived repositories are suggested On hold. Completion is never inferred. Missing permissions or incomplete trees are not treated as passing checks. Applying a suggestion is optional, and assessment results are saved in the selected workspace. The check reads GitHub records and file paths, not source file contents, and never sends them to an AI provider or executes repository code.

AI Summary collects default-branch file-tree evidence, up to eight eligible file excerpts, recent issues, pull requests, commits, workflow runs, releases, deployments and accessible Dependabot alerts. The report reviews ten engineering dimensions: requirements/SDLC, architecture, maintainability, testing, CI/CD, security, documentation, configuration/release management, progress/technical debt, and risks/next steps.

AI organized uses the same evidence pipeline for every repository in small batches, with up to four eligible file excerpts per repository. It provides status, priority, evidence-based reason, confidence and coverage. Observed high/critical alerts and failed default-branch CI or production deployments override speculative model recommendations. Manual statuses are only changed when you apply suggestions. API organization starts with smaller batches for OpenRouter and reduces batch size on eligible transient inference failures. Completed batch checkpoints are retained in account- and mode-scoped browser storage for retry when the repository snapshot and model are unchanged. When a single repository encounters an eligible transient inference failure, the application can return a labeled evidence-only suggestion instead of inventing an AI result. Authentication, billing and provider policy failures are not silently bypassed.

Analysis is read-only and bounded: it does not execute code or tests, inspect every file, or certify security. Missing data is reported as unavailable. API mode requires confirmation before sending sampled code and activity to the chosen AI provider; obvious credentials and sensitive paths are excluded, but this is not a comprehensive secret scan. Use local mode to keep inference on the device.

The Graph page includes a contribution calendar, yearly activity overview, monthly activity, followers and following, contributed organizations, organization memberships, highlights, achievements and a programming-language distribution based on each synchronized repository's primary language (not source-code bytes or lines). Graph refreshes automatically while visible. Organization visibility depends on GitHub OAuth access and public membership records; achievements may use previously observed account-specific data when live retrieval is unavailable. The responsive workspace includes hover-expanded desktop navigation, a mobile navigation drawer and a streamlined GitHub sign-in page.

This makes the analysis focused on repository activity, maintenance and project health.

## Why Does Open Innovation Matter?

Open innovation makes it possible for developers to experiment with open-weight AI models and build useful applications without depending entirely on closed AI APIs.

Using Ollama gave me flexibility in selecting and changing models while keeping the AI integration separate from the main application.

It also makes the architecture adaptable to different inference environments, including local model deployments and other compatible model providers.

Most importantly, open-source tools allowed me to build, modify and share a practical AI-powered developer tool while keeping the project accessible to other contributors.

## The Spirit of It

A repository can look perfectly fine at first glance while hiding failed workflows, maintenance problems and important unfinished work.

I wanted to build something that could look beyond the repository's name and description, examine its activity and reveal what actually needs attention.

**RepoPilot gives those hidden signals a voice.**

## Project Structure

Source files are grouped by responsibility: Next.js routes and API handlers live in `src/app`, feature UI lives in `src/components`, shared server helpers live in `src/lib`, and domain types live in `src/types`. Supabase schema migrations are stored in `supabase/migrations`, while CI workflows remain in `.github/workflows`.

See [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md) for the folder map and placement conventions.

## Database Configuration

Set `SUPABASE_DATABASE_URL` in the Render environment to the Supabase PostgreSQL **Session Pooler** URI (port `5432`). It is a server-only secret. Do not expose it through a `NEXT_PUBLIC_` variable or commit it to the repository. The workspace API uses a private PostgreSQL connection; the public Data API does not need access to the workspace table. TLS verifies the Supabase server hostname and certificate chain using the bundled public Supabase Root 2021 CA. For a CA rotation, set the official replacement PEM as the optional server-only `SUPABASE_CA_CERT`; never disable certificate checking. The generic `/api/health` endpoint returns HTTP 200 only when database reads, credential write permissions and encryption configuration are ready.

## Personal AI provider keys

RepoPilot uses **Bring Your Own Key (BYOK)** for cloud AI features and supports local Ollama inference without a cloud provider key. Sign in with GitHub, open Settings, choose an AI provider, and enter your own provider API key. The app validates it before saving; test and select a text model to enable AI features. Replace or remove the key at any time; it is never displayed again. Your provider limits and charges apply. Cloud AI is unavailable without a personal key; there is no shared-key fallback. Local-device inference is configured separately.

### Production setup

1. Make sure the existing Supabase database is active. Apply `supabase/migrations/20261201070306_create_private_ollama_credentials.sql` using the Supabase SQL editor or migration tooling before deploying.
2. In Render, create a new server-only environment variable `API_KEY_ENCRYPTION_SECRET` with a securely generated value (`openssl rand -base64 32`). Keep it stable and separate from `AUTH_SECRET`; never put it in source control or a browser-facing variable. Back it up securely. Changing it without re-encrypting stored records requires users to reconnect their keys.
3. Preserve existing GitHub OAuth/database settings. Set `APP_ORIGIN` to the production HTTPS origin if it is not already provided by Render or the OAuth redirect setting. Deploy the code, then remove the obsolete shared `OLLAMA_API_KEY` from Render and revoke that key in Ollama.
4. Existing users must sign out and sign in again once to obtain a session containing their immutable GitHub numeric ID and server-checked expiry.

### Security boundaries

API keys are encrypted with AES-256-GCM, a fresh 96-bit nonce, and authenticated account-bound data. PostgreSQL TLS must verify the server certificate. Only ciphertext is written to a private PostgreSQL schema; browser/Data API roles cannot access it. Requests derive account identity from the encrypted HttpOnly session, require same-origin JSON for mutations and AI calls, and never return plaintext keys. Provider requests use fixed HTTPS endpoints, reject redirects, and do not relay raw upstream error bodies. The application needs access to the decrypted key in memory to call Ollama, so a compromised server, malicious browser extension, or stolen session remains a risk. Removing a key in RepoPilot does not revoke it with the provider; revoke it there if compromised. Use a trusted browser and do not share keys.

### Model selection and usage

Settings supports one active personal connection (Ollama Cloud, OpenAI, Anthropic, Google Gemini, OpenRouter, Groq, DeepSeek or Mistral). Connect a key, then search or enter a model ID and explicitly **Test and use model**. The bounded test may use provider credits but sends no repository data. Only successfully verified models appear in the active selector; AI Talk, summaries and organization all use the same selected provider/model without fallback. Provider-specific free tiers and billing depend on account eligibility; OpenRouter's published free/paid model pricing is shown when available. Provider quota percentages are reported only when returned by the provider (Ollama and OpenRouter key limits); other providers show Not reported. RepoPilot independently tracks successful provider calls and reported input/output tokens per model, excluding verification tests. A model's request share is not quota utilization. Existing Ollama keys remain connected but require model verification. Fixed HTTPS endpoints prevent arbitrary user-supplied URL requests. Apply the personal AI providers migration before deploying.

### Local-device AI mode

In Settings → AI connection, choose Local instead of API. Install Ollama on the
same computer as your browser and download a local model (for example,
`ollama pull llama3.2`). Configure Ollama to allow only the RepoPilot website
origin in addition to its defaults, and disable Ollama cloud features for local-only inference.
For a terminal-managed Ollama instance on macOS/Linux:

```sh
OLLAMA_ORIGINS=https://repopilot-9tal.onrender.com OLLAMA_NO_CLOUD=1 ollama serve
```

Stop an existing Ollama server first, or configure and restart the existing
service using your operating system's environment-variable settings.
Keep Ollama bound to loopback (127.0.0.1); do not expose it publicly.
Allow the browser's local-network permission if requested, type the downloaded
model name in Settings, and select **Test and use local model**.

Local inference uses sampled GitHub evidence for AI Summary, AI organized and AI Talk; it
does not send prompts to RepoPilot's server. Local settings, workspace results,
statuses and chat history are stored in the current browser, scoped to the
signed-in GitHub account, and are separate from API-mode cloud data. Clearing
browser site data removes local results. GitHub login and repository sync
still require internet access. API mode uses the typed supported provider name,
an encrypted server-side key and a verified active model as before.

### Evidence-grounded AI Talk

Each question retrieves fresh engineering evidence for the selected repository, including a default-branch tree, up to eight file excerpts, recent project activity, CI/CD, releases, deployments and accessible Dependabot alerts. File paths are ranked by the current question; a short follow-up can use the preceding user question to select relevant files. Cloud excerpts may focus on matching symbols or terms. Local mode ranks paths in the browser and sends only selected paths (not chat questions or history) to the GitHub evidence endpoint. Both API and local modes use the same grounding instructions and bounded recent conversation history. Prior model claims are not considered evidence.

The answer includes an expandable, application-generated list of actually sampled files, coverage and limitations. AI Talk is read-only: it does not run tests, inspect workflow job logs, execute code, edit repositories, or guarantee an exhaustive audit. API mode asks for confirmation before sending sampled repository evidence and conversation context to the configured provider. Legacy unscoped chat history is not copied to unrelated repositories.

### CI/CD and dependency security

- CI lives in `.github/workflows/ci.yml`. It runs on pushes to main, pull
  requests targeting main, manual dispatch, and a weekly schedule. It audits
  the locked production and development dependencies (moderate and higher),
  installs with `npm ci`, type-checks, runs unit tests and lint, builds, and
  smoke-tests the production server and protected routes.
- Update `package.json` and `package-lock.json` together in one reviewed
  commit. The separate manual lockfile check is read-only; it no longer
  pushes untested changes to main.
- CD belongs on the existing RepoPilot Render web service linked to main.
  In Render Settings, select **Auto-Deploy → After CI Checks Pass**. Use
  `npm ci --no-audit --no-fund && npm run build` for the build command and
  `npm run start` for the start command. Render then deploys a validated
  commit rather than deploying every push before its checks finish.
- For contributors, protect main with the CI status check as a required
  check on pull requests. Keep GitHub OAuth and database credentials in
  Render environment variables, never in the workflow or repository.
