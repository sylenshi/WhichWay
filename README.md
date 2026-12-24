<div align="center">
  <img src="./frontend/src/assets/whichway-symbol.png" width="88" height="88" alt="WhichWay logo" />

# WhichWay · 问径

**English** · [简体中文](README.zh-CN.md)

An AI workspace for decisions about education, job offers, and career changes.

[Quick start](#quick-start) · [Product guide](docs/产品指南.md) · [Architecture](#architecture) · [Documentation](#documentation)

</div>

**Both jobs let you lead a project. Would you take ¥70,000 less a year for weekly mentoring from your manager?**

In WhichWay’s job offer example, the first trade-off is pay versus working hours. A chance to switch teams puts both options within the candidate’s preferred hours. Now the question is how much weekly feedback is worth. Follow the branches to see what changed, compare the offers side by side, and identify what to ask each manager before signing.

![The job offer example shows two branches in the decision tree, a card weighing pay against mentoring, a comparison of gains and losses, and a conversation with the AI assistant.](frontend/whichway-preview.png)

## How WhichWay works

| What you want to do | How WhichWay helps |
| --- | --- |
| Clarify the decision | Tell **Xiaojing**, the AI assistant, about your situation. Attach documents or choose which saved preferences to use. Each decision card focuses on one question at a time. |
| Compare options | Separate **must-haves** from preferences. Open a cell in the comparison table to check its sources. If the evidence is incomplete, the cell stays marked for review. |
| Weigh trade-offs | The **canvas** shows comparisons, gains and losses, timelines, or risks. Save a snapshot to the gallery and export it as a PDF with citations. |
| Revisit a choice | You confirm each decision. The **decision tree** preserves your answers and evidence. Choose a different path to explore a new branch while keeping the original intact. |

## Quick start

You’ll need **Node.js 24** and npm. You can explore both built-in examples without API keys. Both examples and live decisions require a running frontend, backend, and a local account.

### 1. Prepare the local configuration

Run the command for your shell from the repository root. Both commands preserve an existing `.env` file.

```powershell
# Windows PowerShell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

```sh
# macOS / Linux
test -f .env || cp .env.example .env
```

### 2. Start both services

Open two terminals at the repository root. Run `npm ci` on first setup and whenever the corresponding lockfile changes.

**Terminal 1 · Backend** (default port 8787)

```sh
cd server
npm ci
npm run dev
```

**Terminal 2 · Frontend** (default port 5173)

```sh
cd frontend
npm ci
npm run dev -- --port 5173 --strictPort
```

### 3. Explore the read-only examples

Open the [local app](http://127.0.0.1:5173/). The interface is in Chinese. To create an account, select **注册** (Register), fill in the form, then select **注册并进入** (Register and sign in).

Under **决策示例** (Examples) in the sidebar, try either scenario. Browsing these examples makes no model or search requests.

- **升学规划** (Education planning) — Read the opening conversation and select **进入决策面板** (Open decision panel) to see the first question about balancing an internship with portfolio work.
- **求职规划** (Job offers) — Switch branches in the decision tree. Open **我的画廊** (My gallery) to compare the options before and after the team transfer came up.

### 4. Start your own decision

Set these three variables in the root `.env` file and restart the backend. Use an OpenAI Chat Completions-compatible service that supports structured JSON output and tool calling. By default, all model tiers share this configuration.

```dotenv
WHICHWAY_AI_BASE_URL=https://example.com/v1
WHICHWAY_AI_MODEL=your-model-id
WHICHWAY_AI_API_KEY=your-api-key
```

Try asking, “I graduate in three months and can intern three days a week. Should I look for an internship or focus on campus recruiting?” After the first exchange, open the decision panel or keep talking until Xiaojing drafts a plan.

Web search is optional. General searches work with any [supported provider](docs/统一检索.md#配置). Search during the opening conversation requires Doubao or Yuanbao. Uploading a PDF as a decision document requires Zhihu credentials. See [file processing](docs/开发与部署.md#文件解析) for details.

> **Data and costs**
> WhichWay stores decisions and saved preferences in SQLite on the server by default. Model calls, searches, and some file processing may send data to external services and incur charges. Provider billing is separate from in-app credits. Administrators have read-only access to decisions, including copies retained after deletion. Review [how personal data is used](docs/产品指南.md#资料与个人记忆) and [what the server retains](docs/账号系统.md#数据留存与访问范围) before uploading personal documents.

## Architecture

The frontend uses React 19, Vite, Tailwind CSS, and HeroUI. The Node.js backend manages accounts, model calls, and web search. Depending on the task, it requests structured output directly or uses a Mastra agent to call tools.

```text
frontend/src/    Chat, decision cards, canvas, and branch state
server/src/      HTTP routes, AI orchestration, search, and database storage
docs/            Product and developer documentation
.env.example     Backend configuration template
AGENTS.md        Guidelines for coding agents
```

## Documentation

The following guides are in Simplified Chinese.

| Guide | Topics |
| --- | --- |
| [Product guide](docs/产品指南.md) | Decision cards, branches, evidence, and gallery exports |
| [Xiaojing AI](docs/小径AI.md) | Follow-up questions, memory, time context, model roles, and limitations |
| [System architecture](docs/系统架构.md) | Code entry points, workspace state, orchestration protocol, and streaming events |
| [Web search](docs/统一检索.md) | Provider setup, query routing, deduplication, and citation checks |
| [Accounts](docs/账号系统.md) | Permissions, data retention, credits, audit logs, and administration |
| [Development and deployment](docs/开发与部署.md) | Configuration, testing, live evaluations, troubleshooting, and self-hosting |

## License

WhichWay is available under the [MIT License](LICENSE).
