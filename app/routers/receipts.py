import hashlib
from collections.abc import Callable

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Receipt
from app.schemas import (
    ManualExpenseCreate,
    ReceiptItemResponse,
    ReceiptItemUpdate,
    ReceiptResponse,
)
from app.services.receipt_ai import (
    CATEGORIES,
    SUPPORTED_MEDIA_TYPES,
    NotAReceiptError,
    ReceiptAIError,
    ReceiptExtraction,
    extract_receipt,
)
from app.services.receipts import (
    create_manual_expense,
    create_receipt_from_extraction,
    delete_receipt,
    find_duplicate_receipt,
    find_receipt_by_image_hash,
    get_correction_examples,
    get_receipt,
    get_receipts,
    update_receipt_item,
)

# AI tiekėjų nuotraukų riba: laikomės 5 MB
MAX_IMAGE_BYTES = 5 * 1024 * 1024

Extractor = Callable[[bytes, str, list], ReceiptExtraction]

router = APIRouter(prefix="/receipts", tags=["Receipts"])


def get_receipt_extractor() -> Extractor:
    """Testuose šią priklausomybę pakeičiame netikru AI."""
    return extract_receipt


@router.post("/scan", response_model=ReceiptResponse, status_code=201)
def scan_receipt_endpoint(
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    extractor: Extractor = Depends(
        get_receipt_extractor
    ),
):
    if image.content_type not in SUPPORTED_MEDIA_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Palaikomi formatai: JPEG, PNG, WEBP, GIF",
        )

    image_bytes = image.file.read(MAX_IMAGE_BYTES + 1)

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Tuščias failas")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Nuotrauka didesnė nei 5 MB")

    image_hash = hashlib.sha256(image_bytes).hexdigest()
    existing = find_receipt_by_image_hash(db, image_hash)
    if existing is not None:
        raise_duplicate(existing)

    try:
        extraction = extractor(
            image_bytes, image.content_type, get_correction_examples(db)
        )
    except NotAReceiptError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except ReceiptAIError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e

    existing = find_duplicate_receipt(db, extraction)
    if existing is not None:
        raise_duplicate(existing)

    try:
        return create_receipt_from_extraction(db, extraction, image_hash)
    except IntegrityError:
        # ta pati nuotrauka įkelta lygiagrečiai kita užklausa
        db.rollback()
        raise_duplicate(find_receipt_by_image_hash(db, image_hash))


def raise_duplicate(existing: Receipt | None):
    detail = "Šis čekis jau įkeltas"
    if existing is not None:
        detail += f" ({existing.store_name}, {existing.purchase_date or 'be datos'})"
    raise HTTPException(status_code=409, detail=detail)


@router.post("/manual", response_model=ReceiptResponse, status_code=201)
def create_manual_expense_endpoint(
    data: ManualExpenseCreate, db: Session = Depends(get_db)
):
    return create_manual_expense(db, data)


@router.patch("/items/{item_id}", response_model=ReceiptItemResponse)
def update_receipt_item_endpoint(
    item_id: int, data: ReceiptItemUpdate, db: Session = Depends(get_db)
):
    item = update_receipt_item(db, item_id, data)

    if item is None:
        raise HTTPException(status_code=404, detail="Receipt item not found")

    return item


@router.get("/categories", response_model=list[str])
def get_categories_endpoint():
    return CATEGORIES


@router.get("/", response_model=list[ReceiptResponse])
def get_receipts_endpoint(db: Session = Depends(get_db)):
    return get_receipts(db)


@router.get("/{receipt_id}", response_model=ReceiptResponse)
def get_receipt_endpoint(receipt_id: int, db: Session = Depends(get_db)):
    receipt = get_receipt(db, receipt_id)

    if receipt is None:
        raise HTTPException(status_code=404, detail="Receipt not found")

    return receipt


@router.delete("/{receipt_id}", response_model=ReceiptResponse)
def delete_receipt_endpoint(receipt_id: int, db: Session = Depends(get_db)):
    receipt = get_receipt(db, receipt_id)

    if receipt is None:
        raise HTTPException(status_code=404, detail="Receipt not found")

    response = ReceiptResponse.model_validate(receipt)
    delete_receipt(db, receipt_id)

    return response
