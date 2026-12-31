import logging
import smtplib
from email.message import EmailMessage
from typing import Protocol

from app.core.config import settings

logger = logging.getLogger(__name__)


class EmailDeliveryError(RuntimeError):
    pass


class EmailService(Protocol):
    def send_invitation_email(
        self,
        *,
        to_email: str,
        owner_name: str,
        business_name: str,
        invite_url: str,
        expires_hours: int = 48,
    ) -> None: ...


class LoggingEmailService:
    """Development/test email service that logs delivery without exposing tokens."""

    def send_invitation_email(
        self,
        *,
        to_email: str,
        owner_name: str,
        business_name: str,
        invite_url: str,
        expires_hours: int = 48,
    ) -> None:
        logger.info(
            "Invitation email queued (log provider) for recipient=%s business=%s expires_hours=%d",
            to_email,
            business_name,
            expires_hours,
        )


class SmtpEmailService:
    def send_invitation_email(
        self,
        *,
        to_email: str,
        owner_name: str,
        business_name: str,
        invite_url: str,
        expires_hours: int = 48,
    ) -> None:
        if not settings.smtp_host:
            raise EmailDeliveryError("SMTP_HOST is not configured")

        msg = EmailMessage()
        msg["Subject"] = f"You are invited to BizFlow — {business_name}"
        msg["From"] = settings.smtp_from_email
        msg["To"] = to_email
        msg.set_content(
            f"Hello {owner_name},\n\n"
            f"You have been invited to set up your BizFlow workspace for {business_name}.\n\n"
            f"Accept your invitation using the link below:\n{invite_url}\n\n"
            f"This invitation expires in {expires_hours} hours and can only be used once.\n"
            f"For security, you must sign in with your authorized Google account ({to_email}).\n"
            f"If you did not expect this invitation, you can safely ignore this email.\n"
        )

        try:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
                if settings.smtp_use_tls:
                    server.starttls()
                if settings.smtp_user and settings.smtp_password:
                    server.login(settings.smtp_user, settings.smtp_password.get_secret_value())
                server.send_message(msg)
        except Exception as exc:
            logger.error("Failed to send invitation email to %s: %s", to_email, exc)
            raise EmailDeliveryError("Failed to deliver invitation email") from exc


def get_email_service() -> EmailService:
    if settings.email_provider.lower() == "smtp":
        return SmtpEmailService()
    return LoggingEmailService()
