
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.orm import Session

from app.models.owner import Owner
from app.models.supplier import Supplier
from app.modules.auth.dependencies import get_current_owner
from app.platform.compat import get_compatible_db
from app.modules.suppliers.schemas import (
    SupplierCreate,
    SupplierResponse,
    SupplierUpdate,
)

router = APIRouter(
    prefix="/api/suppliers",
    tags=["Suppliers"],
)


@router.get("", response_model=list[SupplierResponse])
def list_suppliers(
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    statement = (
        select(Supplier)
        .where(Supplier.owner_id == owner.id)
        .order_by(Supplier.created_at.desc())
    )

    return db.scalars(statement).all()


@router.post(
    "",
    response_model=SupplierResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_supplier(
    payload: SupplierCreate,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    supplier = Supplier(
        owner_id=owner.id,
        name=payload.name.strip(),
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
        notes=payload.notes,
    )

    db.add(supplier)
    db.commit()
    db.refresh(supplier)

    return supplier


@router.get("/{supplier_id}", response_model=SupplierResponse)
def get_supplier(
    supplier_id: UUID,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    statement = select(Supplier).where(
        Supplier.id == supplier_id,
        Supplier.owner_id == owner.id,
    )

    supplier = db.scalar(statement)

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    return supplier


@router.put("/{supplier_id}", response_model=SupplierResponse)
def update_supplier(
    supplier_id: UUID,
    payload: SupplierUpdate,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    supplier = db.scalar(
        select(Supplier).where(
            Supplier.id == supplier_id,
            Supplier.owner_id == owner.id,
        )
    )

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    updates = payload.model_dump(exclude_unset=True)

    if "name" in updates:
        if updates["name"] is None or not updates["name"].strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Supplier name cannot be empty.",
            )
        updates["name"] = updates["name"].strip()

    for field, value in updates.items():
        setattr(supplier, field, value)

    db.commit()
    db.refresh(supplier)

    return supplier


@router.delete(
    "/{supplier_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_supplier(
    supplier_id: UUID,
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    supplier = db.scalar(
        select(Supplier).where(
            Supplier.id == supplier_id,
            Supplier.owner_id == owner.id,
        )
    )

    if supplier is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found.",
        )

    db.delete(supplier)
    try:
        db.commit()
    except (IntegrityError, ProgrammingError):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This supplier has financial records and cannot be deleted.",
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
