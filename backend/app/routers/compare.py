"""
Compare Router

The single most important API endpoint in the entire system.
Every overlay display flows through here.

Performance targets:
  - P50 (median): < 800ms
  - P95: < 2000ms (our SLA target)
  - P99: < 3000ms

The two biggest latency contributors:
  1. OpenAI API call (~300-600ms) — can be cached
  2. Database query (~10-50ms) — already fast with indexes
"""

import time
import logging
from fastapi import APIRouter, HTTPException, Request
from app.schemas.compare import CompareRequest, CompareResponse, ClassifiedProduct, Alternative
from app.services.ai_classifier import classify_product
from app.services.price_matcher import find_alternatives, calculate_benchmark
from app.database import get_pool

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1", tags=["compare"])


@router.post("/compare", response_model=CompareResponse)
async def compare_product(request: Request, body: CompareRequest) -> CompareResponse:
    """
    Main comparison endpoint.

    Given a product being viewed on a vendor website, returns:
    - Normalized product name and category
    - Up to 5 cheaper alternatives from other vendors
    - Benchmark price (median market price)
    - Potential savings amount
    - Confidence score

    Called by the Chrome extension content script on every product page.
    """
    start_time = time.monotonic()

    logger.info(
        "Compare request received",
        extra={
            "title": body.title[:60],
            "vendor": body.vendor,
            "price": body.price,
            "has_sku": body.sku is not None,
        },
    )

    # ── Step 1: AI Classification ────────────────────────────────────────────
    # This is the "brain" — turns noisy product text into structured data.
    # Without this step, "Charmin Ultra Soft Toilet Paper 12 Mega Rolls" and
    # "Bathroom Tissue, 2-Ply, 500 Sheets, White" would never match.

    try:
        classification = await classify_product(
            title=body.title,
            brand=body.brand,
            unit=body.unit,
        )
    except Exception as e:
        logger.warning("Classification failed, using fallback", extra={"error": str(e)})
        classification = {
            "normalized_name": body.title[:100],
            "category": "Other",
            "unit_type": body.unit or "each",
            "brand": body.brand,
            "specs": {},
        }

    # ── Step 2: Price Matching ───────────────────────────────────────────────
    # Query the database for comparable products from other vendors.

    pool = await get_pool()

    try:
        alternatives_raw = await find_alternatives(
            category=classification["category"],
            normalized_name=classification["normalized_name"],
            input_price=body.price,
            unit_type=classification["unit_type"],
            excluded_vendor=body.vendor,
            sku=body.sku,
            brand=classification.get("brand"),
        )
    except Exception as e:
        logger.error("Price matching failed", extra={"error": str(e)})
        alternatives_raw = []

    # ── Step 3: Benchmark Price ──────────────────────────────────────────────
    try:
        benchmark_price = await calculate_benchmark(
            category=classification["category"],
            unit_type=classification["unit_type"],
            pool=pool,
        )
    except Exception:
        benchmark_price = None

    # ── Step 4: Build Response ───────────────────────────────────────────────

    alternatives = [
        Alternative(
            id=alt["id"],
            vendor=alt["vendor"],
            title=alt["title"],
            price=alt["price"],
            price_per_unit=alt["price_per_unit"],
            unit_type=alt["unit_type"],
            sku=alt.get("sku"),
            brand=alt.get("brand"),
            product_url=alt.get("product_url"),
            image_url=alt.get("image_url"),
            savings=alt["savings"],
            savings_pct=alt["savings_pct"],
            confidence=alt["confidence"],
            match_reason=alt["match_reason"],
        )
        for alt in alternatives_raw
    ]

    # Overall confidence = highest confidence alternative (or 0 if none)
    overall_confidence = max((a.confidence for a in alternatives), default=0.0)

    # Potential savings = max savings from the list (already sorted cheapest first)
    potential_savings = max((a.savings for a in alternatives if a.savings > 0), default=0.0)

    elapsed_ms = int((time.monotonic() - start_time) * 1000)

    if elapsed_ms > 2000:
        logger.warning("Slow comparison response", extra={"ms": elapsed_ms, "vendor": body.vendor})

    logger.info(
        "Compare response sent",
        extra={
            "ms": elapsed_ms,
            "alternatives_count": len(alternatives),
            "potential_savings": potential_savings,
            "category": classification["category"],
        },
    )

    return CompareResponse(
        product=ClassifiedProduct(
            normalized_name=classification["normalized_name"],
            category=classification["category"],
            unit_type=classification["unit_type"],
            brand=classification.get("brand"),
            specs=classification.get("specs", {}),
        ),
        input_price=body.price,
        benchmark_price=benchmark_price,
        alternatives=alternatives,
        confidence=round(overall_confidence, 3),
        potential_savings=round(potential_savings, 2),
        response_ms=elapsed_ms,
    )
