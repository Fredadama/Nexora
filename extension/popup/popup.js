/**
 * Nexora Popup Script
 * Displays current tab's detection state and allows toggling the overlay.
 */

const $ = (id) => document.getElementById(id);

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  // Load settings from storage
  const { nexoraEnabled = true, nexoraAutoshow = true } =
    await chrome.storage.sync.get(["nexoraEnabled", "nexoraAutoshow"]);

  $("setting-enabled").checked = nexoraEnabled;
  $("setting-autoshow").checked = nexoraAutoshow;

  // Get detection state from session storage (set by content script)
  const sessionData = await chrome.storage.session.get([`tab_${tab.id}`]);
  const tabState = sessionData[`tab_${tab.id}`];

  if (tabState?.detected && tabState?.product) {
    showActiveState(tabState.product, tabState.result);
  } else {
    $("state-idle").classList.add("active");
  }

  // Settings toggles
  $("setting-enabled").addEventListener("change", (e) => {
    chrome.storage.sync.set({ nexoraEnabled: e.target.checked });
  });

  $("setting-autoshow").addEventListener("change", (e) => {
    chrome.storage.sync.set({ nexoraAutoshow: e.target.checked });
  });

  // Toggle overlay button
  $("popup-toggle-btn").addEventListener("click", async () => {
    await chrome.tabs.sendMessage(tab.id, { type: "NEXORA_TOGGLE_OVERLAY" });
    window.close();
  });
}

function showActiveState(product, result) {
  $("state-idle").classList.remove("active");
  $("state-active").classList.add("active");

  $("popup-product-title").textContent = product.title?.substring(0, 70) || "Unknown Product";
  $("popup-product-price").textContent = product.price ? `$${product.price.toFixed(2)}` : "—";
  $("popup-product-vendor").textContent = product.vendor || "";

  if (result?.potential_savings > 0) {
    $("popup-savings-block").style.display = "block";
    $("popup-savings-value").textContent = `$${result.potential_savings.toFixed(2)}`;
  }
}

init();
