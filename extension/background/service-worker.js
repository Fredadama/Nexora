/**
 * Nexora Background Service Worker
 *
 * Responsibilities:
 * 1. Route messages between content scripts and external API
 * 2. Manage badge state (show/hide savings indicator)
 * 3. Cache comparison results to avoid redundant API calls
 * 4. Handle extension lifecycle events
 */

const API_BASE_URL = "https://your-api.vercel.app"; // Replace with your deployed URL
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes - prices change, don't cache too long

// In-memory cache: url -> { result, cachedAt }
const comparisonCache = new Map();

// ─── Message Router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "NEXORA_COMPARE") {
    handleCompareRequest(message.payload, sender.tab)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true; // Keep the message channel open for async response
  }

  if (message.type === "NEXORA_CLEAR_BADGE") {
    chrome.action.setBadgeText({ text: "", tabId: sender.tab.id });
    return;
  }

  if (message.type === "NEXORA_SET_STATE") {
    // Content script reports its detection state (used by popup)
    chrome.storage.session.set({ [`tab_${sender.tab.id}`]: message.payload });
    return;
  }
});

// ─── Compare Handler ──────────────────────────────────────────────────────────

async function handleCompareRequest(payload, tab) {
  const cacheKey = buildCacheKey(payload);
  const cached = comparisonCache.get(cacheKey);

  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    console.log("[Nexora] Cache hit for:", payload.title?.substring(0, 50));
    return cached.result;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/compare`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Extension-Version": chrome.runtime.getManifest().version,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.detail || `API error: ${response.status}`);
    }

    const result = await response.json();

    // Cache successful results
    comparisonCache.set(cacheKey, { result, cachedAt: Date.now() });

    // Evict stale cache entries (keep memory bounded)
    if (comparisonCache.size > 100) {
      const oldestKey = comparisonCache.keys().next().value;
      comparisonCache.delete(oldestKey);
    }

    // Update badge to show potential savings
    if (tab?.id && result.potential_savings > 0) {
      const savingsText = result.potential_savings >= 10
        ? `$${Math.floor(result.potential_savings)}`
        : `$${result.potential_savings.toFixed(0)}`;

      chrome.action.setBadgeText({ text: savingsText, tabId: tab.id });
      chrome.action.setBadgeBackgroundColor({ color: "#16a34a", tabId: tab.id });
    }

    return result;
  } catch (err) {
    console.error("[Nexora] Compare request failed:", err);
    throw err;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildCacheKey(payload) {
  // Cache by price+title+vendor combo — stable enough for 5 minutes
  return `${payload.vendor}::${payload.sku || ""}::${payload.price}::${payload.title?.substring(0, 80)}`;
}

// Clear badge when tab navigates away
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    chrome.action.setBadgeText({ text: "", tabId });
  }
});

console.log("[Nexora] Background service worker initialized");
