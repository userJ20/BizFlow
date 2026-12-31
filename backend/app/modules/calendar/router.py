import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.calendar.models import CalendarEvent, Notification

router = APIRouter(prefix="/api/calendar", tags=["Calendar & Notifications"])


class EventIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    date: str = Field(min_length=1, max_length=20)
    time: str = ""
    event_type: str = "Other"
    related_party: str = ""
    notes: str = ""


@router.get("/events")
def list_events(db: Session = Depends(get_db), owner: Owner = Depends(get_current_owner)):
    return db.scalars(
        select(CalendarEvent).where(CalendarEvent.owner_id == owner.id).order_by(CalendarEvent.date)
    ).all()


@router.post("/events", status_code=status.HTTP_201_CREATED)
def create_event(
    body: EventIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    ev = CalendarEvent(
        owner_id=owner.id,
        title=body.title.strip(),
        date=body.date,
        time=body.time,
        event_type=body.event_type,
        related_party=body.related_party.strip(),
        notes=body.notes.strip(),
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)
    return ev


@router.patch("/events/{event_id}/toggle")
def toggle_event(
    event_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    ev = db.scalar(
        select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.owner_id == owner.id)
    )
    if ev is None:
        raise HTTPException(404, "Event not found")
    ev.completed = not ev.completed
    db.commit()
    db.refresh(ev)
    return ev


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(
    event_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    ev = db.scalar(
        select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.owner_id == owner.id)
    )
    if ev is None:
        raise HTTPException(404, "Event not found")
    db.delete(ev)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/notifications")
def list_notifications(db: Session = Depends(get_db), owner: Owner = Depends(get_current_owner)):
    return db.scalars(
        select(Notification).where(Notification.owner_id == owner.id).order_by(Notification.created_at.desc())
    ).all()


@router.patch("/notifications/{notif_id}/read")
def mark_read(
    notif_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    n = db.scalar(
        select(Notification).where(Notification.id == notif_id, Notification.owner_id == owner.id)
    )
    if n is None:
        raise HTTPException(404, "Notification not found")
    n.is_read = True
    db.commit()
    db.refresh(n)
    return n
