const STYLE_ID = "promptshift-panels-styles";

function ensureStyles() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) {
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .ps-metrics-wrap {
      grid-column: 1 / -1;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      width: 100%;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-variant-numeric: tabular-nums;
      color: #e2e8f0;
    }
    .ps-badge-group {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .ps-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      border-radius: 4px;
      font-family: ui-monospace, monospace;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: #0a0e16;
      color: #cbd5e1;
      white-space: nowrap;
    }
    .ps-badge-source {
      border-color: rgba(56, 189, 248, 0.35);
      background: rgba(14, 116, 144, 0.22);
      color: #7dd3fc;
    }
    .ps-badge-minilm {
      border-color: rgba(52, 211, 153, 0.4);
      background: rgba(6, 95, 70, 0.28);
      color: #6ee7b7;
    }
    .ps-badge-tfidf {
      border-color: rgba(251, 191, 36, 0.45);
      background: rgba(146, 64, 14, 0.28);
      color: #fcd34d;
    }
    .ps-stat-pill {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px;
      border-radius: 6px;
      background: #0a0e16;
      border: 1px solid rgba(148, 163, 184, 0.18);
      font-size: 12px;
    }
    .ps-stat-pill-wide {
      grid-column: 1 / -1;
    }
    .ps-stat-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #94a3b8;
    }
    .ps-stat-value {
      font-family: ui-monospace, monospace;
      font-size: 14px;
      font-weight: 700;
      color: #f8fafc;
    }
    .ps-val-good { color: #34d399; }
    .ps-val-bad { color: #f87171; }
    .ps-val-muted { color: #cbd5e1; }

    .ps-shifts-wrap {
      display: flex;
      flex-direction: column;
      gap: 10px;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-variant-numeric: tabular-nums;
      color: #e2e8f0;
    }
    .ps-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 3px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.8);
      border: 1px solid rgba(148, 163, 184, 0.2);
    }
    .ps-tab {
      appearance: none;
      border: 0;
      border-radius: 6px;
      padding: 6px 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      background: transparent;
      color: #94a3b8;
      transition: background 140ms ease, color 140ms ease;
    }
    .ps-tab:hover {
      color: #f1f5f9;
      background: rgba(51, 65, 85, 0.45);
    }
    .ps-tab[aria-selected="true"] {
      background: rgba(56, 189, 248, 0.2);
      color: #e0f2fe;
      box-shadow: inset 0 0 0 1px rgba(56, 189, 248, 0.4);
    }
    .ps-shift-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ps-shift-item {
      appearance: none;
      width: 100%;
      text-align: left;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.2);
      background: rgba(15, 23, 42, 0.72);
      color: #e2e8f0;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: border-color 140ms ease, background 140ms ease, transform 100ms ease;
    }
    .ps-shift-item:hover {
      border-color: rgba(56, 189, 248, 0.5);
      background: rgba(30, 41, 59, 0.88);
    }
    .ps-shift-item[data-selected="true"] {
      border-color: #38bdf8;
      background: rgba(14, 116, 144, 0.25);
      box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35);
    }
    .ps-shift-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
    }
    .ps-shift-id-row {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      color: #f8fafc;
    }
    .ps-outcome-tag {
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .ps-outcome-corrected {
      background: rgba(16, 185, 129, 0.22);
      color: #6ee7b7;
      border: 1px solid rgba(16, 185, 129, 0.4);
    }
    .ps-outcome-regressed {
      background: rgba(239, 68, 68, 0.22);
      color: #fca5a5;
      border: 1px solid rgba(239, 68, 68, 0.4);
    }
    .ps-outcome-unchanged_correct,
    .ps-outcome-unchanged_wrong {
      background: rgba(100, 116, 139, 0.25);
      color: #cbd5e1;
      border: 1px solid rgba(148, 163, 184, 0.3);
    }
    .ps-borderline-tag {
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 600;
      background: rgba(245, 158, 11, 0.2);
      color: #fcd34d;
      border: 1px solid rgba(245, 158, 11, 0.35);
    }
    .ps-dist {
      font-size: 11px;
      font-weight: 600;
      color: #7dd3fc;
      white-space: nowrap;
    }
    .ps-shift-pred {
      font-size: 11px;
      color: #94a3b8;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .ps-shift-text {
      font-size: 12px;
      line-height: 1.4;
      color: #cbd5e1;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .ps-empty {
      padding: 14px 12px;
      border-radius: 8px;
      border: 1px dashed rgba(148, 163, 184, 0.25);
      color: #94a3b8;
      font-size: 12px;
      text-align: center;
    }
  `;
  document.head.appendChild(style);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

function formatPct(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "0.0%";
  }
  return `${(num * 100).toFixed(1)}%`;
}

function makeStatPill(label, value, valueClass = "ps-stat-value", title = "") {
  const pill = el("div", "ps-stat-pill");
  if (title) {
    pill.title = title;
  }
  pill.appendChild(el("span", "ps-stat-label", label));
  pill.appendChild(el("span", `ps-stat-value ${valueClass}`.trim(), value));
  return pill;
}

function renderMetricsBar(container, payload) {
  if (!container) {
    return;
  }
  const metrics = payload?.metrics ?? {};
  const source = payload?.source ?? "unknown";
  const provider = payload?.provider ?? "unknown";
  const model = payload?.model ?? "unknown";
  const encoderRaw = String(payload?.encoder ?? metrics?.encoder ?? "tfidf").toLowerCase();
  const isMiniLM = encoderRaw === "minilm";

  const accBefore = Number(metrics.acc_before ?? 0);
  const accAfter = Number(metrics.acc_after ?? 0);
  const accDelta = (accAfter - accBefore) * 100;
  const deltaSign = accDelta >= 0 ? "+" : "";

  const corrected = Number(metrics.corrected ?? 0);
  const regressed = Number(metrics.regressed ?? 0);
  const flippedCount = Number(metrics.flipped_count ?? 0);

  const pcaArr = Array.isArray(metrics.pca_explained_variance)
    ? metrics.pca_explained_variance
    : [];
  const pcaTotal = pcaArr.reduce((sum, v) => sum + Number(v || 0), 0);
  const pcaBreakdown = pcaArr
    .map((v, idx) => `PC${idx + 1}: ${(Number(v || 0) * 100).toFixed(1)}%`)
    .join(" · ");

  const wrap = el("div", "ps-metrics-wrap");

  const badges = el("div", "ps-badge-group");
  badges.appendChild(
    el("span", "ps-badge ps-badge-source", `${source} · ${provider}/${model}`)
  );
  badges.appendChild(
    el(
      "span",
      `ps-badge ${isMiniLM ? "ps-badge-minilm" : "ps-badge-tfidf"}`,
      isMiniLM ? "MINILM-384" : "TF-IDF FALLBACK"
    )
  );
  wrap.appendChild(badges);

  const accPill = makeStatPill(
    "Accuracy",
    `${formatPct(accBefore)} -> ${formatPct(accAfter)} (${deltaSign}${accDelta.toFixed(1)}%)`,
    accAfter >= accBefore ? "ps-val-good" : "ps-val-bad"
  );
  accPill.classList.add("ps-stat-pill-wide");
  wrap.appendChild(accPill);
  wrap.appendChild(makeStatPill("Corrected", String(corrected), "ps-val-good"));
  wrap.appendChild(
    makeStatPill("Regressed", String(regressed), regressed > 0 ? "ps-val-bad" : "ps-val-muted")
  );
  wrap.appendChild(makeStatPill("Flipped", String(flippedCount), "ps-val-muted"));
  wrap.appendChild(
    makeStatPill("PCA Var", formatPct(pcaTotal), "ps-val-muted", pcaBreakdown)
  );

  container.replaceChildren(wrap);

  if (typeof document !== "undefined") {
    const srcBadge = document.getElementById("badge-source");
    if (srcBadge) {
      srcBadge.textContent = `SOURCE: ${String(source).toUpperCase()}`;
      srcBadge.className = `badge ${String(source).toLowerCase() === "live" ? "live" : "fallback"}`;
    }
    const pmBadge = document.getElementById("badge-provider-model");
    if (pmBadge) {
      pmBadge.textContent = `PROVIDER: ${String(provider).toUpperCase()} / ${model}`;
    }
    const encBadge = document.getElementById("badge-encoder");
    if (encBadge) {
      encBadge.textContent = `ENCODER: ${isMiniLM ? "MINILM-384" : "TF-IDF FALLBACK"}`;
    }
  }
}

function getRankedCorrections(points) {
  return [...points]
    .sort((a, b) => {
      const aCorr = a?.outcome === "corrected" ? 1 : 0;
      const bCorr = b?.outcome === "corrected" ? 1 : 0;
      if (bCorr !== aCorr) {
        return bCorr - aCorr;
      }
      return Number(b?.moved_distance ?? 0) - Number(a?.moved_distance ?? 0);
    })
    .slice(0, 5);
}

function getRegressions(points) {
  return points
    .filter((p) => p?.outcome === "regressed")
    .sort((a, b) => Number(b?.moved_distance ?? 0) - Number(a?.moved_distance ?? 0));
}

function renderShiftList(listEl, items, emptyMessage, selectedId, onSelectPoint) {
  if (!items.length) {
    listEl.replaceChildren(el("div", "ps-empty", emptyMessage));
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const point of items) {
    const pointId = String(point?.id ?? "");
    const outcome = String(point?.outcome ?? "unchanged_wrong");
    const beforePred = String(point?.before?.pred ?? "?");
    const afterPred = String(point?.after?.pred ?? "?");
    const trueLabel = String(point?.true_label ?? "?");
    const dist = Number(point?.moved_distance ?? 0);
    const isSelected = selectedId !== null && selectedId === pointId;

    const btn = el("button", "ps-shift-item");
    btn.type = "button";
    btn.dataset.pointId = pointId;
    btn.dataset.selected = isSelected ? "true" : "false";
    btn.setAttribute("aria-pressed", isSelected ? "true" : "false");

    const top = el("div", "ps-shift-top");
    const idRow = el("span", "ps-shift-id-row");
    idRow.appendChild(el("span", "", pointId));
    idRow.appendChild(
      el("span", `ps-outcome-tag ps-outcome-${outcome}`, outcome.replace("_", " "))
    );
    if (point?.is_borderline) {
      idRow.appendChild(el("span", "ps-borderline-tag", "borderline"));
    }
    top.appendChild(idRow);
    top.appendChild(el("span", "ps-dist", `Δ ${dist.toFixed(2)} BU`));

    const predRow = el(
      "div",
      "ps-shift-pred",
      `${beforePred} -> ${afterPred} · true: ${trueLabel}`
    );

    const textRow = el("div", "ps-shift-text", String(point?.text ?? ""));

    btn.appendChild(top);
    btn.appendChild(predRow);
    btn.appendChild(textRow);

    btn.addEventListener("click", () => {
      for (const sibling of listEl.querySelectorAll(".ps-shift-item")) {
        const active = sibling === btn;
        sibling.dataset.selected = active ? "true" : "false";
        sibling.setAttribute("aria-pressed", active ? "true" : "false");
      }
      if (typeof onSelectPoint === "function") {
        onSelectPoint(pointId);
      }
    });

    fragment.appendChild(btn);
  }

  listEl.replaceChildren(fragment);
}

function renderTopShifts(container, payload, onSelectPoint) {
  if (!container) {
    return;
  }
  const points = Array.isArray(payload?.points) ? payload.points : [];
  const corrections = getRankedCorrections(points);
  const regressions = getRegressions(points);

  let activeTab = "corrections";
  let selectedId = null;

  const wrap = el("div", "ps-shifts-wrap");
  const tabs = el("div", "ps-tabs");
  tabs.setAttribute("role", "tablist");

  const tabCorrections = el("button", "ps-tab", "Top-5 Corrections");
  tabCorrections.type = "button";
  tabCorrections.setAttribute("role", "tab");

  const tabRegressions = el(
    "button",
    "ps-tab",
    `Regressions (${regressions.length})`
  );
  tabRegressions.type = "button";
  tabRegressions.setAttribute("role", "tab");

  tabs.appendChild(tabCorrections);
  tabs.appendChild(tabRegressions);

  const listEl = el("div", "ps-shift-list");
  listEl.setAttribute("role", "tabpanel");

  const handleSelect = (pointId) => {
    selectedId = pointId;
    if (typeof onSelectPoint === "function") {
      onSelectPoint(pointId);
    }
  };

  const syncView = () => {
    const isCorr = activeTab === "corrections";
    tabCorrections.setAttribute("aria-selected", isCorr ? "true" : "false");
    tabRegressions.setAttribute("aria-selected", !isCorr ? "true" : "false");

    if (isCorr) {
      renderShiftList(
        listEl,
        corrections,
        "No shift points available.",
        selectedId,
        handleSelect
      );
    } else {
      renderShiftList(
        listEl,
        regressions,
        "No regressions in this prompt shift.",
        selectedId,
        handleSelect
      );
    }
  };

  tabCorrections.addEventListener("click", () => {
    if (activeTab !== "corrections") {
      activeTab = "corrections";
      syncView();
    }
  });

  tabRegressions.addEventListener("click", () => {
    if (activeTab !== "regressions") {
      activeTab = "regressions";
      syncView();
    }
  });

  wrap.appendChild(tabs);
  wrap.appendChild(listEl);
  container.replaceChildren(wrap);
  syncView();
}

export function renderPanels(payload, onSelectPoint) {
  ensureStyles();
  const metricsBar =
    typeof document !== "undefined" ? document.getElementById("metrics-bar") : null;
  const topShifts =
    typeof document !== "undefined" ? document.getElementById("top-shifts") : null;

  renderMetricsBar(metricsBar, payload);
  renderTopShifts(topShifts, payload, onSelectPoint);
}
