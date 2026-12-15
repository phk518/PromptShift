# PromptShift — Judge Q&A Sheet

Concise, technically honest answers for hackathon judges and technical reviewers.

---

### 1. "Are those moving 3D points showing the LLM's internal weights or latent activations changing?"
**No.** What moves in 3D is a **downstream neural encoder**—specifically `all-MiniLM-L6-v2` (384-dim embeddings) projected through a **locked 3D PCA** basis fitted on the `before` embeddings (with a `TfidfVectorizer` fallback when the neural model is unavailable). We are measuring how an LLM's prompt-conditioned text reframing shifts the geometry of events inside a fixed downstream representation space, **not** mutating or inspecting the LLM's internal weights.

### 2. "Is the translucent plane (`boundary_membrane`) the 4-class `LogisticRegression` decision boundary?"
**No.** `boundary_membrane` is strictly a **visual origin reference plane** centered on the mean of the `before` embeddings to give viewers spatial orientation as points translate in 3D. A 4-class `LogisticRegression` classifier partitions space into four multi-planar regions rather than a single flat divider. To inspect real ambiguity, PromptShift highlights the `12` curated ambiguous events (`3` per class) using each item's `is_borderline` flag (e.g., `s08` MFA push during an office VPN migration, `s30` authorized vulnerability scanner sweep, `s51` scrubbed dataset exported to a home GPU).

### 3. "Isn't `acc_before` vs. `acc_after` inflated or circular if the prompt describes the four security domains?"
**Yes, partly—and we disclose that explicitly.**
- `acc_before` is **in-sample** accuracy of the 4-class `LogisticRegression(C=0.5)` probe fit strictly on the **3D PCA `before` coordinates** (`60 × 3`, not raw 384-dim vectors, to prevent overfitting).
- `acc_after` applies that **fixed `before`-trained 3D probe** to the shifted `after` points (it is not retrained on `after`).
- Because `transform_instruction` was **tuned on the 60-event synthetic eval set** and names domain concepts, the probe partly reads the LLM's structured framing rather than purely latent discovery.
- To separate genuine signal from framing artifacts, we verify results with **5-fold cross-validation**, **resample checks**, and **mismatched-prompt controls** (confirming that an irrelevant or mismatched instruction does not produce the same alignment).

### 4. "How did you prevent data leakage or repetitive templates in the 60-event dataset?"
Every change to `data/dataset.json` and `data/presets.json` is gated by our stdlib-only validator `validate_data.py`:
- **Zero literal label leakage:** Fails if case-insensitive regex matches `phishing`, `malware`, `policy_violation`, `benign_ops`, `policy violation`, or `benign ops` anywhere in `item["text"]`.
- **Length normalization:** Enforces `12–22` words per event (actual dataset spans `17–21` words) so length alone cannot separate classes.
- **Anti-template diversity:** Pairwise `difflib.SequenceMatcher` must stay `< 0.85` across all `1,770` pairs (actual max similarity across all 60 items is `0.4503`).
- **Exact stratification:** Enforces exact `15` items per class with exact `3` borderline items per class (`48` clear + `12` borderline) and deterministic IDs `s01`–`s60`.

### 5. "How do we know whether what we're seeing on screen right now is live or mocked?"
PromptShift displays an unmistakable runtime mode badge at all times:
- **`LIVE`**: Fresh LLM transformation + live downstream embedding projection.
- **`CACHED`**: Stored response from an earlier verified live run for the same preset.
- **`DEMO SNAPSHOT`**: Precomputed, audited benchmark run packaged for conference-Wi-Fi resilience.
- **`OFFLINE FALLBACK`**: Deterministic local simulation strictly for UI continuity—**never** cited or reported as measured scientific results.

### 6. "Why focus on enterprise IT/security triage with these three presets?"
SOC triage is a textbook domain where the *same* telemetry string triggers completely different operational playbooks depending on prompt framing (credential defense vs. endpoint containment vs. GRC compliance vs. routine change ops). Our three frozen presets—*Vague Triage -> Strict Zero-Trust Policy*, *Lenient Helpdesk -> Compliance Audit Mode*, and *Alert Fatigue Filter -> Endpoint Threat Focus*—mirror real shifts security teams make when hardening triage prompts.
