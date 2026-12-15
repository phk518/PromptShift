# Lead Megaprompt — Antigravity + Blender 3.6.23 MCP (`phk518/PromptShift`)

> **How to use:** Paste everything inside the prompt block below into **Antigravity** at Hour `0:00` once you are ready to start building.

```markdown
Begin Hour 0:00 execution of **PromptShift** (*3D Latent-Space & Decision-Boundary Explorer*) in `c:\Users\PHK\Documents\CyberSecurity\promptshift` following our Locked Final Spec. Do NOT touch or commit placeholder files for `ml_engine.py`, `llm_shifter.py`, `data/dataset.json`, or `data/presets.json` on `main` (keep Lead test mocks in `stubs/` so teammate branch merges have zero add/add conflicts).

---

### Phase 1 — Minute 0:00–0:30 Checks, Git Setup & Offline Prep
Execute in this exact order (start background downloads/probes first):

1. **Background Downloads & API Probes (launch first):**
   - Cache `SentenceTransformer("all-MiniLM-L6-v2")` locally and verify `HF_HUB_OFFLINE=1` loads cleanly afterwards (note `TfidfVectorizer` fallback readiness if download fails).
   - Run a 1-call probe on Groq `https://api.groq.com/openai/v1/chat/completions` using `GROQ_API_KEY` (or `OPENAI_API_KEY`), `"User-Agent": "PromptShift/1.0"`, `"model": "openai/gpt-oss-20b"`, `"reasoning_effort": "low"`, `"include_reasoning": false`, `"max_completion_tokens": 2000`, `"temperature": 0.2`, and `"response_format": {"type": "json_object"}` (do NOT pass `"reasoning_format"`). Log exact `usage` (`prompt_tokens`, `completion_tokens`, `total_tokens`) and `x-ratelimit-remaining-tokens` / `x-ratelimit-reset-tokens` headers to calibrate UI wait estimates.
   - If `GEMINI_API_KEY` is set in env, run a 1-call probe on `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent` via `x-goog-api-key` header (no deprecated `temperature`/`top_p`/`top_k`).

2. **Secret Scan, Scaffold & Vendored Three.js:**
   - Scan existing working tree AND git history (`git log --all -p -S gsk_` and `git log --all -p -S AIza` if `.git` exists) for leaked keys before pushing anything.
   - Create/verify `.gitignore` excluding `.cache/`, `.env`, `__pycache__/`, `*.pyc`, `runs/`, and `node_modules/`.
   - Create `requirements.txt` (`fastapi`, `uvicorn`, `numpy`, `scikit-learn`, `sentence-transformers`).
   - Vendor a pinned Three.js release (`r171+`, e.g., via `npm pack three@<version>`) preserving the package subfolder layout under `web/vendor/three/`:
     - `build/three.module.js`
     - `build/three.core.js`
     - `examples/jsm/controls/OrbitControls.js`
     - `examples/jsm/loaders/GLTFLoader.js`
     - `examples/jsm/utils/BufferGeometryUtils.js`
     - `examples/jsm/environments/RoomEnvironment.js`
   - Create `stubs/mock_shift.json` matching **Contract C** below, explicitly containing: all 4 `outcome` values (`"corrected"`, `"regressed"`, `"unchanged_correct"`, `"unchanged_wrong"`), both `is_borderline` states (`true`/`false`), `source`, `provider`, `model`, `encoder`, `dataset_sha256`, `preset_sha256`, and `pca_explained_variance`.
   - Create minimal `web/index.html` containing:
     - Dual importmap:
       ```html
       <script type="importmap">
         {
           "imports": {
             "three": "./vendor/three/build/three.module.js",
             "three/addons/": "./vendor/three/examples/jsm/"
           }
         }
       </script>
       ```
     - `#metrics-bar`, `#top-shifts`, a Shift button disabled while loading, a Loading + Elapsed Timer indicator, Source+Provider/Model badge, and Encoder badge (`MINILM-384` vs `TF-IDF FALLBACK`).

3. **GitHub Remote & Collaborator Invites (`phk518/PromptShift`) — push by `0:30`:**
   - Ensure `origin` points to `https://github.com/phk518/PromptShift.git` and push `main` (containing `.gitignore`, `requirements.txt`, `stubs/mock_shift.json`, `web/index.html`, `web/vendor/three/`, and existing non-secret scaffold) BEFORE teammates clone.
   - Invite teammates with `push` access via `gh` CLI (if `gh` fails/unauthenticated, print the exact commands):
     - `gh api --method PUT repos/phk518/PromptShift/collaborators/aravindanmoorthi45-debug -f permission=push`
     - `gh api --method PUT repos/phk518/PromptShift/collaborators/kishorekamarajnpg-web -f permission=push`
     - `gh api --method PUT repos/phk518/PromptShift/collaborators/marimuthu19641-star -f permission=push`

4. **Blender 3.6.23 MCP Check:**
   - Run `get_addon_status` and report exact Blender connection status.

---

### Phase 2 — Minute 0:30–1:15 Blender Stage & `0:55–1:00` Feasibility Gate
1. **Build & Export `blender/build_stage.py` -> `web/assets/promptshift_stage.glb` (Cut Rule at `1:15`):**
   - Set `scene.view_settings.view_transform = 'Filmic'`. Guard ALL `Principled BSDF` socket writes with `if name in bsdf.inputs:` using Blender 3.6 socket names (`'Base Color'`, `'Metallic'`, `'Specular'`, `'Roughness'`, `'Alpha'`, `'Emission'`, `'Emission Strength'`). Keep total mesh budget `< 8,000` tris.
   - Build 5 named objects centered at `(0, 0, 0)`:
     1. `stage_cage`: Brushed-titanium equatorial ring (`r = 5.2 BU`), two perpendicular meridian arcs, and origin crosshairs (`Metallic = 0.88`, `Roughness = 0.34`, `Base Color = (0.08, 0.10, 0.14, 1.0)`).
     2. `boundary_membrane`: Curved `8.4 x 8.4 BU` (`24 x 24` grid) translucent origin reference plane with `mat.blend_method = 'BLEND'` and `'Alpha': 0.22` before export.
     3. `node_crystal`: Beveled octahedron (`r = 0.11 BU`, `< 120` tris) at `(0, 0, 0)` with **pure white `Base Color = (1.0, 1.0, 1.0, 1.0)`** so `InstancedMesh.setColorAt()` multiplies class colors cleanly.
     4. `node_beacon`: Thin torus ring (`r = 0.20 BU`, `< 180` tris) at `(0, 0, 0)`.
     5. `trail_arrow`: Low-poly cone (`length = 0.18 BU`, `< 64` tris) pointing along **Blender `+Z`** (default `primitive_cone_add`) so `export_yup=True` exports it pointing directly along **Three.js `+Y`** with zero `rotateX` fixup.
   - Export via `bpy.ops.export_scene.gltf(..., export_format="GLB", export_yup=True, export_apply=True, export_draco_mesh_compression_enable=False)`.
   - Verify bounds, triangle count, and viewport render via `get_scene_info` and `look`.
   - **Hard `1:15` Cut Rule:** If Blender MCP is offline or `promptshift_stage.glb` is not verified by `1:15`, switch immediately to procedural Three.js geometry in `web/app.js`.

2. **Feasibility Check (`0:55–1:00`):**
   - Pull teammates' `0:45`/`0:50` WIP branches (`feat/dataset-presets` with 30 stratified items + `data/presets.json`, `feat/ml-engine` with `ml_engine.py` + `tools/feasibility.py`, `feat/llm-shifter` with `llm_shifter.py`) into a local scratch branch:
     ```bash
     git fetch origin
     git checkout -b scratch/feasibility main
     git merge origin/feat/ml-engine origin/feat/llm-shifter origin/feat/dataset-presets
     python tools/feasibility.py --dataset data/dataset.json --presets data/presets.json
     ```
   - Verify `corrected - regressed >= 3`, 3D `after` spread, `acc_raw`, 5-fold CV, resample control, and mismatched control. Report exact numbers and return to `main`.

---

### Phase 3 — Minute 1:15–2:00 `server.py` & `web/app.js`, then `2:00` Merge & `2:30` Cache Warm
1. **`server.py` (FastAPI + Uvicorn, bound strictly to `127.0.0.1:8000`):**
   - Add `mimetypes.add_type("application/javascript", ".js")` at startup (Windows ES module fix).
   - Call `ml_engine.warmup()` on startup (respecting `HF_HUB_OFFLINE=1` when cached).
   - Declare `@app.get("/api/presets")` and `@app.post("/api/shift")` **BEFORE** `app.mount("/", StaticFiles(directory="web", html=True))`.
   - Define `def shift_endpoint(req: ShiftRequest)` as a **plain `def`** (not `async def`) guarded by `shift_lock.acquire(blocking=False)` -> return **HTTP `409`** if already locked.
   - Pass ONLY `[{"id": x["id"], "text": x["text"]}]` to `llm_shifter.run_prompt_shift(...)` (never leak `true_label` or `is_borderline`).
   - Compute canonical `dataset_sha256` and `preset_sha256` from `json.dumps(parsed_obj, sort_keys=True, separators=(",", ":"))` (never raw file bytes).
   - **Textarea-safe & instant `demo_snapshot.json` failover:**
     - Define `is_unmodified_preset`: `req.preset_id` is set AND each of `req.prompt_before`, `req.prompt_after`, `req.transform_instruction` is **either `None` OR equal to the preset's exact string**.
     - Check snapshot **before** running `ml_engine`: if `is_unmodified_preset` AND (`os.environ.get("PROMPTSHIFT_SNAPSHOT_MODE") == "1"` OR `req.prefer_snapshot` OR `llm_shifter` returns `source == "fallback"`), load `data/demo_snapshot.json` for `req.preset_id`. If `dataset_sha256` and `preset_sha256` match, return that stored payload with **`"source": "snapshot"`, `"provider": "snapshot"`, and `"model": "snapshot"`** overwritten consistently. Otherwise run `ml_engine.compute_shift_coordinates(...)` (and for modified/custom prompts that hit offline fallback, never serve `demo_snapshot.json`).

2. **`web/app.js` (Three.js):**
   - Configure `renderer.toneMapping = THREE.ACESFilmicToneMapping` and `renderer.outputColorSpace = THREE.SRGBColorSpace`.
   - Add `PMREMGenerator` + `RoomEnvironment` (`three/addons/environments/RoomEnvironment.js`) + directional key/rim lights so `stage_cage` gleams instead of rendering black.
   - On `boundary_membrane`, set `material.transparent = true` and `material.depthWrite = false`.
   - Load `assets/promptshift_stage.glb` (or procedural Three.js cage fallback); assert `node_crystal`, `node_beacon`, and `trail_arrow` exist (throw loudly if missing), clone into `InstancedMesh` pools, and set `.visible = false` / detach templates from `gltf.scene`.
   - Highlight `point.is_borderline` nodes, animate `before -> after` (`1.4s` `easeInOutCubic`), orient `trail_arrow` with `quaternion.setFromUnitVectors(UP, dir)`, render `LineSegments` trails, wire `web/panels.js` (`onSelectPoint(point.id)`), and enforce button disable + `409` handling.

3. **`2:00` Main Merge & `2:30` Snapshot Warm:**
   - At `2:00`:
     ```bash
     git checkout main
     git fetch origin && git merge origin/feat/ml-engine origin/feat/llm-shifter origin/feat/dataset-presets
     ```
   - Freeze `data/dataset.json` and `data/presets.json` at `2:30`.
   - Start server under `$env:PROMPTSHIFT_DEADLINE_S="240"`, run `python tools/warm_cache.py` locally to warm `.cache/llm` and write `data/demo_snapshot.json` (Groq-only), commit `data/demo_snapshot.json`, then restart server on default `90s` deadline.

---

### Frozen Contract C Reference (Keep Identical Across All Modules)
- **Request:** `{"preset_id": str|null, "prompt_before": str|null, "prompt_after": str|null, "transform_instruction": str|null, "prefer_snapshot": bool}`
- **Response:**
  `{"source": "live|cache|fallback|snapshot", "provider": "groq|gemini|fallback|snapshot", "model": str, "encoder": "minilm|tfidf", "dataset_sha256": str, "preset_sha256": str, "prompt_before": str, "prompt_after": str, "metrics": {"encoder": str, "acc_before": float, "acc_after": float, "flipped_count": int, "corrected": int, "regressed": int, "avg_shift_distance": float, "pca_explained_variance": [float, float, float]}, "points": [{"id": str, "text": str, "true_label": str, "is_borderline": bool, "before": {"x": float, "y": float, "z": float, "pred": str, "conf": float}, "after": {"x": float, "y": float, "z": float, "pred": str, "conf": float}, "moved_distance": float, "flipped": bool, "outcome": "corrected|regressed|unchanged_correct|unchanged_wrong"}]}`
```
