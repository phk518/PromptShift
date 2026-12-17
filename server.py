import copy
import hashlib
import json
import mimetypes
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

# Ensure Windows serves .js ES modules with the proper MIME type.
mimetypes.add_type("application/javascript", ".js")

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

try:
    import ml_engine
except ImportError:
    ml_engine = None

try:
    import llm_shifter
except ImportError:
    llm_shifter = None

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATASET_PATH = DATA_DIR / "dataset.json"
PRESETS_PATH = DATA_DIR / "presets.json"
SNAPSHOT_PATH = DATA_DIR / "demo_snapshot.json"
WEB_DIR = BASE_DIR / "web"
STUBS_DIR = BASE_DIR / "stubs"

shift_lock = threading.Lock()
ENCODER_NAME = "tfidf"


def canonical_sha256(obj: Any) -> str:
    """Compute canonical SHA-256 hex digest matching Contract C."""
    raw = json.dumps(obj, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _load_valid_snapshot(preset_id: str, dataset_sha256: str, preset_sha256: str) -> Optional[dict]:
    if not SNAPSHOT_PATH.is_file():
        return None
    try:
        snapshot = _read_json(SNAPSHOT_PATH)
    except Exception:
        return None

    if snapshot.get("dataset_sha256") != dataset_sha256:
        return None
    entry = snapshot.get("presets", {}).get(preset_id)
    if not isinstance(entry, dict):
        return None
    if entry.get("preset_sha256") != preset_sha256:
        return None
    payload = entry.get("payload")
    if not isinstance(payload, dict):
        return None

    out = copy.deepcopy(payload)
    out["source"] = "snapshot"
    out["provider"] = "snapshot"
    out["model"] = "snapshot"
    return out


class ShiftRequest(BaseModel):
    preset_id: Optional[str] = None
    prompt_before: Optional[str] = None
    prompt_after: Optional[str] = None
    transform_instruction: Optional[str] = None
    prefer_snapshot: bool = False


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global ENCODER_NAME
    if ml_engine is not None and hasattr(ml_engine, "warmup"):
        try:
            ENCODER_NAME = str(ml_engine.warmup())
        except Exception as exc:
            print(f"[server] ml_engine.warmup() failed, keeping {ENCODER_NAME}: {exc}")
    yield


app = FastAPI(title="PromptShift", lifespan=lifespan)


@app.get("/api/presets")
def get_presets() -> Any:
    if not PRESETS_PATH.is_file():
        return []
    return _read_json(PRESETS_PATH)


@app.post("/api/shift")
def shift_endpoint(req: ShiftRequest) -> Any:
    if not shift_lock.acquire(blocking=False):
        return JSONResponse(
            {"detail": "A prompt shift is already running. Please wait for it to finish."},
            status_code=409,
        )

    try:
        if ml_engine is None or llm_shifter is None or not DATASET_PATH.is_file():
            return JSONResponse(
                {
                    "detail": (
                        "Backend modules/data not yet merged "
                        "(requires ml_engine.py, llm_shifter.py, and data/dataset.json)."
                    )
                },
                status_code=503,
            )

        dataset = _read_json(DATASET_PATH)
        presets = _read_json(PRESETS_PATH) if PRESETS_PATH.is_file() else []
        dataset_sha256 = canonical_sha256(dataset)

        preset = None
        if req.preset_id is not None:
            preset = next((p for p in presets if p.get("id") == req.preset_id), None)
            if preset is None:
                return JSONResponse(
                    {"detail": f"Unknown preset_id: {req.preset_id}"},
                    status_code=400,
                )

        if preset is not None:
            prompt_before = (
                preset["prompt_before"] if req.prompt_before is None else req.prompt_before
            )
            prompt_after = (
                preset["prompt_after"] if req.prompt_after is None else req.prompt_after
            )
            transform_instruction = (
                preset["transform_instruction"]
                if req.transform_instruction is None
                else req.transform_instruction
            )
        else:
            if not req.prompt_before or not req.prompt_after:
                return JSONResponse(
                    {"detail": "Custom shift requires prompt_before and prompt_after."},
                    status_code=400,
                )
            prompt_before = req.prompt_before
            prompt_after = req.prompt_after
            transform_instruction = req.transform_instruction or ""

        is_unmodified_preset = (
            preset is not None
            and (req.prompt_before is None or req.prompt_before == preset["prompt_before"])
            and (req.prompt_after is None or req.prompt_after == preset["prompt_after"])
            and (
                req.transform_instruction is None
                or req.transform_instruction == preset["transform_instruction"]
            )
        )

        if is_unmodified_preset:
            preset_sha256 = canonical_sha256(preset)
        else:
            preset_sha256 = canonical_sha256(
                {
                    "prompt_before": prompt_before,
                    "prompt_after": prompt_after,
                    "transform_instruction": transform_instruction,
                }
            )

        # Check snapshot before running ML engine when snapshot mode is requested.
        snapshot_forced = os.environ.get("PROMPTSHIFT_SNAPSHOT_MODE") == "1" or req.prefer_snapshot
        if is_unmodified_preset and snapshot_forced:
            snap_payload = _load_valid_snapshot(preset["id"], dataset_sha256, preset_sha256)
            if snap_payload is not None:
                return snap_payload

        # Strip true_label and is_borderline before passing dataset items to LLM shifter.
        sanitized_items = [{"id": item["id"], "text": item["text"]} for item in dataset]
        before_texts, after_texts, meta = llm_shifter.run_prompt_shift(
            sanitized_items,
            prompt_before,
            prompt_after,
            transform_instruction,
        )

        # Check snapshot before running ML engine if an unmodified preset hit offline fallback.
        if is_unmodified_preset and meta.get("source") == "fallback":
            snap_payload = _load_valid_snapshot(preset["id"], dataset_sha256, preset_sha256)
            if snap_payload is not None:
                return snap_payload

        ml_result = ml_engine.compute_shift_coordinates(
            str(DATASET_PATH),
            before_texts,
            after_texts,
        )
        metrics = ml_result.get("metrics", {})
        encoder = metrics.get("encoder") or ENCODER_NAME

        rewrites_by_id = {
            str(item["id"]): (bt, at)
            for item, bt, at in zip(sanitized_items, before_texts, after_texts)
        }
        points = ml_result.get("points", [])
        for pt in points:
            pair = rewrites_by_id.get(str(pt.get("id")))
            if pair is not None:
                pt["before_text"] = pair[0]
                pt["after_text"] = pair[1]

        return {
            "source": meta.get("source", "fallback"),
            "provider": meta.get("provider", "fallback"),
            "model": meta.get("model", "unknown"),
            "encoder": encoder,
            "dataset_sha256": dataset_sha256,
            "preset_sha256": preset_sha256,
            "prompt_before": prompt_before,
            "prompt_after": prompt_after,
            "metrics": metrics,
            "points": points,
        }
    finally:
        shift_lock.release()


if STUBS_DIR.is_dir():
    app.mount("/stubs", StaticFiles(directory=str(STUBS_DIR)), name="stubs")

app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="static")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
