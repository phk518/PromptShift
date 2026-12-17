import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request

_GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
_GROQ_MODEL = "openai/gpt-oss-20b"
_GEMINI_URL_TMPL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
_DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
_USER_AGENT = "PromptShift/1.0"
_BATCH_SIZE = 20
_MAX_429_RETRIES = 5

_DURATION_PART_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(ms|h|m|s)", re.IGNORECASE)


class _DeadlineExceededError(RuntimeError):
    pass


class _NetworkBailoutError(RuntimeError):
    pass


class _ProviderError(RuntimeError):
    pass


def parse_duration_seconds(value: str | None) -> float:
    if value is None:
        return 0.0
    text = str(value).strip()
    if not text:
        return 0.0

    matches = _DURATION_PART_RE.findall(text)
    if matches:
        matched_span = "".join(f"{num}{unit}" for num, unit in matches)
        if len(re.sub(r"\s+", "", text)) == len(matched_span):
            total = 0.0
            for num_str, unit in matches:
                num = float(num_str)
                u = unit.lower()
                if u == "ms":
                    total += num / 1000.0
                elif u == "s":
                    total += num
                elif u == "m":
                    total += num * 60.0
                elif u == "h":
                    total += num * 3600.0
            return max(0.0, total)

    try:
        return max(0.0, float(text))
    except ValueError:
        return 0.0


def _canonical_pass_key(
    provider: str,
    model: str,
    active_prompt: str,
    transform_instruction: str,
    clean_items: list[dict],
) -> str:
    canonical = json.dumps(
        {
            "provider": provider,
            "model": model,
            "prompt": active_prompt,
            "transform": transform_instruction,
            "items": [{"id": i["id"], "text": i["text"]} for i in clean_items],
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _extract_json_object(raw_text: str) -> dict:
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(text[start : end + 1])
        if isinstance(parsed, dict):
            return parsed

    raise ValueError("Response did not contain a valid JSON object")


def _is_fast_network_failure(err: urllib.error.URLError) -> bool:
    reason = getattr(err, "reason", None)
    if reason is None:
        return False
    if isinstance(reason, TimeoutError):
        return False
    if isinstance(reason, ConnectionRefusedError):
        return True
    if type(reason).__name__ == "gaierror":
        return True
    if isinstance(reason, OSError):
        return True
    msg = str(reason).lower()
    return any(
        token in msg
        for token in (
            "name or service not known",
            "temporary failure in name resolution",
            "nodename nor servname",
            "connection refused",
            "network is unreachable",
            "no route to host",
        )
    )


def _post_json(
    url: str,
    headers: dict[str, str],
    body: dict,
    deadline: float,
) -> tuple[dict, dict[str, str]]:
    remaining = deadline - time.monotonic()
    if remaining <= 1.0:
        raise _DeadlineExceededError("Deadline exhausted before HTTP call")

    payload = json.dumps(body).encode("utf-8")
    req_headers = {
        "User-Agent": _USER_AGENT,
        "Content-Type": "application/json",
    }
    req_headers.update(headers)
    req = urllib.request.Request(url, data=payload, headers=req_headers, method="POST")

    try:
        with urllib.request.urlopen(req, timeout=min(35.0, remaining)) as resp:
            raw = resp.read().decode("utf-8")
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return json.loads(raw), resp_headers
    except urllib.error.HTTPError:
        raise
    except urllib.error.URLError as exc:
        if _is_fast_network_failure(exc):
            raise _NetworkBailoutError(f"Fast network bailout: {exc.reason}") from exc
        raise _ProviderError(f"URLError: {exc.reason}") from exc
    except TimeoutError as exc:
        raise _ProviderError(f"Request timed out: {exc}") from exc


def _build_batch_messages(
    batch_items: list[dict],
    active_prompt: str,
    transform_instruction: str,
) -> tuple[str, str]:
    system_msg = (
        "You are executing a prompt-conditioned contextualization pass over IT/security events. "
        "Follow the active system prompt and transform instruction faithfully, without outputting "
        "category names, prefixes, or labels unless naturally part of the rewritten sentence. "
        'Return strictly valid JSON of the form: {"results": [{"id": "<id>", "contextualized": "<text>"}]}.'
    )
    user_payload = {
        "active_prompt": active_prompt,
        "transform_instruction": transform_instruction,
        "items": [{"id": item["id"], "text": item["text"]} for item in batch_items],
    }
    user_msg = (
        "Contextualize every item below using the active_prompt and transform_instruction. "
        "Preserve every id exactly and return one entry per id inside results.\n\n"
        + json.dumps(user_payload, ensure_ascii=False)
    )
    return system_msg, user_msg


def _compute_groq_sleep(resp_headers: dict[str, str], last_total_tokens: int, deadline: float) -> float:
    remaining_budget = deadline - time.monotonic()
    if remaining_budget <= 1.0:
        return 0.0

    limit_raw = resp_headers.get("x-ratelimit-limit-tokens")
    try:
        limit_tokens = float(limit_raw) if limit_raw is not None else 8000.0
    except ValueError:
        limit_tokens = 8000.0
    limit_tokens = max(limit_tokens, 1.0)

    rem_raw = resp_headers.get("x-ratelimit-remaining-tokens")
    if rem_raw is not None:
        try:
            remaining_tokens = float(rem_raw)
        except ValueError:
            remaining_tokens = None
    else:
        remaining_tokens = None

    reset_s = parse_duration_seconds(resp_headers.get("x-ratelimit-reset-tokens"))

    if remaining_tokens is not None:
        if remaining_tokens < last_total_tokens:
            return min(reset_s + 0.5, max(0.0, remaining_budget - 1.0))
        return 0.0

    adaptive = max(2.0, (last_total_tokens / limit_tokens) * 60.0 + 0.5)
    return min(adaptive, max(0.0, remaining_budget - 1.0))


def _call_groq_batch(
    batch_items: list[dict],
    active_prompt: str,
    transform_instruction: str,
    api_key: str,
    deadline: float,
    pace_after: bool,
) -> dict[str, str]:
    system_msg, user_msg = _build_batch_messages(batch_items, active_prompt, transform_instruction)
    base_body = {
        "model": _GROQ_MODEL,
        "messages": [
            {"role": "system", "content": system_msg},
            {"role": "user", "content": user_msg},
        ],
        "reasoning_effort": "low",
        "include_reasoning": False,
        "max_completion_tokens": 2000,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
    }
    headers = {"Authorization": f"Bearer {api_key}"}

    use_response_format = True
    retries_429 = 0

    while True:
        body = dict(base_body)
        if not use_response_format:
            body.pop("response_format", None)

        try:
            data, resp_headers = _post_json(_GROQ_URL, headers, body, deadline)
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="ignore")
            except Exception:
                pass
            err_headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}

            if exc.code == 400 and use_response_format and "response_format" in err_body.lower():
                use_response_format = False
                continue

            if exc.code == 429 and retries_429 < _MAX_429_RETRIES:
                retries_429 += 1
                retry_after_s = parse_duration_seconds(err_headers.get("retry-after"))
                reset_s = parse_duration_seconds(err_headers.get("x-ratelimit-reset-tokens"))
                wait_s = max(retry_after_s, reset_s, 1.0)
                budget = deadline - time.monotonic()
                if budget <= 1.0 or wait_s >= budget - 1.0:
                    raise _DeadlineExceededError("Insufficient deadline budget for 429 retry") from exc
                time.sleep(min(wait_s + 0.25, budget - 1.0))
                continue

            raise _ProviderError(f"Groq HTTP {exc.code}: {err_body[:200]}") from exc

        choices = data.get("choices") or []
        if not choices:
            raise _ProviderError("Groq response missing choices")
        content = choices[0].get("message", {}).get("content", "")
        parsed = _extract_json_object(content)
        results = parsed.get("results")
        if not isinstance(results, list):
            raise _ProviderError("Groq JSON missing results list")

        mapped: dict[str, str] = {}
        for entry in results:
            if isinstance(entry, dict) and "id" in entry and "contextualized" in entry:
                val = str(entry["contextualized"]).strip()
                if val:
                    mapped[str(entry["id"])] = val

        if pace_after:
            usage = data.get("usage") or {}
            last_tokens = int(usage.get("total_tokens") or 0)
            sleep_s = _compute_groq_sleep(resp_headers, last_tokens, deadline)
            if sleep_s > 0.0:
                time.sleep(sleep_s)

        return mapped


def _call_gemini_batch(
    batch_items: list[dict],
    active_prompt: str,
    transform_instruction: str,
    api_key: str,
    model: str,
    deadline: float,
) -> dict[str, str]:
    system_msg, user_msg = _build_batch_messages(batch_items, active_prompt, transform_instruction)
    url = _GEMINI_URL_TMPL.format(model=model)
    headers = {"x-goog-api-key": api_key}

    use_mime = True
    retries_429 = 0

    while True:
        body: dict = {
            "systemInstruction": {"parts": [{"text": system_msg}]},
            "contents": [{"role": "user", "parts": [{"text": user_msg}]}],
        }
        if use_mime:
            body["generationConfig"] = {"responseMimeType": "application/json"}

        try:
            data, _ = _post_json(url, headers, body, deadline)
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="ignore")
            except Exception:
                pass
            err_headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}

            if exc.code == 400 and use_mime:
                use_mime = False
                continue

            if exc.code == 429 and retries_429 < _MAX_429_RETRIES:
                retries_429 += 1
                retry_after_s = parse_duration_seconds(err_headers.get("retry-after"))
                wait_s = max(retry_after_s, 1.0)
                budget = deadline - time.monotonic()
                if budget <= 1.0 or wait_s >= budget - 1.0:
                    raise _DeadlineExceededError("Insufficient deadline budget for Gemini 429 retry") from exc
                time.sleep(min(wait_s + 0.25, budget - 1.0))
                continue

            raise _ProviderError(f"Gemini HTTP {exc.code}: {err_body[:200]}") from exc

        candidates = data.get("candidates") or []
        if not candidates:
            raise _ProviderError("Gemini response missing candidates")
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict))
        parsed = _extract_json_object(text)
        results = parsed.get("results")
        if not isinstance(results, list):
            raise _ProviderError("Gemini JSON missing results list")

        mapped: dict[str, str] = {}
        for entry in results:
            if isinstance(entry, dict) and "id" in entry and "contextualized" in entry:
                val = str(entry["contextualized"]).strip()
                if val:
                    mapped[str(entry["id"])] = val
        return mapped


def _run_provider_pass(
    provider: str,
    model: str,
    api_key: str,
    clean_items: list[dict],
    active_prompt: str,
    transform_instruction: str,
    deadline: float,
    more_passes_after: bool,
) -> list[str]:
    collected: dict[str, str] = {}
    batches = [clean_items[i : i + _BATCH_SIZE] for i in range(0, len(clean_items), _BATCH_SIZE)]

    for b_idx, batch in enumerate(batches):
        is_last_batch = (b_idx == len(batches) - 1) and not more_passes_after
        batch_attempts = 0
        while True:
            try:
                if provider == "groq":
                    batch_map = _call_groq_batch(
                        batch,
                        active_prompt,
                        transform_instruction,
                        api_key,
                        deadline,
                        pace_after=not is_last_batch,
                    )
                else:
                    batch_map = _call_gemini_batch(
                        batch,
                        active_prompt,
                        transform_instruction,
                        api_key,
                        model,
                        deadline,
                    )
                break
            except (_ProviderError, ValueError, json.JSONDecodeError) as exc:
                batch_attempts += 1
                if batch_attempts >= 2 or (deadline - time.monotonic()) <= 3.0:
                    raise
                print(f"[llm_shifter] Retrying {provider} batch {b_idx + 1} after transient error: {exc}", flush=True)
                time.sleep(1.5)

        collected.update(batch_map)
        missing = [item for item in batch if item["id"] not in collected]
        if missing:
            if provider == "groq":
                retry_map = _call_groq_batch(
                    missing,
                    active_prompt,
                    transform_instruction,
                    api_key,
                    deadline,
                    pace_after=not is_last_batch,
                )
            else:
                retry_map = _call_gemini_batch(
                    missing,
                    active_prompt,
                    transform_instruction,
                    api_key,
                    model,
                    deadline,
                )
            collected.update(retry_map)

        still_missing = [item["id"] for item in batch if item["id"] not in collected]
        if still_missing:
            raise _ProviderError(f"Missing items after retry: {still_missing}")

    return [collected[item["id"]] for item in clean_items]


def _read_pass_cache(cache_dir: str, pass_key: str, clean_items: list[dict]) -> list[str] | None:
    path = os.path.join(cache_dir, f"{pass_key}.json")
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return None

    if not isinstance(data, dict):
        return None
    items_map = data.get("results")
    if not isinstance(items_map, dict) or len(items_map) != len(clean_items):
        return None

    out: list[str] = []
    for item in clean_items:
        val = items_map.get(item["id"])
        if not isinstance(val, str) or not val.strip():
            return None
        out.append(val)
    return out


def _write_pass_cache(cache_dir: str, pass_key: str, clean_items: list[dict], texts: list[str]) -> None:
    if len(texts) != len(clean_items):
        return
    os.makedirs(cache_dir, exist_ok=True)
    path = os.path.join(cache_dir, f"{pass_key}.json")
    payload = {
        "results": {item["id"]: text for item, text in zip(clean_items, texts)},
    }
    tmp_path = f"{path}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, path)


def _offline_contextualize(text: str, active_prompt: str, transform_instruction: str) -> str:
    lower_text = text.lower()
    lower_prompt = f"{active_prompt} {transform_instruction}".lower()

    strict_mode = any(
        kw in lower_prompt
        for kw in (
            "strict",
            "intent",
            "outcome",
            "threat",
            "security",
            "credential",
            "exfiltrat",
            "underlying",
            "ignore",
            "risk",
            "triage",
            "malicious",
            "breach",
            "unauthorized",
            "suspicious",
            "forensic",
            "compliance",
            "zero-trust",
        )
    )
    surface_mode = any(
        kw in lower_prompt
        for kw in ("tone", "polite", "surface", "neutral", "literal", "casual", "brief", "summarize")
    )

    cues: list[str] = []
    if any(w in lower_text for w in ("password", "mfa", "sso", "login", "invoice", "credential", "link", "spoof")):
        cues.append(
            "credential harvesting and external authentication deception indicators"
            if strict_mode
            else "account sign-in and billing notification language"
        )
    if any(w in lower_text for w in ("powershell", "binary", "ransom", "trojan", "dropper", "registry", "beacon", "payload", "unsigned")):
        cues.append(
            "unauthorized binary execution and persistence behavior"
            if strict_mode
            else "system process and executable activity"
        )
    if any(w in lower_text for w in ("personal", "usb", "bypass", "proxy", "export", "confidential", "spreadsheet", "unencrypted")):
        cues.append(
            "internal data handling control bypass and unauthorized transfer exposure"
            if strict_mode
            else "user file movement and remote access workflow"
        )
    if any(w in lower_text for w in ("backup", "renewal", "certificate", "maintenance", "patch", "snapshot", "scheduled", "cleanly")):
        cues.append(
            "verified routine infrastructure maintenance with no hostile signal"
            if strict_mode
            else "scheduled administrative operations notice"
        )

    if not cues:
        if strict_mode and not surface_mode:
            cues.append("operational risk context and actor intent signals")
        else:
            cues.append("surface wording and general event summary")

    focus = "risk-focused evaluation" if (strict_mode and not surface_mode) else "general operational framing"
    return f"{text.rstrip('.')} ({focus}; {', '.join(cues)})."


def run_prompt_shift(
    items: list[dict],
    prompt_before: str,
    prompt_after: str,
    transform_instruction: str,
    cache_dir: str = ".cache/llm",
) -> tuple[list[str], list[str], dict]:
    clean_items = [{"id": str(item["id"]), "text": str(item["text"])} for item in items]

    deadline_s = float(os.environ.get("PROMPTSHIFT_DEADLINE_S", "180"))
    deadline = time.monotonic() + deadline_s

    candidates: list[tuple[str, str, str]] = []
    groq_key = os.environ.get("GROQ_API_KEY", "").strip().strip('"').strip("'")
    if groq_key:
        candidates.append(("groq", _GROQ_MODEL, groq_key))

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip().strip('"').strip("'")
    if gemini_key:
        gemini_model = os.environ.get("GEMINI_MODEL", _DEFAULT_GEMINI_MODEL).strip() or _DEFAULT_GEMINI_MODEL
        candidates.append(("gemini", gemini_model, gemini_key))

    for provider, model, api_key in candidates:
        before_key = _canonical_pass_key(provider, model, prompt_before, transform_instruction, clean_items)
        after_key = _canonical_pass_key(provider, model, prompt_after, transform_instruction, clean_items)

        cached_before = _read_pass_cache(cache_dir, before_key, clean_items)
        cached_after = _read_pass_cache(cache_dir, after_key, clean_items)

        if cached_before is not None and cached_after is not None:
            return cached_before, cached_after, {
                "source": "cache",
                "provider": provider,
                "model": model,
            }

        try:
            if cached_before is not None:
                before_texts = cached_before
            else:
                before_texts = _run_provider_pass(
                    provider,
                    model,
                    api_key,
                    clean_items,
                    prompt_before,
                    transform_instruction,
                    deadline,
                    more_passes_after=(cached_after is None and after_key != before_key),
                )
                _write_pass_cache(cache_dir, before_key, clean_items, before_texts)

            if after_key == before_key:
                after_texts = list(before_texts)
            elif cached_after is not None:
                after_texts = cached_after
            else:
                after_texts = _run_provider_pass(
                    provider,
                    model,
                    api_key,
                    clean_items,
                    prompt_after,
                    transform_instruction,
                    deadline,
                    more_passes_after=False,
                )
                _write_pass_cache(cache_dir, after_key, clean_items, after_texts)

            return before_texts, after_texts, {
                "source": "live",
                "provider": provider,
                "model": model,
            }
        except (_DeadlineExceededError, _NetworkBailoutError, _ProviderError, ValueError, json.JSONDecodeError) as exc:
            print(f"[llm_shifter] {provider} ({model}) pass failed: {type(exc).__name__}: {exc}", flush=True)
            continue

    before_fallback = [
        _offline_contextualize(item["text"], prompt_before, transform_instruction)
        for item in clean_items
    ]
    after_fallback = [
        _offline_contextualize(item["text"], prompt_after, transform_instruction)
        for item in clean_items
    ]
    return before_fallback, after_fallback, {
        "source": "fallback",
        "provider": "fallback",
        "model": "deterministic-fallback-v1",
    }


if __name__ == "__main__":
    # 1. parse_duration_seconds checks (ms before s, compound m+s, plain float)
    assert abs(parse_duration_seconds("450ms") - 0.45) < 1e-6
    assert abs(parse_duration_seconds("585ms") - 0.585) < 1e-6
    assert abs(parse_duration_seconds("7.2s") - 7.2) < 1e-6
    assert abs(parse_duration_seconds("1m12s") - 72.0) < 1e-6
    assert abs(parse_duration_seconds("30") - 30.0) < 1e-6
    assert parse_duration_seconds(None) == 0.0
    assert parse_duration_seconds("") == 0.0

    # 2. Canonical SHA-256 cache key & zero label leakage
    items_a = [
        {"id": "s01", "text": "Urgent password reset link", "true_label": "phishing", "is_borderline": True},
        {"id": "s02", "text": "Routine backup snapshot", "true_label": "benign_ops", "is_borderline": False},
    ]
    items_b = [
        {"id": "s01", "text": "Urgent password reset link", "true_label": "benign_ops", "is_borderline": False},
        {"id": "s02", "text": "Routine backup snapshot", "true_label": "phishing", "is_borderline": True},
    ]
    clean_a = [{"id": i["id"], "text": i["text"]} for i in items_a]
    clean_b = [{"id": i["id"], "text": i["text"]} for i in items_b]
    k1 = _canonical_pass_key("groq", _GROQ_MODEL, "pb", "ti", clean_a)
    k2 = _canonical_pass_key("groq", _GROQ_MODEL, "pb", "ti", clean_b)
    assert k1 == k2 and len(k1) == 64

    test_cache = os.path.join(os.getcwd(), "_tmp_llm_shifter_selftest_cache")
    os.makedirs(test_cache, exist_ok=True)
    orig_env = {k: os.environ.get(k) for k in ("GROQ_API_KEY", "GEMINI_API_KEY", "PROMPTSHIFT_DEADLINE_S")}
    orig_urlopen = urllib.request.urlopen

    try:
        # 3. Offline fallback never writes to cache & omits prefixes
        for k in ("GROQ_API_KEY", "GEMINI_API_KEY", "PROMPTSHIFT_DEADLINE_S"):
            os.environ.pop(k, None)

        bef, aft, meta = run_prompt_shift(items_a, "Summarize neutrally", "Analyze strict security intent", "Rewrite", cache_dir=test_cache)
        assert meta == {"source": "fallback", "provider": "fallback", "model": "deterministic-fallback-v1"}
        assert len(bef) == 2 and len(aft) == 2
        assert bef != aft
        assert not any(t.startswith("before |") or t.startswith("after |") for t in bef + aft)
        assert not any("phishing" in t.lower() or "benign_ops" in t.lower() for t in bef + aft)
        assert os.listdir(test_cache) == []

        # 4. Expired-deadline guard (remaining <= 1.0) aborts BEFORE urlopen
        calls = []

        def fail_if_called(*args, **kwargs):
            calls.append((args, kwargs))
            raise AssertionError("urlopen must not be called when remaining <= 1.0")

        urllib.request.urlopen = fail_if_called
        os.environ["GROQ_API_KEY"] = "test-groq-key"
        os.environ["PROMPTSHIFT_DEADLINE_S"] = "0.5"
        bef_exp, aft_exp, meta_exp = run_prompt_shift(items_a, "pb", "pa", "ti", cache_dir=test_cache)
        assert meta_exp["source"] == "fallback"
        assert calls == []

        # 5. URLError fast bailout (< 2s)
        def raise_conn_refused(*args, **kwargs):
            raise urllib.error.URLError(ConnectionRefusedError("Connection refused"))

        urllib.request.urlopen = raise_conn_refused
        os.environ["PROMPTSHIFT_DEADLINE_S"] = "90"
        t0 = time.monotonic()
        bef_net, aft_net, meta_net = run_prompt_shift(items_a, "pb", "pa", "ti", cache_dir=test_cache)
        elapsed = time.monotonic() - t0
        assert meta_net["source"] == "fallback"
        assert elapsed < 2.0, f"Network bailout too slow: {elapsed:.2f}s"

        # 6. Same-provider pass lock: Groq cached on `before`, Groq fails on `after`, Gemini succeeds BOTH
        groq_bef_key = _canonical_pass_key("groq", _GROQ_MODEL, "pb", "ti", clean_a)
        _write_pass_cache(test_cache, groq_bef_key, clean_a, ["GROQ_CACHED_1", "GROQ_CACHED_2"])

        class _FakeResp:
            def __init__(self, body_dict: dict, headers: dict | None = None):
                self._raw = json.dumps(body_dict).encode("utf-8")
                self.headers = headers or {}

            def read(self) -> bytes:
                return self._raw

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        gemini_calls = []

        def fake_urlopen(req, timeout=None):
            url = req.full_url
            assert req.headers.get("User-agent") == _USER_AGENT
            payload = json.loads(req.data.decode("utf-8"))
            if "groq.com" in url:
                raise urllib.error.HTTPError(url, 503, "Service Unavailable", {}, None)
            if "generativelanguage.googleapis.com" in url:
                assert "temperature" not in payload and "top_p" not in payload and "top_k" not in payload
                assert payload["contents"][-1]["role"] == "user"
                user_text = payload["contents"][-1]["parts"][0]["text"]
                sent_json = json.loads(user_text.split("\n\n", 1)[1])
                gemini_calls.append(sent_json["active_prompt"])
                res = [
                    {"id": it["id"], "contextualized": f"GEMINI_{sent_json['active_prompt']}_{it['id']}"}
                    for it in sent_json["items"]
                ]
                return _FakeResp({"candidates": [{"content": {"parts": [{"text": json.dumps({"results": res})}]}}]})
            raise AssertionError(f"Unexpected URL: {url}")

        urllib.request.urlopen = fake_urlopen
        os.environ["GEMINI_API_KEY"] = "test-gemini-key"
        bef_lock, aft_lock, meta_lock = run_prompt_shift(items_a, "pb", "pa", "ti", cache_dir=test_cache)
        assert meta_lock["source"] == "live"
        assert meta_lock["provider"] == "gemini"
        assert gemini_calls == ["pb", "pa"], f"Expected both passes on Gemini, got {gemini_calls}"
        assert bef_lock == ["GEMINI_pb_s01", "GEMINI_pb_s02"]
        assert aft_lock == ["GEMINI_pa_s01", "GEMINI_pa_s02"]

        # 7. Second run with same inputs must hit .cache/llm ("cache" source) without API calls
        urllib.request.urlopen = fail_if_called
        os.environ.pop("GROQ_API_KEY", None)
        bef_cached, aft_cached, meta_cached = run_prompt_shift(items_a, "pb", "pa", "ti", cache_dir=test_cache)
        assert meta_cached["source"] == "cache"
        assert meta_cached["provider"] == "gemini"
        assert bef_cached == ["GEMINI_pb_s01", "GEMINI_pb_s02"]
        assert aft_cached == ["GEMINI_pa_s01", "GEMINI_pa_s02"]

        # 8. Partial batch failure (missing ID even after retry) must NOT poison cache
        def partial_groq(req, timeout=None):
            return _FakeResp(
                {
                    "choices": [{"message": {"content": json.dumps({"results": [{"id": "s01", "contextualized": "ONLY_ONE"}]})}}],
                    "usage": {"total_tokens": 100},
                },
                headers={"x-ratelimit-remaining-tokens": "5000"},
            )

        urllib.request.urlopen = partial_groq
        os.environ["GROQ_API_KEY"] = "test-groq-key"
        os.environ.pop("GEMINI_API_KEY", None)
        bef_part, aft_part, meta_part = run_prompt_shift(items_a, "pb_partial", "pa_partial", "ti", cache_dir=test_cache)
        assert meta_part["source"] == "fallback"
        part_key = _canonical_pass_key("groq", _GROQ_MODEL, "pb_partial", "ti", clean_a)
        assert not os.path.exists(os.path.join(test_cache, f"{part_key}.json"))

        print("PASS")
    finally:
        urllib.request.urlopen = orig_urlopen
        for k, v in orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        if os.path.exists(test_cache):
            for fn in os.listdir(test_cache):
                os.remove(os.path.join(test_cache, fn))
            os.rmdir(test_cache)
