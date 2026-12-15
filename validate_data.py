#!/usr/bin/env python3
"""Validate PromptShift dataset and preset JSON files against frozen contracts.

Stdlib-only Python 3.11+ validator supporting both full (60-item) and partial
(30-item feasibility batch) modes, deterministic sequential ID assignment,
word-count bounds, label-leakage detection, and pairwise near-duplicate checks.
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

VALID_LABELS: tuple[str, ...] = (
    "phishing",
    "malware",
    "policy_violation",
    "benign_ops",
)
VALID_LABEL_SET: frozenset[str] = frozenset(VALID_LABELS)

REQUIRED_ITEM_KEYS: frozenset[str] = frozenset(
    {"id", "text", "true_label", "is_borderline"}
)
REQUIRED_PRESET_KEYS: frozenset[str] = frozenset(
    {"id", "name", "prompt_before", "prompt_after", "transform_instruction"}
)
EXPECTED_PRESET_IDS: frozenset[str] = frozenset(
    {
        "preset_baseline_vs_strict",
        "preset_helpdesk_vs_audit",
        "preset_fatigue_vs_endpoint",
    }
)

MIN_WORDS = 12
MAX_WORDS = 22
NEAR_DUPLICATE_THRESHOLD = 0.85

FULL_TOTAL_ITEMS = 60
FULL_PER_CLASS = 15
FULL_BORDERLINE_PER_CLASS = 3

PARTIAL_MIN_ITEMS = 28
PARTIAL_MIN_PER_CLASS = 6
PARTIAL_MIN_BORDERLINE = 4
EXPECTED_PRESET_COUNT = 3

ID_PATTERN = re.compile(r"^s\d{2,}$")
LEAKAGE_PATTERN = re.compile(
    r"(?:phishing|malware|policy[\s_]+violation|benign[\s_]+ops)",
    re.IGNORECASE,
)


def _normalize_text(text: str) -> str:
    return " ".join(text.lower().split())


def load_json_file(path: Path, label: str) -> tuple[Any | None, list[str]]:
    """Load and parse a JSON file, returning (data, errors)."""
    if not path.exists():
        return None, [f"{label}: file not found at '{path}'"]
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        return None, [f"{label}: failed to read '{path}': {exc}"]
    try:
        return json.loads(raw), []
    except json.JSONDecodeError as exc:
        return None, [
            f"{label}: invalid JSON in '{path}' at line {exc.lineno}, col {exc.colno}: {exc.msg}"
        ]


def assign_sequential_ids(dataset_path: Path) -> tuple[Any | None, list[str]]:
    """Deterministically assign sequential IDs ('s01'..'sNN') in-place."""
    data, errors = load_json_file(dataset_path, "dataset")
    if errors:
        return None, errors
    if not isinstance(data, list):
        return data, ["dataset: top-level JSON value must be an array to assign IDs"]

    width = max(2, len(str(len(data))))
    updated: list[Any] = []
    for idx, item in enumerate(data, start=1):
        if not isinstance(item, dict):
            return data, [
                f"dataset[{idx - 1}]: cannot assign ID because element is not a JSON object"
            ]
        new_id = f"s{idx:0{width}d}"
        reordered: dict[str, Any] = {"id": new_id}
        for key in ("text", "true_label", "is_borderline"):
            if key in item:
                reordered[key] = item[key]
        for key, value in item.items():
            if key not in reordered:
                reordered[key] = value
        updated.append(reordered)

    try:
        dataset_path.write_text(
            json.dumps(updated, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
    except OSError as exc:
        return None, [f"dataset: failed to write updated IDs to '{dataset_path}': {exc}"]

    return updated, []


def validate_dataset(
    data: Any, *, partial: bool = False
) -> tuple[list[str], dict[str, Any]]:
    """Validate dataset JSON against Contract A."""
    errors: list[str] = []
    stats: dict[str, Any] = {
        "total": 0,
        "by_class": {label: 0 for label in VALID_LABELS},
        "borderline_by_class": {label: 0 for label in VALID_LABELS},
        "borderline_total": 0,
        "min_words": None,
        "max_words": None,
        "max_similarity": 0.0,
    }

    if not isinstance(data, list):
        return ["dataset: top-level JSON value must be an array"], stats

    stats["total"] = len(data)
    class_counts: Counter[str] = Counter()
    borderline_counts: Counter[str] = Counter()
    seen_ids: dict[str, int] = {}
    valid_texts: list[tuple[int, str, str, str]] = []
    word_counts: list[int] = []

    for idx, item in enumerate(data):
        prefix = f"dataset[{idx}]"
        if not isinstance(item, dict):
            errors.append(f"{prefix}: expected JSON object, got {type(item).__name__}")
            continue

        item_keys = frozenset(item.keys())
        missing = sorted(REQUIRED_ITEM_KEYS - item_keys)
        extra = sorted(item_keys - REQUIRED_ITEM_KEYS)
        if missing:
            errors.append(f"{prefix}: missing required key(s): {', '.join(missing)}")
        if extra:
            errors.append(f"{prefix}: unexpected extra key(s): {', '.join(extra)}")

        item_id = item.get("id")
        if not isinstance(item_id, str) or not ID_PATTERN.match(item_id):
            errors.append(
                f"{prefix}: 'id' must match '^s\\d{{2,}}$' (e.g., 's01'), got {item_id!r}"
            )
            display_id = f"#{idx}"
        else:
            display_id = item_id
            if item_id in seen_ids:
                errors.append(
                    f"{prefix} ({item_id}): duplicate 'id' already used at dataset[{seen_ids[item_id]}]"
                )
            else:
                seen_ids[item_id] = idx

        text = item.get("text")
        if not isinstance(text, str) or not text.strip():
            errors.append(f"{prefix} ({display_id}): 'text' must be a non-empty string")
        else:
            words = text.split()
            word_count = len(words)
            word_counts.append(word_count)
            if word_count < MIN_WORDS or word_count > MAX_WORDS:
                errors.append(
                    f"{prefix} ({display_id}): word count {word_count} outside [{MIN_WORDS}, {MAX_WORDS}] -> {text!r}"
                )

            leak_match = LEAKAGE_PATTERN.search(text)
            if leak_match:
                errors.append(
                    f"{prefix} ({display_id}): label leakage detected ({leak_match.group(0)!r}) in {text!r}"
                )

            valid_texts.append((idx, display_id, text, _normalize_text(text)))

        true_label = item.get("true_label")
        if not isinstance(true_label, str) or true_label not in VALID_LABEL_SET:
            errors.append(
                f"{prefix} ({display_id}): 'true_label' must be one of {list(VALID_LABELS)}, got {true_label!r}"
            )
        else:
            class_counts[true_label] += 1

        is_borderline = item.get("is_borderline")
        if not isinstance(is_borderline, bool):
            errors.append(
                f"{prefix} ({display_id}): 'is_borderline' must be a boolean, got {is_borderline!r}"
            )
        elif is_borderline and isinstance(true_label, str) and true_label in VALID_LABEL_SET:
            borderline_counts[true_label] += 1

    # Pairwise near-duplicate check
    max_sim = 0.0
    n_texts = len(valid_texts)
    for i in range(n_texts):
        idx_a, id_a, raw_a, norm_a = valid_texts[i]
        for j in range(i + 1, n_texts):
            idx_b, id_b, raw_b, norm_b = valid_texts[j]
            raw_ratio = difflib.SequenceMatcher(None, raw_a, raw_b).ratio()
            norm_ratio = difflib.SequenceMatcher(None, norm_a, norm_b).ratio()
            ratio = max(raw_ratio, norm_ratio)
            if ratio > max_sim:
                max_sim = ratio
            if ratio >= NEAR_DUPLICATE_THRESHOLD:
                errors.append(
                    f"dataset[{idx_a}] ({id_a}) & dataset[{idx_b}] ({id_b}): "
                    f"near-duplicate texts detected (similarity={ratio:.3f} >= {NEAR_DUPLICATE_THRESHOLD})"
                )

    stats["by_class"] = {label: class_counts[label] for label in VALID_LABELS}
    stats["borderline_by_class"] = {
        label: borderline_counts[label] for label in VALID_LABELS
    }
    stats["borderline_total"] = sum(borderline_counts.values())
    stats["min_words"] = min(word_counts) if word_counts else None
    stats["max_words"] = max(word_counts) if word_counts else None
    stats["max_similarity"] = round(max_sim, 4)

    # Mode-specific aggregate count and balance checks
    if partial:
        if len(data) < PARTIAL_MIN_ITEMS:
            errors.append(
                f"dataset (partial mode): expected at least {PARTIAL_MIN_ITEMS} items, got {len(data)}"
            )
        for label in VALID_LABELS:
            if class_counts[label] < PARTIAL_MIN_PER_CLASS:
                errors.append(
                    f"dataset (partial mode): class '{label}' has {class_counts[label]} items, "
                    f"expected at least {PARTIAL_MIN_PER_CLASS}"
                )
        if stats["borderline_total"] < PARTIAL_MIN_BORDERLINE:
            errors.append(
                f"dataset (partial mode): expected at least {PARTIAL_MIN_BORDERLINE} borderline items total, "
                f"got {stats['borderline_total']}"
            )
    else:
        if len(data) != FULL_TOTAL_ITEMS:
            errors.append(
                f"dataset (full mode): expected exactly {FULL_TOTAL_ITEMS} items, got {len(data)}"
            )
        expected_ids = {f"s{i:02d}" for i in range(1, FULL_TOTAL_ITEMS + 1)}
        actual_ids = set(seen_ids.keys())
        if actual_ids != expected_ids:
            missing_ids = sorted(expected_ids - actual_ids)
            unexpected_ids = sorted(actual_ids - expected_ids)
            if missing_ids:
                preview = ", ".join(missing_ids[:10])
                suffix = f" (+{len(missing_ids) - 10} more)" if len(missing_ids) > 10 else ""
                errors.append(
                    f"dataset (full mode): missing expected ID(s): {preview}{suffix}"
                )
            if unexpected_ids:
                preview = ", ".join(unexpected_ids[:10])
                suffix = f" (+{len(unexpected_ids) - 10} more)" if len(unexpected_ids) > 10 else ""
                errors.append(
                    f"dataset (full mode): unexpected ID(s): {preview}{suffix}"
                )
        for label in VALID_LABELS:
            if class_counts[label] != FULL_PER_CLASS:
                errors.append(
                    f"dataset (full mode): class '{label}' has {class_counts[label]} items, "
                    f"expected exactly {FULL_PER_CLASS}"
                )
            if borderline_counts[label] != FULL_BORDERLINE_PER_CLASS:
                errors.append(
                    f"dataset (full mode): class '{label}' has {borderline_counts[label]} borderline items, "
                    f"expected exactly {FULL_BORDERLINE_PER_CLASS}"
                )

    return errors, stats


def validate_presets(data: Any) -> tuple[list[str], dict[str, Any]]:
    """Validate presets JSON against Contract B."""
    errors: list[str] = []
    stats: dict[str, Any] = {"count": 0, "ids": []}

    if not isinstance(data, list):
        return ["presets: top-level JSON value must be an array"], stats

    stats["count"] = len(data)
    if len(data) != EXPECTED_PRESET_COUNT:
        errors.append(
            f"presets: expected exactly {EXPECTED_PRESET_COUNT} presets, got {len(data)}"
        )

    seen_ids: dict[str, int] = {}
    for idx, preset in enumerate(data):
        prefix = f"presets[{idx}]"
        if not isinstance(preset, dict):
            errors.append(f"{prefix}: expected JSON object, got {type(preset).__name__}")
            continue

        preset_keys = frozenset(preset.keys())
        missing = sorted(REQUIRED_PRESET_KEYS - preset_keys)
        extra = sorted(preset_keys - REQUIRED_PRESET_KEYS)
        if missing:
            errors.append(f"{prefix}: missing required key(s): {', '.join(missing)}")
        if extra:
            errors.append(f"{prefix}: unexpected extra key(s): {', '.join(extra)}")

        for key in sorted(REQUIRED_PRESET_KEYS):
            val = preset.get(key)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"{prefix}: '{key}' must be a non-empty string")

        preset_id = preset.get("id")
        if isinstance(preset_id, str) and preset_id.strip():
            stats["ids"].append(preset_id)
            if preset_id in seen_ids:
                errors.append(
                    f"{prefix} ({preset_id}): duplicate preset 'id' already used at presets[{seen_ids[preset_id]}]"
                )
            else:
                seen_ids[preset_id] = idx

        before = preset.get("prompt_before")
        after = preset.get("prompt_after")
        if (
            isinstance(before, str)
            and isinstance(after, str)
            and before.strip()
            and before.strip() == after.strip()
        ):
            errors.append(
                f"{prefix} ({preset_id}): 'prompt_before' and 'prompt_after' must differ"
            )

    actual_preset_ids = set(seen_ids.keys())
    if actual_preset_ids != EXPECTED_PRESET_IDS:
        missing_preset_ids = sorted(EXPECTED_PRESET_IDS - actual_preset_ids)
        unexpected_preset_ids = sorted(actual_preset_ids - EXPECTED_PRESET_IDS)
        if missing_preset_ids:
            errors.append(
                f"presets: missing required preset ID(s): {', '.join(missing_preset_ids)}"
            )
        if unexpected_preset_ids:
            errors.append(
                f"presets: unexpected preset ID(s): {', '.join(unexpected_preset_ids)}"
            )

    return errors, stats


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Validate PromptShift dataset and presets JSON files."
    )
    parser.add_argument(
        "--dataset",
        default="data/dataset.json",
        help="Path to dataset JSON file (default: data/dataset.json)",
    )
    parser.add_argument(
        "--presets",
        default="data/presets.json",
        help="Path to presets JSON file (default: data/presets.json)",
    )
    parser.add_argument(
        "--partial",
        action="store_true",
        help="Validate a partial batch (>=28 items, >=6 per class, >=4 borderline) instead of full 60-item contract.",
    )
    parser.add_argument(
        "--assign-ids",
        action="store_true",
        help="Deterministically rewrite the dataset file in-place with sequential 's01'..'sNN' IDs before validating.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    dataset_path = Path(args.dataset)
    presets_path = Path(args.presets)
    all_errors: list[str] = []

    if args.assign_ids:
        dataset_data, assign_errors = assign_sequential_ids(dataset_path)
        all_errors.extend(assign_errors)
    else:
        dataset_data, load_errors = load_json_file(dataset_path, "dataset")
        all_errors.extend(load_errors)

    presets_data, preset_load_errors = load_json_file(presets_path, "presets")
    all_errors.extend(preset_load_errors)

    dataset_stats: dict[str, Any] | None = None
    preset_stats: dict[str, Any] | None = None

    if dataset_data is not None:
        ds_errors, dataset_stats = validate_dataset(dataset_data, partial=args.partial)
        all_errors.extend(ds_errors)

    if presets_data is not None:
        pr_errors, preset_stats = validate_presets(presets_data)
        all_errors.extend(pr_errors)

    mode_label = "PARTIAL" if args.partial else "FULL"
    print(f"PromptShift Data Validator [{mode_label} MODE]")
    print(f"  Dataset: {dataset_path}")
    print(f"  Presets: {presets_path}")
    if args.assign_ids:
        print("  Assign IDs: enabled (rewrote dataset IDs deterministically)")

    if dataset_stats is not None:
        print(
            f"  Items: {dataset_stats['total']} | Borderline: {dataset_stats['borderline_total']} | "
            f"Words: {dataset_stats['min_words']}..{dataset_stats['max_words']} | "
            f"Max similarity: {dataset_stats['max_similarity']:.4f}"
        )
        breakdown = ", ".join(
            f"{label}={dataset_stats['by_class'][label]} (borderline={dataset_stats['borderline_by_class'][label]})"
            for label in VALID_LABELS
        )
        print(f"  Classes: {breakdown}")

    if preset_stats is not None:
        print(
            f"  Presets: {preset_stats['count']} ({', '.join(preset_stats['ids']) or 'none'})"
        )

    if all_errors:
        print(f"\nFAIL: {len(all_errors)} validation error(s) found:", file=sys.stderr)
        for err in all_errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("\nPASS: 0 errors found.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
