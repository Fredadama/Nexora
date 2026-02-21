/**
 * Nexora Product Data Extractor
 *
 * Extracts product data using a priority cascade:
 * 1. JSON-LD structured data (most reliable — sites maintain this for SEO/Google Shopping)
 * 2. Open Graph meta tags (og:price:amount, og:title)
 * 3. Site-specific extractors (handcrafted per major vendor)
 * 4. Generic DOM heuristics (last resort)
 *
 * WHY THIS ORDER:
 * JSON-LD is machine-readable, version-stable, and not subject to CSS class renaming.
 * DOM scraping breaks whenever a vendor redesigns. Start structured, fall back to DOM.
 */

const NexoraExtractor = (() => {

  // ─── 1. JSON-LD Extraction ─────────────────────────────────────────────────

  function extractFromJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');

    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent);
        const schemas = Array.isArray(data) ? data : [data];

        for (const schema of schemas) {
          // Flatten @graph if present
          const candidates = schema["@graph"]
            ? (Array.isArray(schema["@graph"]) ? schema["@graph"] : [schema["@graph"]])
            : [schema];

          for (const item of candidates) {
            if (item["@type"] !== "Product") continue;

            const offers = item.offers || item.Offers;
            const offer = Array.isArray(offers) ? offers[0] : offers;
            const price = offer?.price ?? offer?.lowPrice;

            if (!price) continue;

            return {
              title: item.name || item.title,
              price: parseFloat(String(price).replace(/[^0-9.]/g, "")),
              sku: item.sku || item.productID || item.gtin || offer?.sku,
              brand: item.brand?.name || item.brand,
              unit: extractUnitFromTitle(item.name || ""),
              source: "json-ld",
            };
          }
        }
      } catch {
        // Continue to next script
      }
    }
    return null;
  }

  // ─── 2. Open Graph Extraction ──────────────────────────────────────────────

  function extractFromOpenGraph() {
    const getMeta = (property) =>
      document.querySelector(`meta[property="${property}"]`)?.content ||
      document.querySelector(`meta[name="${property}"]`)?.content;

    const priceStr = getMeta("og:price:amount") || getMeta("product:price:amount");
    if (!priceStr) return null;

    const price = parseFloat(priceStr);
    if (isNaN(price)) return null;

    const title = getMeta("og:title") || document.title;

    return {
      title: cleanTitle(title),
      price,
      sku: getMeta("og:upc") || getMeta("product:retailer_item_id") || null,
      brand: getMeta("og:brand") || getMeta("product:brand") || null,
      unit: extractUnitFromTitle(title),
      source: "open-graph",
    };
  }

  // ─── 3. Site-Specific Extractors ──────────────────────────────────────────

  const SITE_EXTRACTORS = {
    "amazon.com": extractAmazon,
    "grainger.com": extractGrainger,
    "lowes.com": extractLowes,
    "hdsupply.com": extractHdSupply,
    "homedepot.com": extractHomeDepot,
  };

  function extractAmazon() {
    const title = document.getElementById("productTitle")?.textContent?.trim();
    const priceWhole = document.querySelector(".a-price-whole")?.textContent;
    const priceFraction = document.querySelector(".a-price-fraction")?.textContent;
    const sku = document.querySelector("#ASIN")?.value ||
      document.querySelector('[cel_widget_id*="ASIN"]')?.dataset?.asin;

    if (!title || !priceWhole) return null;

    const price = parseFloat(
      `${priceWhole.replace(/[^0-9]/g, "")}.${priceFraction?.replace(/[^0-9]/g, "") || "00"}`
    );

    return {
      title: cleanTitle(title),
      price,
      sku: sku || null,
      brand: document.querySelector("#bylineInfo")?.textContent?.replace(/^Brand:|Visit the|Store$/gi, "").trim() || null,
      unit: extractUnitFromTitle(title),
      source: "site-specific:amazon",
    };
  }

  function extractGrainger() {
    const title = document.querySelector('[data-qa="product-title"], h1[class*="product-title"]')?.textContent?.trim();
    const priceEl = document.querySelector('[data-qa="price-value"], [class*="selling-price"]');
    const priceText = priceEl?.textContent?.trim();
    const sku = document.querySelector('[data-qa="product-item-number"]')?.textContent?.trim();

    if (!title || !priceText) return null;

    return {
      title: cleanTitle(title),
      price: parsePrice(priceText),
      sku: sku || null,
      brand: document.querySelector('[data-qa="manufacturer-name"]')?.textContent?.trim() || null,
      unit: extractUnitFromTitle(title),
      source: "site-specific:grainger",
    };
  }

  function extractLowes() {
    const title = document.querySelector('h1[class*="productTitle"], [data-selector="pdp-product-name"]')?.textContent?.trim();
    const priceEl = document.querySelector('[data-selector="final-price"], [class*="main-price"]');
    const priceText = priceEl?.textContent?.trim();
    const sku = document.querySelector('[data-selector="item-number"] span:last-child')?.textContent?.trim();

    if (!title || !priceText) return null;

    return {
      title: cleanTitle(title),
      price: parsePrice(priceText),
      sku: sku || null,
      brand: null,
      unit: extractUnitFromTitle(title),
      source: "site-specific:lowes",
    };
  }

  function extractHdSupply() {
    const title = document.querySelector('[class*="product-name"] h1, h1[itemprop="name"]')?.textContent?.trim();
    const priceEl = document.querySelector('[class*="product-price"] [class*="value"], [itemprop="price"]');
    const priceText = priceEl?.textContent?.trim() || priceEl?.getAttribute("content");

    if (!title || !priceText) return null;

    return {
      title: cleanTitle(title),
      price: parsePrice(priceText),
      sku: document.querySelector('[itemprop="sku"]')?.textContent?.trim() || null,
      brand: document.querySelector('[itemprop="brand"]')?.textContent?.trim() || null,
      unit: extractUnitFromTitle(title),
      source: "site-specific:hdsupply",
    };
  }

  function extractHomeDepot() {
    const title = document.querySelector('h1[class*="product-title"], [data-testid="product-name"]')?.textContent?.trim();
    const priceEl = document.querySelector('[data-testid="price-format__price"], [class*="price-format__main-price"]');
    const priceText = priceEl?.textContent?.trim();
    const sku = document.querySelector('[data-testid="print-product-number"]')?.textContent?.replace(/[^0-9]/g, "");

    if (!title || !priceText) return null;

    return {
      title: cleanTitle(title),
      price: parsePrice(priceText),
      sku: sku || null,
      brand: null,
      unit: extractUnitFromTitle(title),
      source: "site-specific:homedepot",
    };
  }

  // ─── 4. Generic DOM Fallback ───────────────────────────────────────────────

  function extractGeneric() {
    // Title: prefer h1, then page title
    const h1 = document.querySelector("h1");
    const title = h1?.textContent?.trim() || document.title;

    if (!title) return null;

    // Price: try common patterns
    const priceSelectors = [
      '[itemprop="price"]',
      '[class*="sale-price"]',
      '[class*="selling-price"]',
      '[class*="our-price"]',
      '[class*="product-price"]',
      '[data-price]',
      '[class*="price"]:not([class*="was"]):not([class*="original"]):not([class*="old"])',
    ];

    let priceText = null;
    for (const selector of priceSelectors) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const text = el.getAttribute("content") || el.getAttribute("data-price") || el.textContent;
      if (text && /\$?[\d,]+\.?\d*/.test(text)) {
        priceText = text;
        break;
      }
    }

    if (!priceText) return null;

    const price = parsePrice(priceText);
    if (!price || price <= 0 || price > 50000) return null; // Sanity check

    return {
      title: cleanTitle(title),
      price,
      sku: document.querySelector('[itemprop="sku"]')?.textContent?.trim() || null,
      brand: document.querySelector('[itemprop="brand"]')?.textContent?.trim() || null,
      unit: extractUnitFromTitle(title),
      source: "generic",
    };
  }

  // ─── Utilities ─────────────────────────────────────────────────────────────

  function parsePrice(text) {
    if (!text) return null;
    const cleaned = String(text).replace(/[^0-9.]/g, "");
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? null : parsed;
  }

  function cleanTitle(title) {
    if (!title) return "";
    return title
      .replace(/\s+/g, " ")
      .replace(/\|.*$/, "")   // Remove " | Site Name"
      .replace(/- .*$/, "")   // Remove trailing " - Site Name" (but careful)
      .trim()
      .substring(0, 300);
  }

  const UNIT_PATTERNS = [
    // Order matters — try more specific patterns first
    { regex: /(\d+[\s-]?)(sq\.?\s*ft|square\s*feet|sqft)/i, unit: "sqft" },
    { regex: /(\d+[\s-]?)(lin\.?\s*ft|linear\s*feet|lft)/i, unit: "linear_ft" },
    { regex: /\b(per\s+)?(gallon|gal)\b/i, unit: "gallon" },
    { regex: /\b(per\s+)?(quart|qt)\b/i, unit: "quart" },
    { regex: /\b(per\s+)?(ounce|oz)\b/i, unit: "oz" },
    { regex: /\b(per\s+)?(pound|lb|lbs)\b/i, unit: "lb" },
    { regex: /\b(\d+)[\s-]?(pack|pk|count|ct|piece|pc|pcs)\b/i, unit: "pack" },
    { regex: /\b(box|bx)\s+of\s+(\d+)/i, unit: "box" },
    { regex: /\b(case|cs)\b/i, unit: "case" },
    { regex: /\b(roll|rl)\b/i, unit: "roll" },
    { regex: /\b(bag|bg)\b/i, unit: "bag" },
    { regex: /\b(pair|pr)\b/i, unit: "pair" },
  ];

  function extractUnitFromTitle(title) {
    if (!title) return "each";
    for (const { regex, unit } of UNIT_PATTERNS) {
      if (regex.test(title)) return unit;
    }
    return "each"; // Default assumption
  }

  // ─── Main Entry Point ──────────────────────────────────────────────────────

  /**
   * Try all extraction strategies in priority order.
   * Returns null if no product data can be reliably extracted.
   */
  function extract() {
    const hostname = window.location.hostname.toLowerCase().replace(/^www\./, "");

    // Try site-specific extractor first
    for (const [domain, fn] of Object.entries(SITE_EXTRACTORS)) {
      if (hostname.includes(domain)) {
        const result = fn();
        if (result?.price) return result;
        break; // Don't fall through to another site-specific extractor
      }
    }

    // JSON-LD is the most reliable cross-site method
    const jsonLd = extractFromJsonLd();
    if (jsonLd?.price) return jsonLd;

    // Open Graph is maintained for social sharing / Google Shopping
    const og = extractFromOpenGraph();
    if (og?.price) return og;

    // Last resort: DOM heuristics
    return extractGeneric();
  }

  return { extract };
})();
