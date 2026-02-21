# Nexora — System Architecture

## 1. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        USER'S BROWSER                           │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │              Vendor Website (Grainger, Lowes, etc.)     │   │
│  │                                                         │   │
│  │  ┌──────────────────────────────────────────────────┐  │   │
│  │  │            Chrome Extension (MV3)                │  │   │
│  │  │                                                  │  │   │
│  │  │  content/detector.js  ──→  Is this a product?    │  │   │
│  │  │  content/extractor.js ──→  Extract title/price   │  │   │
│  │  │  content/overlay.js   ──→  Inject sidebar UI     │  │   │
│  │  │  background/sw.js     ──→  Cache + route API     │  │   │
│  │  └──────────────────────────────────────────────────┘  │   │
│  └─────────────────────────────────────────────────────────┘   │
└──────────────────────────────────┬──────────────────────────────┘
                                   │  POST /api/v1/compare
                                   │  { title, price, vendor, sku }
                                   ▼
┌─────────────────────────────────────────────────────────────────┐
│                      BACKEND API (FastAPI)                      │
│                      Hosted: Vercel / Railway                   │
│                                                                 │
│   ┌─────────────────┐     ┌──────────────────────────────┐     │
│   │  AI Classifier  │     │     Price Matcher            │     │
│   │                 │     │                              │     │
│   │  OpenAI         │     │  1. Filter by category       │     │
│   │  GPT-4o-mini    │     │  2. Fuzzy title similarity   │     │
│   │                 │     │     (pg_trgm)                │     │
│   │  "Charmin       │     │  3. Score by SKU/brand/unit  │     │
│   │  Ultra Soft     │────▶│  4. Rank + calculate savings │     │
│   │  12 Mega Rolls" │     │  5. Return top 5             │     │
│   │      ▼          │     └──────────────────────────────┘     │
│   │  "Toilet Paper  │                    │                      │
│   │   2-Ply"        │                    ▼                      │
│   └─────────────────┘     ┌──────────────────────────────┐     │
│                            │   PostgreSQL (Supabase)      │     │
│                            │                              │     │
│                            │   vendors ──────────────┐   │     │
│                            │   categories            │   │     │
│                            │   products ─────────────┤   │     │
│                            │   prices (time-series)   │   │     │
│                            │   comparison_logs        │   │     │
│                            └──────────────────────────┘     │     │
└─────────────────────────────────────────────────────────────────┘
                                   │
                                   │  Response: alternatives, savings
                                   ▼
                    ┌──────────────────────────────┐
                    │     Overlay Sidebar UI        │
                    │  (injected via Shadow DOM)    │
                    │                              │
                    │  ✓ Zoro — $8.33/each         │
                    │    (Save 44%) ████████        │
                    │  ✓ Amazon — $9.99/each        │
                    │    (Save 33%) ██████          │
                    └──────────────────────────────┘
```

---

## 2. Data Flow — Step by Step

```
STEP 1: Page Load
──────────────────
Browser loads product page (e.g., grainger.com/product/6KYA4)
→ Chrome injects content scripts (detector.js, extractor.js, overlay.js, main.js)

STEP 2: Product Detection (~5ms)
──────────────────────────────────
detector.js checks:
  a) URL pattern:    /product/ → PASS
  b) JSON-LD schema: @type:Product found → PASS
  → Verdict: IS product page

STEP 3: Data Extraction (~10ms)
─────────────────────────────────
extractor.js priority cascade:
  1. JSON-LD: finds { name, offers.price, sku }
  2. Falls back to site-specific selector if JSON-LD fails
  3. Falls back to generic DOM selectors

  → Extracted: {
      title: "Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter",
      price: 14.99,
      sku: "6KYA4",
      unit: "each"
    }

STEP 4: Show Loading Overlay (~0ms)
──────────────────────────────────────
overlay.js creates shadow DOM element and shows spinner.
User sees feedback instantly — perceived performance win.

STEP 5: API Request (~800-1800ms total)
─────────────────────────────────────────
Extension POST to https://api.nexora.app/api/v1/compare:
  {
    "title": "Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter",
    "price": 14.99,
    "vendor": "Grainger",
    "sku": "6KYA4",
    "unit": "each"
  }

STEP 6: AI Classification (~400-600ms)
────────────────────────────────────────
OpenAI GPT-4o-mini classifies the product:
  Input:  "Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter"
  Output: {
    "normalized_name": "Air Filter 20x25x1 MERV-12",
    "category": "HVAC & Filters",
    "unit_type": "each",
    "brand": "3M",
    "specs": { "size": "20x25x1", "merv_rating": "12" }
  }

  NOTE: Cache hit if same title seen before → ~0ms

STEP 7: SKU Lookup (~5ms, runs in parallel with AI)
──────────────────────────────────────────────────────
Has SKU "6KYA4" → search products WHERE sku = '6KYA4' AND vendor != 'Grainger'
→ 0 results (SKU is Grainger-specific)
→ Fall through to text similarity

STEP 8: Similarity Search (~15ms)
───────────────────────────────────
SELECT ... FROM products
WHERE category = 'HVAC & Filters'
  AND similarity(normalized_title, 'Air Filter 20x25x1 MERV-12') > 0.15
  AND vendor != 'Grainger'
ORDER BY similarity DESC

→ Returns:
  - Nordic Pure 20x25x1 MERV-13 (6-pack) — similarity: 0.72 → confidence: 0.82
  - AIRx MERV-13 20x25x1 (6-pack)        — similarity: 0.68 → confidence: 0.78
  - Honeywell FPR-9 20x25x1              — similarity: 0.54 → confidence: 0.62

STEP 9: Benchmark Calculation (~5ms)
─────────────────────────────────────
SELECT PERCENTILE_CONT(0.5) ... WHERE category='HVAC & Filters'
→ Median price per unit: $10.52/each

STEP 10: Response Assembly + Send (~5ms)
──────────────────────────────────────────
Return:
  {
    "product": { "normalized_name": "Air Filter 20x25x1 MERV-12", ... },
    "input_price": 14.99,
    "benchmark_price": 10.52,
    "alternatives": [ ... sorted by price ... ],
    "potential_savings": 6.66,
    "confidence": 0.82,
    "response_ms": 847
  }

STEP 11: Render Overlay (~10ms)
─────────────────────────────────
overlay.js receives data → renders:
  ┌─────────────────────────────┐
  │ N  Nexora            ✕      │
  │─────────────────────────────│
  │ You're viewing              │
  │ Air Filter 20x25x1 MERV-12  │
  │ $14.99 / each   82% match   │
  │ Benchmark: $10.52 – Save $4 │
  │─────────────────────────────│
  │ BETTER OPTIONS (3)          │
  │                             │
  │ AIRx      [Save 44%]        │
  │ MERV-13 20x25x1 (6-pack)   │
  │ $8.33/each    78% match     │
  │ [View Deal →]               │
  │                             │
  │ Nordic Pure  [Save 33%]     │
  │ MERV-13 Air Filter 6-Pack   │
  │ $9.99/each    82% match     │
  │ [View Deal →]               │
  └─────────────────────────────┘
```

---

## 3. Chrome Extension Folder Structure

```
extension/
├── manifest.json                 ← MV3 config: permissions, scripts, popup
│
├── background/
│   └── service-worker.js         ← Message routing, result caching, badge updates
│                                   Lives outside page context — handles API calls
│
├── content/
│   ├── detector.js               ← Is this a product page? (URL + JSON-LD + DOM)
│   ├── extractor.js              ← Extract title/price/sku (cascading strategies)
│   ├── overlay.js                ← Shadow DOM sidebar UI (render & manage)
│   └── main.js                   ← Orchestrator: coordinates the above 3 files
│                                   Also handles SPA navigation (MutationObserver)
│
├── popup/
│   ├── popup.html                ← Extension toolbar popup UI
│   └── popup.js                  ← Popup logic: reads tab state, toggle controls
│
├── styles/
│   └── overlay.css               ← Host element CSS (inner styles are in overlay.js)
│
└── icons/
    ├── icon16.png                ← Toolbar icon
    ├── icon48.png                ← Extension management page
    └── icon128.png               ← Chrome Web Store listing
```

**Key architectural decision:** Content scripts are loaded in order (detector → extractor → overlay → main). They share the same execution scope, so each file can call the others' exported objects (NexoraDetector, NexoraExtractor, NexoraOverlay). No module bundler needed for MVP.

---

## 4. Backend Project Structure

```
backend/
├── main.py                       ← FastAPI app entry point, CORS, error handlers
├── requirements.txt              ← Python dependencies (pinned versions)
├── .env.example                  ← Environment variable template
│
├── app/
│   ├── config.py                 ← Pydantic-settings: validates env vars at startup
│   ├── database.py               ← asyncpg connection pool (init/close/get)
│   │
│   ├── schemas/
│   │   └── compare.py            ← Request/response Pydantic models
│   │                               CompareRequest, CompareResponse, Alternative
│   │
│   ├── services/
│   │   ├── ai_classifier.py      ← OpenAI GPT-4o-mini product normalization
│   │   └── price_matcher.py      ← DB queries: SKU lookup + similarity search
│   │
│   └── routers/
│       ├── compare.py            ← POST /api/v1/compare  (core endpoint)
│       └── health.py             ← GET /health, GET /health/deep
│
└── db/
    ├── schema.sql                ← Full PostgreSQL schema with indexes + triggers
    └── seed_mock_data.sql        ← Realistic product data across 5 vendors
```

---

## 5. Database Schema

```sql
vendors              ← 6 vendors (Grainger, HD Supply, Lowes, etc.)
  id, name, base_url, is_active

categories           ← 8 product categories
  id, name, slug, parent_id (supports sub-categories)

products             ← One row per product per vendor
  id, vendor_id, category_id
  title              ← Raw title as on vendor site
  normalized_title   ← AI-normalized (e.g., "Air Filter 20x25x1 MERV-13")
  sku, brand
  unit_type          ← "each" | "pack" | "gallon" | "sqft" | ...
  unit_quantity      ← How many units (12 for a 12-pack)
  specs JSONB        ← {"size": "20x25x1", "merv_rating": "13"}

prices               ← Separated from products for history tracking
  id, product_id
  price              ← Listed price
  price_per_unit     ← price / unit_quantity (enables fair comparison)
  is_current         ← Only one true per product (trigger-enforced)
  recorded_at

comparison_logs      ← Anonymized request audit log
  session_id, input_title, input_price, matched_category
  alternatives_count, potential_savings, response_ms
```

**Key design decisions:**
- `normalized_title` has a **GIN trigram index** for sub-10ms fuzzy search
- `prices` is separate from `products` — price changes don't require updating product rows
- `is_current` flag maintained by database trigger (not application code)
- `specs JSONB` is flexible — no schema migration needed to add product attributes

---

## 6. API Endpoint Definitions

### `POST /api/v1/compare`
Main endpoint called by the extension.

**Request:**
```json
{
  "title": "Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter",
  "price": 14.99,
  "vendor": "Grainger",
  "sku": "6KYA4",
  "unit": "each",
  "brand": "3M Filtrete",
  "page_url": "https://www.grainger.com/product/6KYA4"
}
```

**Response:**
```json
{
  "product": {
    "normalized_name": "Air Filter 20x25x1 MERV-12",
    "category": "HVAC & Filters",
    "unit_type": "each",
    "brand": "3M",
    "specs": { "size": "20x25x1", "merv_rating": "12" }
  },
  "input_price": 14.99,
  "benchmark_price": 10.52,
  "alternatives": [
    {
      "id": "uuid",
      "vendor": "Zoro",
      "title": "AIRx HEALTH 20x25x1 MERV 13 Air Filter - Box of 6",
      "price": 49.99,
      "price_per_unit": 8.33,
      "unit_type": "pack",
      "sku": "AIRX-20251-M13-6",
      "brand": "AIRx",
      "product_url": "https://www.zoro.com/...",
      "savings": 6.66,
      "savings_pct": 44.4,
      "confidence": 0.78,
      "match_reason": "title_similarity"
    },
    {
      "id": "uuid",
      "vendor": "Amazon Business",
      "title": "Nordic Pure 20x25x1 MERV 13 Air Filter, Pack of 6",
      "price": 59.99,
      "price_per_unit": 9.99,
      "unit_type": "pack",
      "savings": 5.00,
      "savings_pct": 33.4,
      "confidence": 0.82,
      "match_reason": "high_title_similarity"
    }
  ],
  "confidence": 0.82,
  "potential_savings": 6.66,
  "response_ms": 847
}
```

### `GET /health`
Returns 200 if the process is alive. Used by load balancers.

### `GET /health/deep`
Returns 200 + DB status. Used by monitoring services.

---

## 7. Product Matching Strategy

The matching engine uses a **scored, multi-signal approach** rather than binary match/no-match:

```
Signal              Points   When triggered
─────────────────────────────────────────────────────
SKU Match           60 pts   Same SKU from a different vendor
Brand Match         15 pts   Same brand name
Title Similarity    0-20 pts pg_trgm score × 20 (0.0 → 1.0)
Unit Match          5 pts    Same unit_type (each, gallon, etc.)
─────────────────────────────────────────────────────
Maximum             100 pts

Confidence = score / 100
  ≥ 0.85  HIGH   (shown with green badge)
  ≥ 0.65  MEDIUM (shown with yellow badge)
  < 0.65  LOW    (shown but flagged — may not be comparable)
```

**Why trigram similarity works for product names:**

"AIRx MERV-13 20x25x1 Air Filter Box of 6"
"Nordic Pure 20x25x1 MERV 13 Air Filter, Pack of 6"

Shared trigrams: "20x", "0x2", "x25", "25x", "5x1", "MER", "ERV", " 13", "Air", "ir ", "r F", " Fi", "Fil", "ilt", "lte", "ter", "er"

That's ~17 shared trigrams → similarity score ~0.65 → HIGH MEDIUM confidence.

**Limitations (known, acceptable for MVP):**
- Different size variants of same product can accidentally match (20x25x1 vs 20x20x1)
- Mitigated by: storing size in `specs` JSONB for future exact spec matching
- Won't match "Disposable Gloves" to "Nitrile Exam Gloves" — different vocabulary
- Mitigated by: AI category classification reduces search space first

---

## 8. Performance Architecture

```
Goal: P50 < 800ms, P95 < 2000ms end-to-end

Bottleneck Analysis:
  1. OpenAI API call:    300-600ms  ← Biggest variable
  2. Network (ext→API): 50-200ms   ← Geography dependent
  3. DB queries:        10-50ms    ← Already fast with indexes
  4. JSON serialize:    <5ms       ← Negligible

Optimization Layers:

Layer 1 — Extension Cache (Background Worker)
  Cache key: vendor::sku::price::title[0:80]
  TTL: 5 minutes
  Effect: Zero API calls for repeated views of same product
  Hit rate (estimated): 40-60% for typical shopping sessions

Layer 2 — AI Classification Cache (In-process)
  Cache key: MD5(title + brand + unit)
  TTL: Process lifetime
  Effect: ~500ms saved on repeat classifications
  Note: Move to Redis for multi-process/multi-instance deployments

Layer 3 — Database Index Strategy
  GIN trigram index: similarity() queries in <15ms vs 500ms full scan
  Partial is_current index: price lookups hit index, not heap
  Category pre-filter: reduces similarity search from all products to ~20%

Layer 4 — Response Design
  Show loading overlay immediately (zero-latency perceived feedback)
  Return only top 5 alternatives (reduces serialization, response size)
  Async DB queries where possible (FastAPI + asyncpg = true async)

Layer 5 — Connection Pool
  asyncpg pool: 2-10 connections
  Reuse warm connections: saves 50-200ms per request vs creating new
```

---

## 9. Recommended Build Order

Build in this exact sequence. Each step gives you something testable before moving to the next.

```
PHASE 1 — Database Foundation (Day 1-2)
  1. Set up Supabase project (free tier)
  2. Run schema.sql in Supabase SQL Editor
  3. Run seed_mock_data.sql
  4. Verify with: SELECT COUNT(*) FROM products;  → should return 20+
  WHY FIRST: Everything depends on data. Knowing your schema is solid
  before building API prevents painful migrations later.

PHASE 2 — Backend API (Day 2-4)
  5. Set up Python virtual environment, install requirements.txt
  6. Create .env from .env.example (fill in Supabase URL + OpenAI key)
  7. Run: uvicorn main:app --reload
  8. Test health check: GET http://localhost:8000/health/deep
  9. Test compare endpoint with curl (see example request above)
  10. Verify you get alternatives back with confidence scores
  WHY SECOND: The extension is useless without working API. Validate
  the core algorithm before building the UI.

PHASE 3 — Chrome Extension Base (Day 4-5)
  11. Open chrome://extensions
  12. Enable "Developer mode"
  13. "Load unpacked" → select extension/ directory
  14. Browse to grainger.com product page
  15. Open DevTools → Console → look for "[Nexora] Product detected:"
  WHY THIRD: Detection + extraction are the hard parts of the extension.
  Confirm they work before building the UI on top.

PHASE 4 — Extension ↔ API Integration (Day 5-6)
  16. Update API_BASE_URL in background/service-worker.js to localhost
  17. Add your extension ID to ALLOWED_ORIGINS in .env
  18. Browse to a product page — overlay should appear
  19. Verify data flowing correctly end-to-end
  WHY FOURTH: Integration issues always emerge here. Fix them with
  both systems running locally before deploying either.

PHASE 5 — Deploy Backend (Day 7)
  20. Deploy to Railway (recommended) or Vercel
      Railway: git push → auto-deploys, $5/mo, persistent connections
      Vercel: serverless, free tier, but cold starts are slower
  21. Update API_BASE_URL in service-worker.js to deployed URL
  22. Test extension against deployed API
  WHY FIFTH: Deploy early, iterate often. Don't wait until everything
  is perfect — you need to see real-world latency numbers.

PHASE 6 — Chrome Web Store Submission (Day 8-9)
  23. Create proper icons (use Figma or Canva for 16/48/128px PNGs)
  24. Update manifest.json version and description
  25. Zip the extension/ directory
  26. Submit to Chrome Web Store ($5 one-time developer fee)
  NOTE: Review takes 3-7 days. Submit while you keep building.

PHASE 7 — Expand Product Database (Ongoing)
  27. Add more products via seed SQL or a simple admin script
  28. Build a basic scraper for one vendor (Zoro has clean HTML)
  29. Set up weekly price refresh cron job
  WHY ONGOING: The extension is only valuable if the database is broad.
  Start narrow (HVAC + Cleaning + Safety) and expand based on user requests.
```

---

## 10. Technology Decision Log

**FastAPI vs Express (Node.js)**
- **Chose FastAPI** because: native async, Pydantic validation for free, automatic OpenAPI docs, OpenAI Python SDK is the reference implementation, easier path to ML features later
- Express would be fine too — decision is not critical at MVP scale

**asyncpg vs SQLAlchemy**
- **Chose asyncpg** because: 2-3x faster, true async, raw SQL is predictable
- SQLAlchemy adds ORM complexity that's unnecessary for <10 tables

**pg_trgm vs pgvector embeddings**
- **Chose pg_trgm** for MVP because: no embedding API calls (saves latency + cost), sufficient for structured product names, works with existing PostgreSQL installation
- pgvector would improve matching for semantically similar but lexically different products — add in v2

**Shadow DOM for overlay**
- **Chose Shadow DOM** because: host page CSS cannot interfere, overlay looks consistent across all vendor websites, no style collisions

**Service Worker caching**
- Extension caches by (vendor + sku + price + title) for 5 minutes
- Same product viewed multiple times = instant results after first load
- Price change would likely be a page reload anyway, resetting the cache
