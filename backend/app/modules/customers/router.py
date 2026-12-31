
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.orm import Session

from app.models.customer import Customer
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.platform.compat import get_compatible_db
from app.modules.customers.schemas import (
    CustomerCreate,
    CustomerResponse,
    CustomerUpdate,
)

router = APIRouter(
    prefix="/api/customers",
    tags=["Customers"],
)


@router.get("", response_model=list[CustomerResponse])
def list_customers(
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    statement = (
        select(Customer)
        .where(Customer.owner_id == owner.id)
        .order_by(Customer.created_at.desc())
    )

    return db.scalars(statement).all()


@router.post(
    "",
    response_model=CustomerResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_customer(
    payload: CustomerCreate,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    customer = Customer(
        owner_id=owner.id,
        name=payload.name.strip(),
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
        notes=payload.notes,
    )

    db.add(customer)
    db.commit()
    db.refresh(customer)

    return customer


@router.get("/{customer_id}", response_model=CustomerResponse)
def get_customer(
    customer_id: UUID,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    statement = select(Customer).where(
        Customer.id == customer_id,
        Customer.owner_id == owner.id,
    )

    customer = db.scalar(statement)

    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer not found.",
        )

    return customer


@router.put("/{customer_id}", response_model=CustomerResponse)
def update_customer(
    customer_id: UUID,
    payload: CustomerUpdate,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    customer = db.scalar(
        select(Customer).where(
            Customer.id == customer_id,
            Customer.owner_id == owner.id,
        )
    )

    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer not found.",
        )

    updates = payload.model_dump(exclude_unset=True)

    if "name" in updates:
        if updates["name"] is None or not updates["name"].strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Customer name cannot be empty.",
            )
        updates["name"] = updates["name"].strip()

    for field, value in updates.items():
        setattr(customer, field, value)

    db.commit()
    db.refresh(customer)

    return customer


@router.delete(
    "/{customer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_customer(
    customer_id: UUID,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    customer = db.scalar(
        select(Customer).where(
            Customer.id == customer_id,
            Customer.owner_id == owner.id,
        )
    )

    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer not found.",
        )

    db.delete(customer)
    try:
        db.commit()
    except (IntegrityError, ProgrammingError):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This customer has financial records and cannot be deleted.",
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
