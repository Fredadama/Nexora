/**
 * Nexora Product Page Detector
 *
 * Determines if the current page is a product page using three signals:
 * 1. URL pattern matching (fastest, first check)
 * 2. JSON-LD structured data (most reliable, SEO-mandated by most e-commerce)
 * 3. DOM heuristics (price + add-to-cart presence as fallback)
 *
 * Why three layers? Any single signal gives too many false positives.
 * A search results page has prices but not JSON-LD Product schema.
 * A category page has "add to cart" buttons but a list URL pattern.
 */

const NexoraDetector = (() => {
  // URL patterns that strongly indicate a product detail page
  const PRODUCT_URL_PATTERNS = [
    /\/product\//i,
    /\/products\//i,
    /\/item\//i,
    /\/items\//i,
    /\/p\//i,
    /\/dp\//i,           // Amazon
    /\/pdp\//i,          // Many retailers
    /\/sku\//i,
    /\/detail\//i,
    /\/details\//i,
    /[?&]itemId=/i,
    /[?&]productId=/i,
    /[?&]sku=/i,
  ];

  // URL patterns that indicate NON-product pages (search, category, cart)
  const EXCLUSION_URL_PATTERNS = [
    /\/search/i,
    /\/category/i,
    /\/categories/i,
    /\/cart/i,
    /\/checkout/i,
    /\/account/i,
    /\/login/i,
    /\/register/i,
    /\/wishlist/i,
    /\/compare/i,
    /[?&]q=/i,           // Search query param
    /[?&]query=/i,
    /[?&]search=/i,
  ];

  function isProductUrl() {
    const url = window.location.href;

    // Explicit exclusions take priority
    if (EXCLUSION_URL_PATTERNS.some((p) => p.test(url))) {
      return false;
    }

    return PRODUCT_URL_PATTERNS.some((p) => p.test(url));
  }

  function hasJsonLdProduct() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        // Handle both single objects and arrays
        const schemas = Array.isArray(data) ? data : [data];
        for (const schema of schemas) {
          if (schema["@type"] === "Product" || schema["@type"] === "ItemPage") {
            return true;
          }
          // Some sites nest it in @graph
          if (schema["@graph"]) {
            const graph = Array.isArray(schema["@graph"]) ? schema["@graph"] : [schema["@graph"]];
            if (graph.some((g) => g["@type"] === "Product")) return true;
          }
        }
      } catch {
        // Malformed JSON-LD, skip
      }
    }
    return false;
  }

  function hasDomProductSignals() {
    // Must have BOTH a price element AND an add-to-cart/buy signal
    const priceSelectors = [
      '[class*="price"]',
      '[id*="price"]',
      '[data-price]',
      '[itemprop="price"]',
      ".a-price",          // Amazon
      ".price-box",        // Magento
    ];

    const cartSelectors = [
      '[id*="add-to-cart"]',
      '[id*="addToCart"]',
      '[class*="add-to-cart"]',
      '[class*="addToCart"]',
      'button[class*="buy"]',
      '[data-action="add-to-cart"]',
      "button#add-to-cart-button",  // Amazon
    ];

    const hasPrice = priceSelectors.some((s) => document.querySelector(s));
    const hasCart = cartSelectors.some((s) => document.querySelector(s));

    return hasPrice && hasCart;
  }

  /**
   * Main detection function.
   * Returns true only when we're confident this is a product page.
   * Erring on the side of false negatives over false positives —
   * we don't want to annoy users on non-product pages.
   */
  function isProductPage() {
    // JSON-LD is the strongest signal — it's explicitly semantic
    if (hasJsonLdProduct()) {
      return true;
    }

    // URL pattern + DOM signals together = high confidence
    if (isProductUrl() && hasDomProductSignals()) {
      return true;
    }

    return false;
  }

  /**
   * Detect current vendor based on hostname.
   * Returns a standardized vendor identifier.
   */
  function detectVendor() {
    const hostname = window.location.hostname.toLowerCase();

    const vendorMap = {
      "lowes.com": "Lowes",
      "hdsupply.com": "HD Supply",
      "grainger.com": "Grainger",
      "amazon.com": "Amazon Business",
      "amazon.business.com": "Amazon Business",
      "fastenal.com": "Fastenal",
      "menards.com": "Menards",
      "homedepot.com": "Home Depot",
      "globalindustrial.com": "Global Industrial",
      "zoro.com": "Zoro",
      "webstaurantstore.com": "WebstaurantStore",
      "uline.com": "Uline",
      "mcmaster.com": "McMaster-Carr",
      "msc.com": "MSC Industrial",
    };

    for (const [domain, vendor] of Object.entries(vendorMap)) {
      if (hostname.includes(domain)) return vendor;
    }

    // Fallback: use the cleaned hostname
    return hostname.replace(/^www\./, "").split(".")[0];
  }

  return { isProductPage, detectVendor };
})();
