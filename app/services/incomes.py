from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Income
from app.schemas import IncomeCreate


def create_income(db: Session, data: IncomeCreate) -> Income:
    income = Income(
        amount=data.amount,
        category=data.category,
        note=data.note.strip(),
        received_date=data.received_date or date.today(),
    )

    db.add(income)
    db.commit()
    db.refresh(income)

    return income


def get_incomes(db: Session) -> list[Income]:
    return list(
        db.scalars(
            select(Income).order_by(Income.received_date.desc(), Income.id.desc())
        ).all()
    )


def delete_income(db: Session, income_id: int) -> Income | None:
    income = db.get(Income, income_id)

    if income is None:
        return None

    db.delete(income)
    db.commit()

    return income
