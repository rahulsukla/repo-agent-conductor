#!/usr/bin/env bash
set -euo pipefail

FORCE=0
ALLOW_DIRTY=0
for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    -h|--help)
      cat <<'HELP'
repo-agent-conductor installer

Usage:
  /path/to/repo-agent-conductor/install.sh [--force] [--allow-dirty]

Run this from the root of the Git repository you want repo-agent-conductor to manage.

Prerequisites:
  1. Git
  2. Node.js 20+
  3. OpenAI Codex CLI installed and signed in
  4. OpenCode CLI installed with at least one connected/authenticated provider

Useful checks before installation:
  git --version
  node --version
  codex --version
  opencode --version
  opencode models

The installer creates only project-local repo-agent-conductor files. It does not
commit, push, modify application code, or change your global Codex/OpenCode config.
HELP
      exit 0
      ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

command -v git >/dev/null || { echo "ERROR: Git is required." >&2; exit 1; }
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"
[[ -n "$REPO_ROOT" ]] || { echo "ERROR: Run inside a Git repository." >&2; exit 1; }
[[ "$(pwd -P)" == "$(cd "$REPO_ROOT" && pwd -P)" ]] || { echo "ERROR: Run from the Git repository root: $REPO_ROOT" >&2; exit 1; }
command -v node >/dev/null || { echo "ERROR: Node.js 20+ is required." >&2; exit 1; }

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  echo "ERROR: Node.js 20+ is required; found $(node --version)." >&2
  exit 1
fi

if [[ "$ALLOW_DIRTY" -ne 1 ]]; then
  dirty="$(git status --porcelain --untracked-files=all)"
  script_abs="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
  repo_abs="$(pwd -P)"
  if [[ "$script_abs" == "$repo_abs/"* ]]; then
    rel="${script_abs#"$repo_abs/"}"
    dirty="$(printf '%s\n' "$dirty" | grep -Fvx "?? $rel" || true)"
  fi
  if [[ -n "$dirty" ]]; then
    printf '%s\n' "$dirty"
    echo "ERROR: Working tree is not clean. Commit/stash first or use --allow-dirty deliberately." >&2
    exit 1
  fi
fi

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p .repoagent/prompts .repoagent/schemas .repoagent/runtime .repoagent/state .opencode/agents scripts

copy_file() {
  local src="$1" dst="$2"
  if [[ -e "$dst" && "$FORCE" -ne 1 ]]; then
    echo "KEEP  $dst"
  else
    cp "$src" "$dst"
    echo "WRITE $dst"
  fi
}

copy_file "$SRC_DIR/repoagent.mjs" scripts/repoagent.mjs
copy_file "$SRC_DIR/prompts/architect.md" .repoagent/prompts/architect.md
copy_file "$SRC_DIR/prompts/implementer.md" .repoagent/prompts/implementer.md
copy_file "$SRC_DIR/schemas/review.schema.json" .repoagent/schemas/review.schema.json
copy_file "$SRC_DIR/opencode-agent.md" .opencode/agents/repoagent-implementer.md

CONFIG_CREATED=0
if [[ ! -f .repoagent/config.json || "$FORCE" -eq 1 ]]; then
  cp "$SRC_DIR/config.example.json" .repoagent/config.json
  CONFIG_CREATED=1
  echo "WRITE .repoagent/config.json"
else
  echo "KEEP  .repoagent/config.json"
fi

if [[ "$CONFIG_CREATED" -eq 1 ]]; then
node <<'NODE'
const fs = require('node:fs');
const path = require('node:path');

const cfgPath = '.repoagent/config.json';
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const contextCandidates = [
  'AGENTS.md',
  'README.md',
  '.ai/ARCHITECTURE.md',
  '.ai/PROJECT_STATE.md',
  '.ai/ROADMAP.md',
  'ARCHITECTURE.md',
  'ROADMAP.md',
  'CONTRIBUTING.md',
];

cfg.paths ??= {};
cfg.paths.contextFiles = contextCandidates.filter((p) => fs.existsSync(p));

const commands = [];
if (fs.existsSync('package.json')) {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const scripts = pkg.scripts ?? {};
  let runScript;
  if (fs.existsSync('pnpm-lock.yaml')) runScript = (name) => `pnpm ${name}`;
  else if (fs.existsSync('yarn.lock')) runScript = (name) => `yarn ${name}`;
  else if (fs.existsSync('bun.lockb') || fs.existsSync('bun.lock')) runScript = (name) => `bun ${name}`;
  else runScript = (name) => `npm run ${name}`;

  const preferred = ['validate:static', 'validate:unit', 'build:validate', 'test:web-runtime'];
  const fallback = ['lint', 'typecheck', 'test', 'build'];
  const names = preferred.filter((name) => scripts[name]) || [];
  const selected = names.length ? names : fallback.filter((name) => scripts[name]);
  for (const name of selected) {
    commands.push({ name, command: runScript(name), required: true });
  }
}

cfg.validation ??= {};
cfg.validation.commands = commands;
fs.writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
NODE
fi

# Ignore generated runtime/state while keeping policy/prompts tracked.
touch .gitignore
for entry in '.repoagent/runtime/' '.repoagent/state/'; do
  grep -Fxq "$entry" .gitignore || printf '\n%s\n' "$entry" >> .gitignore
done

# Add convenience scripts when the target repository uses package.json.
if [[ -f package.json ]]; then
node <<'NODE'
const fs = require('node:fs');
const p = 'package.json';
const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
pkg.scripts ??= {};
const defaults = {
  'repoagent:doctor': 'node scripts/repoagent.mjs doctor',
  'repoagent:plan': 'node scripts/repoagent.mjs plan',
  'repoagent:run': 'node scripts/repoagent.mjs run',
  'repoagent:next': 'node scripts/repoagent.mjs next',
  'repoagent:auto': 'node scripts/repoagent.mjs auto',
  'repoagent:review': 'node scripts/repoagent.mjs review',
  'repoagent:config': 'node scripts/repoagent.mjs config',
  'repoagent:show': 'node scripts/repoagent.mjs show',
};
for (const [key, value] of Object.entries(defaults)) {
  if (!pkg.scripts[key]) pkg.scripts[key] = value;
}
fs.writeFileSync(p, `${JSON.stringify(pkg, null, 2)}\n`);
NODE
fi

chmod +x scripts/repoagent.mjs
node --check scripts/repoagent.mjs

echo
echo "repo-agent-conductor installed."
echo
echo "Before the first plan/run, make sure the external agents are authenticated:"
echo "  codex --version"
echo "  codex                 # sign in on first launch if needed"
echo "  opencode --version"
echo "  opencode               # use /connect if a provider is not connected"
echo "  opencode models --refresh"
echo
echo "Then verify the project integration:"
echo "  node scripts/repoagent.mjs doctor"
echo
echo "Review/edit persistent policy if desired:"
echo "  .repoagent/config.json"
echo
echo "First plan:"
echo "  node scripts/repoagent.mjs plan"
echo
echo "Execute the generated job sheet:"
echo "  node scripts/repoagent.mjs run"
echo
echo "Planner and implementer model pickers ask once and remember by default."
echo "Use --choose-planner-model or --choose-implementer-model to change a saved choice."
echo "Enable bounded autonomous execution with:"
echo "  node scripts/repoagent.mjs auto --max-milestones=3"
