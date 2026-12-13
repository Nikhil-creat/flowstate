# FlowState 2.0

AI-native visual workflow orchestration. Draw a workflow (or describe it in a sentence), let AI fill in the gaps,
run it on a durable queue, and watch every node execute live.

## What's new in 2.0

**AI**
- **Prompt to workflow**: describe a workflow, get a validated graph on the canvas.
- **AI node**: any LLM call (Groq or Gemini), with live token streaming and optional JSON output.
- **AI agent node**: an LLM that can call tools (`http_get`, `rag_search`) in a loop with a hard step cap.
- **Knowledge search (RAG)**: upload documents, store embeddings in Postgres (pgvector), search them from any workflow.
- **Settings suggestions**: one click fills or repairs a node's configuration.
- **Self-healing runs**: when a node fails, AI reads the error and proposes a settings fix; apply it and re-run in one click.

**Platform**
- Triggers: manual, webhook (with idempotency keys), cron schedule.
- Retries with exponential backoff, per-node timeouts, dead-letter queue.
- Versioning with restore, full run history, exact replay of any past run.
- Nodes: HTTP, AI, code (isolated sandbox), condition, for-each, wait, **human approval**, knowledge search, agent, notify (Slack/Discord), sub-workflow.
- Templates, command palette (Ctrl/Cmd+K), undo/redo, minimap.

**Enterprise**
- JWT auth, workspaces, roles (admin / editor / viewer), audit log.
- Secrets encrypted with AES-256-GCM. Code nodes run in `isolated-vm`. HTTP nodes block private addresses (SSRF guard).
- Prompt-injection guard: upstream data is fenced in `<data>` tags and known injection phrases are neutralized.
- Prometheus metrics, OpenTelemetry tracing, rate limiting, Docker Compose, GitHub Actions CI, tests.

## Architecture

```
Next.js builder  --REST + Socket.io-->  Express API  --BullMQ-->  Worker (DAG executor)
                                           |   ^                      |
                                       Postgres+pgvector        Redis pub/sub (live events)
```

The executor (`src/server/engine/executor.ts`) is pure and unit tested: it runs ready nodes in parallel,
routes condition branches, retries, times out, and pauses at approval nodes. A paused run is saved and resumed
without re-running finished nodes.

## Quick start (Docker)

```bash
cp .env.example .env
# fill in: JWT_SECRET, SECRET_KEY (openssl rand -hex 32), and GROQ_API_KEY or GEMINI_API_KEY
docker compose up --build
```
Open http://localhost:3000, create an account, and try a template. Prometheus is on :9090, Grafana on :3001.

## Local development

Needs Node 20, Postgres with pgvector, and Redis.

```bash
npm install
cp .env.example .env        # edit values
npx prisma generate && npm run db:push
npm run dev:api             # terminal 1 (port 4000)
npm run dev:worker          # terminal 2
npm run dev:web             # terminal 3 (port 3000)
npm test
```
`isolated-vm` compiles native code (needs python3, make, g++).

## Using it

- **Secrets**: Settings tab. Use them as `{{secrets.SLACK_URL}}`.
- **Knowledge**: Settings tab, upload a .txt/.md file, then add a Knowledge search node.
- **Webhook**: set Trigger to Webhook, tick Active, POST JSON to the URL shown.
  `curl -X POST $API/hooks/TOKEN -H 'Idempotency-Key: 42' -H 'content-type: application/json' -d '{"text":"hi"}'`
- **Variables**: `{{trigger.field}}`, `{{nodes.ID.field}}`, `{{secrets.NAME}}`, and `{{item}}` / `{{index}}` inside For each.
- **Approval**: a run pauses at the node; press Approve on the node (or call `POST /api/runs/:id/approve`).

## Environment variables

See `.env.example`. `SECRET_KEY` must be 64 hex characters. Changing it makes stored secrets unreadable.

## Deploying

- **Web**: Vercel. Set `NEXT_PUBLIC_API_URL` to your API's public URL.
- **API + worker**: any host that runs Node and long-lived processes (Railway, Render, Fly). Two services from the same repo:
  `npm run start:api` and `npm run start:worker`. Set `WEB_ORIGIN` to your web URL.
- **Postgres with pgvector**: Neon or Supabase (enable the `vector` extension), then run `npm run db:push` once.
- **Redis**: any Redis that allows BullMQ (Upstash, Redis Cloud, Railway). Use the full `rediss://` URL.
- Free tiers change often, so check each provider's current limits.

## Limits worth knowing

Max 60 nodes per workflow, 1000 items per For each, 25 s per Wait, 8 agent steps, 3 levels of sub-workflows.
Embeddings use Gemini when `GEMINI_API_KEY` is set, otherwise a built-in offline fallback (fine for demos, weaker for real search).
