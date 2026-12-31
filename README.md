# Orbit Agentic OS

> Early-access alpha for macOS. Orbit is free and open source; optional AI providers, hosting, and tunnels may charge according to their own plans.

Orbit Agentic OS is a local-first control plane for a portfolio of repositories and AI agents. It keeps projects, local repository paths, run history, provider preferences, skills, and secrets on the machine running Orbit.

![Orbit local-first workflow](docs/assets/orbit-local-first-workflow.svg)

## See Orbit in action

![Orbit Agentic OS demo showing projects, model selection, and the Executive Review Inbox](docs/assets/orbit-demo.gif)

Track every project, choose the provider and exact model for each task, and
approve verified changes from one local control plane. This recording uses only
the safe example workspace described in [docs/DEMO.md](docs/DEMO.md).

## Demo flow

1. Create a local profile in the welcome screen.
2. Connect a repository from **Agents** and optionally its private GitHub mirror.
3. Optimize a prompt locally, select an approved skill if needed, and dispatch it to one or more models.
4. Review the isolated worktree, files changed, test result, and model output before integrating anything.

Code agents use an isolated Git worktree, and Orbit never pushes, merges, or deletes a repository automatically. Production deployments are always an explicit, locally confirmed action. Orbit supports Vercel, Netlify, Cloudflare Pages, Railway, and a restricted custom command; provider tokens stay in the local `.env` file.

## What works today

- Create, update, and remove project records without touching their repositories.
- Connect a local Git repository and optionally inspect a private GitHub repository, including commits and open pull requests.
- Run Codex, Claude, Ollama, Gemini, or xAI Grok. Codex/Claude edits happen in `orbit/<run-id>` worktrees and finish in review. Grok (and other cloud plan providers) support research, planning and review.
- Route simple local changes to Ollama and flag larger local tasks for a stronger model.
- Compare two or three available models in parallel.
- Use reusable project workflows for focused implementation, verification repair,
  launch-readiness evidence, safe skill review, and bounded model comparisons.
- Structure a Project Brain without overwriting existing notes: durable goals,
  architecture, decisions, and run evidence stay separate from temporary notes.
- Run an Executive Review Inbox for evidence-backed review of agent changes.
- Optimize a prompt before dispatch: instant local heuristic cleanup, then optional Ollama-only compression. You review and can edit the result before it is sent.
- View run status, results, worktree location, and send a follow-up instruction after a result.
- Configure a local profile, sign out/change profile, and switch between English and Spanish. The chosen language stays in the browser.
- Store a Gemini API key locally through the UI; it is never returned by the API.
- Import GitHub skills only into a local pending-review library. Every skill has a SHA-256 integrity hash and requires human approval.
- Attach an approved skill explicitly to a run. Its name and hash are recorded for audit, while Orbit's immutable safety rules retain precedence.
- Pause a run for approval when an agent changes what a project installs (npm, Python, Rust, Go, Ruby, PHP, .NET, Maven, Gradle, Dart/Flutter, Swift, Elixir), then install exactly the approved list in the run's worktree. Approve or reject from the Inbox or Telegram. Declared dependencies of a newly connected npm or Python project are installed automatically.
- Build and test every project in a worktree with its own toolchain before review, including monorepos.
- Turn an idea into a reviewed plan and a new local Git repository with the Idea Foundry, and optionally start the first task.
- Use global search with `Cmd/Ctrl+K`, create a project with `Cmd/Ctrl+N`, navigate with `Cmd/Ctrl+1…5`, and toggle local dark mode.
- Download a local data archive at `GET /api/backup`. It contains runtime data only on your Mac and is never added to Git.

## Run locally

Requirements: macOS, Node.js `^20.19.0 || >=22.12.0`, and Git. Codex, Claude, Ollama, Gemini, and xAI Grok are optional integrations.

```bash
npm install
npm run dev:orbit
```

Open the printed local URL. Orbit binds to localhost by default.

## Providers and credentials

- **Codex / Claude:** Orbit detects the local CLI and its existing authenticated session. It uses that provider's existing usage/subscription policy; Orbit does not copy its credentials.
- **Ollama:** start Ollama locally, then Orbit discovers installed models. It stays on `127.0.0.1`.
- **Gemini:** Settings lets you paste an API key. It is written to the local ignored `.env` file with owner-only permissions.
- **xAI Grok:** Add `XAI_API_KEY` to your local `.env`. Orbit uses it for research, planning and independent review. Default model is `grok-4`.
- **Deployment targets:** add only the token for the provider you use to your local `.env`: `VERCEL_TOKEN`, `NETLIFY_AUTH_TOKEN`, `CLOUDFLARE_API_TOKEN`, or `RAILWAY_TOKEN`. The **Deploy** picker always requires a production confirmation; a custom command is restricted to `npm`, `pnpm`, `yarn`, `bun`, `npx`, or `node`.

Provider availability is detected at runtime. Disabled providers are ignored by automatic routing. Orbit itself is free; usage of third-party AI providers, deployment hosts, and tunnel services may incur charges from those providers.
