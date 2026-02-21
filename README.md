# Nexora — Real-Time Procurement Intelligence

Stop overpaying before you checkout.

Nexora is a Chrome extension that automatically detects products on supplier websites and instantly shows you cheaper alternatives — while you're browsing, before you buy.

---

## What It Does

When a property or community manager browses Grainger, HD Supply, Lowes, Amazon Business, or any supplier site:

1. Extension detects the product page automatically
2. Extracts title, price, SKU, and unit measurement
3. AI normalizes the product into a canonical form
4. Backend searches a pricing database across vendors
5. Sidebar overlay appears showing cheaper options + potential savings

No invoice uploads. No post-purchase reports. Real-time, on-page, before checkout.

---

## Repository Structure

```
Nexora/
├── extension/          Chrome Extension (Manifest V3)
│   ├── manifest.json
│   ├── background/     Service worker (caching, routing)
│   ├── content/        Page scripts (detect, extract, overlay)
│   ├── popup/          Extension toolbar popup
│   └── styles/         CSS for shadow host element
│
├── backend/            FastAPI backend server
│   ├── main.py         Entry point
│   ├── app/
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── schemas/    Pydantic request/response models
│   │   ├── services/   AI classifier + price matcher
│   │   └── routers/    API route handlers
│   └── db/
│       ├── schema.sql          PostgreSQL schema
│       └── seed_mock_data.sql  Mock product data
│
└── ARCHITECTURE.md     Full system architecture documentation
```

---

## Quick Start

### 1. Database Setup (Supabase)

1. Create a free project at [supabase.com](https://supabase.com)
2. Open SQL Editor → paste and run `backend/db/schema.sql`
3. Run `backend/db/seed_mock_data.sql` for mock product data

### 2. Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env
# Edit .env: add DATABASE_URL and OPENAI_API_KEY

uvicorn main:app --reload --port 8000
```

Test it:
```bash
curl -X POST http://localhost:8000/api/v1/compare \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Filtrete 20x25x1 MPR 1500 MERV-12 Air Filter",
    "price": 14.99,
    "vendor": "Grainger",
    "sku": "6KYA4",
    "unit": "each"
  }'
```

Docs available at: http://localhost:8000/docs

### 3. Chrome Extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** → select the `extension/` directory
4. Update `API_BASE_URL` in `extension/background/service-worker.js` to `http://localhost:8000`
5. Browse to any product page on Grainger, Lowes, or Amazon

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Extension | Chrome MV3, vanilla JS | No build step, easy to load unpacked |
| Backend | Python FastAPI | Native async, Pydantic validation, auto OpenAPI docs |
| Database | PostgreSQL (Supabase) | pg_trgm for fuzzy matching, JSONB for specs |
| AI | OpenAI GPT-4o-mini | 100x cheaper than GPT-4, fast enough for real-time |
| Hosting | Railway / Vercel | Zero-config deploy |

---

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for:
- Full system diagram
- Step-by-step data flow
- Database schema design decisions
- Product matching algorithm
- Performance optimization strategy
- Recommended build order

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string (from Supabase) |
| `OPENAI_API_KEY` | Yes | OpenAI API key for product classification |
| `ALLOWED_ORIGINS` | No | Chrome extension ID for CORS (defaults to `*`) |
| `OPENAI_MODEL` | No | Defaults to `gpt-4o-mini` |
| `ENVIRONMENT` | No | `development` or `production` |

---

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/compare` | Compare product — main extension endpoint |
| `GET` | `/health` | Shallow health check |
| `GET` | `/health/deep` | Deep health check (verifies DB) |
| `GET` | `/docs` | OpenAPI documentation (dev only) |

---

## Supported Vendors (Detection)

The extension has site-specific extractors for:
- Grainger
- HD Supply
- Lowe's
- Home Depot
- Amazon / Amazon Business

Generic JSON-LD + DOM extraction works on most other e-commerce sites.

---

## Development Roadmap

**MVP (this repo):**
- [x] Product page detection
- [x] Price extraction (JSON-LD, OG tags, site-specific, generic)
- [x] AI product normalization
- [x] Fuzzy similarity matching (pg_trgm)
- [x] Sidebar overlay UI (Shadow DOM)
- [x] Mock competitor pricing database
- [x] Benchmark price calculation

**Post-MVP:**
- [ ] Real vendor price scraping (Playwright + cron)
- [ ] pgvector semantic matching (v2 — better cross-vocabulary matching)
- [ ] User accounts + savings history
- [ ] Savings reports by category
- [ ] Slack/email alerts for price drops
- [ ] Multi-currency support

---

## License

MIT
