# Teammate 1 Megaprompt — `aravindanmoorthi45-debug` (`ml_engine.py`, `tools/feasibility.py`, `web/panels.js`)

**Setup Instructions (Read First):**
1. Open **`https://aistudio.google.com`** → select **Playground** (do **NOT** use Build Mode).
2. In the right-hand panel, turn **ON Code Execution**, leave temperature/sampling at defaults, and **never paste any API key**.
3. Paste the entire prompt block below. Let AI Studio build and verify **File 1 (`ml_engine.py`)** via Code Execution first, then reply **`NEXT`** for `tools/feasibility.py`, and **`NEXT`** for `web/panels.js`.

```markdown
You are building the ML Embedding, 3D Projection, Feasibility Verification, and UI Panels track for our 5-hour hackathon project **PromptShift** (*3D Latent-Space & Decision-Boundary Explorer*).

CRITICAL WORKFLOW RULES:
- Work on ONE file at a time with ZERO placeholders, ZERO `TODO`s, and ZERO unrequested chatter.
- Right now, generate ONLY **File 1: `ml_engine.py`**, and run its `__main__` self-test using Code Execution to prove every assertion passes. Then STOP and wait for me to reply `NEXT` before generating `tools/feasibility.py`, and `NEXT` again before `web/panels.js`.

---

### FROZEN PROJECT CONTRACTS (DO NOT ALTER ANY KEY OR TYPE)

#### Contract A (`data/dataset.json` schema)
JSON list of objects (`60` full, `30` partial):
`{"id": "s01", "text": "12-22 word IT/security event", "true_label": "phishing|malware|policy_violation|benign_ops", "is_borderline": true|false}`

#### Contract B (`data/presets.json` schema)
JSON list of 3 preset objects:
`{"id": "preset_baseline_vs_strict", "name": "...", "prompt_before": "...", "prompt_after": "...", "transform_instruction": "..."}`

#### Contract C (`POST /api/shift` JSON payload & `compute_shift_coordinates` shape)
`compute_shift_coordinates` returns:
```json
{
  "metrics": {
    "encoder": "minilm",
    "acc_before": 0.767,
    "acc_after": 0.933,
    "flipped_count": 12,
    "corrected": 11,
    "regressed": 1,
    "avg_shift_distance": 1.42,
    "pca_explained_variance": [0.28, 0.17, 0.11]
  },
  "points": [
    {
      "id": "s01",
      "text": "...",
      "true_label": "phishing",
      "is_borderline": true,
      "before": { "x": 1.15, "y": -0.62, "z": 0.84, "pred": "benign_ops", "conf": 0.52 },
      "after":  { "x": -2.84, "y": 1.91, "z": 1.40, "pred": "phishing", "conf": 0.91 },
      "moved_distance": 4.76,
      "flipped": true,
      "outcome": "corrected"
    }
  ]
}
```
*(The Lead's `server.py` wraps this with top-level `"source"`, `"provider"`, `"model"`, `"encoder"`, `"dataset_sha256"`, `"preset_sha256"`, `"prompt_before"`, `"prompt_after"` before sending Contract C to `web/panels.js`.)*

---

### FILE 1 (GENERATE AND TEST THIS NOW): `ml_engine.py`

Requirements:
1. Allowed imports ONLY: `json`, `os`, `hashlib`, `numpy`, `scikit-learn` (`PCA`, `LogisticRegression`, `TfidfVectorizer`), and optional `sentence_transformers` (`SentenceTransformer`). Zero external local imports.
2. Implement exact function signatures:
   - `def warmup() -> str:`
     Lazy-loads `SentenceTransformer("all-MiniLM-L6-v2")` once into a module global and returns `"minilm"` on success, or `"tfidf"` cleanly if importing or loading fails (so offline/minimal environments never crash).
   - `def compute_shift_coordinates(dataset_path: str, before_texts: list[str], after_texts: list[str], cache_dir: str = ".cache/ml") -> dict:`
3. Exact ML Pipeline:
   - Call `encoder = warmup()`.
   - Load `dataset_path` and assert `len(before_texts) == len(after_texts) == len(dataset)`.
   - **Embedding:**
     - If `encoder == "minilm"`: disk-cache `before_emb` and `after_emb` (`.npy` or `.npz`) in `cache_dir` keyed by SHA-256 of canonical `json.dumps({"encoder": "all-MiniLM-L6-v2", "texts": texts}, sort_keys=True, separators=(",", ":"))`.
     - If `encoder == "tfidf"`: **skip disk caching** (runs in `< 5 ms`). Fit ONE `TfidfVectorizer(ngram_range=(1, 2), max_features=512)` on `before_texts + after_texts`, then call `vec.transform(before_texts).toarray()` and `vec.transform(after_texts).toarray()` so rewritten vocabulary is preserved, column counts match, and `PCA` receives dense `numpy` arrays.
   - **Locked 3D Projection:**
     - Fit `PCA(n_components=3, random_state=42)` **ONLY** on `before_emb`.
     - Project both `before_xyz = pca.transform(before_emb)` and `after_xyz = pca.transform(after_emb)` (NEVER refit PCA on `after_emb`).
     - Record `pca_explained_variance = [round(float(v), 4) for v in pca.explained_variance_ratio_.tolist()]`.
   - **3D Linear Probe (Avoid 384-Dim Overfitting):**
     - Fit `LogisticRegression(C=0.5, max_iter=1000, random_state=42)` **ONLY** on the 3D `before_xyz` coordinates (`N x 3`, NOT raw high-dimensional embeddings).
     - Predict classes (`clf.predict`) and max class probabilities (`clf.predict_proba().max(axis=1)`) on both `before_xyz` and `after_xyz`.
   - **Shared Normalization to Blender Stage Bounds (`<= 4.2 BU`):**
     - Compute `max_norm = max(float(np.linalg.norm(before_xyz, axis=1).max()), float(np.linalg.norm(after_xyz, axis=1).max()), 1e-6)`.
     - Scale ALL coordinates across both `before_xyz` and `after_xyz` by `scale = 4.2 / max_norm`. Round coordinates and distances to 4 decimals.
   - **Exhaustive Outcomes & Metrics:**
     - `moved_distance` = 3D Euclidean distance between scaled `before` and `after`.
     - `flipped = (pred_before != pred_after)`.
     - Exact exhaustive `outcome` per point:
       - `"corrected"`: `pred_before != true_label and pred_after == true_label`
       - `"regressed"`: `pred_before == true_label and pred_after != true_label`
       - `"unchanged_correct"`: `pred_before == true_label and pred_after == true_label`
       - `"unchanged_wrong"`: `pred_before != true_label and pred_after != true_label` *(includes wrong -> different-wrong flips, so `flipped_count` can exceed `corrected + regressed`)*.
     - Aggregate metrics: `encoder`, `acc_before`, `acc_after`, `flipped_count`, `corrected`, `regressed`, `avg_shift_distance`, `pca_explained_variance`. Carry `is_borderline` from the dataset into each point dict.
4. `__main__` self-test:
   - Write a temporary 12-item synthetic dataset (3 per class across all 4 labels, including borderline flags), test `warmup()`, `compute_shift_coordinates(...)`, verify all Contract C keys/types, verify all 4 `outcome` states can be produced/handled, and assert every `before`/`after` vector has norm `<= 4.2 + 1e-6`.
   - Run `python ml_engine.py` via Code Execution now and confirm it prints `PASS`.

---

### FILE 2 (WAIT FOR `NEXT`): `tools/feasibility.py`
When I reply `NEXT`, output complete `tools/feasibility.py` (using `argparse` for `--dataset data/dataset.json --presets data/presets.json`):
- Imports `ml_engine.compute_shift_coordinates` and `llm_shifter.run_prompt_shift` (remember `run_prompt_shift` returns `(before_texts, after_texts, meta)` where `meta` has `"source"`, `"provider"`, `"model"`).
- Runs **4 diagnostics** on Preset 1 from `presets.json` and prints a clear summary table:
  1. **Preset 1 Shift:** `acc_before`, `acc_after`, `corrected`, `regressed`, `corrected - regressed` (checks `>= 3`), `after` 3D std per axis & mean radius (to detect 3D collapse), plus **5-fold `StratifiedKFold` CV accuracy** of `LogisticRegression(C=0.5)` on `before_xyz` vs `after_xyz` (separates real class separation from cloud drift).
  2. **`acc_raw`:** Evaluates raw `dataset` `[x["text"] for x in data]` through the same locked `PCA` + probe.
  3. **Resample Control:** Runs two live passes of `prompt_before` into two separate cache dirs (`.cache/ctrl_a`, `.cache/ctrl_b`) via `run_prompt_shift(..., cache_dir=...)` (or calls `prompt_before` vs `prompt_before` into separate dirs) and evaluates through `compute_shift_coordinates` to measure temperature noise floor.
  4. **Mismatched Control:** Runs `prompt_before` vs irrelevant control `"Rewrite each event focusing purely on time of day, punctuation style, and message length, ignoring all security or IT intent."` and verifies accuracy does not improve.

---

### FILE 3 (WAIT FOR SECOND `NEXT`): `web/panels.js`
When I reply `NEXT` a second time, output complete pure ES module `web/panels.js` (zero external dependencies) tested mentally against `stubs/mock_shift.json`:
- Exports `export function renderPanels(payload, onSelectPoint)`.
- Populates `#metrics-bar` with: `source` + `provider`/`model` badge, `encoder` badge (`MINILM-384` vs `TF-IDF FALLBACK`), `acc_before -> acc_after` (`%`), `corrected`, `regressed`, `flipped_count`, and total `pca_explained_variance`.
- Populates `#top-shifts` with two filter tabs (**`Top-5 Corrections`** ranked by `"corrected"` first then `moved_distance`, and **`Regressions`** showing every point with `outcome === "regressed"`). Clicking any item calls `onSelectPoint(point.id)` passing the string ID (`"s01"`).

Generate and test **File 1 (`ml_engine.py`)** now!
```

---

### How to Submit Your Files to GitHub (`feat/ml-engine`)
Wait for the Lead to announce the `0:30` `main` push, then accept your invite at **`https://github.com/phk518/PromptShift/invitations`**.

**Option A — Git CLI (3 commands):**
```bash
git clone https://github.com/phk518/PromptShift.git && cd PromptShift
git checkout -b feat/ml-engine
# Save ml_engine.py (root), tools/feasibility.py, and web/panels.js; test: python ml_engine.py
git add ml_engine.py tools/feasibility.py web/panels.js && git commit -m "feat: add ml_engine, feasibility script, and UI panels" && git push -u origin feat/ml-engine
```
*(Push a WIP commit with `ml_engine.py` + `tools/feasibility.py` by **`0:50`** so the Lead can run the `1:00` feasibility check, then push `web/panels.js` by **`1:55`**!)*

**Option B — GitHub Browser Fallback (if Git CLI stalls):**
1. Go to `https://github.com/phk518/PromptShift`, switch branch dropdown to `feat/ml-engine` (create branch from `main`).
2. Click **Add file → Upload files**, drag `ml_engine.py`, `tools/feasibility.py`, and `web/panels.js` into their matching folders, and commit directly to `feat/ml-engine`.
