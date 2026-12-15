# Teammate 2 Megaprompt — `kishorekamarajnpg-web` (`llm_shifter.py`, `tools/warm_cache.py`)

**Setup Instructions (Read First):**
1. Open **`https://aistudio.google.com`** → select **Playground** (do **NOT** use Build Mode).
2. In the right-hand panel, turn **ON Code Execution**, leave temperature/sampling at defaults, and **never paste your real API keys into AI Studio**.
3. Paste the entire prompt block below. Let AI Studio build and test **File 1 (`llm_shifter.py`)** via Code Execution first, then reply **`NEXT`** for **File 2 (`tools/warm_cache.py`)**.

```markdown
You are building the Batched LLM Shifter & Cache-Warming track for our 5-hour hackathon project **PromptShift** (*3D Latent-Space & Decision-Boundary Explorer*).

CRITICAL WORKFLOW RULES:
- Work on ONE file at a time with ZERO placeholders, ZERO `TODO`s, and ZERO unrequested chatter.
- Right now, generate ONLY **File 1: `llm_shifter.py`**, and run its `__main__` self-test via Code Execution to verify all assertions pass. Then STOP and wait for me to reply `NEXT` before generating **File 2: `tools/warm_cache.py`**.

---

### FROZEN PROJECT CONTRACTS (DO NOT ALTER ANY KEY OR TYPE)

#### Contract A (`data/dataset.json` schema)
`[{"id": "s01", "text": "...", "true_label": "phishing|malware|policy_violation|benign_ops", "is_borderline": true|false}]`

#### Contract B (`data/presets.json` schema)
`[{"id": "preset_baseline_vs_strict", "name": "...", "prompt_before": "...", "prompt_after": "...", "transform_instruction": "..."}]`

#### Contract C (`POST /api/shift` Request & Response)
- Request: `{"preset_id": str|null, "prompt_before": str|null, "prompt_after": str|null, "transform_instruction": str|null, "prefer_snapshot": bool}`
- Response top-level keys produced by `server.py`:
  `"source"` (`"live"|"cache"|"fallback"|"snapshot"`), `"provider"` (`"groq"|"gemini"|"fallback"|"snapshot"`), `"model"` (`str`), `"encoder"` (`"minilm"|"tfidf"`), `"dataset_sha256"` (`str`), `"preset_sha256"` (`str`), `"prompt_before"`, `"prompt_after"`, `"metrics"`, `"points"`.

---

### FILE 1 (GENERATE AND TEST THIS NOW): `llm_shifter.py`

Requirements:
1. **Stdlib ONLY:** `os`, `re`, `json`, `time`, `hashlib`, `urllib.request`, `urllib.error`. Zero third-party SDK imports (`groq`, `google-genai`, `requests`).
2. **Exact Function Signature:**
   `def run_prompt_shift(items: list[dict], prompt_before: str, prompt_after: str, transform_instruction: str, cache_dir: str = ".cache/llm") -> tuple[list[str], list[str], dict]:`
3. **Input Hygiene (No Label Leakage):**
   - ONLY read `item["id"]` and `item["text"]` from `items`—NEVER inspect or send `true_label` or `is_borderline` to any LLM.
4. **Providers & Network Guards:**
   - **Primary Provider (`"groq"`):** `https://api.groq.com/openai/v1/chat/completions`, key `os.environ.get("GROQ_API_KEY")`, model `"openai/gpt-oss-20b"`.
     - Request JSON body: `"model": "openai/gpt-oss-20b"`, `"reasoning_effort": "low"`, `"include_reasoning": False`, `"max_completion_tokens": 2000`, `"temperature": 0.2`, `"response_format": {"type": "json_object"}` (do **NOT** pass `"reasoning_format"`; if HTTP `400` rejects `"response_format"`, retry once without `"response_format"` and extract JSON from text).
   - **Backup Provider (`"gemini"`):** if `GROQ_API_KEY` is missing/fails and `os.environ.get("GEMINI_API_KEY")` is set, call `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` where `model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")` using header `"x-goog-api-key": gemini_key`. Omit deprecated `temperature`, `top_p`, and `top_k` fields and ensure `contents` ends on a `"user"` turn.
   - **Required HTTP Headers & Deadlines:**
     - Always send `"User-Agent": "PromptShift/1.0"` and `"Content-Type": "application/json"` on EVERY `urllib.request.Request` (prevents Cloudflare `HTTP 403 Error 1010` blocks on `Python-urllib`).
     - Read `deadline_s = float(os.environ.get("PROMPTSHIFT_DEADLINE_S", "90"))`; set `deadline = time.monotonic() + deadline_s`.
     - **Expired-Deadline Guard (CRITICAL):** Before EVERY `urllib.request.urlopen` call, compute `remaining = deadline - time.monotonic()`. If `remaining <= 1.0`, **abort live calls immediately** and fall back cleanly—NEVER clamp an expired deadline up to `timeout=1.0`. Otherwise pass `timeout=min(35.0, remaining)`.
     - **Fast Network Bailout:** On DNS resolution error (`socket.gaierror`) or connection-refused `urllib.error.URLError`, fail out of the network loop immediately (`< 2s`) so offline stage Wi-Fi loss does not burn the 90s deadline.
5. **Same-Provider Pass Lock, Canonical Cache & No Partial Cache Poisoning:**
   - Both `before` and `after` passes MUST come from the **exact same `(provider, model)`**.
   - Canonical cache key per single pass:
     `hashlib.sha256(json.dumps({"provider": provider, "model": model, "prompt": active_prompt, "transform": transform_instruction, "items": [{"id": i["id"], "text": i["text"]} for i in items]}, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()`
   - If `before` was cached under Groq and Groq fails during `after` so execution falls back to Gemini (or offline fallback), recompute `before` on that same `(provider, model)` (or run deterministic offline fallback for **BOTH** passes). Never mix providers or mix cache + fallback across `before` and `after`.
   - Process each pass in batches of `20`. Instruct the LLM to return `{"results": [{"id": "...", "contextualized": "..."}]}`. If any item ID is missing from a batch response, retry ONLY the missing IDs once within `deadline`.
   - Write `.cache/llm/{pass_key}.json` ONLY if **100% of items** succeeded via genuine LLM calls. NEVER cache fallback outputs.
6. **Go-Style `"ms"`/`"s"`/`"m"` Duration Parsing & Header-Driven Adaptive TPM Pacing:**
   - Implement `parse_duration_seconds(value: str | None) -> float` handling Go duration strings including milliseconds (check `"ms"` BEFORE `"s"`! e.g. `"450ms"` -> `0.45`, `"7.2s"` -> `7.2`, `"1m12s"` -> `72.0`, `"12.5"` -> `12.5`).
   - Inspect `x-ratelimit-limit-tokens` (default `8000`), `x-ratelimit-remaining-tokens`, `x-ratelimit-reset-tokens`, and `usage.total_tokens` after each live Groq batch.
   - **Never sleep unnecessarily:** Only sleep after a live Groq batch if `remaining_tokens` is present and `< last_total_tokens` (then sleep `min(reset_s + 0.5, max(0.0, deadline - time.monotonic()))`), or if `remaining_tokens` is absent (`min(max(2.0, (last_total_tokens / limit_tokens) * 60.0 + 0.5), remaining_s)`).
   - On HTTP `429`, parse `retry-after` and `x-ratelimit-reset-tokens` via `parse_duration_seconds`, check remaining budget before sleeping, sleep within `deadline`, and retry up to 3 times.
7. **Deterministic Offline Fallback & Plain Output Formatting:**
   - Return the plain `"contextualized"` text identically across both passes (do NOT prepend any class name or `"before |" / "after |"` prefix).
   - Deterministic fallback (never cached): deterministically rewrite each `item["text"]` using neutral cue-extraction phrases triggered by words present in `item["text"]` + keywords from `prompt_before` vs `prompt_after` (never touching `true_label`).
8. **Return Value:**
   `return before_texts, after_texts, {"source": source, "provider": provider, "model": model}`
   where `source` is `"fallback"` if fallback ran, `"live"` if at least one pass called an API, and `"cache"` ONLY if both passes hit `.cache/llm`.
9. **`__main__` Self-Test:**
   - Verify canonical SHA-256 cache keys, `parse_duration_seconds` on `"450ms"`, `"7.2s"`, `"1m12s"`, `"585ms"`, `"30"`, expired-deadline `remaining <= 1.0` abort guard, `URLError` fast bailout, same-provider pass lock, non-cached offline fallback, and simulated `.cache/llm` read/write (`cache` source). Run via Code Execution now!

---

### FILE 2 (WAIT FOR `NEXT`): `tools/warm_cache.py`
When I reply `NEXT`, output complete stdlib-only `tools/warm_cache.py` (executed by the Lead against `http://127.0.0.1:8000` started under `$env:PROMPTSHIFT_DEADLINE_S="240"`):
- Fetches `GET http://127.0.0.1:8000/api/presets`, then posts `{"preset_id": p["id"], "prefer_snapshot": false}` to `POST http://127.0.0.1:8000/api/shift` for each preset.
- Retries on HTTP `409` (`time.sleep(5)`).
- **Strict Snapshot Guard:** Rejects (raises/exits non-zero) any payload where `payload.get("source") not in ("live", "cache")` OR `payload.get("provider") != "groq"` so fallback/Gemini outputs never pollute `data/demo_snapshot.json`.
- Copies `"dataset_sha256"` and `"preset_sha256"` directly from the `/api/shift` response and writes `data/demo_snapshot.json` formatted as:
  `{"dataset_sha256": "...", "presets": {"<preset_id>": {"preset_sha256": "...", "payload": <Contract C payload>}}}`.

Generate and test **File 1 (`llm_shifter.py`)** now!
```

---

### How to Submit Your Files to GitHub (`feat/llm-shifter`)
Wait for the Lead to announce the `0:30` `main` push, then accept your invite at **`https://github.com/phk518/PromptShift/invitations`**.

**Option A — Git CLI (3 commands):**
```bash
git clone https://github.com/phk518/PromptShift.git && cd PromptShift
git checkout -b feat/llm-shifter
# Save llm_shifter.py (root) and tools/warm_cache.py; test: python llm_shifter.py
git add llm_shifter.py tools/warm_cache.py && git commit -m "feat: add llm_shifter and warm_cache" && git push -u origin feat/llm-shifter
```
*(Push a WIP commit with `llm_shifter.py` by **`0:50`** so the Lead can run the `1:00` feasibility check, then push `tools/warm_cache.py` by **`1:55`**!)*

**Option B — GitHub Browser Fallback (if Git CLI stalls):**
1. Go to `https://github.com/phk518/PromptShift`, create branch `feat/llm-shifter` from `main`.
2. Click **Add file → Upload files**, upload `llm_shifter.py` and `tools/warm_cache.py`, and commit to `feat/llm-shifter`.
