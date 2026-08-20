#!/usr/bin/env node

import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline/promises";

const ROOT = process.cwd();
const RAC = resolve(ROOT, ".repoagent");
const CONFIG_PATH = resolve(RAC, "config.json");
const STATE_DIR = resolve(RAC, "state");
const RUNTIME_DIR = resolve(RAC, "runtime");
const LOG_DIR = resolve(RUNTIME_DIR, "logs");
const PREFS_PATH = resolve(STATE_DIR, "preferences.json");
const ARCHITECT_PROMPT_PATH = resolve(RAC, "prompts", "architect.md");
const SCHEMA_PATH = resolve(RAC, "schemas", "review.schema.json");
const NEXT_PROMPT_PATH = resolve(RUNTIME_DIR, "next-prompt.md");
const REPAIR_PROMPT_PATH = resolve(RUNTIME_DIR, "repair-prompt.md");
const REVIEW_PATH = resolve(RUNTIME_DIR, "review.json");
const PLAN_PATH = resolve(RUNTIME_DIR, "plan.json");
const PREFLIGHT_PATH = resolve(RUNTIME_DIR, "preflight.json");
const VALIDATION_PATH = resolve(RUNTIME_DIR, "validation.json");
const HUMAN_DECISION_PATH = resolve(RUNTIME_DIR, "human-decision.md");

mkdirSync(LOG_DIR, { recursive: true });
mkdirSync(STATE_DIR, { recursive: true });

function die(message, code = 1) {
  console.error(`\n✗ ${message}`);
  process.exit(code);
}
function info(message) { console.log(`\n▶ ${message}`); }
function ok(message) { console.log(`✓ ${message}`); }
function warn(message) { console.log(`! ${message}`); }
function loadJson(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}
function saveJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}
function loadConfig() {
  const cfg = loadJson(CONFIG_PATH);
  if (!cfg) die(".repoagent/config.json is missing. Run install.sh first.");
  return cfg;
}
function prefs() {
  return loadJson(PREFS_PATH, { plannerModel: null, implementerModel: null });
}
function savePrefs(value) { saveJson(PREFS_PATH, value); }
function rel(path) { return path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path; }
function slugify(value) {
  return String(value || "milestone")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 100) || "milestone";
}
function stamp() { return new Date().toISOString().replaceAll(":", "-"); }

function parseArgs(argv) {
  const out = {
    command: "help",
    plannerModel: null,
    implementerModel: null,
    reviewerModel: null,
    choosePlanner: false,
    chooseImplementer: false,
    allowDirty: false,
    refreshModels: false,
    autonomousOverride: null,
    promptPlannerOverride: null,
    promptImplementerOverride: null,
    reviewerInheritOverride: null,
    maxMilestones: null,
    resetModels: false,
    autoCommitOverride: null,
  };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith("--")) out.command = rest.shift();
  for (const arg of rest) {
    if (arg.startsWith("--planner-model=")) out.plannerModel = arg.slice("--planner-model=".length);
    else if (arg.startsWith("--implementer-model=")) out.implementerModel = arg.slice("--implementer-model=".length);
    else if (arg.startsWith("--reviewer-model=")) out.reviewerModel = arg.slice("--reviewer-model=".length);
    else if (arg === "--choose-planner-model") out.choosePlanner = true;
    else if (arg === "--choose-implementer-model") out.chooseImplementer = true;
    else if (arg === "--allow-dirty") out.allowDirty = true;
    else if (arg === "--refresh-models") out.refreshModels = true;
    else if (arg === "--autonomous") out.autonomousOverride = true;
    else if (arg === "--no-autonomous") out.autonomousOverride = false;
    else if (arg === "--ask-planner-model") out.promptPlannerOverride = true;
    else if (arg === "--no-ask-planner-model") out.promptPlannerOverride = false;
    else if (arg === "--ask-implementer-model") out.promptImplementerOverride = true;
    else if (arg === "--no-ask-implementer-model") out.promptImplementerOverride = false;
    else if (arg === "--reviewer-use-planner") out.reviewerInheritOverride = true;
    else if (arg === "--reviewer-own-model") out.reviewerInheritOverride = false;
    else if (arg.startsWith("--max-milestones=")) out.maxMilestones = Number(arg.slice(17));
    else if (arg === "--reset-models") out.resetModels = true;
    else if (arg === "--auto-commit") out.autoCommitOverride = true;
    else if (arg === "--no-auto-commit") out.autoCommitOverride = false;
    else if (arg === "-h" || arg === "--help") out.command = "help";
    else die(`Unknown argument: ${arg}`, 2);
  }
  return out;
}

function help() {
  console.log(`
repo-agent-conductor v0.1.0 — planner → implementer → validation → reviewer loop

Commands:
  doctor     Check prerequisites/auth visibility/config
  plan       Select/remember planner model and derive the next job sheet
  run        Execute the next job sheet, validate, and review
  next       Alias for run
  auto       Run autonomous bounded milestone loop
  review     Review current implementation without invoking implementer
  config     Show or update persistent configuration
  show       Show effective models, latest review and next job sheet

Model behavior:
  config roles.planner.promptForModel=true
      Ask once, remember selection in .repoagent/state/preferences.json.
  config roles.planner.promptForModel=false
      Always use roles.planner.model from config.
  The same behavior applies to roles.implementer.

Runtime overrides:
  --planner-model=gpt-5.6-terra
  --implementer-model=opencode/deepseek-v4-flash-free
  --choose-planner-model       force picker and remember selection
  --choose-implementer-model  force picker and remember selection
  --ask-planner-model / --no-ask-planner-model
  --ask-implementer-model / --no-ask-implementer-model
  --reviewer-model=gpt-5.6-sol
  --reviewer-use-planner / --reviewer-own-model
  --autonomous / --no-autonomous
  --max-milestones=N
  --refresh-models
  --auto-commit / --no-auto-commit
  --allow-dirty

Persistent config examples:
  node scripts/repoagent.mjs config --planner-model=gpt-5.6-sol
  node scripts/repoagent.mjs config --implementer-model=opencode/deepseek-v4-flash-free
  node scripts/repoagent.mjs config --ask-planner-model
  node scripts/repoagent.mjs config --no-ask-implementer-model
  node scripts/repoagent.mjs config --reviewer-use-planner
  node scripts/repoagent.mjs config --autonomous
  node scripts/repoagent.mjs config --reset-models
`);
}

async function run(command, args, options = {}) {
  const { cwd = ROOT, stdin = null, quiet = false, logPath = null } = options;
  return await new Promise((done) => {
    const child = spawn(command, args, { cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => { const s = c.toString(); stdout += s; if (!quiet) process.stdout.write(s); });
    child.stderr.on("data", (c) => { const s = c.toString(); stderr += s; if (!quiet) process.stderr.write(s); });
    child.on("error", (e) => done({ code: 127, stdout, stderr: `${stderr}\n${e.message}` }));
    child.on("close", (code) => {
      if (logPath) writeFileSync(logPath, `COMMAND: ${command} ${args.join(" ")}\n\nSTDOUT:\n${stdout}\n\nSTDERR:\n${stderr}\n`);
      done({ code: code ?? 1, stdout, stderr });
    });
    child.stdin.end(stdin ?? undefined);
  });
}

async function commandExists(name) {
  const r = await run("sh", ["-lc", `command -v ${name}`], { quiet: true });
  return r.code === 0;
}

function configMilestoneDir(cfg) {
  return resolve(ROOT, cfg.paths?.milestoneReports || ".local/milestone-reports");
}

async function gitStatusFiltered(cfg) {
  const r = await run("git", ["status", "--porcelain", "--untracked-files=all"], { quiet: true });
  if (r.code !== 0) die("Unable to read git status.");
  let lines = r.stdout.split("\n").filter(Boolean);
  if (cfg.git?.allowMilestoneArtifactsDirty) {
    const prefix = `${rel(configMilestoneDir(cfg)).replace(/\/$/, "")}/`;
    lines = lines.filter((line) => !line.slice(3).startsWith(prefix));
  }
  return lines.join("\n");
}

async function assertClean(cfg, args) {
  if (!cfg.git?.requireCleanStart || args.allowDirty) return;
  const dirty = await gitStatusFiltered(cfg);
  if (dirty) {
    console.error(dirty);
    die("Working tree contains changes not created by repo-agent-conductor. Commit/stash first or use --allow-dirty deliberately.");
  }
}

async function discoverCodexModels(cfg) {
  const configured = cfg.roles?.planner?.candidates || [];
  for (const tryArgs of [["models", "--json"], ["models"]]) {
    const r = await run("codex", tryArgs, { quiet: true });
    if (r.code !== 0) continue;
    const found = new Set();
    try {
      const parsed = JSON.parse(r.stdout);
      const walk = (x) => {
        if (typeof x === "string" && /^(gpt|o\d|codex)/i.test(x)) found.add(x);
        else if (Array.isArray(x)) x.forEach(walk);
        else if (x && typeof x === "object") Object.values(x).forEach(walk);
      };
      walk(parsed);
    } catch {
      for (const m of r.stdout.matchAll(/\b(gpt-[a-z0-9._-]+|o\d[a-z0-9._-]*|codex-[a-z0-9._-]+)\b/gi)) found.add(m[1]);
    }
    if (found.size) return [...new Set([...configured, ...found])];
  }
  return [...new Set(configured)];
}

async function discoverOpenCodeModels(refresh = false) {
  if (refresh) await run("opencode", ["models", "--refresh"], { quiet: false });
  const r = await run("opencode", ["models"], { quiet: true });
  if (r.code !== 0) die("Unable to query OpenCode models. Authenticate/connect OpenCode first.");
  return [...new Set(r.stdout.split("\n").map((x) => x.trim()).filter((x) => /^[^\s]+\/[^\s]+$/.test(x)))];
}

function likelyFree(model) {
  const s = model.toLowerCase();
  return s.includes("-free") || s.includes(":free") || s.endsWith("/free") || s === "opencode/big-pickle";
}

async function chooseFromMenu(title, models, current, { freeFirst = false, recommended = null } = {}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return current;
  const ordered = freeFirst
    ? [...models].sort((a, b) => Number(likelyFree(b)) - Number(likelyFree(a)) || a.localeCompare(b))
    : [...models];
  console.log(`\n════════ ${title} ════════`);
  if (freeFirst) console.log("Free/catalog-zero-cost-looking entries are listed first when detectable.\n");
  ordered.forEach((model, i) => {
    const flags = [];
    if (model === current) flags.push("DEFAULT");
    if (model === recommended) flags.push("ARCHITECT");
    if (likelyFree(model)) flags.push("FREE");
    console.log(`${String(i + 1).padStart(3)}. ${model}${flags.length ? `  [${flags.join(" · ")}]` : ""}`);
  });
  console.log(`\n[Enter] ${current || ordered[0]}   [Q] stop`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const answer = (await rl.question("> ")).trim();
      if (!answer) return current || ordered[0];
      if (answer.toLowerCase() === "q") die("Selection cancelled by user.", 0);
      const n = Number(answer);
      if (Number.isInteger(n) && n >= 1 && n <= ordered.length) return ordered[n - 1];
      console.log("Choose a listed number, Enter, or Q.");
    }
  } finally { rl.close(); }
}

async function resolvePlannerModel(cfg, args, { autonomous = false } = {}) {
  const spec = cfg.roles.planner;
  const p = prefs();
  if (args.plannerModel) {
    if (spec.rememberSelection !== false) { p.plannerModel = args.plannerModel; savePrefs(p); }
    return args.plannerModel;
  }
  const prompt = args.promptPlannerOverride ?? spec.promptForModel;
  if (!prompt) return spec.model;
  if (!args.choosePlanner && p.plannerModel) return p.plannerModel;
  if (autonomous && !args.choosePlanner) {
    p.plannerModel = spec.model; savePrefs(p); return spec.model;
  }
  const models = await discoverCodexModels(cfg);
  if (!models.length) return spec.model;
  const selected = await chooseFromMenu("PLANNER MODEL", models, spec.model);
  if (spec.rememberSelection !== false) { p.plannerModel = selected; savePrefs(p); }
  return selected;
}

function resolveRecommendedImplementer(spec, recommendation) {
  const value = String(recommendation || "").trim();
  if (!value) return null;
  if (value.includes("/")) return value;
  return spec.profiles?.[value] || null;
}

async function resolveImplementerModel(cfg, args, { autonomous = false, recommended = null } = {}) {
  const spec = cfg.roles.implementer;
  const p = prefs();
  if (args.implementerModel) {
    if (spec.rememberSelection !== false) { p.implementerModel = args.implementerModel; savePrefs(p); }
    return args.implementerModel;
  }
  const prompt = args.promptImplementerOverride ?? spec.promptForModel;
  if (!prompt) return spec.model;
  const recommendedModel = resolveRecommendedImplementer(spec, recommended);
  if (!args.chooseImplementer && p.implementerModel) {
    if (recommendedModel && recommendedModel !== p.implementerModel) {
      info(`Architect recommends ${recommendedModel}; using remembered implementer ${p.implementerModel}. Use --choose-implementer-model to change it.`);
    }
    return p.implementerModel;
  }
  if (autonomous && !args.chooseImplementer) {
    p.implementerModel = spec.model; savePrefs(p); return spec.model;
  }
  const models = await discoverOpenCodeModels(args.refreshModels);
  if (!models.length) return spec.model;
  const defaultModel = recommendedModel && models.includes(recommendedModel) ? recommendedModel : spec.model;
  const selected = await chooseFromMenu("IMPLEMENTER MODEL", models, defaultModel, {
    freeFirst: spec.freeFirst !== false,
    recommended: recommendedModel,
  });
  if (spec.rememberSelection !== false) { p.implementerModel = selected; savePrefs(p); }
  return selected;
}

function resolveReviewerModel(cfg, plannerModel) {
  const spec = cfg.roles?.reviewer || {};
  if (spec.inheritFromPlanner !== false) return plannerModel;
  return spec.model || plannerModel;
}

function architectModePrompt(mode, cfg, extra = "") {
  const base = readFileSync(ARCHITECT_PROMPT_PATH, "utf8");
  const context = (cfg.paths?.contextFiles || []).map((p) => `- ${p}`).join("\n");
  const reports = cfg.paths?.milestoneReports || ".local/milestone-reports";
  const modeText = {
    PLAN: `Determine the immediate next milestone/job from repository evidence. Return ready with a complete next_prompt, or human_required with a recommendation.`,
    PREFLIGHT: `Review .repoagent/runtime/next-prompt.md before implementation. Return ready only if it is the correct bounded immediate job.`,
    REVIEW: `Inspect the implementation diff, validation evidence, milestone report(s), and job sheet. Return passed, repair_required with repair_prompt, human_required, or blocked. On passed, derive the next job when possible.`,
  }[mode];
  return `${base}\n\n## Runtime context\nMode: ${mode}\nMilestone reports: ${reports}\nConfigured context files:\n${context || "- none configured"}\n\n${modeText}\n\n${extra}\n`;
}

async function runArchitect(mode, model, cfg, outputPath, extra = "") {
  info(`Architect ${mode}: ${model}`);
  const log = resolve(LOG_DIR, `codex-${mode.toLowerCase()}-${stamp()}.log`);
  const reasoningEffort = mode === "REVIEW"
    ? (cfg.roles?.reviewer?.reasoningEffort || cfg.roles.planner.reasoningEffort || "high")
    : (cfg.roles.planner.reasoningEffort || "high");
  const result = await run("codex", [
    "exec", "--ephemeral", "--sandbox", "read-only",
    "-m", model,
    "-c", `model_reasoning_effort=\"${reasoningEffort}\"`,
    "--output-schema", SCHEMA_PATH,
    "-o", outputPath,
    "-",
  ], { stdin: architectModePrompt(mode, cfg, extra), logPath: log });
  if (result.code !== 0) die(`Codex architect failed. See ${rel(log)}`);
  const review = loadJson(outputPath);
  if (!review) die("Architect did not produce structured output.");
  ok(`Architect status: ${review.status}`);
  if (review.summary) console.log(`  ${review.summary}`);
  return review;
}

function gateExists(review) {
  return review.status === "human_required" || Boolean(review.human_gate_reason?.trim() && !review.next_prompt?.trim());
}
function recommendation(review) { return review.human_recommendation?.trim() || "No explicit recommendation supplied."; }
function decisionMarkdown(review, approved, extra, action) {
  return `# Human decision\n\n- Recorded: ${new Date().toISOString()}\n- Milestone: ${review.next_milestone || review.current_milestone || "unknown"}\n- Gate kind: ${review.human_gate_kind || "hard"}\n- Action: ${action}\n\n## Reason\n\n${review.human_gate_reason || "Human decision requested."}\n\n## Architect recommendation\n\n${recommendation(review)}\n\n## Approved decision\n\n${approved}\n${extra ? `\n## Additional requirements\n\n${extra}\n` : ""}`;
}

function persistDecision(cfg, review, approved, extra, action) {
  const dir = configMilestoneDir(cfg); mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${slugify(review.next_milestone || review.current_milestone)}-human-decision.md`);
  const content = decisionMarkdown(review, approved, extra, action);
  writeFileSync(file, content);
  writeFileSync(HUMAN_DECISION_PATH, content);
  ok(`Human decision recorded: ${rel(file)}`);
  return file;
}

async function resolveHumanGate(cfg, review, { autonomous = false } = {}) {
  if (!gateExists(review)) return { approved: true, decisionPath: null };
  const kind = review.human_gate_kind || "hard";
  if (autonomous && kind === "soft" && cfg.autonomous?.autoApproveSoftRecommendations) {
    const file = persistDecision(cfg, review, recommendation(review), "", "auto-approved-soft");
    return { approved: true, decisionPath: file };
  }
  if (autonomous && kind === "hard" && cfg.autonomous?.stopOnHardHumanGate !== false) {
    warn(`Autonomous run stopped at HARD human gate: ${review.human_gate_reason}`);
    return { approved: false, decisionPath: null };
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    warn("Human gate requires an interactive terminal; stopping cleanly.");
    return { approved: false, decisionPath: null };
  }
  console.log("\n════════ HUMAN APPROVAL REQUIRED ════════");
  console.log(`\nMilestone: ${review.next_milestone || review.current_milestone || "unknown"}`);
  console.log(`Gate: ${kind.toUpperCase()}\n\nReason:\n${review.human_gate_reason}\n\nRecommendation:\n${recommendation(review)}\n\nQuestion:\n${review.human_gate_question || "Approve this recommendation?"}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const ans = (await rl.question("\n[Enter/Y] approve  [A] approve + requirement  [C] custom  [N] defer\n> ")).trim().toLowerCase();
      if (!ans || ans === "y" || ans === "yes") {
        const file = persistDecision(cfg, review, recommendation(review), "", "approved");
        return { approved: true, decisionPath: file };
      }
      if (ans === "a") {
        const extra = (await rl.question("Additional requirement(s):\n> ")).trim();
        if (!extra) continue;
        const file = persistDecision(cfg, review, recommendation(review), extra, "approved-with-requirements");
        return { approved: true, decisionPath: file };
      }
      if (ans === "c") {
        const custom = (await rl.question("Custom approved decision/requirement:\n> ")).trim();
        if (!custom) continue;
        const file = persistDecision(cfg, review, custom, "", "custom");
        return { approved: true, decisionPath: file };
      }
      if (ans === "n" || ans === "no") return { approved: false, decisionPath: null };
    }
  } finally { rl.close(); }
}

function writeNextPrompt(cfg, review, decisionPath = null) {
  if (!review.next_prompt?.trim()) return false;
  const reportDir = cfg.paths?.milestoneReports || ".local/milestone-reports";
  const prefix = `# repo-agent-conductor job sheet\n\n- Generated: ${new Date().toISOString()}\n- Milestone reports: \`${reportDir}\`\n${decisionPath ? `- Human decision: \`${rel(decisionPath)}\`\n` : ""}\n## Implementation contract\n\n- Implement only this bounded job.\n- Preserve existing architecture and tests unless the job explicitly requires changes.\n- Run relevant validation.\n- Write/update a milestone implementation report under \`${reportDir}\` and update \`${reportDir}/latest.md\` when that convention exists.\n- Do not commit or push unless the project configuration explicitly enables it.\n\n---\n\n`;
  writeFileSync(NEXT_PROMPT_PATH, `${prefix}${review.next_prompt.trim()}\n`);
  ok(`Job sheet: ${rel(NEXT_PROMPT_PATH)}`);
  return true;
}

function appendDecisionToJob(decisionPath) {
  if (!decisionPath || !existsSync(NEXT_PROMPT_PATH)) return;
  const current = readFileSync(NEXT_PROMPT_PATH, "utf8");
  if (current.includes(rel(decisionPath))) return;
  const d = readFileSync(decisionPath, "utf8");
  writeFileSync(NEXT_PROMPT_PATH, `${current.trimEnd()}\n\n---\n\n## Human-approved decision\n\nSource: \`${rel(decisionPath)}\`\n\n${d}\n`);
}

async function plan(cfg, args, { autonomous = false } = {}) {
  await assertClean(cfg, args);
  const model = await resolvePlannerModel(cfg, args, { autonomous });
  let review = await runArchitect("PLAN", model, cfg, PLAN_PATH);
  if (gateExists(review)) {
    const gate = await resolveHumanGate(cfg, review, { autonomous });
    if (!gate.approved) return { ready: false, plannerModel: model };
    review = await runArchitect("PLAN", model, cfg, PLAN_PATH, `A human decision has just been recorded at ${rel(gate.decisionPath)}. Treat it as authoritative and continue planning within that scope.`);
    if (gateExists(review)) return { ready: false, plannerModel: model };
    writeNextPrompt(cfg, review, gate.decisionPath);
  } else writeNextPrompt(cfg, review);
  return { ready: review.status === "ready" && existsSync(NEXT_PROMPT_PATH), plannerModel: model, review };
}

async function runImplementer(cfg, implementerModel, promptPath, label = "implementation") {
  const agent = cfg.roles.implementer.agent || "repoagent-implementer";
  const prompt = readFileSync(promptPath, "utf8");
  const log = resolve(LOG_DIR, `opencode-${label}-${stamp()}.log`);
  info(`OpenCode ${label}: ${implementerModel}`);
  const result = await run("opencode", ["run", "--agent", agent, "--auto", "--dir", ROOT, "--model", implementerModel, prompt], { logPath: log });
  if (result.code !== 0) die(`OpenCode ${label} failed. See ${rel(log)}`);
}

async function validate(cfg) {
  const checks = cfg.validation?.commands || [];
  const results = [];
  for (const check of checks) {
    info(`Validation: ${check.name || check.command}`);
    const log = resolve(LOG_DIR, `validation-${slugify(check.name || "check")}-${stamp()}.log`);
    const r = await run("sh", ["-lc", check.command], { logPath: log });
    const passed = r.code === 0;
    results.push({ name: check.name || check.command, command: check.command, required: check.required !== false, passed, exitCode: r.code, log: rel(log) });
    if (passed) ok(check.name || check.command); else warn(`${check.name || check.command} failed`);
  }
  const summary = { generatedAt: new Date().toISOString(), passed: results.filter((x) => x.required).every((x) => x.passed), results };
  saveJson(VALIDATION_PATH, summary);
  return summary;
}

async function executeOne(cfg, args, cachedPlannerModel = null, { autonomous = false } = {}) {
  let plannerModel = cachedPlannerModel;
  if (!existsSync(NEXT_PROMPT_PATH)) {
    const p = await plan(cfg, args, { autonomous });
    if (!p.ready) return { passed: false, stopped: true, plannerModel: p.plannerModel };
    plannerModel = p.plannerModel;
  }
  plannerModel ||= await resolvePlannerModel(cfg, args, { autonomous });
  let preflight = await runArchitect("PREFLIGHT", plannerModel, cfg, PREFLIGHT_PATH);
  if (gateExists(preflight)) {
    const gate = await resolveHumanGate(cfg, preflight, { autonomous });
    if (!gate.approved) return { passed: false, stopped: true, plannerModel };
    appendDecisionToJob(gate.decisionPath);
    preflight = await runArchitect("PREFLIGHT", plannerModel, cfg, PREFLIGHT_PATH, `Human decision: ${rel(gate.decisionPath)}`);
  }
  if (preflight.status !== "ready") return { passed: false, stopped: true, plannerModel };
  const planned = loadJson(PLAN_PATH, {});
  const recommendedImplementer = preflight.recommended_implementer || planned?.recommended_implementer || null;
  const implementerModel = await resolveImplementerModel(cfg, args, { autonomous, recommended: recommendedImplementer });
  await runImplementer(cfg, implementerModel, NEXT_PROMPT_PATH);
  await validate(cfg);
  const reviewerModel = resolveReviewerModel(cfg, plannerModel);
  let review = await runArchitect("REVIEW", reviewerModel, cfg, REVIEW_PATH);
  const maxRepairs = cfg.repairs?.maxAttempts ?? 2;
  let repair = 0;
  while (review.status === "repair_required" && repair < maxRepairs) {
    repair += 1;
    writeFileSync(REPAIR_PROMPT_PATH, `# repo-agent-conductor repair job\n\n${review.repair_prompt || "Repair the bounded defects identified by the architect."}\n`);
    await runImplementer(cfg, implementerModel, REPAIR_PROMPT_PATH, `repair-${repair}`);
    await validate(cfg);
    review = await runArchitect("REVIEW", reviewerModel, cfg, REVIEW_PATH, `Repair attempt ${repair} has completed.`);
  }
  if (gateExists(review)) {
    const gate = await resolveHumanGate(cfg, review, { autonomous });
    if (!gate.approved) return { passed: false, stopped: true, plannerModel };
    review = await runArchitect("REVIEW", reviewerModel, cfg, REVIEW_PATH, `Human decision: ${rel(gate.decisionPath)}`);
  }
  if (review.status === "passed") {
    ok("Milestone passed architect review.");
    await maybeAutoCommit(cfg, review);
    if (review.next_prompt?.trim()) writeNextPrompt(cfg, review);
    else if (existsSync(NEXT_PROMPT_PATH)) writeFileSync(NEXT_PROMPT_PATH, "");
    return { passed: true, stopped: false, plannerModel, implementerModel };
  }
  warn(`Milestone ended with architect status: ${review.status}`);
  return { passed: false, stopped: true, plannerModel, implementerModel };
}

async function doctor(cfg) {
  info("Prerequisites");
  for (const tool of ["git", "node", "codex", "opencode"]) {
    if (await commandExists(tool)) ok(`${tool} found`); else warn(`${tool} missing`);
  }
  const cv = await run("codex", ["--version"], { quiet: true });
  if (cv.code === 0) ok(`codex: ${cv.stdout.trim()}`);
  const ov = await run("opencode", ["--version"], { quiet: true });
  if (ov.code === 0) ok(`opencode: ${ov.stdout.trim()}`);
  const om = await run("opencode", ["models"], { quiet: true });
  if (om.code === 0) ok(`OpenCode authenticated/configured enough to list ${om.stdout.split("\n").filter(Boolean).length} models`);
  else warn("OpenCode model catalog unavailable. Run `opencode`, then `/connect` or authenticate your provider.");
  const candidates = await discoverCodexModels(cfg);
  console.log(`\nPlanner candidates: ${candidates.join(", ") || cfg.roles.planner.model}`);
  const p = prefs();
  console.log(`Remembered planner model: ${p.plannerModel || "(none)"}`);
  console.log(`Remembered implementer model: ${p.implementerModel || "(none)"}`);
  console.log(`Reviewer model: ${resolveReviewerModel(cfg, p.plannerModel || cfg.roles.planner.model)}${cfg.roles?.reviewer?.inheritFromPlanner !== false ? " (inherits planner)" : ""}`);
  console.log(`Autonomous: ${cfg.autonomous?.enabled ? "ON" : "OFF"}`);
}

function show(cfg) {
  const p = prefs();
  console.log(JSON.stringify({ config: cfg, remembered: p }, null, 2));
  for (const [label, path] of [["Next job sheet", NEXT_PROMPT_PATH], ["Latest review", REVIEW_PATH], ["Human decision", HUMAN_DECISION_PATH], ["Validation", VALIDATION_PATH]]) {
    if (existsSync(path)) console.log(`\n===== ${label}: ${rel(path)} =====\n${readFileSync(path, "utf8")}`);
  }
}

function updateConfig(cfg, args) {
  let changed = false;
  if (args.plannerModel) { cfg.roles.planner.model = args.plannerModel; changed = true; }
  if (args.implementerModel) { cfg.roles.implementer.model = args.implementerModel; changed = true; }
  if (args.reviewerModel) { cfg.roles.reviewer.model = args.reviewerModel; cfg.roles.reviewer.inheritFromPlanner = false; changed = true; }
  if (args.promptPlannerOverride !== null) { cfg.roles.planner.promptForModel = args.promptPlannerOverride; changed = true; }
  if (args.promptImplementerOverride !== null) { cfg.roles.implementer.promptForModel = args.promptImplementerOverride; changed = true; }
  if (args.reviewerInheritOverride !== null) { cfg.roles.reviewer.inheritFromPlanner = args.reviewerInheritOverride; changed = true; }
  if (args.autonomousOverride !== null) { cfg.autonomous.enabled = args.autonomousOverride; changed = true; }
  if (args.maxMilestones !== null && Number.isFinite(args.maxMilestones)) { cfg.autonomous.maxMilestonesPerRun = args.maxMilestones; changed = true; }
  if (args.resetModels) { savePrefs({ plannerModel: null, implementerModel: null }); ok("Remembered model selections reset."); }
  if (args.autoCommitOverride !== null) { cfg.git.autoCommit = args.autoCommitOverride; changed = true; }
  if (changed) { saveJson(CONFIG_PATH, cfg); ok(`Updated ${rel(CONFIG_PATH)}`); }
  console.log(JSON.stringify({ roles: cfg.roles, autonomous: cfg.autonomous, remembered: prefs() }, null, 2));
}

async function maybeAutoCommit(cfg, review) {
  if (!cfg.git?.autoCommit) return false;
  const status = await gitStatusFiltered({ ...cfg, git: { ...cfg.git, allowMilestoneArtifactsDirty: false } });
  if (!status) return false;
  info("Auto-committing architect-approved milestone");
  let r = await run("git", ["add", "-A"], { quiet: true });
  if (r.code !== 0) die("git add -A failed during auto-commit.");
  const milestone = slugify(review.current_milestone || review.next_milestone || "milestone");
  r = await run("git", ["commit", "-m", `chore(repoagent): complete ${milestone}`], { quiet: false });
  if (r.code !== 0) die("Auto-commit failed. Repository changes were left staged for inspection.");
  ok("Local auto-commit created. repo-agent-conductor never pushes unless a future provider explicitly implements that policy.");
  return true;
}

async function autoRun(cfg, args) {
  await assertClean(cfg, args);
  const max = args.maxMilestones ?? cfg.autonomous?.maxMilestonesPerRun ?? 3;
  let plannerModel = null;
  for (let i = 1; i <= max; i++) {
    info(`Autonomous milestone ${i}/${max}`);
    const result = await executeOne(cfg, args, plannerModel, { autonomous: true });
    plannerModel = result.plannerModel;
    if (!result.passed || result.stopped) break;
    if (!existsSync(NEXT_PROMPT_PATH) || !readFileSync(NEXT_PROMPT_PATH, "utf8").trim()) break;
    const dirty = await gitStatusFiltered(cfg);
    if (dirty && !cfg.git?.allowDirtyBetweenAutonomousMilestones) {
      warn("Stopping autonomous loop because implementation changes are uncommitted. Enable git.allowDirtyBetweenAutonomousMilestones only if deliberate.");
      break;
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "help") return help();
  const cfg = loadConfig();
  switch (args.command) {
    case "doctor": return doctor(cfg);
    case "config": return updateConfig(cfg, args);
    case "show": return show(cfg);
    case "plan": {
      const autonomous = args.autonomousOverride ?? cfg.autonomous?.enabled ?? false;
      return plan(cfg, args, { autonomous });
    }
    case "next":
    case "run": {
      const autonomous = args.autonomousOverride ?? cfg.autonomous?.enabled ?? false;
      if (autonomous) return autoRun(cfg, args);
      await assertClean(cfg, args);
      return executeOne(cfg, args, null, { autonomous: false });
    }
    case "auto": return autoRun(cfg, { ...args, autonomousOverride: true });
    case "review": {
      const plannerModel = await resolvePlannerModel(cfg, args, { autonomous: false });
      const reviewerModel = args.reviewerModel || resolveReviewerModel(cfg, plannerModel);
      return runArchitect("REVIEW", reviewerModel, cfg, REVIEW_PATH);
    }
    default: die(`Unknown command: ${args.command}`, 2);
  }
}

main().catch((e) => die(e?.stack || e?.message || String(e)));
