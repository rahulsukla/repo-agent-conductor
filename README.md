# repo-agent-conductor

**Orchestrate AI coding agents across planning, implementation, validation, review, and bounded autonomous milestone execution.**

repo-agent-conductor is a lightweight, project-local utility that turns a repetitive multi-agent workflow into a controlled loop:

```text
Planner / Architect
       │
       ▼
   Job sheet
       │
       ▼
  Implementer
       │
       ▼
  Validation
       │
       ▼
    Reviewer
       │
       ├── PASS ───────────────► next milestone
       ├── REPAIR ─────────────► implementer
       └── HUMAN DECISION ─────► approve / add requirement / custom / defer
```

The first release intentionally supports a narrow backend combination while keeping the workflow/provider boundaries explicit:

- **Planner:** OpenAI Codex CLI
- **Implementer:** OpenCode CLI
- **Reviewer:** OpenAI Codex CLI, inheriting the planner model by default

The goal is to add more provider adapters over time without changing the project-level workflow.

> **Status:** early preview (`v0.1.0`). Review generated prompts and diffs before using autonomous execution on important repositories.

## What it solves

Without an orchestrator, a common workflow looks like:

```text
coding agent → implementation report → copy/paste to another model
→ next prompt → copy/paste back to coding agent → repeat
```

repo-agent-conductor keeps that handoff inside the repository:

```text
planner → job sheet → implementer → validation → reviewer → next job
```

It also persists user-approved decisions beside milestone artifacts so the same question is not repeatedly asked.

## Key features

- planner model picker that asks once and remembers your choice;
- live OpenCode implementer-model discovery with likely-free models listed first;
- config flags to disable model prompts and use fixed models;
- runtime flags to temporarily override or reselect models;
- configurable reviewer model, or inherit the planner model;
- structured planner/reviewer output through JSON Schema;
- interactive human gates with recommendation-first UX;
- additional/custom requirements written into milestone decision artifacts and job sheets;
- configurable repository validation commands;
- bounded automatic repair attempts;
- bounded autonomous milestone execution;
- clean-Git safety checks;
- no automatic push;
- project-local configuration — no global Codex/OpenCode configuration changes.

## Prerequisites

Install and authenticate the external coding agents **before** running repo-agent-conductor.

### 1. Git

```bash
git --version
```

Run repo-agent-conductor from the root of a Git repository.

### 2. Node.js 20+

```bash
node --version
```

repo-agent-conductor has no runtime npm dependencies in v0.1.0.

### 3. OpenAI Codex CLI

Install Codex using OpenAI's current instructions. One current macOS/Linux installer is:

```bash
curl -fsSL https://chatgpt.com/codex/install.sh | sh
```

Then open Codex from a project directory:

```bash
codex
```

On first launch, complete the ChatGPT or other supported sign-in flow.

Verify:

```bash
codex --version
```

repo-agent-conductor uses `codex exec` in a read-only sandbox for planning and review.

Default planner candidates are:

```text
gpt-5.6-sol
gpt-5.6-terra
gpt-5.6-luna
```

Codex model discovery is best-effort. If the installed CLI does not expose a scriptable model list, repo-agent-conductor uses the configured candidate list in `.repoagent/config.json`.

### 4. OpenCode CLI

Install OpenCode using its current installer:

```bash
curl -fsSL https://opencode.ai/install | bash
```

Start it:

```bash
opencode
```

Use `/connect` if you still need to connect OpenCode Zen, OpenCode Go, or another provider.

Verify the available model catalog:

```bash
opencode models --refresh
opencode models
```

repo-agent-conductor queries that catalog and executes implementation jobs using `opencode run --model provider/model`.

## Install into a project

Keep the repo-agent-conductor source checkout outside the repository you want it to manage.

From the **target repository root**:

```bash
git status --short
/path/to/repo-agent-conductor/install.sh
```

The installer refuses a dirty target repository unless you deliberately pass `--allow-dirty`.

It creates:

```text
.repoagent/
├── config.json                 # tracked project policy
├── prompts/
│   ├── architect.md
│   └── implementer.md
├── schemas/
│   └── review.schema.json
├── runtime/                    # ignored generated jobs/reviews/logs
└── state/                      # ignored remembered model choices

.opencode/
└── agents/
    └── repoagent-implementer.md

scripts/
└── repoagent.mjs
```

When `package.json` exists, convenience scripts are added without replacing existing scripts:

```text
repoagent:doctor
repoagent:plan
repoagent:run
repoagent:next
repoagent:auto
repoagent:review
repoagent:config
repoagent:show
```

The installer also detects existing project guidance such as `AGENTS.md`, `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, or an existing `.ai/` architecture/state setup and adds those files as planner/reviewer context.

For JavaScript/TypeScript repositories it detects useful validation scripts. Projects in other languages can define any shell commands in `.repoagent/config.json`.

## First run

### 1. Doctor

```bash
node scripts/repoagent.mjs doctor
```

Or, in a pnpm project:

```bash
pnpm repoagent:doctor
```

### 2. Plan

```bash
node scripts/repoagent.mjs plan
```

On the first run, the planner picker is shown:

```text
════════ PLANNER MODEL ════════

1. gpt-5.6-sol     [DEFAULT]
2. gpt-5.6-terra
3. gpt-5.6-luna

[Enter] gpt-5.6-sol
>
```

The choice is remembered in:

```text
.repoagent/state/preferences.json
```

The next `plan` does not ask again unless you explicitly request another selection.

### 3. Run

```bash
node scripts/repoagent.mjs run
```

Before implementation, repo-agent-conductor queries `opencode models` and shows the available models, sorting likely-free entries first when detectable. If the planner returns a `recommended_implementer` profile such as `free`, `strong`, or `pro`, the first picker highlights and defaults to the mapped model from `roles.implementer.profiles`.

After you select a model, it is remembered. Future runs reuse that choice without asking again; if a later planner recommends a different model, repo-agent-conductor reports the mismatch and keeps your remembered choice unless you explicitly re-open the picker.

`next` is an alias for `run`:

```bash
node scripts/repoagent.mjs next
```

## Configuration

Persistent policy lives in:

```text
.repoagent/config.json
```

Example:

```json
{
  "roles": {
    "planner": {
      "provider": "codex",
      "model": "gpt-5.6-sol",
      "promptForModel": true,
      "rememberSelection": true,
      "reasoningEffort": "high",
      "candidates": [
        "gpt-5.6-sol",
        "gpt-5.6-terra",
        "gpt-5.6-luna"
      ]
    },
    "implementer": {
      "provider": "opencode",
      "model": "opencode/deepseek-v4-flash-free",
      "promptForModel": true,
      "rememberSelection": true,
      "freeFirst": true,
      "agent": "repoagent-implementer",
      "profiles": {
        "free": "opencode/deepseek-v4-flash-free",
        "fast": "opencode-go/deepseek-v4-flash",
        "strong": "opencode-go/kimi-k2.7-code",
        "pro": "opencode-go/deepseek-v4-pro"
      }
    },
    "reviewer": {
      "provider": "codex",
      "inheritFromPlanner": true,
      "model": "gpt-5.6-sol",
      "reasoningEffort": "high"
    }
  }
}
```

### Ask once and remember

With:

```json
"promptForModel": true,
"rememberSelection": true
```

repo-agent-conductor asks once, saves the selection, then reuses it.

### Never ask

Set:

```json
"promptForModel": false
```

and the role always uses its configured `model`.

### Reselect at runtime

```bash
node scripts/repoagent.mjs plan --choose-planner-model
node scripts/repoagent.mjs run --choose-implementer-model
```

### Force a model

```bash
node scripts/repoagent.mjs plan --planner-model=gpt-5.6-terra
node scripts/repoagent.mjs run --implementer-model=opencode/deepseek-v4-flash-free
```

If `rememberSelection` is enabled, that becomes the remembered selection.

### Persist config changes from the CLI

```bash
node scripts/repoagent.mjs config --planner-model=gpt-5.6-terra
node scripts/repoagent.mjs config --implementer-model=opencode/deepseek-v4-flash-free
node scripts/repoagent.mjs config --no-ask-planner-model
node scripts/repoagent.mjs config --no-ask-implementer-model
```

Reviewer options:

```bash
node scripts/repoagent.mjs config --reviewer-use-planner
node scripts/repoagent.mjs config --reviewer-model=gpt-5.6-sol
```

Reset remembered model selections:

```bash
node scripts/repoagent.mjs config --reset-models
```

## Human decision gates

When the planner/reviewer needs a real decision, it must provide a recommendation instead of simply handing the design problem back to the user.

The terminal shows:

```text
[Enter/Y] approve
[A] approve + requirement
[C] custom decision
[N] defer
```

Example:

```text
Recommendation:
Use an opaque server-side session with an HttpOnly cookie.

Question:
Approve this authentication model?

[Enter/Y] approve  [A] approve + requirement  [C] custom  [N] defer
>
```

Choosing `A` lets you append requirements such as:

```text
Preserve an easy migration path to Google OAuth later.
```

The resulting decision is stored beside milestone artifacts, for example:

```text
.local/milestone-reports/sec-002-human-decision.md
```

and injected into the implementation job sheet. It is not silently written into unrelated global architecture files.

### Soft vs hard gates

The reviewer classifies gates as `soft` or `hard`.

Typical hard gates include:

- credentials or secrets;
- destructive data changes;
- production deployment;
- real-money or external irreversible side effects;
- consequential security-policy changes.

Hard gates stop autonomous mode by default.

## Validation

Validation is project-configurable:

```json
{
  "validation": {
    "commands": [
      {
        "name": "tests",
        "command": "pytest",
        "required": true
      }
    ]
  }
}
```

A JavaScript project might use:

```json
{
  "validation": {
    "commands": [
      { "name": "lint", "command": "pnpm lint", "required": true },
      { "name": "typecheck", "command": "pnpm typecheck", "required": true },
      { "name": "test", "command": "pnpm test", "required": true },
      { "name": "build", "command": "pnpm build", "required": true }
    ]
  }
}
```

## Autonomous mode

repo-agent-conductor supports bounded autonomy rather than an unlimited loop.

Configuration:

```json
{
  "autonomous": {
    "enabled": false,
    "maxMilestonesPerRun": 3,
    "autoApproveSoftRecommendations": false,
    "stopOnHardHumanGate": true
  }
}
```

One run:

```bash
node scripts/repoagent.mjs auto --max-milestones=3
```

Persist autonomous mode:

```bash
node scripts/repoagent.mjs config --autonomous
```

Disable it:

```bash
node scripts/repoagent.mjs config --no-autonomous
```

By default, repo-agent-conductor does **not** auto-commit or push.

## Safety defaults

The bundled OpenCode implementation agent explicitly denies several destructive operations, including:

```text
git push
git reset
git clean
git rebase
git merge
git checkout
git switch
rm -rf
docker compose down
docker volume ...
```

These guardrails are deliberately conservative. Review `.opencode/agents/repoagent-implementer.md` before loosening them.

repo-agent-conductor also requires a clean working tree by default before starting a new planned implementation.

## Useful commands

```bash
# environment/model visibility
node scripts/repoagent.mjs doctor

# plan only
node scripts/repoagent.mjs plan

# execute current/generated job sheet
node scripts/repoagent.mjs run

# review without implementing
node scripts/repoagent.mjs review

# bounded autonomous loop
node scripts/repoagent.mjs auto --max-milestones=3

# inspect config + remembered models + runtime artifacts
node scripts/repoagent.mjs show

# show/update config
node scripts/repoagent.mjs config
```

## Repository integration philosophy

repo-agent-conductor is intentionally **project-local** today:

- project policy is reviewable in Git;
- runtime state is ignored;
- existing architecture and roadmap documents remain the source of truth;
- milestone reports remain project artifacts;
- global Codex/OpenCode configuration is not rewritten;
- the orchestrator does not require the target repository to use a specific language or framework.

## Current limitations

v0.1.0 intentionally supports:

```text
Planner/Reviewer provider: Codex
Implementer provider:       OpenCode
```

Planner model discovery is currently best-effort because Codex model selection is interactive/configurable but a stable scriptable catalog should not be assumed across every CLI release. The configured candidate list is therefore the reliable fallback.

Free-model classification in the OpenCode picker is also heuristic/catalog-based. Provider pricing and promotional free availability can change.

## Roadmap

The provider boundary is intended to evolve toward:

```text
repo-agent-conductor
│
├── Planner adapters
│   ├── Codex
│   ├── OpenCode
│   ├── Claude Code
│   └── custom
│
├── Implementer adapters
│   ├── OpenCode
│   ├── Codex
│   ├── Claude Code
│   └── custom
│
└── Reviewer adapters
    ├── Codex
    ├── OpenCode
    ├── Claude Code
    └── custom
```

Likely future areas:

- provider-neutral adapter interfaces;
- installable/global `repoagent` CLI packaging;
- GitHub Issues/PR job sources;
- CI execution mode;
- richer cost/model metadata;
- persistent provider-specific model profiles;
- optional MCP integrations;
- configurable policy packs and reusable gate rules.

## Contributing

Issues and small focused pull requests are welcome. Because this utility can execute coding agents against real repositories, changes to permission handling, autonomous execution, Git operations, credential handling, or destructive-command policy should include explicit tests and documentation.

## License

MIT. See [LICENSE](LICENSE).
