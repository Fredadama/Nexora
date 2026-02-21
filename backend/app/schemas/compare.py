"""
Request and response schemas for the /compare endpoint.

These Pydantic models do three things:
1. Validate incoming request data (types, ranges, required fields)
2. Serialize response data to JSON
3. Generate OpenAPI documentation automatically

WHY STRONG TYPING HERE:
The extension sends data extracted from DOM scraping — which is inherently
messy. Pydantic's validation catches bad data (negative prices, empty titles,
etc.) before it reaches business logic.
"""

from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Optional
import re


# ─── Request ──────────────────────────────────────────────────────────────────

class CompareRequest(BaseModel):
    """Data sent from the Chrome extension when a product is detected."""

    title: str = Field(..., min_length=3, max_length=500, description="Product title from page")
    price: float = Field(..., gt=0, le=100_000, description="Current listed price in USD")
    vendor: str = Field(..., min_length=1, max_length=100, description="Vendor/retailer name")
    sku: Optional[str] = Field(None, max_length=100, description="Product SKU if available")
    unit: Optional[str] = Field("each", max_length=50, description="Unit type: each, gallon, sqft, etc.")
    brand: Optional[str] = Field(None, max_length=100, description="Brand name if extracted")
    page_url: Optional[str] = Field(None, max_length=2000, description="Source product URL")

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        # Collapse whitespace and strip
        return re.sub(r"\s+", " ", v).strip()

    @field_validator("vendor")
    @classmethod
    def clean_vendor(cls, v: str) -> str:
        return v.strip()

    @field_validator("sku")
    @classmethod
    def clean_sku(cls, v: Optional[str]) -> Optional[str]:
        if not v:
            return None
        cleaned = v.strip()
        return cleaned if cleaned else None

    @field_validator("unit")
    @classmethod
    def normalize_unit(cls, v: Optional[str]) -> str:
        if not v:
            return "each"
        return v.strip().lower()

    @field_validator("price")
    @classmethod
    def round_price(cls, v: float) -> float:
        return round(v, 2)


# ─── Response ─────────────────────────────────────────────────────────────────

class ClassifiedProduct(BaseModel):
    """AI-normalized product information."""
    normalized_name: str
    category: str
    category_id: Optional[str] = None
    unit_type: str
    brand: Optional[str] = None
    specs: dict = Field(default_factory=dict)


class Alternative(BaseModel):
    """A competitor product that could substitute the viewed item."""
    id: str
    vendor: str
    title: str
    price: float
    price_per_unit: float
    unit_type: str
    sku: Optional[str] = None
    brand: Optional[str] = None
    product_url: Optional[str] = None
    image_url: Optional[str] = None

    # How much cheaper than the current product
    savings: float          # Absolute savings: input_price - this price
    savings_pct: float      # Percentage cheaper

    # How confident we are this is truly a comparable product
    # 1.0 = same SKU match, 0.85+ = same spec match, 0.65+ = category match
    confidence: float = Field(..., ge=0.0, le=1.0)

    # Why we're confident (for debugging / future UI)
    match_reason: str


class CompareResponse(BaseModel):
    """
    Full response sent back to the Chrome extension.
    The extension uses this to render the overlay sidebar.
    """

    # AI-normalized product info (what we think the product actually is)
    product: ClassifiedProduct

    # The price the user sees right now
    input_price: float

    # Median price across all vendors for this product type
    # Used to contextualize whether the current price is fair
    benchmark_price: Optional[float] = None

    # Sorted by price (cheapest first), max 5
    alternatives: list[Alternative] = Field(default_factory=list)

    # Overall confidence in the match quality
    confidence: float = Field(..., ge=0.0, le=1.0)

    # Max savings available (input_price - cheapest_alternative.price)
    potential_savings: float = 0.0

    # How long the server took to generate this response (for perf monitoring)
    response_ms: int = 0


class HealthResponse(BaseModel):
    status: str
    database: str
    version: str = "1.0.0"
