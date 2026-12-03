import json
from datetime import date

import pytest

from app.main import app
from app.routers.receipts import get_receipt_extractor
from app.services.receipt_ai import (
    ExtractedItem,
    NotAReceiptError,
    ReceiptAIError,
    ReceiptExtraction,
)

FAKE_IMAGE = b"\xff\xd8\xff\xe0fake-jpeg-bytes"

FAKE_EXTRACTION = ReceiptExtraction(
    is_receipt=True,
    store_name="Maxima",
    purchase_date=date(2026, 12, 1),
    total=5.47,
    currency="EUR",
    items=[
        ExtractedItem(
            name="Pienas 2,5% 1 l",
            quantity=1,
            total_price=1.29,
            category="Maistas",
            is_necessary=True,
            reason="Pagrindinis maisto produktas",
        ),
        ExtractedItem(
            name="Šokoladas",
            quantity=2,
            total_price=4.18,
            category="Saldumynai ir užkandžiai",
            is_necessary=False,
            reason="Saldumynai nėra būtini",
        ),
    ],
)


@pytest.fixture
def fake_ai():
    calls = []

    def fake_extractor(image_bytes, media_type, corrections):
        calls.append((image_bytes, media_type, [c.name for c in corrections]))
        return FAKE_EXTRACTION

    app.dependency_overrides[get_receipt_extractor] = lambda: fake_extractor
    yield calls
    app.dependency_overrides.pop(get_receipt_extractor, None)


def override_ai_with_error(error):
    def failing_extractor(image_bytes, media_type, corrections):
        raise error

    app.dependency_overrides[get_receipt_extractor] = lambda: failing_extractor


def scan(client, content=FAKE_IMAGE, content_type="image/jpeg"):
    return client.post(
        "/receipts/scan",
        files={"image": ("receipt.jpg", content, content_type)},
    )


def test_scan_receipt_saves_items(client, fake_ai):
    response = scan(client)

    assert response.status_code == 201

    data = response.json()

    assert data["store_name"] == "Maxima"
    assert data["purchase_date"] == "2026-12-01"
    assert data["total"] == 5.47
    assert len(data["items"]) == 2
    assert data["items"][0]["name"] == "Pienas 2,5% 1 l"
    assert data["items"][0]["is_necessary"] is True
    assert data["items"][1]["is_necessary"] is False
    assert data["items"][1]["user_corrected"] is False

    # AI gavo tą pačią nuotrauką
    assert fake_ai == [(FAKE_IMAGE, "image/jpeg", [])]


def test_scanned_receipt_is_listed_and_fetchable(client, fake_ai):
    receipt_id = scan(client).json()["id"]

    response = client.get("/receipts/")
    assert response.status_code == 200
    assert [r["id"] for r in response.json()] == [receipt_id]

    response = client.get(f"/receipts/{receipt_id}")
    assert response.status_code == 200
    assert len(response.json()["items"]) == 2


def test_delete_receipt(client, fake_ai):
    receipt_id = scan(client).json()["id"]

    response = client.delete(f"/receipts/{receipt_id}")
    assert response.status_code == 200
    assert response.json()["id"] == receipt_id

    assert client.get(f"/receipts/{receipt_id}").status_code == 404


def test_get_nonexistent_receipt(client):
    response = client.get("/receipts/999999")

    assert response.status_code == 404


def test_scan_rejects_unsupported_format(client, fake_ai):
    response = scan(client, content_type="application/pdf")

    assert response.status_code == 415
    assert fake_ai == []


def test_scan_rejects_empty_file(client, fake_ai):
    response = scan(client, content=b"")

    assert response.status_code == 400
    assert fake_ai == []


def test_scan_rejects_too_large_file(client, fake_ai):
    response = scan(client, content=b"0" * (5 * 1024 * 1024 + 1))

    assert response.status_code == 413
    assert fake_ai == []


def test_scan_not_a_receipt(client):
    override_ai_with_error(NotAReceiptError("Nuotraukoje nerastas čekis"))

    response = scan(client)

    assert response.status_code == 422
    assert client.get("/receipts/").json() == []


def test_scan_ai_failure(client):
    override_ai_with_error(ReceiptAIError("AI paslaugos klaida (500)"))

    response = scan(client)

    assert response.status_code == 502
    assert client.get("/receipts/").json() == []


def test_unknown_provider_returns_502(client, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "nezinomas")

    response = scan(client)

    assert response.status_code == 502
    assert "AI_PROVIDER" in response.json()["detail"]

def fake_gemini(monkeypatch, payload):
    from types import SimpleNamespace

    from app.services import receipt_ai

    response = SimpleNamespace(text=payload)
    client = SimpleNamespace(
        models=SimpleNamespace(generate_content=lambda **kwargs: response)
    )
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setattr(receipt_ai.genai, "Client", lambda: client)
    return receipt_ai


def test_gemini_reply_is_parsed(monkeypatch):
    receipt_ai = fake_gemini(
        monkeypatch, FAKE_EXTRACTION.model_dump_json()
    )

    assert receipt_ai.extract_receipt(FAKE_IMAGE, "image/jpeg") == FAKE_EXTRACTION


def test_gemini_not_a_receipt(monkeypatch):
    not_receipt = FAKE_EXTRACTION.model_copy(update={"is_receipt": False, "items": []})
    receipt_ai = fake_gemini(monkeypatch, not_receipt.model_dump_json())

    with pytest.raises(NotAReceiptError):
        receipt_ai.extract_receipt(FAKE_IMAGE, "image/jpeg")


def test_gemini_unknown_category_is_rejected(monkeypatch):
    data = FAKE_EXTRACTION.model_dump(mode="json")
    data["items"][0]["category"] = "Maisto prekės"
    receipt_ai = fake_gemini(monkeypatch, json.dumps(data))

    with pytest.raises(ReceiptAIError):
        receipt_ai.extract_receipt(FAKE_IMAGE, "image/jpeg")


def test_correct_item_marks_it_and_feeds_next_scan(client, fake_ai):
    item = scan(client).json()["items"][1]

    response = client.patch(
        f"/receipts/items/{item['id']}", json={"is_necessary": True}
    )

    assert response.status_code == 200
    data = response.json()
    assert data["is_necessary"] is True
    assert data["category"] == "Saldumynai ir užkandžiai"
    assert data["user_corrected"] is True

    # Kitas skenavimas gauna šį pataisymą kaip pavyzdį
    scan(client, content=FAKE_IMAGE + b"other-photo")
    assert fake_ai[1][2] == ["Šokoladas"]


def test_correct_item_rejects_unknown_category(client, fake_ai):
    item = scan(client).json()["items"][0]

    response = client.patch(
        f"/receipts/items/{item['id']}", json={"category": "Nesamonė"}
    )

    assert response.status_code == 422


def test_correct_nonexistent_item(client):
    response = client.patch("/receipts/items/999999", json={"is_necessary": True})

    assert response.status_code == 404


def test_corrections_are_added_to_prompt():
    from types import SimpleNamespace

    from app.services.receipt_ai import SYSTEM_PROMPT, build_system_prompt

    assert build_system_prompt([]) == SYSTEM_PROMPT

    prompt = build_system_prompt(
        [SimpleNamespace(name="Kava", category="Gėrimai", is_necessary=True)]
    )
    assert '- "Kava": category=Gėrimai, is_necessary=true' in prompt


def test_categories_endpoint(client):
    response = client.get("/receipts/categories")

    assert response.status_code == 200
    assert "Maistas" in response.json()


def test_same_photo_twice_is_rejected_without_ai(client, fake_ai):
    assert scan(client).status_code == 201

    response = scan(client)

    assert response.status_code == 409
    assert "jau įkeltas" in response.json()["detail"]
    assert len(fake_ai) == 1  # antrą kartą AI nekviestas
    assert len(client.get("/receipts/").json()) == 1


def test_same_receipt_new_photo_is_rejected(client, fake_ai):
    assert scan(client).status_code == 201

    response = scan(client, content=FAKE_IMAGE + b"other-photo")

    assert response.status_code == 409
    assert len(client.get("/receipts/").json()) == 1


def test_different_receipt_same_day_and_total_is_saved(client):
    other = FAKE_EXTRACTION.model_copy(
        update={
            "items": [
                FAKE_EXTRACTION.items[0].model_copy(update={"total_price": 2.00}),
                FAKE_EXTRACTION.items[1].model_copy(update={"total_price": 3.47}),
            ]
        }
    )
    results = iter([FAKE_EXTRACTION, other])
    app.dependency_overrides[get_receipt_extractor] = lambda: (
        lambda image_bytes, media_type, corrections: next(results)
    )

    assert scan(client).status_code == 201
    assert scan(client, content=FAKE_IMAGE + b"other-photo").status_code == 201
    assert len(client.get("/receipts/").json()) == 2


def test_receipt_without_date_is_never_a_content_duplicate(client):
    undated = FAKE_EXTRACTION.model_copy(update={"purchase_date": None})
    app.dependency_overrides[get_receipt_extractor] = lambda: (
        lambda image_bytes, media_type, corrections: undated
    )

    assert scan(client).status_code == 201
    assert scan(client, content=FAKE_IMAGE + b"other-photo").status_code == 201



def test_manual_expense_is_saved_as_one_item_receipt(client):
    response = client.post(
        "/receipts/manual",
        json={
            "amount": "12.50",
            "category": "Restoranai ir kavinės",
            "note": "Pietūs su draugais",
            "is_necessary": False,
            "purchase_date": "2026-12-02",
        },
    )

    assert response.status_code == 201
    data = response.json()
    assert data["store_name"] == "Pietūs su draugais"
    assert data["purchase_date"] == "2026-12-02"
    assert data["total"] == 12.5
    assert len(data["items"]) == 1
    assert data["items"][0]["category"] == "Restoranai ir kavinės"
    assert data["items"][0]["is_necessary"] is False


def test_manual_expense_defaults_to_category_name_and_today(client):
    from datetime import date

    response = client.post(
        "/receipts/manual",
        json={"amount": 3, "category": "Transportas", "is_necessary": True},
    )

    assert response.status_code == 201
    data = response.json()
    assert data["store_name"] == "Transportas"
    assert data["purchase_date"] == date.today().isoformat()


@pytest.mark.parametrize(
    "body",
    [
        {"amount": 0, "category": "Maistas", "is_necessary": True},
        {"amount": -5, "category": "Maistas", "is_necessary": True},
        {"amount": 1.005, "category": "Maistas", "is_necessary": True},
        {"amount": 5, "category": "Nesamonė", "is_necessary": True},
    ],
)
def test_manual_expense_rejects_bad_input(client, body):
    assert client.post("/receipts/manual", json=body).status_code == 422
