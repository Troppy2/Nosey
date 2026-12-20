"""System Design modules with fewer than five parts.

Interview-track modules (framework, DDIA chapters, patterns, case studies) have
no Python exercises, so completion has to count only the parts a module has.
The server owns that list (sd_module_parts.json) because completion feeds the
solve ledger and a client must not be able to declare its own parts.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from sqlalchemy import select

from src.models.system_design import SDFlag
from src.models.user import User
from src.repositories.system_design_repository import SystemDesignRepository
from src.services import sd_module_parts
from src.services.system_design_service import SystemDesignService
from src.utils.exceptions import ValidationException

THREE_PART = "test-three-part"


@pytest.fixture
def three_part_module(monkeypatch):
    monkeypatch.setattr(
        sd_module_parts, "MODULE_PARTS", {**sd_module_parts.MODULE_PARTS, THREE_PART: ("notes", "video", "quiz")}
    )


async def _make_user(session, email: str = "parts@example.com") -> User:
    user = User(email=email, google_id=f"google-{email}")
    session.add(user)
    await session.commit()
    return user


async def _row(session, user_id: int, concept_id: str):
    return (await SystemDesignRepository(session).get_progress(user_id)).get(concept_id)


def test_unlisted_modules_need_the_original_five_parts() -> None:
    assert sd_module_parts.required_parts("custom-12") == ("notes", "video", "visualizer", "project", "quiz")


def test_every_built_in_module_has_a_practice_design() -> None:
    for concept_id, parts in sd_module_parts.MODULE_PARTS.items():
        assert "design" in parts, concept_id


def test_a_mini_design_grades_two_to_four_rows_and_a_case_study_all_of_them() -> None:
    for concept_id, rows in sd_module_parts.DESIGN_FOCUS.items():
        assert 2 <= len(rows) <= 4, concept_id
    # Every module but the case study has a focus; the case study has none.
    for concept_id in sd_module_parts.MODULE_PARTS:
        if concept_id == "bitly":
            assert sd_module_parts.design_focus(concept_id) is None
        else:
            assert sd_module_parts.design_focus(concept_id), concept_id


def test_manifest_rejects_a_focus_with_unknown_rows_or_no_design(tmp_path) -> None:
    path = tmp_path / "focus.json"
    path.write_text(json.dumps({"modules": {"x": ["notes", "design", "quiz"]}, "focus": {"x": ["nope"]}}))
    with pytest.raises(ValueError):
        sd_module_parts._load_focus(path, sd_module_parts._load(path))
    path.write_text(json.dumps({"modules": {"x": ["notes", "quiz"]}, "focus": {"x": ["api", "tradeoffs"]}}))
    with pytest.raises(ValueError):
        sd_module_parts._load_focus(path, sd_module_parts._load(path))
    path.write_text(json.dumps({"modules": {"x": ["notes", "design", "quiz"]}, "focus": {"x": ["tradeoffs", "api"]}}))
    assert sd_module_parts._load_focus(path, sd_module_parts._load(path))["x"] == ("api", "tradeoffs")


async def test_a_finished_module_reopens_when_it_gains_a_part(db_session_maker, three_part_module) -> None:
    async with db_session_maker() as session:
        user = await _make_user(session, "reopen@example.com")
        service = SystemDesignService()
        for part in ("notes", "video", "quiz"):
            await service.mark_sub_module(user.id, THREE_PART, part, True, session)
        assert (await _row(session, user.id, THREE_PART)).completed_at is not None

        # The module now also requires a design: the stored completion is stale.
        sd_module_parts.MODULE_PARTS = {
            **sd_module_parts.MODULE_PARTS,
            THREE_PART: ("notes", "video", "design", "quiz"),
        }
        progress = await service.get_progress(user.id, session)
        assert progress[THREE_PART].completed_at is None
        assert progress[THREE_PART].notes_done is True
        assert (await _row(session, user.id, THREE_PART)).completed_at is None


def test_manifest_on_disk_loads() -> None:
    raw = json.loads((Path(sd_module_parts.__file__).parent.parent / "data" / "sd_module_parts.json").read_text())
    assert isinstance(raw["modules"], dict)


def test_manifest_rejects_unknown_or_missing_parts(tmp_path) -> None:
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"modules": {"x": ["notes", "slides", "quiz"]}}))
    with pytest.raises(ValueError):
        sd_module_parts._load(bad)
    bad.write_text(json.dumps({"modules": {"x": ["video"]}}))
    with pytest.raises(ValueError):
        sd_module_parts._load(bad)


def test_manifest_keeps_display_order(tmp_path) -> None:
    path = tmp_path / "ok.json"
    path.write_text(json.dumps({"modules": {"x": ["quiz", "notes", "video"]}}))
    assert sd_module_parts._load(path)["x"] == ("notes", "video", "quiz")


async def test_three_part_module_completes_without_exercises(db_session_maker, three_part_module) -> None:
    async with db_session_maker() as session:
        user = await _make_user(session)
        service = SystemDesignService()
        await service.mark_sub_module(user.id, THREE_PART, "notes", True, session)
        await service.mark_sub_module(user.id, THREE_PART, "video", True, session)
        assert (await _row(session, user.id, THREE_PART)).completed_at is None

        await service.mark_sub_module(user.id, THREE_PART, "quiz", True, session)
        assert (await _row(session, user.id, THREE_PART)).completed_at is not None

        # Undoing a part it has takes completion away again.
        await service.mark_sub_module(user.id, THREE_PART, "video", False, session)
        assert (await _row(session, user.id, THREE_PART)).completed_at is None


async def test_five_part_module_still_needs_exercises(db_session_maker, three_part_module) -> None:
    async with db_session_maker() as session:
        user = await _make_user(session, "five@example.com")
        service = SystemDesignService()
        for part in ("notes", "video", "quiz"):
            await service.mark_sub_module(user.id, "caching", part, True, session)
        assert (await _row(session, user.id, "caching")).completed_at is None


async def test_flag_is_stored_trimmed(db_session_maker) -> None:
    async with db_session_maker() as session:
        user = await _make_user(session, "flag@example.com")
        await SystemDesignService().flag(user.id, "caching", "notes", "  LRU line is wrong  ", session)
        rows = (await session.execute(select(SDFlag))).scalars().all()
        assert [(r.concept_id, r.part, r.note, r.resolved) for r in rows] == [
            ("caching", "notes", "LRU line is wrong", False)
        ]


@pytest.mark.parametrize(
    ("concept_id", "part", "note"),
    [("Bad Id", None, "x"), ("caching", "slides", "x"), ("caching", None, "   ")],
)
async def test_flag_rejects_bad_input(db_session_maker, concept_id, part, note) -> None:
    async with db_session_maker() as session:
        user = await _make_user(session, f"bad{abs(hash((concept_id, part, note)))}@example.com")
        with pytest.raises(ValidationException):
            await SystemDesignService().flag(user.id, concept_id, part, note, session)
