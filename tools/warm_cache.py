import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

_DEFAULT_BASE_URL = "http://127.0.0.1:8000"
_DEFAULT_OUTPUT_PATH = os.path.join("data", "demo_snapshot.json")
_USER_AGENT = "PromptShift/1.0"
_MAX_409_RETRIES = 30
_RETRY_SLEEP_S = 5


_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _http_get_json(url: str, timeout: float = 30.0) -> object:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": _USER_AGENT, "Accept": "application/json"},
        method="GET",
    )
    with _LOCAL_OPENER.open(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _http_post_json_with_409_retry(url: str, body: dict, timeout: float = 300.0) -> dict:
    raw_body = json.dumps(body).encode("utf-8")
    for attempt in range(_MAX_409_RETRIES + 1):
        req = urllib.request.Request(
            url,
            data=raw_body,
            headers={
                "User-Agent": _USER_AGENT,
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            method="POST",
        )
        try:
            with _LOCAL_OPENER.open(req, timeout=timeout) as resp:
                parsed = json.loads(resp.read().decode("utf-8"))
                if not isinstance(parsed, dict):
                    raise RuntimeError(f"Expected JSON object from {url}, got {type(parsed).__name__}")
                return parsed
        except urllib.error.HTTPError as exc:
            if exc.code == 409 and attempt < _MAX_409_RETRIES:
                print(f"[warm_cache] HTTP 409 from {url}; retrying in {_RETRY_SLEEP_S}s (attempt {attempt + 1}/{_MAX_409_RETRIES})...")
                time.sleep(_RETRY_SLEEP_S)
                continue
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="ignore")
            except Exception:
                pass
            raise RuntimeError(f"HTTP {exc.code} from {url}: {err_body[:300]}") from exc
    raise RuntimeError(f"Exceeded max HTTP 409 retries ({_MAX_409_RETRIES}) calling {url}")


def _validate_snapshot_payload(preset_id: str, payload: dict) -> None:
    source = payload.get("source")
    provider = payload.get("provider")
    if source not in ("live", "cache") or provider != "groq":
        raise RuntimeError(
            f"Strict Snapshot Guard rejected preset '{preset_id}': "
            f"source={source!r}, provider={provider!r} (required source in ('live', 'cache') and provider == 'groq')"
        )
    if not payload.get("dataset_sha256") or not payload.get("preset_sha256"):
        raise RuntimeError(
            f"Preset '{preset_id}' response missing required 'dataset_sha256' or 'preset_sha256'"
        )


def warm_cache(base_url: str = _DEFAULT_BASE_URL, output_path: str = _DEFAULT_OUTPUT_PATH) -> dict:
    base = base_url.rstrip("/")
    presets_url = f"{base}/api/presets"
    shift_url = f"{base}/api/shift"

    presets = _http_get_json(presets_url, timeout=30.0)
    if not isinstance(presets, list) or not presets:
        raise RuntimeError(f"Expected non-empty presets list from {presets_url}")

    dataset_sha256 = None
    snapshot_presets: dict[str, dict] = {}

    for preset in presets:
        if not isinstance(preset, dict) or not preset.get("id"):
            raise RuntimeError(f"Invalid preset entry from {presets_url}: {preset!r}")
        preset_id = str(preset["id"])
        print(f"[warm_cache] Warming preset '{preset_id}'...")

        payload = _http_post_json_with_409_retry(
            shift_url,
            {"preset_id": preset_id, "prefer_snapshot": False},
            timeout=300.0,
        )
        _validate_snapshot_payload(preset_id, payload)

        resp_dataset_sha = str(payload["dataset_sha256"])
        resp_preset_sha = str(payload["preset_sha256"])
        if dataset_sha256 is None:
            dataset_sha256 = resp_dataset_sha
        elif resp_dataset_sha != dataset_sha256:
            raise RuntimeError(
                f"Inconsistent dataset_sha256 for '{preset_id}': {resp_dataset_sha} != {dataset_sha256}"
            )

        snapshot_presets[preset_id] = {
            "preset_sha256": resp_preset_sha,
            "payload": payload,
        }
        print(
            f"[warm_cache] OK '{preset_id}': source={payload['source']}, "
            f"provider={payload['provider']}, model={payload.get('model')}"
        )

    snapshot = {
        "dataset_sha256": dataset_sha256 or "",
        "presets": snapshot_presets,
    }

    out_dir = os.path.dirname(output_path)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    tmp_path = f"{output_path}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, output_path)
    print(f"[warm_cache] Wrote snapshot for {len(snapshot_presets)} presets to {output_path}")
    return snapshot


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Warm PromptShift /api/shift cache and write data/demo_snapshot.json."
    )
    parser.add_argument(
        "--base-url",
        default=_DEFAULT_BASE_URL,
        help=f"Base server URL (default: {_DEFAULT_BASE_URL})",
    )
    parser.add_argument(
        "--output",
        default=_DEFAULT_OUTPUT_PATH,
        help=f"Snapshot output path (default: {_DEFAULT_OUTPUT_PATH})",
    )
    args = parser.parse_args()

    try:
        warm_cache(base_url=args.base_url, output_path=args.output)
        return 0
    except Exception as exc:
        print(f"[warm_cache] ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
