import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type ExpectedOutput = Record<string, unknown>;

export interface TestCase {
  id: string;
  split: "tune" | "holdout";
  note?: string;
  input: string;
  expected: ExpectedOutput;
}

interface ModelConfig {
  model: string;
  temperature: number;
  reasoning_effort?: "low" | "medium" | "high";
  max_tokens: number;
}

interface CachedResponse {
  model: string;
  content: string;
  finish_reason: string;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    reasoning_tokens?: number;
  };
  ratelimit: {
    limit_tokens?: number;
    remaining_tokens?: number;
    reset_tokens?: string;
  };
  cachedAt: string;
}

interface CaseOutcome {
  id: string;
  status: "pass" | "fail" | "truncated" | "error";
  cached: boolean;
  maxTokensUsed: number;
  totalTokens: number;
  reasoningTokens: number;
  finishReason: string;
  errors: string[];
  rawOutput: string;
}

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const CACHE_DIR = path.join(ROOT_DIR, ".cache");
const RUNS_DIR = path.join(ROOT_DIR, "runs");
const MIN_SPACING_MS = 5000;
const MAX_TRUNCATION_CAP = 1600;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseDurationMs(value: string | null | undefined): number {
  if (!value) return 0;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.ceil(Number(trimmed) * 1000);
  }
  let totalMs = 0;
  const minMatch = trimmed.match(/(\d+(?:\.\d+)?)m(?!s)/);
  const secMatch = trimmed.match(/(\d+(?:\.\d+)?)s/);
  const msMatch = trimmed.match(/(\d+(?:\.\d+)?)ms/);
  if (minMatch) totalMs += Number(minMatch[1]) * 60_000;
  if (secMatch) totalMs += Number(secMatch[1]) * 1000;
  if (msMatch) totalMs += Number(msMatch[1]);
  return Math.ceil(totalMs);
}

function makeCacheKey(cfg: ModelConfig, prompt: string, input: string): string {
  const payload = JSON.stringify({
    model: cfg.model,
    prompt,
    input,
    temperature: cfg.temperature,
    reasoning_effort: cfg.reasoning_effort ?? null,
    max_tokens: cfg.max_tokens,
  });
  return createHash("sha256").update(payload).digest("hex");
}

async function readCache(key: string): Promise<CachedResponse | null> {
  try {
    const raw = await readFile(path.join(CACHE_DIR, `${key}.json`), "utf8");
    return JSON.parse(raw) as CachedResponse;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: CachedResponse): Promise<void> {
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(value, null, 2), "utf8");
}

interface ModelPacerState {
  lastCallAt: number;
  lastTotalTokens: number;
  limitTokens: number;
  remainingTokens: number | null;
  resetMs: number;
}

const pacerByModel = new Map<string, ModelPacerState>();

async function paceBeforeCall(model: string): Promise<void> {
  const state = pacerByModel.get(model);
  if (!state) return;

  const tokenBasedDelay =
    state.lastTotalTokens > 0 && state.limitTokens > 0
      ? Math.ceil((state.lastTotalTokens / state.limitTokens) * 60_000) + 500
      : MIN_SPACING_MS;

  let requiredDelay = Math.max(MIN_SPACING_MS, tokenBasedDelay);
  if (state.remainingTokens !== null && state.remainingTokens < 1000 && state.resetMs > 0) {
    requiredDelay = Math.max(requiredDelay, state.resetMs + 500);
  }

  const elapsed = Date.now() - state.lastCallAt;
  if (elapsed < requiredDelay) {
    const waitMs = requiredDelay - elapsed;
    console.log(`  [pace ${model}] waiting ${(waitMs / 1000).toFixed(1)}s (last=${state.lastTotalTokens} tok, limit=${state.limitTokens} TPM)`);
    await sleep(waitMs);
  }
}

async function callGroq(
  apiKey: string,
  cfg: ModelConfig,
  prompt: string,
  input: string,
  noCache = false,
): Promise<{ data: CachedResponse; cached: boolean }> {
  const cacheKey = makeCacheKey(cfg, prompt, input);
  if (!noCache) {
    const hit = await readCache(cacheKey);
    if (hit) {
      return { data: hit, cached: true };
    }
  }

  for (let attempt = 1; attempt <= 4; attempt++) {
    await paceBeforeCall(cfg.model);

    const bodyPayload: Record<string, unknown> = {
      model: cfg.model,
      temperature: cfg.temperature,
      max_tokens: cfg.max_tokens,
      messages: [
        { role: "system", content: prompt },
        { role: "user", content: input },
      ],
    };
    if (cfg.reasoning_effort !== undefined) {
      bodyPayload.reasoning_effort = cfg.reasoning_effort;
    }

    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < 4) {
        console.warn(`  [retry ${attempt}/3] network error for ${cfg.model}: ${msg}`);
        await sleep(3000 * attempt);
        continue;
      }
      throw new Error(`Network failure for ${cfg.model}: ${msg}`);
    }

    const limitTokens = Number(res.headers.get("x-ratelimit-limit-tokens") || "8000");
    const remainingHeader = res.headers.get("x-ratelimit-remaining-tokens");
    const remainingTokens = remainingHeader ? Number(remainingHeader) : null;
    const resetHeader = res.headers.get("x-ratelimit-reset-tokens");
    const resetMs = parseDurationMs(resetHeader);
    const retryAfterMs = parseDurationMs(res.headers.get("retry-after"));

    if (res.status === 429) {
      const waitMs = Math.max(retryAfterMs, resetMs, MIN_SPACING_MS) + 500;
      pacerByModel.set(cfg.model, {
        lastCallAt: Date.now(),
        lastTotalTokens: 900,
        limitTokens,
        remainingTokens,
        resetMs: waitMs,
      });
      if (attempt < 4) {
        console.warn(`  [429 ${cfg.model}] honoring retry wait ${(waitMs / 1000).toFixed(1)}s (attempt ${attempt}/3)`);
        await sleep(waitMs);
        continue;
      }
      const errBody = await res.text();
      throw new Error(`429 rate limited on ${cfg.model}: ${errBody}`);
    }

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`HTTP ${res.status} on ${cfg.model}: ${errBody}`);
    }

    const json = (await res.json()) as any;
    const choice = json?.choices?.[0];
    if (!choice) {
      throw new Error(`Missing choices[0] in response from ${cfg.model}`);
    }

    const usage = json.usage ?? {};
    const totalTokens = Number(usage.total_tokens ?? 0);
    pacerByModel.set(cfg.model, {
      lastCallAt: Date.now(),
      lastTotalTokens: totalTokens,
      limitTokens,
      remainingTokens,
      resetMs,
    });

    const result: CachedResponse = {
      model: cfg.model,
      content: String(choice.message?.content ?? ""),
      finish_reason: String(choice.finish_reason ?? "unknown"),
      usage: {
        prompt_tokens: Number(usage.prompt_tokens ?? 0),
        completion_tokens: Number(usage.completion_tokens ?? 0),
        total_tokens: totalTokens,
        reasoning_tokens:
          usage.completion_tokens_details?.reasoning_tokens !== undefined
            ? Number(usage.completion_tokens_details.reasoning_tokens)
            : undefined,
      },
      ratelimit: {
        limit_tokens: limitTokens,
        remaining_tokens: remainingTokens ?? undefined,
        reset_tokens: resetHeader ?? undefined,
      },
      cachedAt: new Date().toISOString(),
    };

    // Never cache errors or truncated cutoffs
    if (result.finish_reason !== "length") {
      await writeCache(cacheKey, result);
    }

    return { data: result, cached: false };
  }

  throw new Error(`Exhausted retries for ${cfg.model}`);
}

function diffExpected(actual: unknown, expected: unknown, pathLabel = "$"): string[] {
  if (expected === null || typeof expected !== "object") {
    return actual === expected ? [] : [`${pathLabel}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`];
  }

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      return [`${pathLabel}: expected array, got ${typeof actual}`];
    }
    const errs: string[] = [];
    if (actual.length !== expected.length) {
      errs.push(`${pathLabel}.length: expected ${expected.length}, got ${actual.length}`);
    }
    const n = Math.min(actual.length, expected.length);
    for (let i = 0; i < n; i++) {
      errs.push(...diffExpected(actual[i], expected[i], `${pathLabel}[${i}]`));
    }
    return errs;
  }

  if (typeof actual !== "object" || actual === null || Array.isArray(actual)) {
    return [`${pathLabel}: expected object, got ${Array.isArray(actual) ? "array" : typeof actual}`];
  }

  const actualObj = actual as Record<string, unknown>;
  const expectedObj = expected as Record<string, unknown>;
  const errs: string[] = [];

  for (const key of Object.keys(expectedObj)) {
    const childPath = pathLabel === "$" ? key : `${pathLabel}.${key}`;
    if (!(key in actualObj)) {
      errs.push(`missing_key: ${childPath}`);
      continue;
    }
    errs.push(...diffExpected(actualObj[key], expectedObj[key], childPath));
  }

  const extraKeys = Object.keys(actualObj).filter((k) => !(k in expectedObj));
  if (extraKeys.length > 0) {
    errs.push(`extra_keys at ${pathLabel}: ${extraKeys.join(", ")}`);
  }

  return errs;
}

export function checkDeterministic(raw: string, expected: ExpectedOutput): string[] {
  const trimmed = raw.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.startsWith("```");
    return [fenced ? "invalid_json: wrapped in markdown fences" : "invalid_json: failed JSON.parse"];
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return ["invalid_shape: expected JSON object"];
  }

  return diffExpected(parsed, expected);
}

async function runCaseWithTruncationRetry(
  apiKey: string,
  baseCfg: ModelConfig,
  prompt: string,
  testCase: TestCase,
  noCache = false,
): Promise<CaseOutcome> {
  let currentMaxTokens = baseCfg.max_tokens;
  let totalTokensAccum = 0;
  let reasoningAccum = 0;
  let allCached = true;

  while (currentMaxTokens <= MAX_TRUNCATION_CAP) {
    const cfg: ModelConfig = { ...baseCfg, max_tokens: currentMaxTokens };
    try {
      const { data, cached } = await callGroq(apiKey, cfg, prompt, testCase.input, noCache);
      allCached = allCached && cached;
      totalTokensAccum += data.usage.total_tokens;
      reasoningAccum += data.usage.reasoning_tokens ?? 0;

      if (data.finish_reason === "length") {
        console.warn(
          `  [truncated] ${cfg.model} ${testCase.id} hit finish_reason=length at max_tokens=${currentMaxTokens}`,
        );
        const nextMax = currentMaxTokens * 2;
        if (nextMax > MAX_TRUNCATION_CAP) {
          return {
            id: testCase.id,
            status: "truncated",
            cached: allCached,
            maxTokensUsed: currentMaxTokens,
            totalTokens: totalTokensAccum,
            reasoningTokens: reasoningAccum,
            finishReason: data.finish_reason,
            errors: [`truncated at max_tokens=${currentMaxTokens}`],
            rawOutput: data.content,
          };
        }
        currentMaxTokens = nextMax;
        continue;
      }

      const errors = checkDeterministic(data.content, testCase.expected);
      return {
        id: testCase.id,
        status: errors.length === 0 ? "pass" : "fail",
        cached: allCached,
        maxTokensUsed: currentMaxTokens,
        totalTokens: totalTokensAccum,
        reasoningTokens: reasoningAccum,
        finishReason: data.finish_reason,
        errors,
        rawOutput: data.content,
      };
    } catch (err) {
      return {
        id: testCase.id,
        status: "error",
        cached: false,
        maxTokensUsed: currentMaxTokens,
        totalTokens: totalTokensAccum,
        reasoningTokens: reasoningAccum,
        finishReason: "error",
        errors: [err instanceof Error ? err.message : String(err)],
        rawOutput: "",
      };
    }
  }

  return {
    id: testCase.id,
    status: "truncated",
    cached: false,
    maxTokensUsed: currentMaxTokens,
    totalTokens: totalTokensAccum,
    reasoningTokens: reasoningAccum,
    finishReason: "length",
    errors: ["truncated past cap"],
    rawOutput: "",
  };
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const apiKey = process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("Missing GROQ_API_KEY or OPENAI_API_KEY environment variable.");
    process.exit(1);
  }

  const noCache = process.argv.includes("--no-cache");
  const modelsArg = getArg("--models");
  const idsArg = getArg("--ids");
  const splitArg = getArg("--split") ?? "tune";
  const promptArg = getArg("--prompt") ?? path.join("prompts", "baseline.txt");
  const casesArg = getArg("--cases") ?? path.join("data", "cases.json");
  const maxTokensArg = Number(getArg("--max-tokens") ?? "300");

  const rootDir = path.resolve(import.meta.dirname, "..");
  const prompt = (await readFile(path.resolve(rootDir, promptArg), "utf8")).trim();
  const cases = JSON.parse(await readFile(path.resolve(rootDir, casesArg), "utf8")) as TestCase[];
  const selectedIds = idsArg ? new Set(idsArg.split(",").map((s) => s.trim())) : null;
  const targetCases = cases.filter(
    (c) => (splitArg === "all" || c.split === splitArg) && (!selectedIds || selectedIds.has(c.id)),
  );

  const defaultModels = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
  const modelNames = modelsArg ? modelsArg.split(",").map((s) => s.trim()) : defaultModels;
  const models: ModelConfig[] = modelNames.map((model) => ({
    model,
    temperature: 0,
    reasoning_effort: "low",
    max_tokens: maxTokensArg,
  }));

  const report: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    caseCount: targetCases.length,
    noCache,
    models: {},
  };

  for (const cfg of models) {
    console.log(`\n=== Running ${cfg.model} (temp=${cfg.temperature}, effort=${cfg.reasoning_effort}, max_tokens=${cfg.max_tokens}) ===`);
    const outcomes: CaseOutcome[] = [];
    for (const tc of targetCases) {
      const outcome = await runCaseWithTruncationRetry(apiKey, cfg, prompt, tc, noCache);
      outcomes.push(outcome);
      const tag = outcome.status.toUpperCase();
      const cacheTag = outcome.cached ? "CACHE" : "LIVE ";
      console.log(
        `  [${tag.padEnd(9)}] (${cacheTag}) ${tc.id} | tok=${outcome.totalTokens} (reason=${outcome.reasoningTokens}) | ${outcome.errors.length ? outcome.errors.join("; ") : "OK"}`,
      );
    }

    const passes = outcomes.filter((o) => o.status === "pass").length;
    const fails = outcomes.filter((o) => o.status === "fail").length;
    const truncated = outcomes.filter((o) => o.status === "truncated").length;
    const errors = outcomes.filter((o) => o.status === "error").length;
    const totalTokens = outcomes.reduce((acc, o) => acc + o.totalTokens, 0);
    const avgTokens = outcomes.length ? Math.round(totalTokens / outcomes.length) : 0;

    console.log(
      `Summary ${cfg.model}: pass=${passes}/${outcomes.length}, fail=${fails}, truncated=${truncated}, error=${errors}, avg_tokens=${avgTokens}, total_tokens=${totalTokens}`,
    );

    (report.models as Record<string, unknown>)[cfg.model] = {
      passes,
      fails,
      truncated,
      errors,
      avgTokens,
      totalTokens,
      outcomes,
    };
  }

  await mkdir(RUNS_DIR, { recursive: true });
  await writeFile(path.join(RUNS_DIR, "smoke-latest.json"), JSON.stringify(report, null, 2), "utf8");
  console.log(`\nSaved run report to runs/smoke-latest.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
