import argparse
import json
import os
import sys
from collections import Counter

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_score

_ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from llm_shifter import run_prompt_shift
from ml_engine import compute_shift_coordinates

MISMATCH_PROMPT = (
    "Rewrite each event focusing purely on time of day, punctuation style, "
    "and message length, ignoring all security or IT intent."
)


def _xyz_array(points: list[dict], key: str) -> np.ndarray:
    return np.array(
        [[p[key]["x"], p[key]["y"], p[key]["z"]] for p in points],
        dtype=np.float64,
    )


def _cv_accuracy(xyz: np.ndarray, labels: list[str]) -> tuple[float, int]:
    min_class_count = min(Counter(labels).values())
    n_splits = min(5, min_class_count)
    if n_splits < 2:
        return 0.0, n_splits
    skf = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
    clf = LogisticRegression(C=0.5, max_iter=1000, random_state=42)
    scores = cross_val_score(clf, xyz, labels, cv=skf, scoring="accuracy")
    return round(float(scores.mean()), 4), n_splits


def _format_meta(meta: dict) -> str:
    source = meta.get("source", "unknown")
    provider = meta.get("provider", "unknown")
    model = meta.get("model", "unknown")
    return f"{source} ({provider}/{model})"


def run_diagnostics(dataset_path: str, presets_path: str) -> None:
    with open(dataset_path, "r", encoding="utf-8") as f:
        dataset = json.load(f)
    with open(presets_path, "r", encoding="utf-8") as f:
        presets = json.load(f)

    if not dataset:
        raise ValueError(f"Dataset is empty: {dataset_path}")
    if not presets:
        raise ValueError(f"Presets list is empty: {presets_path}")

    preset1 = presets[0]
    prompt_before = preset1["prompt_before"]
    prompt_after = preset1["prompt_after"]
    transform_instruction = preset1["transform_instruction"]
    raw_texts = [str(item["text"]) for item in dataset]
    true_labels = [str(item["true_label"]) for item in dataset]

    # 1. Preset 1 Shift
    before_texts, after_texts, meta_p1 = run_prompt_shift(
        dataset, prompt_before, prompt_after, transform_instruction
    )
    res_p1 = compute_shift_coordinates(dataset_path, before_texts, after_texts)
    m1 = res_p1["metrics"]
    net_p1 = m1["corrected"] - m1["regressed"]

    before_xyz = _xyz_array(res_p1["points"], "before")
    after_xyz = _xyz_array(res_p1["points"], "after")
    after_std = np.std(after_xyz, axis=0)
    after_mean_radius = float(np.linalg.norm(after_xyz, axis=1).mean())
    cv_before, n_folds = _cv_accuracy(before_xyz, true_labels)
    cv_after, _ = _cv_accuracy(after_xyz, true_labels)

    p1_net_ok = net_p1 >= 3
    p1_collapse_ok = float(after_std.min()) > 0.1 and after_mean_radius > 0.5
    p1_cv_ok = cv_after > cv_before
    p1_status = "PASS" if (p1_net_ok and p1_collapse_ok) else "WARN"

    # 2. acc_raw via same locked PCA + probe
    res_raw = compute_shift_coordinates(dataset_path, before_texts, raw_texts)
    m_raw = res_raw["metrics"]
    acc_raw = m_raw["acc_after"]
    raw_status = "INFO"

    # 3. Resample Control (two live passes of prompt_before into separate cache dirs)
    ctrl_a_before, _, meta_ca = run_prompt_shift(
        dataset, prompt_before, prompt_before, transform_instruction, cache_dir=".cache/ctrl_a"
    )
    ctrl_b_before, _, meta_cb = run_prompt_shift(
        dataset, prompt_before, prompt_before, transform_instruction, cache_dir=".cache/ctrl_b"
    )
    res_resample = compute_shift_coordinates(dataset_path, ctrl_a_before, ctrl_b_before)
    m_res = res_resample["metrics"]
    net_res = m_res["corrected"] - m_res["regressed"]
    res_status = "PASS" if abs(net_res) < max(3, net_p1) else "WARN"

    # 4. Mismatched Control
    mis_before, mis_after, meta_mis = run_prompt_shift(
        dataset, prompt_before, MISMATCH_PROMPT, transform_instruction
    )
    res_mis = compute_shift_coordinates(dataset_path, mis_before, mis_after)
    m_mis = res_mis["metrics"]
    net_mis = m_mis["corrected"] - m_mis["regressed"]
    mis_status = "PASS" if m_mis["acc_after"] <= m_mis["acc_before"] else "WARN"

    # Summary Table
    print("=" * 106)
    print(f"PromptShift Feasibility Diagnostics | Preset 1: {preset1.get('id', 'preset_1')} ({preset1.get('name', '')})")
    print(f"Dataset: {dataset_path} (N={len(dataset)}) | Encoder: {m1['encoder']}")
    print("=" * 106)
    header = (
        f"{'Diagnostic':<22} | {'Acc Bef':>7} | {'Acc Aft':>7} | "
        f"{'Corr':>4} | {'Regr':>4} | {'Net':>4} | {'AvgDist':>7} | {'Status':<6} | {'Source / Model'}"
    )
    print(header)
    print("-" * 106)

    rows = [
        (
            "1. Preset 1 Shift",
            f"{m1['acc_before']:.3f}",
            f"{m1['acc_after']:.3f}",
            f"{m1['corrected']}",
            f"{m1['regressed']}",
            f"{net_p1:+d}",
            f"{m1['avg_shift_distance']:.3f}",
            p1_status,
            _format_meta(meta_p1),
        ),
        (
            "2. Raw Text (acc_raw)",
            f"{m_raw['acc_before']:.3f}",
            f"{acc_raw:.3f}",
            f"{m_raw['corrected']}",
            f"{m_raw['regressed']}",
            f"{m_raw['corrected'] - m_raw['regressed']:+d}",
            f"{m_raw['avg_shift_distance']:.3f}",
            raw_status,
            "raw dataset vs before_xyz probe",
        ),
        (
            "3. Resample Control",
            f"{m_res['acc_before']:.3f}",
            f"{m_res['acc_after']:.3f}",
            f"{m_res['corrected']}",
            f"{m_res['regressed']}",
            f"{net_res:+d}",
            f"{m_res['avg_shift_distance']:.3f}",
            res_status,
            f"A={meta_ca.get('source', '?')} / B={meta_cb.get('source', '?')}",
        ),
        (
            "4. Mismatched Control",
            f"{m_mis['acc_before']:.3f}",
            f"{m_mis['acc_after']:.3f}",
            f"{m_mis['corrected']}",
            f"{m_mis['regressed']}",
            f"{net_mis:+d}",
            f"{m_mis['avg_shift_distance']:.3f}",
            mis_status,
            _format_meta(meta_mis),
        ),
    ]

    for row in rows:
        print(
            f"{row[0]:<22} | {row[1]:>7} | {row[2]:>7} | "
            f"{row[3]:>4} | {row[4]:>4} | {row[5]:>4} | {row[6]:>7} | {row[7]:<6} | {row[8]}"
        )

    print("=" * 106)
    print("Preset 1 Deep Checks:")
    print(f"  - Net Gain (corrected - regressed >= 3): {net_p1} -> {'PASS' if p1_net_ok else 'FAIL'}")
    print(
        f"  - After 3D Std per axis (x, y, z): "
        f"[{after_std[0]:.4f}, {after_std[1]:.4f}, {after_std[2]:.4f}] | "
        f"Mean Radius: {after_mean_radius:.4f} -> {'PASS (non-collapsed)' if p1_collapse_ok else 'FAIL (3D collapse)'}"
    )
    print(
        f"  - {n_folds}-Fold StratifiedKFold CV (LogisticRegression C=0.5): "
        f"before={cv_before:.4f}, after={cv_after:.4f}, delta={cv_after - cv_before:+.4f} -> "
        f"{'PASS (true separation gain)' if p1_cv_ok else 'WARN (no CV separation gain)'}"
    )
    print(f"  - PCA Explained Variance: {m1['pca_explained_variance']} (sum={sum(m1['pca_explained_variance']):.4f})")
    print(f"  - Raw Text Baseline acc_raw: {acc_raw:.4f}")
    print(
        f"  - Mismatched Control Non-Improvement (acc_after <= acc_before): "
        f"{m_mis['acc_after']:.4f} <= {m_mis['acc_before']:.4f} -> {'PASS' if mis_status == 'PASS' else 'FAIL'}"
    )
    print("=" * 106)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run PromptShift ML & LLM feasibility diagnostics on Preset 1."
    )
    parser.add_argument(
        "--dataset",
        default="data/dataset.json",
        help="Path to Contract A dataset JSON (default: data/dataset.json)",
    )
    parser.add_argument(
        "--presets",
        default="data/presets.json",
        help="Path to Contract B presets JSON (default: data/presets.json)",
    )
    args = parser.parse_args()
    run_diagnostics(args.dataset, args.presets)


if __name__ == "__main__":
    main()
