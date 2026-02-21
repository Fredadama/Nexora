"""
Price Matcher Service

Core business logic: given a classified product, find comparable items in the
pricing database and score them by relevance.

MATCHING ALGORITHM (scored, multi-signal approach):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Rather than binary match/no-match, we score each candidate on multiple signals
and rank by total score. This lets partial matches surface with lower confidence
instead of being silently discarded.

Scoring signals (max 100 points):
  1. SKU Match        → 60 pts  (same SKU = almost certainly same product)
  2. Brand Match      → 15 pts  (same brand = likely same product line)
  3. Title Similarity → 0-20 pts (pg_trgm trigram similarity, scaled)
  4. Unit Match       → 5 pts   (same unit type = directly comparable pricing)

Confidence score = total_points / 100
  ≥ 0.85 → HIGH   (SKU match or very close title)
  ≥ 0.65 → MEDIUM (same brand + similar title)
  < 0.65 → LOW    (category match only)

WHY NOT VECTOR EMBEDDINGS FOR MVP:
pgvector embeddings give better semantic matching but require:
  1. Running an embedding model at comparison time (adds ~200ms)
  2. Storing 1536-dimension vectors per product
  3. More complex infrastructure

For MVP with a curated product database, trigram similarity + exact field
matching is sufficient and runs in <10ms. Add embeddings in v2 when you have
real usage data to justify the complexity.
"""

import logging
import asyncpg
from app.database import get_pool

logger = logging.getLogger(__name__)

# Minimum confidence to include a result in the response
MIN_CONFIDENCE = 0.30

# Maximum alternatives to return
MAX_ALTERNATIVES = 5


async def find_alternatives(
    category: str,
    normalized_name: str,
    input_price: float,
    unit_type: str,
    excluded_vendor: str,
    sku: str | None = None,
    brand: str | None = None,
) -> list[dict]:
    """
    Query the database for products comparable to the classified input product.

    Returns a list of alternative dicts, sorted by price (cheapest first),
    filtered to only include products from OTHER vendors.
    """
    pool = await get_pool()

    async with pool.acquire() as conn:
        # Step 1: Try SKU match across all vendors (highest confidence)
        sku_matches = []
        if sku:
            sku_matches = await _find_by_sku(conn, sku, excluded_vendor, input_price)

        # Step 2: Category + text similarity search
        text_matches = await _find_by_similarity(
            conn=conn,
            category=category,
            normalized_name=normalized_name,
            unit_type=unit_type,
            excluded_vendor=excluded_vendor,
            brand=brand,
            input_price=input_price,
        )

        # Merge results, deduplicate by product ID, prefer SKU matches
        seen_ids = set()
        results = []

        for match in sku_matches:
            match["match_reason"] = "sku_match"
            seen_ids.add(match["id"])
            results.append(match)

        for match in text_matches:
            if match["id"] not in seen_ids:
                seen_ids.add(match["id"])
                results.append(match)

        # Sort: cheapest first (best value to the buyer)
        results.sort(key=lambda x: x["price"])

        return results[:MAX_ALTERNATIVES]


async def calculate_benchmark(category: str, unit_type: str, pool: asyncpg.Pool) -> float | None:
    """
    Calculate the median price for a product category + unit combination.
    Used to show the buyer whether the current price is fair vs market.
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY pr.price_per_unit) AS median_price
            FROM prices pr
            JOIN products p ON p.id = pr.product_id
            JOIN categories c ON c.id = p.category_id
            WHERE c.name = $1
              AND p.unit_type = $2
              AND pr.is_current = true
            """,
            category,
            unit_type,
        )
        return float(row["median_price"]) if row and row["median_price"] else None


# ─── Private Query Helpers ─────────────────────────────────────────────────────

async def _find_by_sku(
    conn: asyncpg.Connection,
    sku: str,
    excluded_vendor: str,
    input_price: float,
) -> list[dict]:
    """Find products with the exact same SKU from other vendors."""
    rows = await conn.fetch(
        """
        SELECT
            p.id::text,
            v.name AS vendor,
            p.title,
            p.sku,
            p.brand,
            p.unit_type,
            p.product_url,
            p.image_url,
            pr.price,
            pr.price_per_unit,
            -- SKU match gets maximum score
            1.0 AS similarity_score
        FROM products p
        JOIN vendors v ON v.id = p.vendor_id
        JOIN prices pr ON pr.product_id = p.id AND pr.is_current = true
        WHERE p.sku = $1
          AND v.name != $2
          AND v.is_active = true
        ORDER BY pr.price ASC
        LIMIT 5
        """,
        sku,
        excluded_vendor,
    )

    return [_build_alternative(row, input_price, 0.95, "sku_match") for row in rows]


async def _find_by_similarity(
    conn: asyncpg.Connection,
    category: str,
    normalized_name: str,
    unit_type: str,
    excluded_vendor: str,
    brand: str | None,
    input_price: float,
) -> list[dict]:
    """
    Find similar products using trigram similarity on title within the same category.

    pg_trgm breaks text into 3-character sequences and measures overlap.
    "3M N95 Respirator" and "N95 Disposable Respirator 3M" share most trigrams → high similarity.
    This works well for product names where key terms repeat.
    """
    rows = await conn.fetch(
        """
        SELECT
            p.id::text,
            v.name AS vendor,
            p.title,
            p.sku,
            p.brand,
            p.unit_type,
            p.product_url,
            p.image_url,
            pr.price,
            pr.price_per_unit,
            similarity(p.normalized_title, $1) AS similarity_score,
            -- Score components for confidence calculation
            CASE WHEN p.brand = $5 AND p.brand IS NOT NULL THEN 15 ELSE 0 END AS brand_score,
            CASE WHEN p.unit_type = $3 THEN 5 ELSE 0 END AS unit_score
        FROM products p
        JOIN vendors v ON v.id = p.vendor_id
        JOIN categories c ON c.id = p.category_id
        JOIN prices pr ON pr.product_id = p.id AND pr.is_current = true
        WHERE c.name = $2
          AND v.name != $4
          AND v.is_active = true
          AND similarity(p.normalized_title, $1) > 0.15
        ORDER BY similarity_score DESC, pr.price ASC
        LIMIT 20
        """,
        normalized_name,
        category,
        unit_type,
        excluded_vendor,
        brand or "",
    )

    results = []
    for row in rows:
        # Calculate composite confidence score
        title_score = float(row["similarity_score"]) * 20   # 0-20 pts
        brand_score = float(row["brand_score"])              # 0 or 15 pts
        unit_score = float(row["unit_score"])                # 0 or 5 pts
        total_score = title_score + brand_score + unit_score  # max 40 pts from text match alone

        # Normalize to 0-1 confidence (40 points = high confidence from text)
        # SKU match adds 60 pts on top — handled separately
        confidence = min(total_score / 40, 1.0)

        if confidence < MIN_CONFIDENCE:
            continue

        match_reason = _determine_match_reason(row["similarity_score"], brand_score, unit_score)
        results.append(_build_alternative(row, input_price, confidence, match_reason))

    return results


def _build_alternative(
    row: asyncpg.Record,
    input_price: float,
    confidence: float,
    match_reason: str,
) -> dict:
    """Build a standardized alternative dict from a database row."""
    price = float(row["price"])
    price_per_unit = float(row["price_per_unit"]) if row["price_per_unit"] else price
    savings = round(input_price - price, 2)
    savings_pct = round((savings / input_price) * 100, 1) if input_price > 0 else 0.0

    return {
        "id": row["id"],
        "vendor": row["vendor"],
        "title": row["title"],
        "price": price,
        "price_per_unit": price_per_unit,
        "unit_type": row["unit_type"],
        "sku": row["sku"],
        "brand": row["brand"],
        "product_url": row["product_url"],
        "image_url": row["image_url"],
        "savings": savings,
        "savings_pct": savings_pct,
        "confidence": round(confidence, 3),
        "match_reason": match_reason,
    }


def _determine_match_reason(similarity: float, brand_score: float, unit_score: float) -> str:
    if float(similarity) >= 0.70:
        return "high_title_similarity"
    if brand_score > 0 and float(similarity) >= 0.40:
        return "brand_and_title_match"
    if float(similarity) >= 0.40:
        return "title_similarity"
    return "category_match"
