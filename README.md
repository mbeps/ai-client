# AI Client

AI Client is a conversational workspace with branching message trees and interactive artefact sidecars. Send messages across alternative conversation paths, build and run visual workflows, and inspect documents with integrated knowledge bases. Generation jobs run durably in the background, allowing uninterrupted navigation and page reloads during active streaming.

# Features

## Chat Interface, UX & Stream Resilience

- **Branching Message Trees** — Edit any message or regenerate responses to non-destructively fork sibling branches (`currentLeaf`), with interactive branch navigation and instant attachment cloning across branches.
- **Durable Background Execution** — Long-running LLM turns execute inside Inngest step functions, allowing uninterrupted navigation between chats, tab closes, or page reloads without dropping active generations.
- **Real-Time WebSocket Streaming** — Inngest Realtime channels stream assistant text deltas, reasoning tokens, tool calls, and execution trace steps directly to the browser.
- **Universal Reasoning & Thinking Traces** — Automatically extracts and renders model thinking processes across structured delta fields (`reasoning_content`, `reasoning`, `reasoning_details`) and inline delimiter tags (`<think>`, `<thought>`, `<reasoning>`).
- **Automated Synthesis Pass** — Executes a post-tool synthesis pass when a model completes multi-step tool calls without emitting a final text summary.
- **Context Window Tracking & Pair-Aware Truncation** — Live context usage pill calculates token consumption across messages, attachments, and active tool schemas while ensuring tool-call and tool-result pairs are never split during truncation.
- **Stream Watchdog & Abort Controls** — Dedicated stop endpoints, server-side abort registries, and client-side watchdog hooks detect and recover stalled or cancelled streams.
- **Slash (`/`) & Mention (`@`) Command Palettes** — Type `/` to inject reusable prompt templates or `@` to inline-select models, tools, skills, and knowledgebases directly from the chat input.
- **Citations & Tool Download Cards** — Automatically extracts structured RAG/tool citations and renders downloadable file cards for tool-generated outputs.
- **Global Search** — Filter chat titles, including Workflow Studio chats, and project and agent names or descriptions.

## AI Providers, Models & Artefacts

- **Sidecar Artefacts & Live Canvas** — Interactive split-pane viewer for HTML previews, Markdown documents, Mermaid diagrams, and multi-sheet XLSX spreadsheets with in-place editing, version history, and file export.
- **Multi-Provider Registry** — Connect to any OpenAI-compatible provider (OpenRouter, Ollama, Groq, Azure, vLLM, Anthropic, Google, local models) with AES-encrypted API keys and custom HTTP headers.
- **Dual-Endpoint Model Discovery** — Synchronises chat and embedding models via `/v1/models` and `/v1/embeddings/models`, with bulk table actions and capability badges (vision, tools, reasoning, embeddings).
- **Registry Import / Export & Caching** — Export and import provider and model configurations as portable JSON bundles, backed by an in-memory server registry cache with automatic invalidation.
- **Capability & Vision Guards** — Pre-flight capability checks warn or block requests when sending image attachments or tools to unsupported models.
- **KaTeX & Mermaid Rendering** — Native mathematical typesetting (KaTeX) and diagram rendering (Mermaid) across chat threads and artefacts.

## Subagents & Virtual Scratchpad

- **Autonomous Subagent Delegation** — The primary model can spawn specialised subagent roles with isolated context windows, custom system instructions, and filtered toolsets to solve complex subtasks.
- **Virtual Scratchpad File System** — Shared virtual file workspace (`scratchpad-service`) where subagents read, write, list, and delete intermediate notes and data files during execution.
- **Interactive Scratchpad Viewer** — Built-in modal for inspecting virtual scratchpad files and subagent execution traces directly from chat messages.
- **Per-Subagent Model Selection** — Configure dedicated models and tool permissions for subagent execution via the chat toolbar.

## Multi-File Skills Engine

- **Hierarchical Skill Trees** — Author and manage modular agent skills containing `SKILL.md` YAML frontmatter alongside nested folders of reference files, templates, and scripts.
- **ZIP Bundle Import & Export** — Package multi-file skills into `.zip` archives for backup or import external skill bundles via drag-and-drop upload.
- **In-Chat Skill Authoring Tools** — Built-in authoring tools allow the AI to create, edit, move, or delete skill files directly during a conversation.
- **Dynamic Prompt Fencing & Scoping** — Resolves active skills across global user settings, Projects, and individual chats, injecting skill catalogues into the system prompt with XML fencing.

## Long-Term User Memory

- **Scoped Memory** — Stores facts and preferences in PostgreSQL at user or project scope. Chat loads the most recently updated memories from each applicable scope.
- **Autonomous & Manual Memory Control** — Models automatically save, update, or delete memories via built-in memory tools, complemented by a dedicated `/settings/memory` management interface and global opt-out toggle.

## Knowledge Bases (Configurable RAG)

- **Configurable RAG Modes (`RAG_MODE`)** — Switch between `hybrid` (default: Qdrant vector + full-text + LLM metadata/TOC + relationship graph + KB reader subagent), `vector` (direct top-K Qdrant hybrid search without subagent or graph overhead), and `file_read` (vectorless S3/RustFS + PostgreSQL mode that operates without Qdrant or embedding models).
- **Agentic RAG Retrieval** — Models autonomously invoke knowledgebase search tools when user queries require domain-specific document context.
- **Hybrid Search with Reciprocal Rank Fusion (RRF)** — Combines dense vector and keyword searches in Qdrant using reciprocal rank fusion.
- **Multi-Format Document Ingestion** — Asynchronous Inngest pipeline extracts, recursively chunks, and embeds content from PDFs (`unpdf`), Excel spreadsheets (`xlsx`), and Markdown/Plain text files.
- **Dimensionless Vectors & Auto-Reindexing** — Supports arbitrary embedding dimensions per knowledgebase, prefix-aware embedding models (e.g., E5/Nomic), and automated background re-indexing when switching default embedding models.
- **Document Lifecycle & Truncation Tracking** — Tracks document processing states, token counts, error diagnostics, and truncation indicators.

## Model Context Protocol (MCP)

- **HTTP Transport Connectors** — Connect to remote HTTP MCP servers using the official TypeScript SDK to extend assistants with external tools, resources, and prompts.
- **MCP OAuth 2.0 (RFC 9728)** — Built-in OAuth authorisation flow with automated client metadata discovery, callback handling, and encrypted credential storage.
- **Discovery of Tools, Resources & Prompts** — Automatically discovers remote MCP tools, readable resources, and server-defined prompts (accessible directly in the `/` prompt picker) with timeout protection.
- **Public Server Marketplace** — Publish MCP server configurations to a shared instance catalogue where other users can install connectors with their own encrypted authentication headers.
- **SSRF & DNS Rebinding Protection** — Validates MCP URLs and resolves DNS records prior to connection, blocking loopback, link-local, and private IPv4/IPv6 network ranges.

## Workflows & Background Jobs

- **Workflow Studio (`/workflow-builder`)** — Build workflows on a visual canvas or ask the built-in AI chat to edit the graph using a tool-capable model.
- **Triggers & Control Flow** — Start runs manually with JSON or files, through authenticated webhooks, or on a schedule. Pass outputs between nodes and use If Condition, Filter, and Loop to control execution.
- **AI Steps** — Generate text, structured output, or artefacts using workflow defaults, linked agents, and node overrides. For knowledge bases, the first non-empty selection wins: node, linked agent, then workflow.
- **HTTP Requests** — Configure requests with inputs from upstream nodes. Workflow owners can import a supported cURL command into the node inspector before saving.
- **Interactive UI Steps** — Render a saved UI template and optionally pause the run until a user submits input.
- **Run History & Workbench** — Inspect live and saved runs in graph or timeline views, with per-node inputs, outputs, errors, and artefact previews.
- **In-Place Spreadsheet Mutations** — Dedicated spreadsheet mutation tools and workbook fallbacks that transform `.xlsx` files across workflow steps.
- **Human-in-the-Loop Review Gates** — Pause for step review or tool approval before continuing a run.
- **Real-Time Translation Workflow** — Side-by-side translation workspace supporting language auto-detection, language pair swapping, and live token streaming.
- **Background Jobs Monitor (`/jobs`)** — Unified dashboard for tracking active, completed, and failed Inngest runs across local dev and cloud environments with live polling, filtering, and one-click job cancellation.
- **Presigned S3 File Routing** — Passes presigned S3/RustFS URLs directly to external tools and workflows to process large files without payload bottlenecks.

## Collaboration & Workspace Organisation

- **Resource Sharing & Access Control** — Share chats, projects, agents, knowledge bases, workflows, prompts, and skills with other users by email using `viewer`, `user`, or `editor` roles. Collaborative chats show participant attribution, enforce single-flight generation, and keep secrets, provider keys, and MCP credentials strictly isolated to the acting user.
- **Projects** — Organise related chats under shared workspaces with custom system prompts, bound knowledgebases, default tools, and scoped skills.
- **Prompt Library** — Centralised CRUD interface for managing system and user prompt templates with group categorisation.
- **Per-User Storage Quota (`MAX_STORAGE_MB`)** — Optional per-user storage limit measured in binary MiB across deduplicated physical attachment bytes and knowledge base documents. When full, the workspace locks down to `/settings/storage`, `/profile/*`, and sign-out while blocking uploads, mutating Server Actions, chat/webhook dispatches, and scheduled runs for that user until space is freed.

## Authentication, Security & Architecture

- **Multi-Method Authentication** — Email/password, GitHub, Discord and Google OAuth, account linking, and WebAuthn Passkeys powered by Better Auth.
- **Two-Factor Authentication (2FA)** — TOTP authenticator app setup and verification with single-use recovery backup codes.
- **Session & Account Governance** — Active device session inspection with remote revocation, plus self-service account deletion with email verification.
- **Transactional Email Pipeline** — Postmark-integrated emails for welcome onboarding, email verification, password resets, and account deletion alerts.
- **Defence-in-Depth Security** — AES encryption at rest for API keys and headers, API route rate limiting, strict resource ownership verification, and edge Content Security Policy (CSP) headers via `proxy.ts`.
- **Type-Safe Persistence & Error Contracts** — PostgreSQL 17 with Drizzle ORM, S3 orphaned attachment sweeping, LogTape structured logging, and a compile-time `Result<T, E>` error-handling pattern enforced via Biome GritQL rules.

# Requirements

- Node.js 24 or higher
- pnpm (use the version pinned in `package.json`)
- PostgreSQL 17
- Qdrant (required for `hybrid` and `vector` RAG modes; optional when `RAG_MODE=file_read`)
- RustFS or AWS S3
- Inngest
- Postmark server token and sender email address (verified with Postmark for email delivery)
- OpenAI-compatible AI provider (such as OpenRouter, Ollama, Groq, Azure, or local models)

# Stack

## Frontend

- [Next.js](https://nextjs.org/docs): React framework with App Router and Server Components.
- [React](https://react.dev): Component-based UI library.
- [TypeScript](https://www.typescriptlang.org/docs): Type-safe programming language.
- [Tailwind CSS](https://tailwindcss.com/docs): Utility-first CSS framework.
- [Shadcn UI](https://ui.shadcn.com): Composable React component library.
- [Radix UI](https://www.radix-ui.com/docs/primitives/overview/introduction): Accessible, unstyled component primitives.
- [Zustand](https://zustand.docs.pmnd.rs): Client-side state store.
- [React Markdown](https://github.com/remarkjs/react-markdown): Markdown parsing and rendering for React.
- [Mermaid](https://mermaid.js.org): Diagram and flowchart rendering.
- [KaTeX](https://katex.org): Mathematical typesetting library.
- [BlockNote](https://www.blocknote.dev): Rich text editor.
- [React Flow](https://reactflow.dev): Visual workflow canvas and node editing.

## Backend

- [Inngest](https://www.inngest.com/docs): Durable execution engine for background workflows and real-time streaming.
- [Better Auth](https://better-auth.com/docs): Multi-method authentication supporting email, OAuth, passkeys, and two-factor authentication.
- [Postmark](https://postmark.com): Transactional email delivery service.
- [RustFS](https://rustfs.com): S3-compatible object storage service.

## Database

- [PostgreSQL](https://www.postgresql.org/docs): Primary relational database.
- [Qdrant](https://qdrant.tech): Vector database for semantic chunk embeddings and keyword retrieval.
- [Drizzle ORM](https://orm.drizzle.team): Type-safe SQL query builder and migrations.

## AI & Tooling

- [Vercel AI SDK](https://sdk.vercel.ai/docs): Streaming responses and tool integration with multi-provider support.
- [Model Context Protocol](https://modelcontextprotocol.io): Standardised protocol for connecting AI models to external tools and resources.

# Setting Up Project

Follow these steps to set up and run the AI Client locally.

## 1. Clone the Repository

Clone the repository to your local machine:

```bash
git clone https://github.com/mbeps/ai-client.git
cd ai-client

```

## 2. Install Dependencies

Install all required Node.js dependencies using pnpm:

```bash
pnpm install

```

## 3. Configure Environment Variables

Create `.env.local` in the project root from the example template:

```bash
cp .env.example .env.local

```

### Environment Variables for Docker Containers

Put these local database and storage values in `.env` for Docker Compose. Keep them in sync with the connection settings in `.env.local`.

```bash
# PostgreSQL (docker-compose)
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=password
DB_NAME=better_auth_tutorial

# RustFS (docker-compose)
S3_ACCESS_KEY=minioadmin
S3_SECRET_KEY=minioadmin

```

### Example `.env.local` (for Application)

Replace the authentication, encryption, and Postmark placeholders. Leave OAuth credentials unset for providers you do not use.

```bash
# Database (Next.js application)
DATABASE_URL=postgresql://postgres:password@localhost:5432/better_auth_tutorial

# Application & Authentication (Better Auth)
BETTER_AUTH_SECRET=your-secure-random-string-here
BETTER_AUTH_URL=http://localhost:3000
NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD=true

# Encryption at Rest (generate with: openssl rand -base64 32)
ENCRYPTION_SECRET=your-secure-random-secret-here

# Vector Database & RAG (Qdrant required for hybrid/vector; optional for file_read)
RAG_MODE=hybrid
QDRANT_URL=http://localhost:6333
QDRANT_API_KEY=

# Optional ingestion and retrieval overrides
# KB_OCR_ENABLED=false
# KB_OCR_PAGES_PER_BATCH=5
# MAX_DOCUMENT_CHARS=500000
# DEFAULT_CHUNK_SIZE=1000
# DEFAULT_CHUNK_OVERLAP=200
# EMBEDDING_BATCH_SIZE=96
# RAG_TOP_K=5
# TRANSFORM_TOP_K=3

# Optional chat and workflow overrides
# CHAT_MAX_HISTORY_TURNS=50
# CHAT_MAX_STEPS=10
# CHAT_MAX_APPROVAL_ROUNDS=10
# TOOL_APPROVAL_SECRET=
# RATE_LIMIT_CHAT_RPM=20
# RATE_LIMIT_UPLOAD_RPM=30

# Inngest (Background Jobs & Realtime Streaming)
INNGEST_DEV=1
INNGEST_BASE_URL=http://localhost:8288
INNGEST_EVENT_KEY=
INNGEST_SIGNING_KEY=
# INNGEST_SERVE_ORIGIN=

# Storage (RustFS / S3)
S3_ENDPOINT=http://localhost:9000
S3_REGION=us-east-1
S3_ACCESS_KEY=minioadmin
S3_SECRET_KEY=minioadmin
S3_BUCKET=ai-client-uploads
# S3_FORCE_PATH_STYLE=true
# PRESIGNED_URL_EXPIRY_SECONDS=3600
# Optional per-user max storage limit in binary MiB (unlimited when blank/unset)
# MAX_STORAGE_MB=

# Email Service (Postmark)
POSTMARK_SERVER_TOKEN=your-postmark-token-here
POSTMARK_FROM_EMAIL=noreply@yourdomain.com

# OAuth Providers (Optional)
CLIENT_ID_GITHUB=
CLIENT_SECRET_GITHUB=
CLIENT_ID_DISCORD=
CLIENT_SECRET_DISCORD=
CLIENT_ID_GOOGLE=
CLIENT_SECRET_GOOGLE=

# MCP Security (Optional)
ALLOW_PRIVATE_NETWORK_MCP=false

# Logging (LogTape)
LOG_LEVEL=info

```

### Environment Variable Reference

**Core Application & Security**

- `DATABASE_URL` (required) — PostgreSQL connection string. Format: `postgresql://user:password@host:port/database`.
- `BETTER_AUTH_SECRET` (required) — Authentication secret key generated with `openssl rand -base64 32`.
- `BETTER_AUTH_URL` (required) — Base URL for Better Auth server callbacks (`http://localhost:3000` for development).
- `ENCRYPTION_SECRET` (required) — Secret used to derive the key for encrypting provider API keys, custom headers, and MCP credentials at rest. Generate it with `openssl rand -base64 32` and keep it stable across restarts.
- `NEXT_PUBLIC_ENABLE_EMAIL_PASSWORD` — Set to `true` to enable email/password sign-in when using the example configuration, which sets it to `false`. New email/password accounts must verify their address.
- `ALLOW_PRIVATE_NETWORK_MCP` — Set to `true` to allow connecting to private network or `localhost` HTTP MCP servers during development (bypasses SSRF IP/DNS blocks).

**Vector Database & RAG (Qdrant)**

- `RAG_MODE` — Knowledge Base RAG strategy: `hybrid` (default), `vector`, or `file_read` (vectorless mode using S3/RustFS + PostgreSQL without Qdrant or embedding models).
- `QDRANT_URL` — Qdrant HTTP endpoint URL for RAG document chunks (required when `RAG_MODE` is `hybrid` or `vector`; optional when `RAG_MODE=file_read`).
- `QDRANT_API_KEY` (optional) — API key for authenticated Qdrant Cloud or secured instances (leave empty for local container).
- `KB_OCR_ENABLED` (optional, default: `false`) — Set to `true` to use OCR when normal text extraction finds too little text in a knowledge base PDF. Set a **Default OCR Model** in **Settings → Providers** that accepts PDF input and supports structured output.
- `KB_OCR_PAGES_PER_BATCH` (optional, default: `5`) — Maximum PDF pages per OCR request.
- `MAX_DOCUMENT_CHARS` (optional, default: `500000`) — Maximum extracted characters per knowledge base document, including OCR output.
- `DEFAULT_CHUNK_SIZE` (optional, default: `1000`) — Target chunk size in characters when no override is set. The supplied [`.env.example`](./.env.example) sets it to `1600`.
- `DEFAULT_CHUNK_OVERLAP` (optional, default: `200`) — Shared characters between adjacent chunks. Set to `0` for no overlap; the value must be smaller than `DEFAULT_CHUNK_SIZE`.
- `EMBEDDING_BATCH_SIZE` (optional, default: `96`) — Maximum text chunks per embedding request.
- `RAG_TOP_K` (optional, default: `5`) — Default number of chunks returned by hybrid knowledge base search.
- `TRANSFORM_TOP_K` (optional, default: `3`) — Maximum chunks retrieved across the selected knowledge bases when a workflow preloads context in a vector-backed RAG mode.

**Chat & Workflow Execution**

- `CHAT_MAX_HISTORY_TURNS` (optional, default: `50`) — Limits how much recent conversation history is sent to the model.
- `CHAT_MAX_STEPS` (optional, default: `10`) — Model step limit for standard chat turns and workflow AI Steps. Chat turns with subagents use a higher limit.
- `CHAT_MAX_APPROVAL_ROUNDS` (optional, default: `10`) — Limits tool approval rounds during a chat turn or workflow AI Step.
- `TOOL_APPROVAL_SECRET` (optional) — Shared signing secret for tool approvals across app instances. Defaults to `ENCRYPTION_SECRET` when blank or unset.
- `RATE_LIMIT_CHAT_RPM` (optional, default: `20`) — Requests per minute for chat and other generation actions, including manual workflow starts.
- `RATE_LIMIT_UPLOAD_RPM` (optional, default: `30`) — Requests per minute for uploads and workflow webhook deliveries.

**Inngest (Background Jobs & Realtime Streaming)**

- `INNGEST_DEV` — Set to `1` to run Inngest in local development mode.
- `INNGEST_BASE_URL` — Server-side Inngest endpoint URL (`http://localhost:8288` for local container).
- `INNGEST_SERVE_ORIGIN` (optional) — Override the app origin used for Inngest callbacks.
- `INNGEST_EVENT_KEY` — Inngest event key (optional in local dev, required in production).
- `INNGEST_SIGNING_KEY` — Inngest webhook signing key (optional in local dev, required in production).

**Storage (RustFS / S3)**

- `S3_ENDPOINT` (required) — RustFS or S3-compatible endpoint URL (`http://localhost:9000` for local RustFS).
- `S3_REGION` (required) — Storage region. Use `us-east-1` for the local example.
- `S3_FORCE_PATH_STYLE` — Defaults to `true` for S3-compatible storage such as RustFS. Set to `false` if the provider requires virtual-hosted addressing.
- `S3_ACCESS_KEY` (required) — RustFS access key or AWS access key ID.
- `S3_SECRET_KEY` (required) — RustFS secret key or AWS secret access key.
- `S3_BUCKET` (required) — Bucket name for file attachments and artefacts. The example uses `ai-client-uploads`. Automatically provisioned on first upload if it does not exist.
- `PRESIGNED_URL_EXPIRY_SECONDS` (optional, default: `3600`) — Default lifetime in seconds for presigned storage URLs. Callers can specify a different lifetime.
- `MAX_STORAGE_MB` (optional) — Per-user maximum storage limit in binary MiB (`1024 × 1024` bytes), measured by deduplicated physical attachment bytes plus knowledge base document sizes for that user. Leaves storage unlimited with zero quota queries when blank or unset.

**Email Service**

- `POSTMARK_SERVER_TOKEN` (required) — Server API token from Postmark.
- `POSTMARK_FROM_EMAIL` (required) — Verified sender email address.

**OAuth (Optional)**

- `CLIENT_ID_GITHUB` / `CLIENT_SECRET_GITHUB` — GitHub OAuth credentials.
- `CLIENT_ID_DISCORD` / `CLIENT_SECRET_DISCORD` — Discord OAuth credentials.
- `CLIENT_ID_GOOGLE` / `CLIENT_SECRET_GOOGLE` — Google OAuth credentials.

**Logging**

- `LOG_LEVEL` — Minimum log severity threshold (`debug` | `info` | `warn` | `error` | `fatal`; default: `info`).

## 4. Start Infrastructure Containers

Start PostgreSQL, RustFS, Inngest, and Qdrant using Docker Compose (or Podman):

```bash
docker compose up -d

```

Verify that all four services are running:

```bash
docker ps

```

The Compose services are `db`, `rustfs`, `inngest`, and `qdrant`. The bundled Inngest server uses host networking and connects to `http://127.0.0.1:3000/api/inngest` once the app starts.

- **RustFS Console**: `http://localhost:9001/rustfs/console/` (default login: `minioadmin` / `minioadmin`)
- **Inngest Dev Dashboard**: `http://localhost:8288`
- **Qdrant Dashboard**: `http://localhost:6333/dashboard`

## 5. Set Up Database

The PostgreSQL container creates the database on first initialisation. Load `.env.local` explicitly because Drizzle reads `DATABASE_URL` from the process environment:

```bash
node --env-file=.env.local --run db:migrate

```

_(Optional)_ Open Drizzle Studio to inspect the database schema:

```bash
node --env-file=.env.local --run db:studio

```

## 6. Start the Development Server

Launch the Next.js development server (powered by Turbopack):

```bash
pnpm run dev

```

Open [http://localhost:3000](http://localhost:3000) in your browser. Confirm that the app is registered in the [Inngest Dev Dashboard](http://localhost:8288) before starting a chat or workflow run.

# Run Application

Start the development server:

```bash
pnpm run dev

```

Alternatively, you can build the whole app and run it using the following commands:

```bash
pnpm run build
pnpm start

```

The application should now be running at http://localhost:3000.

## Run the Chromium E2E suite

Start the local Podman services and build the app with `pnpm run build`.
Create a git-ignored `.env.e2e` at the repository root and fill in an existing
local email/password test account:

```dotenv
E2E_EMAIL=test@example.com
E2E_PASSWORD=
```

Playwright loads this file for CLI and VS Code task runs. Environment variables
already set by your shell or CI take precedence. Then run:

```bash
pnpm exec playwright install chromium
pnpm run test:e2e
```

Use `pnpm run test:e2e:headed` to watch the test in Chromium.

Playwright starts the production app on `http://localhost:3000` and the local
model and connector fixtures on ports 4000 and 4001. Stop any development server
before building or testing. The authenticated journey fixtures create disposable
users in the local PostgreSQL database and remove them when each test ends.
The separate sign-in smoke uses the account configured above.

To run only the route smoke against an existing build at another address, set
`E2E_BASE_URL` to that build's `BETTER_AUTH_URL` and run `pnpm run test:e2e 01-routes`.

## OpenTelemetry (Optional)

The app exports OpenTelemetry traces (`@vercel/otel`, `@ai-sdk/otel`, `pg`, `aws-sdk`, `fetch`, and Inngest `InngestSpanProcessor`) and correlated LogTape logs (`@logtape/otel`) when `OTEL_EXPORTER_OTLP_ENDPOINT` is configured (or on Vercel). Leaving `OTEL_EXPORTER_OTLP_ENDPOINT` unset disables OTLP export completely with zero connection noise.

To collect traces, logs, and Prometheus metrics from Qdrant and Inngest locally:

```bash
mkdir -p tmp/otel
RUSTFS_OBS_ENDPOINT=http://otel-collector:4317 podman compose --profile otel up -d
```

Set these in `.env.local`:

```dotenv
OTEL_SERVICE_NAME=ai-client
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
```

Telemetry is written as rotating newline-delimited OTLP JSON to `./tmp/otel/telemetry.jsonl` (compatible with grep, `otelite`, or VS Code OTel extensions) and echoed briefly to `podman compose logs otel-collector`. For self-hosted production, replace the `debug`/`file` exporters in `otel-collector-config.yaml` with an `otlp` exporter pointing at your backend (no app code changes needed).

# References

- [Next.js](https://nextjs.org/docs/app)
- [React](https://react.dev)
- [TypeScript](https://www.typescriptlang.org/docs)
- [Inngest](https://www.inngest.com/docs)
- [Better Auth](https://better-auth.com/docs)
- [PostgreSQL](https://www.postgresql.org/docs)
- [Drizzle ORM](https://orm.drizzle.team)
- [Vercel AI SDK](https://sdk.vercel.ai/docs)
- [OpenAI API Compatibility](https://platform.openai.com/docs/api-reference)
- [Model Context Protocol](https://modelcontextprotocol.io)
- [Shadcn UI](https://ui.shadcn.com)
- [Radix UI](https://www.radix-ui.com)
- [Tailwind CSS](https://tailwindcss.com/docs)
- [React Markdown](https://github.com/remarkjs/react-markdown)
- [Mermaid](https://mermaid.js.org)
- [KaTeX](https://katex.org)
- [unpdf](https://github.com/pdfjs-express/pdfjs-express)
- [React Hook Form](https://react-hook-form.com)
- [Zod](https://zod.dev)
- [Zustand](https://zustand.docs.pmnd.rs)
- [RustFS](https://rustfs.com)
- [AWS SDK v3](https://docs.aws.amazon.com/sdk-for-javascript/)
- [xlsx](https://github.com/SheetJS/sheetjs)
- [UUID](https://github.com/uuidjs/uuid)
- [Date-fns](https://date-fns.org)
- [cmdk](https://github.com/pacocoursey/cmdk)
- [Resizable Panels](https://github.com/bvaughn/react-resizable-panels)
- [Vaul](https://github.com/emilkowalski/vaul)
- [BlockNote](https://www.blocknote.dev)
- [Postmark](https://postmark.com)
- [Node PostgreSQL](https://node-postgres.com)
- [Turbopack](https://turbo.build/pack)
- [Biome](https://biomejs.dev)
- [LogTape](https://logtape.org)
