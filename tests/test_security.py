from fastapi.testclient import TestClient

from app.main import app


def test_request_without_api_key_is_rejected(client):
    response = TestClient(app).get("/receipts/")

    assert response.status_code == 401


def test_request_with_wrong_api_key_is_rejected(client):
    response = TestClient(app, headers={"X-API-Key": "neteisingas"}).get("/receipts/")

    assert response.status_code == 401


def test_missing_server_key_fails_closed(client, monkeypatch):
    monkeypatch.delenv("API_KEY")

    response = client.get("/receipts/")

    assert response.status_code == 500
