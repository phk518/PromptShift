# PromptShift — 3D Latent-Space & Decision-Boundary Explorer

**PromptShift** is an interactive diagnostic tool for inspecting how prompt-policy changes reorganize enterprise IT and security events inside a locked 3D downstream representation space. Built for rapid SOC prompt engineering and auditability, it pairs a curated 60-event benchmark (`48` clear + `12` genuinely ambiguous borderline cases) with three realistic prompt-shift presets and strict automated data validation.

---

## Repository Assets (Data & Validation Track)

| Path | Description |
| :--- | :--- |
| `data/dataset.json` | 60 validated enterprise IT/security events (`s01`–`s60`): exact `15` per class across `phishing`, `malware`, `policy_violation`, and `benign_ops` (`12` clear + `3` borderline each). |
| `data/presets.json` | 3 frozen prompt-shift presets (`preset_baseline_vs_strict`, `preset_helpdesk_vs_audit`, `preset_fatigue_vs_endpoint`). |
| `validate_data.py` | Stdlib-only Python 3.11+ validator enforcing schema contracts, word-count bounds (`12–22` words), zero literal label leakage, near-duplicate rejection (`SequenceMatcher < 0.85`), class/borderline balance, and deterministic `--assign-ids`. |
| `QA_SHEET.md` | Judge Q&A reference covering representation math, probe interpretation, controls, and demo transparency. |
| `PITCH_SLIDES.md` | 3-slide hackathon pitch deck bullets and live demo narrative. |

---

## Quickstart: Data Validation

Requires Python 3.11+ (standard library only, zero third-party dependencies):

```bash
# Full 60-item contract validation + deterministic sequential ID assignment
python3 validate_data.py --assign-ids

# Partial 30-item feasibility batch validation
python3 validate_data.py --partial --assign-ids
```

**Current validated dataset profile (`data/dataset.json` + `data/presets.json`):**
- **Total events:** `60` (`15` per class; `48` clear + `12` borderline)
- **Word-count range:** `17–21` words (strictly inside `[12, 22]`)
- **Label leakage:** `0` matches against case-insensitive regex (`phishing`, `malware`, `policy_violation`, `benign_ops`, `policy violation`, `benign ops`)
- **Max pairwise text similarity:** `0.4503` (well below the `0.85` near-duplicate ceiling)
- **Presets:** `3` complete Contract B entries

---

## Frozen Presets (`data/presets.json`)

1. **`preset_baseline_vs_strict`** — *Vague Triage -> Strict Zero-Trust Policy*
2. **`preset_helpdesk_vs_audit`** — *Lenient Helpdesk -> Compliance Audit Mode*
3. **`preset_fatigue_vs_endpoint`** — *Alert Fatigue Filter -> Endpoint Threat Focus*

---

## Scientific & Methodological Transparency

PromptShift is designed for honest scientific communication rather than black-box hype:

1. **Downstream Encoder Motion, Not LLM Weights:**
   What moves in the 3D viewport is a **downstream neural encoder** (`all-MiniLM-L6-v2`, 384-dim embeddings projected onto a **locked 3D PCA** basis fit on the `before` manifold, or a `TfidfVectorizer` fallback when the neural encoder is unavailable)—**not** the LLM's internal weights or hidden-layer activations.
2. **Reference Plane vs. Classifier Boundary (`boundary_membrane`):**
   `boundary_membrane` is a **visual origin reference plane** positioned at the mean of the `before` embeddings to anchor 3D depth perception—**not** the 4-class `LogisticRegression` decision boundary. Genuinely ambiguous events are explicitly highlighted via the dataset's `is_borderline` metadata flag.
3. **Probe Metrics & Framing Controls (`acc_before` / `acc_after`):**
   - `acc_before` is the **in-sample accuracy** of a 4-class `LogisticRegression` probe fit on the `before` representations.
   - `acc_after` evaluates that **same fixed `before`-trained probe** on the shifted `after` representations.
   - Because `transform_instruction` was **tuned on the 60-event synthetic eval set** and explicitly names domain concepts, the probe partly reflects the LLM's structured framing. Reported shifts are therefore cross-checked against **resample checks**, **mismatched-prompt negative controls**, and **5-fold cross-validation**.
4. **Live Demo Mode Badges:**
   The UI always discloses the active execution source with explicit mode badges:
   - `LIVE` — real-time model rewrite + encoder projection
   - `CACHED` — deterministic replay of a prior live API response
   - `DEMO SNAPSHOT` — precomputed verified benchmark snapshot
   - `OFFLINE FALLBACK` — local continuity simulation (explicitly labeled and **never** quoted as measured experimental results)
