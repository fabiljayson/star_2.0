from __future__ import annotations

import logging

from django.conf import settings
from django.core.mail import send_mail
from django.db.models import QuerySet
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.models import User

from .models import ALL_CATEGORIES, Notification, NotificationPreference

logger = logging.getLogger(__name__)


def _pref(user: User, category: str) -> NotificationPreference | None:
    return NotificationPreference.objects.filter(user=user, category=category).first()


def _prefers_in_app(user: User, category: str) -> bool:
    preference = _pref(user, category)
    if preference is None:
        return True  # platform default: in-app on
    return preference.in_app


def _prefers_email(user: User, category: str) -> bool:
    preference = _pref(user, category)
    if preference is None:
        return False  # email is opt-in
    return preference.email


def _send_notification_email(user: User, *, title: str, body: str, link: str) -> None:
    if not user.email:
        return
    target = link.strip()
    url = f"{settings.FRONTEND_URL.rstrip('/')}{target}" if target.startswith('/') else target
    lines = [title]
    if body:
        lines.extend(["", body])
    if url:
        lines.extend(["", f"Open in STAR: {url}"])
    lines.extend(["", "You can manage notification preferences in your STAR account."])
    try:
        send_mail(
            subject=f"STAR - {title}",
            message="\n".join(lines),
            from_email=None,
            recipient_list=[user.email],
            fail_silently=False,
        )
    except Exception:
        logger.exception("Notification email delivery failed for user_id=%s", user.pk)


def notify(
    *,
    recipients,
    category: str,
    title: str,
    body: str = "",
    link: str = "",
    actor=None,
    institution=None,
    object_type: str = "",
    object_pk="",
) -> int:
    """Create in-app (and optional email) notifications.

    Returns how many in-app notifications were created. Callers are
    responsible for keeping `title`/`body` free of patient identifiers and
    clinical note text.
    """
    if isinstance(recipients, QuerySet):
        recipients = list(recipients)
    created = 0
    for user in recipients:
        if user is None or not getattr(user, "is_active", False):
            continue
        wants_in_app = _prefers_in_app(user, category)
        wants_email = _prefers_email(user, category)
        if not wants_in_app and not wants_email:
            continue
        if wants_in_app:
            Notification.objects.create(
                recipient=user,
                institution=institution,
                category=category,
                title=title[:200],
                body=body,
                link=link[:500],
                actor=actor,
                object_type=object_type,
                object_pk=str(object_pk or ""),
            )
            created += 1
        if wants_email:
            _send_notification_email(user, title=title, body=body, link=link)
    return created


def visible_notifications(user):
    if not user or not user.is_authenticated or not user.is_active:
        return Notification.objects.none()
    return Notification.objects.filter(recipient=user)


def unread_count(user) -> int:
    return visible_notifications(user).filter(is_read=False).count()


def _get_own(user, pk) -> Notification:
    notification = visible_notifications(user).filter(pk=pk).first()
    if notification is None:
        raise exceptions.NotFound()
    return notification


def mark_read(user, pk) -> Notification:
    notification = _get_own(user, pk)
    if not notification.is_read:
        notification.is_read = True
        notification.read_at = timezone.now()
        notification.save(update_fields=["is_read", "read_at", "updated_at"])
    return notification


def mark_all_read(user) -> int:
    return visible_notifications(user).filter(is_read=False).update(
        is_read=True, read_at=timezone.now()
    )


# ── Preferences ────────────────────────────────────────────────────────
def list_preferences(user) -> list[NotificationPreference]:
    existing = {
        preference.category: preference
        for preference in NotificationPreference.objects.filter(user=user)
    }
    preferences = []
    for category in ALL_CATEGORIES:
        preferences.append(
            existing.get(category)
            or NotificationPreference(user=user, category=category, in_app=True, email=False)
        )
    return preferences


def update_preferences(user, items: list[dict]) -> list[NotificationPreference]:
    allowed_fields = {"in_app", "email"}
    for item in items:
        category = item.get("category")
        if category not in ALL_CATEGORIES:
            raise exceptions.ValidationError(
                {"category": f"Unknown notification category '{category}'."}
            )
        unknown = set(item) - {"category"} - allowed_fields
        if unknown:
            raise exceptions.ValidationError(
                {"fields": f"Unsupported fields: {', '.join(sorted(unknown))}."}
            )
        if not allowed_fields & set(item):
            raise exceptions.ValidationError({"fields": "Provide 'in_app' or 'email'."})
    for item in items:
        defaults = {key: item[key] for key in allowed_fields if key in item}
        NotificationPreference.objects.update_or_create(
            user=user, category=item["category"], defaults=defaults
        )
    return list_preferences(user)
