# FlowState — Architectural Blueprint

Visual API & Workflow Orchestration platform. This blueprint delivers the
five requested production-ready modules plus the minimal supporting files
needed for them to compile and cohere as a real project.

## Directory Layout

```
flowstate/
├── package.json
├── prisma/
│   └── schema.prisma                # SECTION 1.1 — Data model
├── src/
│   ├── config/
│   │   └── queue.config.ts          # Shared BullMQ queue name
│   ├── lib/
│   │   ├── crypto.ts                # AES-256-GCM secret encryption
│   │   └── socket.ts                # Client-side Socket.io singleton
│   ├── types/
│   │   └── execution.ts             # Shared graph/telemetry types
│   ├── queue/
│   │   └── workflowWorker.ts        # SECTION 1.2 — BullMQ worker + enqueue API
│   ├── engine/
│   │   ├── executor.ts              # SECTION 2.3 — DAG execution engine
│   │   ├── nodeHandlers.ts          # Per-node-type execution logic
│   │   ├── variableResolver.ts      # {{nodes.id.key}} interpolation
│   │   └── sandbox.ts               # isolated-vm Code node sandbox
│   ├── store/
│   │   └── useWorkflowStore.ts      # SECTION 3.4 — Zustand canvas store
│   ├── components/
│   │   └── canvas/
│   │       ├── CustomNode.tsx       # Node card w/ live status glow
│   │       ├── Sidebar.tsx          # Drag-and-drop palette
│   │       ├── ConfigDrawer.tsx     # @ variable autocomplete + dry-run
│   │       └── TerminalPanel.tsx    # Real-time execution replay log
│   └── app/
│       └── builder/
│           └── page.tsx             # SECTION 3.5 — Canvas page
└── .env.example
```

## Runtime Topology

```
┌─────────────┐      REST (save/run)      ┌──────────────────┐
│  Next.js UI │ ─────────────────────────▶ │  Express API      │
│  (builder)  │ ◀───────────────────────── │  (not shown —     │
└─────┬───────┘      Socket.io (ws)        │  thin CRUD layer  │
      │  join room                          │  over Prisma)     │
      │                                     └─────────┬─────────┘
      │                                               │ enqueue
      │                                               ▼
      │                                       ┌────────────────┐
      │                                       │  BullMQ Queue   │
      │                                       │  (Redis)        │
      │                                       └────────┬────────┘
      │                                                │ consume
      │                                                ▼
      │                                       ┌────────────────┐
      └───────────── node:status events ──────│ workflowWorker  │
                                               │  -> executor.ts │
                                               │  -> nodeHandlers│
                                               │  -> sandbox.ts  │
                                               └────────┬────────┘
                                                         │
                                                         ▼
                                                 PostgreSQL (Prisma)
```

## Builder/Designer-Level Additions

On top of the five core deliverables, this blueprint adds:

| Feature | Where | What it does |
|---|---|---|
| **Command Palette** | `components/canvas/CommandPalette.tsx` | ⌘K — search & insert any node, run/save, jump to analytics/history/vault, all keyboard-driven |
| **Version History + Rollback** | `WorkflowVersion` model, `components/canvas/VersionHistoryPanel.tsx` | Every save snapshots the graph; restore any prior version from a git-log-style timeline |
| **Sub-Workflow Node** | `NodeType.SUB_WORKFLOW`, `nodeHandlers.ts`, `executor.ts` | Call one workflow from another; cycle detection + max-depth guard (8) prevent infinite recursion |
| **Error-Handling Branch** | `EdgeConfig.isErrorBranch`, `CustomNode.tsx` bottom handle, `executor.ts` `edgeActivatesTarget` | Drag from a node's red bottom handle to build a fallback/notify path that only fires after retries are exhausted — normal edges still fail-stop |
| **Execution Analytics** | `app/analytics/page.tsx` | Success-rate trend + per-node p95 latency, via recharts |
| **Secrets Vault UI** | `components/canvas/SecretsVaultPanel.tsx` | Masked add/edit/delete for `EnvironmentSecret`, wired to the existing AES-256-GCM layer |
| **Webhook HMAC Verification** | `lib/webhookSignature.ts` | `X-FlowState-Signature` + timestamp tolerance window guards inbound `WEBHOOK_TRIGGER` calls against tampering and replay |

## Setup

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, REDIS_URL, SECRET_MASTER_KEY
npx prisma migrate dev
npm run dev                 # Next.js on :3000
npm run worker              # BullMQ worker process
```

`SECRET_MASTER_KEY` must be a base64-encoded 32-byte value, e.g.:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Notes on scope

The Express API routes referenced by the frontend
(`/api/workflows/:id`, `/api/workflows/:id/run`,
`/api/workflows/:id/versions`, `/api/workflows/:id/analytics`,
`/api/organizations/:id/secrets`, `/api/nodes/:id/dry-run`) are thin
Prisma/queue wrappers around the modules above and are intentionally left
out of this blueprint — say the word and I'll generate that Express layer
(plus auth middleware, the Socket.io server bootstrap, and the
`/webhooks/:workflowId` route wired to `verifyWebhookSignature`) next.
