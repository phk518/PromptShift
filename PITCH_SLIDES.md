# PromptShift — 3-Slide Hackathon Pitch

---

## Slide 1: Prompt Edits Reshape Downstream Geometry—Teams Ship Them Blind
- **The Pain:** In enterprise SOC triage, rewriting a system prompt from *Vague Triage* to *Strict Zero-Trust Policy* dramatically changes how ambiguous alerts get routed—yet engineers iterate in raw text logs without seeing which events drift or collide.
- **The Benchmark:** We curated `60` leak-free enterprise security events (`15` each across `phishing`, `malware`, `policy_violation`, `benign_ops`)—including `12` genuinely ambiguous `is_borderline` edge cases (e.g., an authorized scanner sweep under `CHG-4902`, or an MFA prompt during a live VPN migration).
- **Automated Hygiene:** Enforced by `validate_data.py` (`17–21` words/item, `0` literal class-label leaks, max pairwise similarity `0.4503 < 0.85`, deterministic IDs `s01`–`s60`) across `3` frozen SOC prompt-shift presets.

---

## Slide 2: Honest Architecture—Downstream Latent Geometry & Scientific Controls
- **What Actually Moves in 3D:** A **downstream neural encoder** (`all-MiniLM-L6-v2`, 384-dim → **locked 3D PCA** basis, or `TfidfVectorizer` fallback)—explicitly **not** the LLM's internal weights.
- **Clear Visual Semantics:** `boundary_membrane` is a **visual origin reference plane** anchored at the mean of `before` embeddings (not the 4-class `LogisticRegression` boundary); ambiguous points are flagged directly via `is_borderline`.
- **Rigorous, Disclosed Metrics:**
  - `acc_before` = in-sample accuracy; `acc_after` = **fixed `before`-trained probe** applied to shifted `after` points.
  - Because `transform_instruction` was **tuned on the 60-event synthetic eval set** and names domain concepts, the probe partly reads structured framing—so we cross-check with **resample checks, mismatched-prompt controls, and 5-fold CV**.
- **Zero-Hype Runtime Disclosure:** Explicit UI mode badges (`LIVE`, `CACHED`, `DEMO SNAPSHOT`, `OFFLINE FALLBACK`) guarantee fallback simulations are never quoted as measured results.

---

## Slide 3: Live Walkthrough & Production Takeaway
- **Step 1 — Pick a Preset:** Toggle `Vague Triage -> Strict Zero-Trust Policy` (or *Lenient Helpdesk -> Compliance Audit Mode* / *Alert Fatigue Filter -> Endpoint Threat Focus*) and verify the active mode badge (`LIVE` / `CACHED` / `DEMO SNAPSHOT`).
- **Step 2 — Inspect Borderline Shifts:** Spotlight `is_borderline` events (`s08` VPN-migration MFA push, `s30` approved vulnerability scan, `s51` home-GPU prototype) to watch how prompt policy pulls ambiguous alerts away from neighboring clusters.
- **Takeaway:** PromptShift turns prompt engineering from guesswork into an **auditable, visually grounded workflow**—letting AI & security teams inspect representation drift, validate controls, and catch borderline regressions before deploying prompt updates.
