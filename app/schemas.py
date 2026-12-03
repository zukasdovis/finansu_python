from datetime import date, datetime
from decimal import Decimal

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services.receipt_ai import CATEGORIES

INCOME_CATEGORIES = ["Alga", "Dovana", "Kita"]


class ProductCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    price: float = Field(ge=0, description="Price must be greater than or equal to 0")
    category: str = Field(min_length=1, max_length=100)
    description: str = Field(max_length=500)


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    price: float | None = Field(
        default=None, ge=0, description="Price must be greater than or equal to 0"
    )
    category: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=500)


class ProductResponse(BaseModel):
    id: int
    name: str
    price: float = Field(ge=0, description="Price must be greater than or equal to 0")
    category: str
    description: str


class ReceiptItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    quantity: float
    total_price: float
    category: str
    is_necessary: bool
    reason: str
    user_corrected: bool


class ReceiptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    store_name: str
    purchase_date: date | None
    total: float
    currency: str
    created_at: datetime
    items: list[ReceiptItemResponse]


class ReceiptItemUpdate(BaseModel):
    category: Literal[*CATEGORIES] | None = None
    is_necessary: bool | None = None


class ManualExpenseCreate(BaseModel):
    amount: Decimal = Field(gt=0, le=1_000_000, decimal_places=2)
    category: Literal[*CATEGORIES]
    note: str = Field(default="", max_length=200)
    is_necessary: bool
    purchase_date: date | None = None  # None = šiandien


class IncomeCreate(BaseModel):
    amount: Decimal = Field(gt=0, le=1_000_000, decimal_places=2)
    category: Literal[*INCOME_CATEGORIES]
    note: str = Field(default="", max_length=200)
    received_date: date | None = None  # None = šiandien


class IncomeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    amount: float
    category: str
    note: str
    received_date: date
    created_at: datetime
