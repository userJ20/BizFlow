import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db
from app.platform.dependencies import get_storage_tenant_id

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.documents.models import Document

router = APIRouter(prefix="/api/documents", tags=["Documents"])

STORAGE_ROOT = Path(__file__).resolve().parents[3] / "storage"
LEGACY_STORAGE_ROOT = STORAGE_ROOT / "documents"
MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".csv", ".xlsx", ".docx"}


def tenant_document_root(tenant_id: str, owner_id: uuid.UUID) -> Path:
    return STORAGE_ROOT / "tenants" / tenant_id / "documents" / str(owner_id)


def is_within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def document_path_is_allowed(path: Path, tenant_id: str, owner_id: uuid.UUID) -> bool:
    current_root = tenant_document_root(tenant_id, owner_id)
    if is_within(path, current_root):
        return True
    # Preserve downloads/deletion for records created by the pre-tenant single DB.
    return tenant_id == "single" and is_within(path, LEGACY_STORAGE_ROOT / str(owner_id))


@router.get("")
def list_documents(db: Session = Depends(get_db), owner: Owner = Depends(get_current_owner)):
    return db.scalars(
        select(Document).where(Document.owner_id == owner.id).order_by(Document.uploaded_at.desc())
    ).all()


@router.post("", status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    category: str = Form("Other attachment"),
    module: str = Form("None"),
    reference: str = Form(""),
    party: str = Form(""),
    notes: str = Form(""),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
    tenant_id: str = Depends(get_storage_tenant_id),
):
    raw_name = Path(file.filename or "document.bin").name
    ext = Path(raw_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(422, f"Unsupported file type: {ext}")

    content = await file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(413, "File exceeds 20 MB limit")

    doc_id = uuid.uuid4()
    owner_dir = tenant_document_root(tenant_id, owner.id)
    owner_dir.mkdir(parents=True, exist_ok=True)
    safe_name = f"{doc_id}_{raw_name}"
    dest = (owner_dir / safe_name).resolve()
    if not is_within(dest, owner_dir):
        raise HTTPException(400, "Invalid filename")

    dest.write_bytes(content)

    doc = Document(
        id=doc_id,
        owner_id=owner.id,
        name=raw_name,
        category=category,
        module=module,
        reference=reference,
        party=party,
        notes=notes,
        mime_type=file.content_type or "application/octet-stream",
        size_bytes=len(content),
        storage_path=str(dest),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc


@router.get("/{doc_id}/download")
def download_document(
    doc_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
    tenant_id: str = Depends(get_storage_tenant_id),
):
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.owner_id == owner.id))
    if doc is None:
        raise HTTPException(404, "Document not found")
    path = Path(doc.storage_path).resolve()
    if not path.exists() or not document_path_is_allowed(path, tenant_id, owner.id):
        raise HTTPException(404, "File missing on disk")
    return FileResponse(path, media_type=doc.mime_type, filename=doc.name)


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    doc_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
    tenant_id: str = Depends(get_storage_tenant_id),
):
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.owner_id == owner.id))
    if doc is None:
        raise HTTPException(404, "Document not found")
    path = Path(doc.storage_path).resolve()
    if path.exists() and document_path_is_allowed(path, tenant_id, owner.id):
        path.unlink()
    db.delete(doc)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
