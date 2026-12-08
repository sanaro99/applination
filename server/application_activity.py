"""Shared tracker writes for applications prepared outside Applination."""
from __future__ import annotations

import hashlib
import re
from datetime import date, datetime
from typing import Annotated
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import HTTPException
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, update
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from .db import Application, ApplicationAnswer, ApplicationStatus, User, session
from .deps import output_root
from .scoping import get_owned, owned
from .time_utils import as_utc, utc_now

_TRACKING_PARAMS = {"gh_src", "source", "src", "jr_id", "lever-source", "trkid", "trackingid"}
_SECRET_PARAMS = {"token", "access_token", "auth_token", "session", "session_id", "email", "password"}
_QUESTION = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=2000)]
_ANSWER = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10000)]


class RecordedAnswer(BaseModel):
    question: _QUESTION
    answer: _ANSWER


class AnswerOut(RecordedAnswer):
    source: str
    recorded_at: datetime


class TrackBody(BaseModel):
    url: str = Field(max_length=3000)
    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    location: str = Field(default="", max_length=200)
    description: str = Field(default="", max_length=15000)
    submitted: bool = False
    application_id: int | None = Field(default=None, gt=0)
    answers: list[RecordedAnswer] = Field(default_factory=list, max_length=50)


def canonical_url(value: str) -> str:
    """Preserve requisition IDs while removing common referral and analytics parameters."""
    try:
        p = urlsplit(value.strip())
        if p.scheme not in {"http", "https"} or not p.hostname or p.username or p.password:
            raise ValueError
        host = p.netloc.lower()
        path = p.path.rstrip("/") or "/"
        if p.hostname == "jobs.ashbyhq.com" and re.fullmatch(r"/[^/]+/[a-fA-F0-9-]{36}/application", path):
            path = path.removesuffix("/application")
        if p.hostname in {"jobs.lever.co", "jobs.eu.lever.co"} and re.fullmatch(
            r"/[^/]+/[a-fA-F0-9-]{36}/apply", path
        ):
            path = path.removesuffix("/apply")
        pairs = [
            (key, val) for key, val in parse_qsl(p.query, keep_blank_values=True)
            if not key.lower().startswith("utm_") and key.lower() not in _TRACKING_PARAMS | _SECRET_PARAMS
        ]
        return urlunsplit((p.scheme.lower(), host, path, urlencode(sorted(pairs)), ""))
    except ValueError:
        raise HTTPException(400, "A valid HTTP or HTTPS application URL is required.") from None


def _fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _matching_application(s: Session, body: TrackBody, url: str, key: str, user: User) -> Application | None:
    if body.application_id is not None:
        app = get_owned(s, Application, body.application_id, user, detail="application not found")
        if canonical_url(app.url) != url:
            raise HTTPException(400, "application URL does not match")
        return app
    matched = s.exec(owned(select(Application), Application, user).where(
        Application.tracked_url_key == key
    )).first()
    if matched is not None:
        return matched
    # Older rows have no URL key. Match the same posting, including an ATS
    # application suffix or a tracking query, without collapsing two requisitions.
    base = url.split("?", 1)[0]
    candidates = s.exec(owned(select(Application), Application, user).where(
        Application.url.startswith(base, autoescape=True)
    ).order_by(Application.created_at.desc(), Application.id.desc())).all()
    for app in candidates:
        try:
            if canonical_url(app.url) == url:
                return app
        except HTTPException:
            continue
    return None


def _write_answers(
    s: Session, app: Application, values: list[RecordedAnswer], user: User, source: str
) -> None:
    if not values:
        return
    statement = sqlite_insert if s.get_bind().dialect.name == "sqlite" else postgres_insert
    table = ApplicationAnswer.__table__
    # Sort locks by key. Two concurrent multi-answer saves can overlap safely.
    answers = {
        _fingerprint(" ".join(item.question.casefold().split())): item
        for item in values
    }
    for key, item in sorted(answers.items()):
        insert = statement(table).values(
            application_id=app.id, question_key=key, user_id=user.id,
            question=item.question, answer=item.answer, source=source, recorded_at=utc_now(),
        )
        s.execute(insert.on_conflict_do_update(
            index_elements=[table.c.application_id, table.c.question_key],
            set_={"question": insert.excluded.question, "answer": insert.excluded.answer,
                  "recorded_at": insert.excluded.recorded_at, "source": insert.excluded.source},
            where=(table.c.user_id == user.id) & (table.c.answer != insert.excluded.answer),
        ))


def record_application(body: TrackBody, user: User, source: str) -> Application:
    url = canonical_url(body.url)
    key = _fingerprint(url)
    with session() as s:
        app = _matching_application(s, body, url, key, user)
        if app is None:
            folder = output_root(user) / date.today().isoformat() / f"tracked_{key[:24]}"
            app = Application(
                user_id=user.id, company=body.company, title=body.title,
                location=body.location.strip(), description=body.description.strip(),
                url=url, tracked_url_key=key, source=source, folder_path=str(folder),
                folder_rel=f"{folder.parent.name}/{folder.name}",
            )
            try:
                # The unique URL key makes repeated or simultaneous captures idempotent.
                s.add(app)
                s.flush()
            except IntegrityError:
                s.rollback()
                app = _matching_application(s, body, url, key, user)
                if app is None:
                    raise
            else:
                folder.mkdir(parents=True, exist_ok=True)
        if body.submitted and app.status == ApplicationStatus.generated:
            s.execute(update(Application).where(
                Application.id == app.id, Application.user_id == user.id,
                Application.status == ApplicationStatus.generated,
            ).values(status=ApplicationStatus.applied, applied_at=func.coalesce(Application.applied_at, datetime.utcnow())))
        _write_answers(s, app, body.answers, user, source)
        s.commit()
        s.refresh(app)
        s.expunge(app)
        return app


def application_answers(app_id: int, user: User) -> list[AnswerOut]:
    with session() as s:
        get_owned(s, Application, app_id, user, detail="application not found")
        rows = s.exec(owned(select(ApplicationAnswer), ApplicationAnswer, user).where(
            ApplicationAnswer.application_id == app_id
        ).order_by(ApplicationAnswer.recorded_at, ApplicationAnswer.question_key)).all()
        return [
            AnswerOut(question=row.question, answer=row.answer, source=row.source,
                      recorded_at=as_utc(row.recorded_at))
            for row in rows
        ]


def save_application_answers(app_id: int, values: list[RecordedAnswer], user: User, source: str) -> None:
    with session() as s:
        app = get_owned(s, Application, app_id, user, detail="application not found")
        _write_answers(s, app, values, user, source)
        s.commit()
