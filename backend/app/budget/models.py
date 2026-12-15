"""Database tables owned by the budget module."""

from datetime import date, datetime

from sqlalchemy import Column, Date, ForeignKey, Integer, String
from sqlmodel import Field, SQLModel

from app.core.db_types import OracleText, PortableDateTime, PortableJSON, budget_type, primary_key


class BudgetEstimateRecord(SQLModel, table=True):
    """Store an immutable estimate response and its complete input snapshot."""

    __tablename__ = "budget_estimate"

    id: int | None = Field(default=None, sa_column=primary_key("budget_estimate_seq"))
    trip_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"), nullable=False, index=True
        )
    )
    estimated_at: datetime = Field(sa_column=Column(PortableDateTime(), nullable=False))
    payload: dict = Field(sa_column=Column(PortableJSON(), nullable=False))


class BudgetPlanRecord(SQLModel, table=True):
    """Store the three independent category budgets for one trip."""

    __tablename__ = "budget_plan"

    id: int | None = Field(default=None, sa_column=primary_key("budget_plan_seq"))
    trip_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"), nullable=False, unique=True
        )
    )
    adults: int
    minors: int
    currency: str | None = Field(default=None, sa_column=Column(String(3), nullable=True))
    travel_total: float = Field(sa_column=Column(budget_type(), nullable=False))
    accommodation_total: float = Field(sa_column=Column(budget_type(), nullable=False))
    other_total: float = Field(sa_column=Column(budget_type(), nullable=False))
    updated_at: datetime = Field(sa_column=Column(PortableDateTime(), nullable=False))


class BudgetExpenseRecord(SQLModel, table=True):
    """Store an editable income or expense associated with one traveller."""

    __tablename__ = "budget_expense"

    id: int | None = Field(default=None, sa_column=primary_key("budget_expense_seq"))
    trip_id: int = Field(
        sa_column=Column(
            Integer, ForeignKey("trip_plan.id", ondelete="CASCADE"), nullable=False, index=True
        )
    )
    kind: str = Field(max_length=16)
    category: str = Field(max_length=24)
    amount: float = Field(sa_column=Column(budget_type(), nullable=False))
    currency: str | None = Field(default=None, sa_column=Column(String(3), nullable=True))
    expense_date: date = Field(sa_column=Column(Date, nullable=False))
    description: str = Field(sa_column=Column(OracleText(), nullable=False))
    traveller_name: str | None = Field(default=None, sa_column=Column(OracleText(), nullable=True))
    created_at: datetime = Field(sa_column=Column(PortableDateTime(), nullable=False))
    updated_at: datetime = Field(sa_column=Column(PortableDateTime(), nullable=False))

