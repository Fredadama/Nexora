-- ═══════════════════════════════════════════════════════════════════════════
-- Nexora Database Schema
-- Compatible with PostgreSQL 15+ and Supabase
--
-- Run this in order:
--   1. Enable extensions
--   2. Create tables
--   3. Create indexes
--   4. Create helper functions
--
-- To run in Supabase: paste into SQL Editor and execute
-- To run locally: psql -U postgres -d nexora -f schema.sql
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Extensions ────────────────────────────────────────────────────────────

-- pg_trgm: enables trigram similarity search for fuzzy text matching
-- This is what powers "3M N95 Respirator" matching "N95 Respirator 3M"
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- uuid-ossp: generates UUIDs (already enabled in Supabase by default)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ─── Vendors ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS vendors (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name        VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(100),
    base_url    VARCHAR(255),
    logo_url    VARCHAR(500),
    is_active   BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE vendors IS 'Supplier/retailer sources. Each product belongs to one vendor.';
COMMENT ON COLUMN vendors.name IS 'Canonical internal name used in code (e.g. "Grainger", "HD Supply")';
COMMENT ON COLUMN vendors.display_name IS 'User-facing display name';

-- ─── Categories ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS categories (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name        VARCHAR(100) NOT NULL UNIQUE,
    slug        VARCHAR(100) NOT NULL UNIQUE,
    parent_id   UUID REFERENCES categories(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE categories IS 'Product categories. Hierarchical: parent_id allows sub-categories.';
COMMENT ON COLUMN categories.slug IS 'URL-safe identifier (e.g. "hvac-filters", "cleaning-supplies")';

-- ─── Products ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS products (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    vendor_id        UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    category_id      UUID REFERENCES categories(id) ON DELETE SET NULL,

    -- Raw title as it appears on the vendor's website
    title            VARCHAR(500) NOT NULL,

    -- AI-normalized title for similarity matching
    -- Example: "Charmin Ultra Soft Bath Tissue 24 Mega Rolls" → "Toilet Paper 2-Ply"
    normalized_title VARCHAR(500),

    sku              VARCHAR(100),
    brand            VARCHAR(100),

    -- Unit type for price normalization (each, gallon, sqft, lb, etc.)
    -- CRITICAL: "each" and "12-pack" at different prices need unit normalization to compare
    unit_type        VARCHAR(50) NOT NULL DEFAULT 'each',
    unit_quantity    DECIMAL(10, 3) DEFAULT 1,  -- e.g., 12 for a 12-pack

    -- Flexible specs storage: {"merv_rating": "13", "size": "20x25x1"}
    -- JSONB is indexed and queryable in PostgreSQL — not just a blob
    specs            JSONB NOT NULL DEFAULT '{}',

    product_url      VARCHAR(2000),
    image_url        VARCHAR(2000),

    is_active        BOOLEAN NOT NULL DEFAULT true,
    last_scraped_at  TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE products IS 'One row per product per vendor. Same physical product appears multiple times across vendors.';
COMMENT ON COLUMN products.normalized_title IS 'AI-normalized for fuzzy matching. Updated when classification runs.';
COMMENT ON COLUMN products.specs IS 'Key product specifications as JSON. Schema varies by category.';
COMMENT ON COLUMN products.unit_quantity IS 'How many units in one purchase. Used to normalize price_per_unit.';

-- ─── Prices ─────────────────────────────────────────────────────────────────
-- Separated from products because prices change frequently.
-- This structure lets us track price history without touching the product record.

CREATE TABLE IF NOT EXISTS prices (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id      UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    price           DECIMAL(10, 2) NOT NULL CHECK (price >= 0),

    -- Normalized: price / unit_quantity. Enables fair comparison across pack sizes.
    -- Example: $24.99 for 12-pack = $2.08/each price_per_unit
    price_per_unit  DECIMAL(10, 4),

    currency        CHAR(3) NOT NULL DEFAULT 'USD',
    is_current      BOOLEAN NOT NULL DEFAULT true,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE prices IS 'Price history for each product. Only one row per product has is_current=true.';
COMMENT ON COLUMN prices.price_per_unit IS 'price / unit_quantity — normalized for cross-vendor comparison.';

-- ─── Comparison Logs ─────────────────────────────────────────────────────────
-- Stores anonymized records of every comparison request.
-- Used for: quality metrics, finding gaps in product database, pricing trends.
-- NO PII — session_id is a random string, not tied to a user account.

CREATE TABLE IF NOT EXISTS comparison_logs (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id          VARCHAR(64),            -- Random anonymous session identifier
    input_title         VARCHAR(500) NOT NULL,
    input_price         DECIMAL(10, 2),
    input_vendor        VARCHAR(100),
    input_sku           VARCHAR(100),
    matched_category    VARCHAR(100),
    alternatives_count  SMALLINT DEFAULT 0,
    potential_savings   DECIMAL(10, 2) DEFAULT 0,
    overall_confidence  DECIMAL(4, 3),
    response_ms         INT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE comparison_logs IS 'Anonymized audit log of every comparison. Used for quality monitoring.';

-- ═══════════════════════════════════════════════════════════════════════════
-- INDEXES
-- ═══════════════════════════════════════════════════════════════════════════

-- Products: lookup by vendor (for vendor-specific queries)
CREATE INDEX IF NOT EXISTS idx_products_vendor_id ON products(vendor_id);

-- Products: lookup by category (primary filter for matching)
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id);

-- Products: SKU lookup — the fastest match path
-- Partial index: only index rows where SKU is not null (saves space)
CREATE INDEX IF NOT EXISTS idx_products_sku
    ON products(sku)
    WHERE sku IS NOT NULL;

-- Products: trigram index for fuzzy title search
-- This is the key index for similarity() queries in price_matcher.py
-- GIN index works better than GIST for text search patterns
CREATE INDEX IF NOT EXISTS idx_products_normalized_title_trgm
    ON products USING GIN (normalized_title gin_trgm_ops);

-- Products: active products only (most queries filter this)
CREATE INDEX IF NOT EXISTS idx_products_active
    ON products(category_id, vendor_id)
    WHERE is_active = true;

-- Prices: current prices (the only ones used in comparisons)
-- Partial index covers 99% of price lookups
CREATE INDEX IF NOT EXISTS idx_prices_product_current
    ON prices(product_id, price)
    WHERE is_current = true;

-- Comparison logs: recent logs for monitoring
CREATE INDEX IF NOT EXISTS idx_comparison_logs_created
    ON comparison_logs(created_at DESC);

-- ═══════════════════════════════════════════════════════════════════════════
-- HELPER FUNCTIONS
-- ═══════════════════════════════════════════════════════════════════════════

-- Automatically update updated_at on products when the row changes
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER products_updated_at
    BEFORE UPDATE ON products
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

-- When a new price is inserted for a product, mark old prices as not current.
-- This ensures is_current=true exists on exactly one price row per product.
CREATE OR REPLACE FUNCTION maintain_current_price()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE prices
    SET is_current = false
    WHERE product_id = NEW.product_id
      AND id != NEW.id
      AND is_current = true;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER prices_maintain_current
    AFTER INSERT ON prices
    FOR EACH ROW
    EXECUTE FUNCTION maintain_current_price();
