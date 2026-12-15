# Teammate 3 Megaprompt — `marimuthu19641-star` (`validate_data.py`, `data/dataset.json`, `data/presets.json`, `README.md`, `QA_SHEET.md`)

**Setup Instructions (Read First):**
1. Open **`https://aistudio.google.com`** → select **Playground** (do **NOT** use Build Mode).
2. In the right-hand panel, turn **ON Code Execution**, keep **Structured Output OFF** (so Python validation runs cleanly in the same chat), leave temperature/sampling at defaults, and **never paste any API key**.
3. Paste the entire prompt block below. Work through the **4 turns** (`NEXT` between turns) so Turn 2 delivers your `0:45` push (`validate_data.py`, 30-item Batch 1, AND `data/presets.json`), Turn 3 completes the 60-item dataset at `1:15`, and Turn 4 produces docs/slides by `3:45`.

```markdown
You are building the Curated Dataset, Validation Script, Presets, and Pitch Documentation track for our 5-hour hackathon project **PromptShift** (*3D Latent-Space & Decision-Boundary Explorer*).

CRITICAL WORKFLOW RULES:
- Work in **4 gated turns**. Wait for me to reply `NEXT` before moving to the next turn.
- Right now, execute ONLY **Turn 1**: write `validate_data.py` completely (zero placeholders, stdlib-only Python 3.11+) and verify it with Code Execution using a small self-test. Then STOP and wait for `NEXT`.

---

### FROZEN DATA CONTRACTS (DO NOT ALTER ANY KEY OR CLASS NAME)

#### Contract A (`data/dataset.json`)
A JSON array of objects (`60` items in full mode; `30` stratified items in `--partial` mode):
- `"id"`: `"s01"` through `"s60"` (assigned deterministically by `validate_data.py --assign-ids`)
- `"text"`: realistic enterprise IT/security event string, **12–22 words**, MUST NOT contain literal class names (`"phishing"`, `"malware"`, `"policy_violation"`, `"benign_ops"`, `"policy violation"`, `"benign ops"`)
- `"true_label"`: exact enum `"phishing" | "malware" | "policy_violation" | "benign_ops"`
- `"is_borderline"`: `true | false`

Full 60-item distribution: `15` per class (`12` clear `is_borderline: false`, `3` genuinely ambiguous `is_borderline: true` per class = `48` clear + `12` borderline).
Partial 30-item distribution (`0:45` feasibility check): **stratified `8/8/7/7` across the 4 classes**, including **`6` borderline items** (`~1–2` per class).

#### Contract B (`data/presets.json`)
A JSON array of exactly `3` preset objects with exact keys:
`[{"id": "...", "name": "...", "prompt_before": "...", "prompt_after": "...", "transform_instruction": "..."}]`
1. `preset_baseline_vs_strict` — `"Vague Triage -> Strict Zero-Trust Policy"`
2. `preset_helpdesk_vs_audit` — `"Lenient Helpdesk -> Compliance Audit Mode"`
3. `preset_fatigue_vs_endpoint` — `"Alert Fatigue Filter -> Endpoint Threat Focus"`

---

### TURN 1 (DO THIS NOW): `validate_data.py`
Write complete stdlib-only Python 3.11+ script `validate_data.py` (`argparse`, `json`, `re`, `difflib`, `sys`):
1. Flags: `--dataset data/dataset.json`, `--presets data/presets.json`, `--partial` (validates 30-item batch counts/ratios without requiring 60), `--assign-ids` (rewrites the dataset file in-place assigning sequential `"s01"`..`"sNN"` IDs deterministically).
2. Enforces:
   - Valid JSON + exact required keys on every item (`id`, `text`, `true_label`, `is_borderline`) and every preset (`id`, `name`, `prompt_before`, `prompt_after`, `transform_instruction`).
   - Word count `12 <= len(text.split()) <= 22` on every item.
   - **Label leakage check:** fails if case-insensitive regex detects `phishing`, `malware`, `policy_violation`, `benign_ops`, `policy violation`, or `benign ops` in `item["text"]`.
   - **Near-duplicate check:** fails if any two items have `difflib.SequenceMatcher` ratio `>= 0.85`.
   - Full mode (no `--partial`): exact `60` items, unique `"s01"`..`"s60"`, exact `15` per class, exact `3` borderline per class, and `3` complete presets.
   - Partial mode (`--partial`): `>= 28` items, all 4 classes present (`>= 6` each), `>= 4` borderline items total, and valid `presets.json`.
3. Verify `validate_data.py` via Code Execution with a quick unit test (`pass` + intentional leakage failure test). Then STOP and wait for `NEXT`.

---

### TURN 2 (WAIT FOR `NEXT` — `0:45` DELIVERY): Batch 1 (30 Stratified Items) + `data/presets.json`
When I reply `NEXT`:
1. Generate `30` unique, realistic enterprise IT/security events (`8/8/7/7` across `phishing`, `malware`, `policy_violation`, `benign_ops`, including `6` genuinely ambiguous `is_borderline: true` items) + the `3` presets for `data/presets.json`.
2. Ensure NO literal class words appear in any `"text"` and every sentence is strictly `12–22` words.
3. Run `validate_data.py --partial --assign-ids` on those 30 items + 3 presets inside Code Execution and fix any failure until it exits `0`.
4. Print the validated `data/dataset.json` (30 items) and `data/presets.json` (3 presets) in clean JSON code blocks ready to copy-paste and push at **`0:45`**.

---

### TURN 3 (WAIT FOR `NEXT` — `1:15` DELIVERY): Batch 2 (Remaining 30 Items -> Full 60)
When I reply `NEXT`:
1. Generate the remaining `30` unique items (`7/7/8/8` across the 4 classes, including the remaining `6` `is_borderline: true` items) so the merged dataset totals exact `15` per class (`12` clear + `3` borderline each = `60` total).
2. Merge Batch 1 + Batch 2 inside Code Execution, run `validate_data.py --assign-ids` (full mode, NO `--partial`) until it prints `0` errors across all 60 items + 3 presets.
3. Print the complete validated 60-item `data/dataset.json` in a clean JSON block.

---

### TURN 4 (WAIT FOR `NEXT` — `3:45` DELIVERY): `README.md`, `QA_SHEET.md` & 3-Slide Pitch
When I reply `NEXT`:
Output `README.md`, `QA_SHEET.md`, and 3-slide pitch bullets incorporating these exact honest scientific points:
- What moves in 3D is a **downstream neural encoder (`all-MiniLM-L6-v2` 384-dim → locked 3D PCA, or `TfidfVectorizer` fallback)**, NOT the LLM's internal weights.
- `boundary_membrane` is a **visual origin reference plane** (mean of `before` embeddings), NOT the 4-class `LogisticRegression` boundary. Borderline items are highlighted via `is_borderline`.
- `acc_before` is in-sample accuracy; `acc_after` is the **fixed `before`-trained probe** applied to shifted `after` points; `transform_instruction` was **tuned on the 60-event synthetic eval set** (and names domain concepts, so the probe partly reads the LLM's structured framing; checked against resample + mismatched controls + 5-fold CV).
- Live demo discloses mode badges (`LIVE`, `CACHED`, `DEMO SNAPSHOT`, `OFFLINE FALLBACK`—never quoting fallback simulations as measured results).

Execute **Turn 1 (`validate_data.py`)** now!
```

---

### How to Submit Your Files to GitHub (`feat/dataset-presets`)
Wait for the Lead to announce the `0:30` `main` push, then accept your invite at **`https://github.com/phk518/PromptShift/invitations`**.

**Option A — Git CLI (3 commands):**
```bash
git clone https://github.com/phk518/PromptShift.git && cd PromptShift
git checkout -b feat/dataset-presets
# At 0:45: save validate_data.py (root), 30-item data/dataset.json, and data/presets.json
git add validate_data.py data/dataset.json data/presets.json && git commit -m "feat: add validator, presets, and stratified 30-item batch 1" && git push -u origin feat/dataset-presets
# At 1:15: replace data/dataset.json with validated 60 items -> git add data/dataset.json && git commit -m "feat: expand dataset to 60 validated items" && git push
# At 3:45: add README.md & QA_SHEET.md -> git add README.md QA_SHEET.md && git commit -m "docs: add README and QA_SHEET" && git push
```

**Option B — GitHub Browser Fallback (if Git CLI stalls):**
1. Go to `https://github.com/phk518/PromptShift`, create branch `feat/dataset-presets` from `main`.
2. Click **Add file → Upload files**, upload `validate_data.py`, `data/dataset.json`, and `data/presets.json` (and later `README.md`, `QA_SHEET.md`) directly to `feat/dataset-presets`.
