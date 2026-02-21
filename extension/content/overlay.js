/**
 * Nexora Overlay Manager
 *
 * Injects a sidebar overlay into the current page using Shadow DOM.
 *
 * WHY SHADOW DOM:
 * The host page's CSS can override our styles or vice versa if we inject
 * elements directly into the document. Shadow DOM creates a style boundary —
 * host CSS cannot penetrate the shadow root, so our UI always looks correct
 * regardless of what site we're on.
 *
 * The overlay slides in from the right side of the viewport.
 */

const NexoraOverlay = (() => {
  const OVERLAY_ID = "nexora-shadow-host";
  const OVERLAY_WIDTH = 340;
  const ANIM_DURATION = 280; // ms

  let shadowHost = null;
  let shadowRoot = null;
  let isVisible = false;

  // ─── Shadow DOM Setup ──────────────────────────────────────────────────────

  function init() {
    if (document.getElementById(OVERLAY_ID)) return; // Already initialized

    shadowHost = document.createElement("div");
    shadowHost.id = OVERLAY_ID;
    Object.assign(shadowHost.style, {
      position: "fixed",
      top: "0",
      right: "0",
      width: `${OVERLAY_WIDTH}px`,
      height: "100vh",
      zIndex: "2147483647",
      transform: `translateX(${OVERLAY_WIDTH}px)`,
      transition: `transform ${ANIM_DURATION}ms cubic-bezier(0.4, 0, 0.2, 1)`,
      pointerEvents: "none",
      fontFamily: "system-ui, -apple-system, sans-serif",
    });

    document.body.appendChild(shadowHost);
    shadowRoot = shadowHost.attachShadow({ mode: "closed" });

    // Inject styles into shadow root
    const style = document.createElement("style");
    style.textContent = getOverlayCSS();
    shadowRoot.appendChild(style);
  }

  // ─── State Management ──────────────────────────────────────────────────────

  function show(data) {
    if (!shadowHost) init();

    renderContent(data);
    shadowHost.style.pointerEvents = "auto";

    // Trigger slide-in (needs a frame to register the starting state)
    requestAnimationFrame(() => {
      shadowHost.style.transform = "translateX(0)";
    });

    isVisible = true;
  }

  function showLoading(productTitle) {
    if (!shadowHost) init();

    renderLoading(productTitle);
    shadowHost.style.pointerEvents = "auto";

    requestAnimationFrame(() => {
      shadowHost.style.transform = "translateX(0)";
    });

    isVisible = true;
  }

  function showError(message) {
    if (!shadowHost) init();
    renderError(message);
  }

  function hide() {
    if (!shadowHost) return;
    shadowHost.style.transform = `translateX(${OVERLAY_WIDTH}px)`;
    shadowHost.style.pointerEvents = "none";
    isVisible = false;
  }

  // ─── Render Functions ──────────────────────────────────────────────────────

  function renderLoading(productTitle) {
    const content = shadowRoot.querySelector("#nexora-panel");
    if (content) content.remove();

    const panel = document.createElement("div");
    panel.id = "nexora-panel";
    panel.innerHTML = `
      <div class="nx-header">
        <div class="nx-logo">
          <span class="nx-logo-mark">N</span>
          <span class="nx-logo-text">Nexora</span>
        </div>
        <button class="nx-close" id="nx-close-btn" title="Close">✕</button>
      </div>
      <div class="nx-body">
        <div class="nx-detecting">
          <div class="nx-spinner"></div>
          <p class="nx-detecting-label">Analyzing pricing...</p>
          <p class="nx-detecting-product">${escapeHtml(productTitle?.substring(0, 60) || "product")}</p>
        </div>
      </div>
    `;

    shadowRoot.appendChild(panel);
    panel.querySelector("#nx-close-btn").addEventListener("click", hide);
  }

  function renderContent(data) {
    const content = shadowRoot.querySelector("#nexora-panel");
    if (content) content.remove();

    const { product, input_price, benchmark_price, alternatives, potential_savings, confidence } = data;
    const hasAlternatives = alternatives && alternatives.length > 0;
    const savingsColor = potential_savings > 0 ? "nx-savings-positive" : "nx-savings-neutral";

    const alternativeCards = hasAlternatives
      ? alternatives.map((alt) => renderAlternativeCard(alt, input_price)).join("")
      : `<div class="nx-no-results">No cheaper alternatives found. You may already have the best price.</div>`;

    const panel = document.createElement("div");
    panel.id = "nexora-panel";
    panel.innerHTML = `
      <div class="nx-header">
        <div class="nx-logo">
          <span class="nx-logo-mark">N</span>
          <span class="nx-logo-text">Nexora</span>
        </div>
        <button class="nx-close" id="nx-close-btn" title="Close">✕</button>
      </div>

      <div class="nx-current-product">
        <div class="nx-current-label">You're viewing</div>
        <div class="nx-current-title">${escapeHtml(product?.normalized_name || "Current Product")}</div>
        <div class="nx-current-meta">
          <span class="nx-current-price">$${input_price?.toFixed(2) || "?"}</span>
          <span class="nx-current-unit">/ ${product?.unit_type || "each"}</span>
          <span class="nx-confidence nx-confidence-${getConfidenceLevel(confidence)}" title="Match confidence">
            ${Math.round(confidence * 100)}% match
          </span>
        </div>
        ${benchmark_price ? `
          <div class="nx-benchmark">
            Benchmark: <strong>$${benchmark_price.toFixed(2)}</strong>
            ${potential_savings > 0
              ? `<span class="${savingsColor}"> — Save up to $${potential_savings.toFixed(2)}</span>`
              : `<span class="nx-savings-neutral"> — At market rate</span>`
            }
          </div>
        ` : ""}
      </div>

      <div class="nx-alternatives-header">
        ${hasAlternatives
          ? `<span>Better options (${alternatives.length})</span>`
          : `<span>Alternatives</span>`
        }
      </div>

      <div class="nx-alternatives">
        ${alternativeCards}
      </div>

      <div class="nx-footer">
        Prices updated in real-time · <a class="nx-link" href="#" id="nx-feedback-btn">Give feedback</a>
      </div>
    `;

    shadowRoot.appendChild(panel);
    panel.querySelector("#nx-close-btn").addEventListener("click", hide);
    panel.querySelector("#nx-feedback-btn")?.addEventListener("click", (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage({ type: "NEXORA_OPEN_FEEDBACK" });
    });
  }

  function renderAlternativeCard(alt, inputPrice) {
    const savings = inputPrice - alt.price;
    const savingsPct = ((savings / inputPrice) * 100).toFixed(0);
    const isCheaper = savings > 0;
    const confidenceLevel = getConfidenceLevel(alt.confidence);

    return `
      <div class="nx-card ${isCheaper ? "nx-card-cheaper" : ""}">
        <div class="nx-card-top">
          <div class="nx-card-vendor">${escapeHtml(alt.vendor)}</div>
          ${isCheaper
            ? `<div class="nx-savings-badge">Save ${savingsPct}%</div>`
            : `<div class="nx-parity-badge">Similar price</div>`
          }
        </div>
        <div class="nx-card-title">${escapeHtml(alt.title?.substring(0, 80) || "")}${(alt.title?.length || 0) > 80 ? "…" : ""}</div>
        <div class="nx-card-bottom">
          <div class="nx-card-price-block">
            <span class="nx-card-price">$${alt.price.toFixed(2)}</span>
            <span class="nx-card-unit">/ ${alt.unit_type || "each"}</span>
          </div>
          <div class="nx-card-meta">
            ${alt.sku ? `<span class="nx-sku">SKU: ${escapeHtml(alt.sku)}</span>` : ""}
            <span class="nx-conf nx-conf-${confidenceLevel}">${Math.round(alt.confidence * 100)}% match</span>
          </div>
        </div>
        ${alt.product_url
          ? `<a class="nx-view-btn" href="${escapeHtml(alt.product_url)}" target="_blank" rel="noopener">View Deal →</a>`
          : ""
        }
      </div>
    `;
  }

  function renderError(message) {
    const content = shadowRoot.querySelector("#nexora-panel");
    if (content) content.remove();

    const panel = document.createElement("div");
    panel.id = "nexora-panel";
    panel.innerHTML = `
      <div class="nx-header">
        <div class="nx-logo">
          <span class="nx-logo-mark">N</span>
          <span class="nx-logo-text">Nexora</span>
        </div>
        <button class="nx-close" id="nx-close-btn" title="Close">✕</button>
      </div>
      <div class="nx-body">
        <div class="nx-error">
          <div class="nx-error-icon">⚠</div>
          <p>${escapeHtml(message)}</p>
          <button class="nx-retry-btn" id="nx-retry-btn">Try Again</button>
        </div>
      </div>
    `;
    shadowRoot.appendChild(panel);
    panel.querySelector("#nx-close-btn").addEventListener("click", hide);
    panel.querySelector("#nx-retry-btn").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "NEXORA_RETRY" });
    });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  function getConfidenceLevel(score) {
    if (score >= 0.85) return "high";
    if (score >= 0.65) return "medium";
    return "low";
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ─── CSS ───────────────────────────────────────────────────────────────────

  function getOverlayCSS() {
    return `
      * { box-sizing: border-box; margin: 0; padding: 0; }

      #nexora-panel {
        width: 100%;
        height: 100vh;
        background: #ffffff;
        border-left: 1px solid #e5e7eb;
        box-shadow: -4px 0 24px rgba(0,0,0,0.12);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
        font-size: 14px;
        color: #111827;
      }

      /* Header */
      .nx-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px;
        background: #0f172a;
        color: white;
        flex-shrink: 0;
      }
      .nx-logo { display: flex; align-items: center; gap: 8px; }
      .nx-logo-mark {
        width: 28px; height: 28px;
        background: #22c55e;
        border-radius: 6px;
        display: flex; align-items: center; justify-content: center;
        font-weight: 800; font-size: 15px; color: white;
      }
      .nx-logo-text { font-weight: 700; font-size: 16px; letter-spacing: -0.3px; }
      .nx-close {
        background: none; border: none; color: #9ca3af;
        font-size: 18px; cursor: pointer; padding: 4px 6px;
        border-radius: 4px; line-height: 1;
      }
      .nx-close:hover { color: white; background: rgba(255,255,255,0.1); }

      /* Current product */
      .nx-current-product {
        padding: 14px 16px 12px;
        border-bottom: 1px solid #f3f4f6;
        background: #f9fafb;
        flex-shrink: 0;
      }
      .nx-current-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: #6b7280; margin-bottom: 4px; }
      .nx-current-title { font-weight: 600; font-size: 13px; line-height: 1.4; color: #111827; margin-bottom: 6px; }
      .nx-current-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .nx-current-price { font-size: 20px; font-weight: 700; color: #111827; }
      .nx-current-unit { color: #6b7280; font-size: 13px; }
      .nx-benchmark { margin-top: 8px; font-size: 12px; color: #6b7280; }
      .nx-savings-positive { color: #16a34a; font-weight: 600; }
      .nx-savings-neutral { color: #6b7280; }

      /* Confidence badge */
      .nx-confidence { font-size: 11px; padding: 2px 7px; border-radius: 999px; font-weight: 500; }
      .nx-confidence-high { background: #dcfce7; color: #15803d; }
      .nx-confidence-medium { background: #fef9c3; color: #a16207; }
      .nx-confidence-low { background: #fee2e2; color: #dc2626; }

      /* Alternatives header */
      .nx-alternatives-header {
        padding: 10px 16px 6px;
        font-size: 11px; font-weight: 600;
        text-transform: uppercase; letter-spacing: 0.8px;
        color: #6b7280; flex-shrink: 0;
      }

      /* Alternatives list */
      .nx-alternatives {
        flex: 1;
        overflow-y: auto;
        padding: 0 12px 12px;
      }
      .nx-alternatives::-webkit-scrollbar { width: 4px; }
      .nx-alternatives::-webkit-scrollbar-track { background: transparent; }
      .nx-alternatives::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 2px; }

      /* Alternative card */
      .nx-card {
        background: white;
        border: 1px solid #e5e7eb;
        border-radius: 10px;
        padding: 12px;
        margin-bottom: 10px;
        transition: box-shadow 0.15s;
      }
      .nx-card:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
      .nx-card-cheaper { border-color: #bbf7d0; }

      .nx-card-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
      .nx-card-vendor { font-weight: 600; font-size: 13px; color: #374151; }

      .nx-savings-badge {
        background: #dcfce7; color: #15803d;
        font-size: 11px; font-weight: 700;
        padding: 2px 8px; border-radius: 999px;
      }
      .nx-parity-badge {
        background: #f3f4f6; color: #6b7280;
        font-size: 11px; font-weight: 500;
        padding: 2px 8px; border-radius: 999px;
      }

      .nx-card-title { font-size: 12px; color: #4b5563; line-height: 1.4; margin-bottom: 8px; }

      .nx-card-bottom { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px; }
      .nx-card-price-block { display: flex; align-items: baseline; gap: 3px; }
      .nx-card-price { font-size: 18px; font-weight: 700; color: #111827; }
      .nx-card-unit { font-size: 12px; color: #9ca3af; }
      .nx-card-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
      .nx-sku { font-size: 10px; color: #9ca3af; font-family: monospace; }

      .nx-conf { font-size: 10px; padding: 1px 6px; border-radius: 999px; }
      .nx-conf-high { background: #dcfce7; color: #15803d; }
      .nx-conf-medium { background: #fef9c3; color: #a16207; }
      .nx-conf-low { background: #f3f4f6; color: #6b7280; }

      .nx-view-btn {
        display: block; width: 100%; margin-top: 10px;
        background: #0f172a; color: white;
        text-align: center; padding: 8px;
        border-radius: 6px; text-decoration: none;
        font-size: 13px; font-weight: 500;
        transition: background 0.15s;
      }
      .nx-view-btn:hover { background: #1e293b; }

      /* Loading state */
      .nx-body { flex: 1; display: flex; align-items: center; justify-content: center; }
      .nx-detecting { text-align: center; padding: 24px; }
      .nx-detecting-label { font-size: 14px; color: #374151; margin: 12px 0 6px; font-weight: 500; }
      .nx-detecting-product { font-size: 12px; color: #9ca3af; }

      .nx-spinner {
        width: 32px; height: 32px; margin: 0 auto;
        border: 3px solid #e5e7eb;
        border-top-color: #22c55e;
        border-radius: 50%;
        animation: nx-spin 0.8s linear infinite;
      }
      @keyframes nx-spin { to { transform: rotate(360deg); } }

      /* Error state */
      .nx-error { text-align: center; padding: 24px; color: #6b7280; }
      .nx-error-icon { font-size: 32px; margin-bottom: 12px; color: #f59e0b; }
      .nx-retry-btn {
        margin-top: 16px; padding: 8px 20px;
        background: #0f172a; color: white;
        border: none; border-radius: 6px;
        cursor: pointer; font-size: 13px;
      }

      /* No results */
      .nx-no-results {
        text-align: center; padding: 24px 12px;
        color: #6b7280; font-size: 13px; line-height: 1.5;
      }

      /* Footer */
      .nx-footer {
        padding: 10px 16px;
        border-top: 1px solid #f3f4f6;
        font-size: 11px; color: #9ca3af;
        text-align: center; flex-shrink: 0;
      }
      .nx-link { color: #6b7280; text-decoration: underline; }
    `;
  }

  return { init, show, showLoading, showError, hide, isVisible: () => isVisible };
})();
