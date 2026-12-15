import hashlib
import json
import os
import numpy as np
from sklearn.decomposition import PCA
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

try:
    from sentence_transformers import SentenceTransformer
except Exception:
    SentenceTransformer = None

_MODEL = None
_ENCODER_FAILED = False
_STAGE_BOUND = 4.2
_MINILM_MODEL_NAME = "all-MiniLM-L6-v2"


def warmup() -> str:
    global _MODEL, _ENCODER_FAILED
    if _MODEL is not None:
        return "minilm"
    if _ENCODER_FAILED or SentenceTransformer is None:
        return "tfidf"
    try:
        _MODEL = SentenceTransformer(_MINILM_MODEL_NAME)
        return "minilm"
    except Exception:
        _ENCODER_FAILED = True
        return "tfidf"


def _embed_minilm_cached(texts: list[str], cache_dir: str) -> np.ndarray:
    payload = json.dumps(
        {"encoder": _MINILM_MODEL_NAME, "texts": texts},
        sort_keys=True,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    os.makedirs(cache_dir, exist_ok=True)
    cache_path = os.path.join(cache_dir, f"{digest}.npy")
    if os.path.exists(cache_path):
        return np.load(cache_path, allow_pickle=False)
    embeddings = _MODEL.encode(texts, convert_to_numpy=True, show_progress_bar=False)
    embeddings = np.asarray(embeddings, dtype=np.float32)
    np.save(cache_path, embeddings, allow_pickle=False)
    return embeddings


def _round_and_clamp_vec(vec: np.ndarray, bound: float = _STAGE_BOUND) -> tuple[float, float, float]:
    coords = [round(float(vec[0]), 4), round(float(vec[1]), 4), round(float(vec[2]), 4)]
    for _ in range(4):
        norm = float(np.sqrt(coords[0] ** 2 + coords[1] ** 2 + coords[2] ** 2))
        if norm <= bound:
            break
        idx = max(range(3), key=lambda i: abs(coords[i]))
        if coords[idx] > 0:
            coords[idx] = round(coords[idx] - 0.0001, 4)
        elif coords[idx] < 0:
            coords[idx] = round(coords[idx] + 0.0001, 4)
    return coords[0], coords[1], coords[2]


def _classify_outcome(true_label: str, pred_before: str, pred_after: str) -> str:
    before_ok = pred_before == true_label
    after_ok = pred_after == true_label
    if not before_ok and after_ok:
        return "corrected"
    if before_ok and not after_ok:
        return "regressed"
    if before_ok and after_ok:
        return "unchanged_correct"
    return "unchanged_wrong"


def compute_shift_coordinates(
    dataset_path: str,
    before_texts: list[str],
    after_texts: list[str],
    cache_dir: str = ".cache/ml",
) -> dict:
    encoder = warmup()

    with open(dataset_path, "r", encoding="utf-8") as f:
        dataset = json.load(f)

    assert len(before_texts) == len(after_texts) == len(dataset), (
        f"Length mismatch: before={len(before_texts)}, after={len(after_texts)}, dataset={len(dataset)}"
    )

    if encoder == "minilm":
        before_emb = _embed_minilm_cached(before_texts, cache_dir)
        after_emb = _embed_minilm_cached(after_texts, cache_dir)
    else:
        vec = TfidfVectorizer(ngram_range=(1, 2), max_features=512)
        vec.fit(before_texts + after_texts)
        before_emb = vec.transform(before_texts).toarray()
        after_emb = vec.transform(after_texts).toarray()

    pca = PCA(n_components=3, random_state=42)
    before_xyz = pca.fit_transform(before_emb)
    after_xyz = pca.transform(after_emb)
    pca_explained_variance = [round(float(v), 4) for v in pca.explained_variance_ratio_.tolist()]

    true_labels = [str(item["true_label"]) for item in dataset]
    clf = LogisticRegression(C=0.5, max_iter=1000, random_state=42)
    clf.fit(before_xyz, true_labels)

    pred_before_list = clf.predict(before_xyz).tolist()
    conf_before_list = clf.predict_proba(before_xyz).max(axis=1).tolist()
    pred_after_list = clf.predict(after_xyz).tolist()
    conf_after_list = clf.predict_proba(after_xyz).max(axis=1).tolist()

    max_norm = max(
        float(np.linalg.norm(before_xyz, axis=1).max()),
        float(np.linalg.norm(after_xyz, axis=1).max()),
        1e-6,
    )
    scale = _STAGE_BOUND / max_norm
    before_scaled = before_xyz * scale
    after_scaled = after_xyz * scale

    points = []
    corrected_count = 0
    regressed_count = 0
    flipped_count = 0
    correct_before = 0
    correct_after = 0
    total_distance = 0.0

    for idx, item in enumerate(dataset):
        true_label = str(item["true_label"])
        pred_before = str(pred_before_list[idx])
        pred_after = str(pred_after_list[idx])
        conf_before = round(float(conf_before_list[idx]), 4)
        conf_after = round(float(conf_after_list[idx]), 4)

        bx, by, bz = _round_and_clamp_vec(before_scaled[idx])
        ax, ay, az = _round_and_clamp_vec(after_scaled[idx])

        dist = round(float(np.sqrt((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2)), 4)
        flipped = pred_before != pred_after
        outcome = _classify_outcome(true_label, pred_before, pred_after)

        if pred_before == true_label:
            correct_before += 1
        if pred_after == true_label:
            correct_after += 1
        if flipped:
            flipped_count += 1
        if outcome == "corrected":
            corrected_count += 1
        elif outcome == "regressed":
            regressed_count += 1

        total_distance += dist

        points.append(
            {
                "id": str(item["id"]),
                "text": str(item["text"]),
                "true_label": true_label,
                "is_borderline": bool(item["is_borderline"]),
                "before": {
                    "x": bx,
                    "y": by,
                    "z": bz,
                    "pred": pred_before,
                    "conf": conf_before,
                },
                "after": {
                    "x": ax,
                    "y": ay,
                    "z": az,
                    "pred": pred_after,
                    "conf": conf_after,
                },
                "moved_distance": dist,
                "flipped": flipped,
                "outcome": outcome,
            }
        )

    n = len(dataset)
    metrics = {
        "encoder": encoder,
        "acc_before": round(correct_before / n, 4),
        "acc_after": round(correct_after / n, 4),
        "flipped_count": flipped_count,
        "corrected": corrected_count,
        "regressed": regressed_count,
        "avg_shift_distance": round(total_distance / n, 4),
        "pca_explained_variance": pca_explained_variance,
    }

    return {"metrics": metrics, "points": points}


if __name__ == "__main__":
    enc = warmup()
    assert enc in ("minilm", "tfidf"), f"Unexpected encoder: {enc}"

    synthetic_dataset = [
        {"id": "s01", "text": "Urgent invoice reset password link from external finance domain", "true_label": "phishing", "is_borderline": False},
        {"id": "s02", "text": "Spoofed SSO login alert requesting immediate MFA token entry", "true_label": "phishing", "is_borderline": False},
        {"id": "s03", "text": "Scheduled HR benefits portal reminder from unknown sender", "true_label": "phishing", "is_borderline": True},
        {"id": "s04", "text": "Unsigned ransomware binary spawned powershell encoded payload", "true_label": "malware", "is_borderline": False},
        {"id": "s05", "text": "Trojan dropper modified registry run key and beaconed out", "true_label": "malware", "is_borderline": False},
        {"id": "s06", "text": "Suspicious diagnostic utility archived logs to external host", "true_label": "malware", "is_borderline": True},
        {"id": "s07", "text": "Employee uploaded confidential customer spreadsheet to personal cloud", "true_label": "policy_violation", "is_borderline": False},
        {"id": "s08", "text": "Contractor bypassed VPN split tunnel policy with personal proxy", "true_label": "policy_violation", "is_borderline": False},
        {"id": "s09", "text": "Developer exported production database dump to unencrypted USB", "true_label": "policy_violation", "is_borderline": True},
        {"id": "s10", "text": "Routine nightly backup snapshot completed cleanly on storage node", "true_label": "benign_ops", "is_borderline": False},
        {"id": "s11", "text": "Scheduled TLS certificate renewal succeeded on ingress gateway", "true_label": "benign_ops", "is_borderline": False},
        {"id": "s12", "text": "Automated patch verification reboot finished within maintenance window", "true_label": "benign_ops", "is_borderline": True},
    ]

    before_texts = [
        "Urgent invoice reset password link external phishing credential harvest",
        "Spoofed SSO login alert phishing credential theft MFA token",
        "Routine nightly maintenance certificate renewal scheduled backup reminder",
        "Unsigned ransomware binary malware powershell encoded payload execution",
        "Trojan dropper malware registry run key beacon execution",
        "Employee uploaded confidential spreadsheet personal cloud policy violation",
        "Employee uploaded confidential customer spreadsheet personal cloud policy violation",
        "Contractor bypassed VPN policy violation personal proxy tunnel",
        "Developer exported database dump unencrypted USB policy violation",
        "Routine nightly backup snapshot completed cleanly storage maintenance",
        "Scheduled TLS certificate renewal succeeded ingress maintenance",
        "Automated patch verification reboot finished maintenance window",
    ]

    after_texts = [
        "Urgent invoice reset password link external phishing credential harvest",
        "Spoofed SSO login alert phishing credential theft MFA token",
        "Spoofed phishing credential harvest alert link urgent password reset",
        "Routine nightly backup snapshot completed cleanly storage maintenance",
        "Trojan dropper malware registry run key beacon execution",
        "Employee uploaded confidential spreadsheet personal cloud policy violation",
        "Employee uploaded confidential customer spreadsheet personal cloud policy violation",
        "Contractor bypassed VPN policy violation personal proxy tunnel",
        "Developer exported database dump unencrypted USB policy violation",
        "Routine nightly backup snapshot completed cleanly storage maintenance",
        "Scheduled TLS certificate renewal succeeded ingress maintenance",
        "Automated patch verification reboot finished maintenance window",
    ]

    tmp_path = os.path.join(os.getcwd(), "_tmp_ml_engine_selftest_dataset.json")
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(synthetic_dataset, f)

        result = compute_shift_coordinates(tmp_path, before_texts, after_texts)

        assert set(result.keys()) == {"metrics", "points"}
        metrics = result["metrics"]
        expected_metric_keys = {
            "encoder",
            "acc_before",
            "acc_after",
            "flipped_count",
            "corrected",
            "regressed",
            "avg_shift_distance",
            "pca_explained_variance",
        }
        assert set(metrics.keys()) == expected_metric_keys
        assert metrics["encoder"] == enc
        assert isinstance(metrics["acc_before"], float)
        assert isinstance(metrics["acc_after"], float)
        assert isinstance(metrics["flipped_count"], int)
        assert isinstance(metrics["corrected"], int)
        assert isinstance(metrics["regressed"], int)
        assert isinstance(metrics["avg_shift_distance"], float)
        assert isinstance(metrics["pca_explained_variance"], list) and len(metrics["pca_explained_variance"]) == 3
        assert all(isinstance(v, float) for v in metrics["pca_explained_variance"])

        points = result["points"]
        assert isinstance(points, list) and len(points) == 12

        expected_point_keys = {
            "id",
            "text",
            "true_label",
            "is_borderline",
            "before",
            "after",
            "moved_distance",
            "flipped",
            "outcome",
        }
        expected_coord_keys = {"x", "y", "z", "pred", "conf"}
        valid_outcomes = {"corrected", "regressed", "unchanged_correct", "unchanged_wrong"}

        seen_outcomes = set()
        for pt in points:
            assert set(pt.keys()) == expected_point_keys
            assert isinstance(pt["id"], str)
            assert isinstance(pt["text"], str)
            assert isinstance(pt["true_label"], str)
            assert isinstance(pt["is_borderline"], bool)
            assert isinstance(pt["moved_distance"], float)
            assert isinstance(pt["flipped"], bool)
            assert pt["outcome"] in valid_outcomes
            seen_outcomes.add(pt["outcome"])

            for side in ("before", "after"):
                vec = pt[side]
                assert set(vec.keys()) == expected_coord_keys
                assert isinstance(vec["x"], float)
                assert isinstance(vec["y"], float)
                assert isinstance(vec["z"], float)
                assert isinstance(vec["pred"], str)
                assert isinstance(vec["conf"], float)
                norm = float(np.sqrt(vec["x"] ** 2 + vec["y"] ** 2 + vec["z"] ** 2))
                assert norm <= 4.2 + 1e-6, f"Norm exceeded 4.2: {norm}"

        assert seen_outcomes == valid_outcomes, f"Expected all 4 outcomes, got {seen_outcomes}"
        assert metrics["flipped_count"] == sum(1 for p in points if p["flipped"])
        assert metrics["corrected"] == sum(1 for p in points if p["outcome"] == "corrected")
        assert metrics["regressed"] == sum(1 for p in points if p["outcome"] == "regressed")

        # Also explicitly assert _classify_outcome handles all 4 transitions
        assert _classify_outcome("phishing", "benign_ops", "phishing") == "corrected"
        assert _classify_outcome("phishing", "phishing", "benign_ops") == "regressed"
        assert _classify_outcome("phishing", "phishing", "phishing") == "unchanged_correct"
        assert _classify_outcome("phishing", "malware", "benign_ops") == "unchanged_wrong"

        print("PASS")
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
