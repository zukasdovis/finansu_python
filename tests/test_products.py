from fastapi.testclient import TestClient

from app.main import app


def test_get_products(client):
    response = client.get("/products/")

    assert response.status_code == 200
    assert isinstance(response.json(), list)


def test_create_product(client):
    product = {
        "name": "Test Laptop",
        "price": 1000,
        "category": "Electronics",
        "description": "Test product",
    }

    response = client.post("/products/", json=product)

    assert response.status_code == 200

    data = response.json()

    assert data["name"] == "Test Laptop"
    assert data["price"] == 1000
    assert data["category"] == "Electronics"
    assert data["description"] == "Test product"


def test_create_product_negative_price(client):
    product = {
        "name": "Bad Product",
        "price": -100,
        "category": "Test",
        "description": "Invalid product",
    }

    response = client.post("/products/", json=product)

    assert response.status_code == 422


def test_get_nonexistent_product(client):
    response = client.get("/products/999999")

    assert response.status_code == 404
    assert response.json()["detail"] == "Product not found"


def test_product_crud_lifecycle(client):
    # 1. Create
    product = {
        "name": "Lifecycle Laptop",
        "price": 1500,
        "category": "Electronics",
        "description": "Laptop for CRUD testing",
    }

    response = client.post("/products/", json=product)

    assert response.status_code == 200

    created_product = response.json()

    assert created_product["name"] == "Lifecycle Laptop"
    assert created_product["price"] == 1500

    product_id = created_product["id"]

    # 2. Get
    response = client.get(f"/products/{product_id}")

    assert response.status_code == 200

    fetched_product = response.json()

    assert fetched_product["id"] == product_id
    assert fetched_product["name"] == "Lifecycle Laptop"

    # 3. Update
    update = {"price": 1200, "description": "Updated description"}

    response = client.patch(f"/products/{product_id}", json=update)

    assert response.status_code == 200

    updated_product = response.json()

    assert updated_product["price"] == 1200
    assert updated_product["description"] == "Updated description"
    assert updated_product["name"] == "Lifecycle Laptop"

    # 4. Delete
    response = client.delete(f"/products/{product_id}")

    assert response.status_code == 200

    deleted_product = response.json()

    assert deleted_product["id"] == product_id

    # 5. Verify that it no longer exists
    response = client.get(f"/products/{product_id}")

    assert response.status_code == 404


def test_create_product_empty_name(client):
    product = {
        "name": "",
        "price": 100,
        "category": "Electronics",
        "description": "Invalid product",
    }

    response = client.post("/products/", json=product)

    assert response.status_code == 422


def test_delete_nonexistent_product(client):
    response = client.delete("/products/999999")

    assert response.status_code == 404
    assert response.json()["detail"] == "Product not found"
