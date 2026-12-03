"""add receipt image hash

Revision ID: b2d4f6a8c0e1
Revises: a1c3e5f7b9d2
Create Date: 2026-12-03 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b2d4f6a8c0e1"
down_revision: Union[str, Sequence[str], None] = "a1c3e5f7b9d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # nullable: jau įkelti čekiai neturi išsaugotos nuotraukos sumos
    op.add_column(
        "receipts", sa.Column("image_hash", sa.String(length=64), nullable=True)
    )
    op.create_unique_constraint(
        "uq_receipts_image_hash", "receipts", ["image_hash"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_receipts_image_hash", "receipts", type_="unique")
    op.drop_column("receipts", "image_hash")
