from datetime import date

import pytest


def test_create_and_list_income(client):
    response = client.post(
        "/incomes/",
        json={"amount": "1850.00", "category": "Alga", "note": "Lapkričio alga", "received_date": "2026-11-28"},
    )

    assert response.status_code == 201
    data = response.json()
    assert data["amount"] == 1850.0
    assert data["category"] == "Alga"
    assert data["note"] == "Lapkričio alga"
    assert data["received_date"] == "2026-11-28"

    listed = client.get("/incomes/").json()
    assert [i["id"] for i in listed] == [data["id"]]


def test_income_defaults_to_today(client):
    response = client.post("/incomes/", json={"amount": 20, "category": "Dovana"})

    assert response.status_code == 201
    assert response.json()["received_date"] == date.today().isoformat()
    assert response.json()["note"] == ""


def test_incomes_listed_newest_first(client):
    client.post("/incomes/", json={"amount": 1, "category": "Kita", "received_date": "2026-11-01"})
    client.post("/incomes/", json={"amount": 2, "category": "Kita", "received_date": "2026-11-20"})

    assert [i["amount"] for i in client.get("/incomes/").json()] == [2.0, 1.0]


def test_delete_income(client):
    income_id = client.post("/incomes/", json={"amount": 5, "category": "Kita"}).json()["id"]

    assert client.delete(f"/incomes/{income_id}").status_code == 200
    assert client.get("/incomes/").json() == []
    assert client.delete(f"/incomes/{income_id}").status_code == 404


def test_income_categories(client):
    assert client.get("/incomes/categories").json() == ["Alga", "Dovana", "Kita"]


@pytest.mark.parametrize(
    "body",
    [
        {"amount": 0, "category": "Alga"},
        {"amount": -10, "category": "Alga"},
        {"amount": 1.005, "category": "Alga"},
        {"amount": 10, "category": "Loterija"},
    ],
)
def test_income_rejects_bad_input(client, body):
    assert client.post("/incomes/", json=body).status_code == 422
