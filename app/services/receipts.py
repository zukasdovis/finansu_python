from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Receipt, ReceiptItem
from app.schemas import ManualExpenseCreate, ReceiptItemUpdate
from app.services.receipt_ai import ReceiptExtraction

# Kiek naujausių vartotojo pataisymų siunčiam AI kaip pavyzdžius
MAX_CORRECTION_EXAMPLES = 30


def _money(value: float) -> Decimal:
    return Decimal(str(round(value, 2)))


def find_receipt_by_image_hash(db: Session, image_hash: str) -> Receipt | None:
    return db.scalar(select(Receipt).where(Receipt.image_hash == image_hash))


def find_duplicate_receipt(
    db: Session, extraction: ReceiptExtraction
) -> Receipt | None:
    """Tas pats čekis, nufotografuotas iš naujo: sutampa data, suma ir visų prekių kainos."""
    # shortcut: be datos dublikato neatpažįstam, kad neblokuotume tikrų pirkinių
    if extraction.purchase_date is None:
        return None

    prices = sorted(_money(item.total_price) for item in extraction.items)
    candidates = db.scalars(
        select(Receipt).where(
            Receipt.purchase_date == extraction.purchase_date,
            Receipt.total == _money(extraction.total),
        )
    )
    for receipt in candidates:
        if sorted(item.total_price for item in receipt.items) == prices:
            return receipt

    return None


def create_receipt_from_extraction(
    db: Session, extraction: ReceiptExtraction, image_hash: str | None = None
) -> Receipt:
    receipt = Receipt(
        image_hash=image_hash,
        store_name=extraction.store_name[:200],
        purchase_date=extraction.purchase_date,
        total=extraction.total,
        currency=(extraction.currency or "EUR")[:3].upper(),
        items=[
            ReceiptItem(
                name=item.name[:200],
                quantity=item.quantity,
                total_price=item.total_price,
                category=item.category[:100],
                is_necessary=item.is_necessary,
                reason=item.reason[:300],
                user_corrected=False,
            )
            for item in extraction.items
        ],
    )

    db.add(receipt)
    db.commit()
    db.refresh(receipt)

    return receipt


def get_receipts(db: Session) -> list[Receipt]:
    # selectinload: visos prekės viena užklausa, o ne po vieną kiekvienam čekiui
    return list(db.scalars(select(Receipt).options(selectinload(Receipt.items)).order_by(Receipt.id.desc())).all())


def get_receipt(db: Session, receipt_id: int) -> Receipt | None:
    return db.get(Receipt, receipt_id)


def delete_receipt(db: Session, receipt_id: int) -> Receipt | None:
    receipt = db.get(Receipt, receipt_id)

    if receipt is None:
        return None

    db.delete(receipt)
    db.commit()

    return receipt


def update_receipt_item(
    db: Session, item_id: int, data: ReceiptItemUpdate
) -> ReceiptItem | None:
    item = db.get(ReceiptItem, item_id)

    if item is None:
        return None

    changes = data.model_dump(exclude_none=True)
    if changes:
        for field, value in changes.items():
            setattr(item, field, value)
        item.user_corrected = True
        item.reason = "Pakeista vartotojo"
        db.commit()
        db.refresh(item)

    return item


def get_correction_examples(db: Session) -> list[ReceiptItem]:
    return list(
        db.scalars(
            select(ReceiptItem)
            .where(ReceiptItem.user_corrected.is_(True))
            .order_by(ReceiptItem.id.desc())
            .limit(MAX_CORRECTION_EXAMPLES)
        ).all()
    )


def create_manual_expense(db: Session, data: ManualExpenseCreate) -> Receipt:
    """Ranka įvesta išlaida saugoma kaip čekis su viena eilute."""
    title = data.note.strip() or data.category
    receipt = Receipt(
        store_name=title,
        purchase_date=data.purchase_date or date.today(),
        total=data.amount,
        currency="EUR",
        items=[
            ReceiptItem(
                name=title,
                quantity=1,
                total_price=data.amount,
                category=data.category,
                is_necessary=data.is_necessary,
                reason="Įvesta ranka",
                # ne AI pavyzdys: laisvas tekstas nėra čekio prekės pavadinimas
                user_corrected=False,
            )
        ],
    )

    db.add(receipt)
    db.commit()
    db.refresh(receipt)

    return receipt
