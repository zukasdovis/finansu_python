from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import INCOME_CATEGORIES, IncomeCreate, IncomeResponse
from app.services.incomes import create_income, delete_income, get_incomes

router = APIRouter(prefix="/incomes", tags=["Incomes"])


@router.get("/categories", response_model=list[str])
def get_income_categories_endpoint():
    return INCOME_CATEGORIES


@router.post("/", response_model=IncomeResponse, status_code=201)
def create_income_endpoint(data: IncomeCreate, db: Session = Depends(get_db)):
    return create_income(db, data)


@router.get("/", response_model=list[IncomeResponse])
def get_incomes_endpoint(db: Session = Depends(get_db)):
    return get_incomes(db)


@router.delete("/{income_id}", response_model=IncomeResponse)
def delete_income_endpoint(income_id: int, db: Session = Depends(get_db)):
    income = delete_income(db, income_id)

    if income is None:
        raise HTTPException(status_code=404, detail="Income not found")

    return income
