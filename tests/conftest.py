import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from dotenv import load_dotenv

from app.main import app
from app.database import Base, get_db

load_dotenv()

TEST_DATABASE_URL = os.environ["TEST_DATABASE_URL"]
TEST_API_KEY = "test-api-key"

test_engine = create_engine(TEST_DATABASE_URL)

TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture(scope="session", autouse=True)
def setup_database():
    Base.metadata.create_all(bind=test_engine)

    yield

    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture
def client():
    def override_get_db():
        db = TestSessionLocal()

        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    os.environ["API_KEY"] = TEST_API_KEY
    with TestClient(app, headers={"X-API-Key": TEST_API_KEY}) as client:
        yield client

    app.dependency_overrides.clear()

    with test_engine.begin() as connection:
        connection.execute(text("TRUNCATE TABLE products, receipts, receipt_items, incomes RESTART IDENTITY CASCADE"))
