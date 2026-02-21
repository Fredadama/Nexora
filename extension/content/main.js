/**
 * Nexora Content Script — Main Orchestrator
 *
 * This is the entry point that coordinates detection, extraction, and overlay rendering.
 * It runs on every page but exits early if the page isn't a product page.
 *
 * Execution flow:
 *   1. Wait for page to be ready (DOMContentLoaded already fired since run_at: document_idle)
 *   2. Detect if this is a product page → if not, exit
 *   3. Initialize the overlay
 *   4. Extract product data
 *   5. Send to background worker → API
 *   6. Render results in overlay
 *
 * Why route through the background worker?
 * The background worker can cache results across tabs for the same product URL.
 * It also holds the API key if we add auth later, keeping it out of page context.
 */

(async () => {
  // Quick exit for pages we definitely don't want to run on
  if (!NexoraDetector.isProductPage()) {
    return;
  }

  const vendor = NexoraDetector.detectVendor();

  // Extract product data from the page
  const productData = NexoraExtractor.extract();

  if (!productData || !productData.price || !productData.title) {
    // Could detect it's a product page but couldn't extract data — common on pages
    // with heavy client-side rendering. We could retry, but for MVP we exit.
    console.info("[Nexora] Product page detected but data extraction failed. Possible SPA.", {
      url: window.location.href,
    });
    return;
  }

  // Build the API payload
  const payload = {
    title: productData.title,
    price: productData.price,
    sku: productData.sku || null,
    unit: productData.unit || "each",
    vendor: vendor,
    brand: productData.brand || null,
    page_url: window.location.href,
  };

  console.info("[Nexora] Product detected:", {
    title: payload.title.substring(0, 60),
    price: `$${payload.price}`,
    vendor,
    source: productData.source,
  });

  // Notify background about state (for popup display)
  chrome.runtime.sendMessage({
    type: "NEXORA_SET_STATE",
    payload: { detected: true, product: payload },
  });

  // Show loading state in overlay
  NexoraOverlay.showLoading(productData.title);

  try {
    // Route through background worker for caching and future auth
    const result = await sendToBackground("NEXORA_COMPARE", payload);

    if (result.error) {
      NexoraOverlay.showError("Could not fetch pricing data. Try again.");
      return;
    }

    NexoraOverlay.show(result);
  } catch (err) {
    console.error("[Nexora] Comparison failed:", err);
    NexoraOverlay.showError("Network error. Check your connection and try again.");
  }
})();

// ─── Helpers ────────────────────────────────────────────────────────────────

function sendToBackground(type, payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

// ─── Handle SPA Navigation ───────────────────────────────────────────────────
// Single-page apps don't trigger a full page reload when navigating between products.
// We watch for URL changes and re-run extraction when the URL changes.

let lastUrl = window.location.href;

const observer = new MutationObserver(() => {
  const currentUrl = window.location.href;
  if (currentUrl !== lastUrl) {
    lastUrl = currentUrl;

    // URL changed: re-evaluate if new page is a product page
    setTimeout(async () => {
      NexoraOverlay.hide();

      if (!NexoraDetector.isProductPage()) return;

      const vendor = NexoraDetector.detectVendor();
      const productData = NexoraExtractor.extract();

      if (!productData?.price || !productData?.title) return;

      const payload = {
        title: productData.title,
        price: productData.price,
        sku: productData.sku || null,
        unit: productData.unit || "each",
        vendor,
        brand: productData.brand || null,
        page_url: currentUrl,
      };

      NexoraOverlay.showLoading(productData.title);

      try {
        const result = await sendToBackground("NEXORA_COMPARE", payload);
        if (!result.error) NexoraOverlay.show(result);
      } catch {
        NexoraOverlay.hide();
      }
    }, 800); // Wait 800ms for SPA content to render
  }
});

observer.observe(document.body, { childList: true, subtree: true });
