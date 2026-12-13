"""In-test Kojo: the whole multi-part problem, the chat linked to a test, and
the scratch pad read on the free OCR engine only."""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from src.models.folder import Folder
from src.models.question import Question
from src.models.question_group import QuestionGroup
from src.models.test import Test
from src.models.user import User
from src.repositories.kojo_repository import KojoRepository
from src.services import kojo_service as ks
from src.services import ocr_service


async def _seed(session):
    user = User(email="a@b.c", google_id="g1", full_name="A")
    session.add(user)
    await session.flush()
    folder = Folder(user_id=user.id, name="Stats")
    session.add(folder)
    await session.flush()
    test = Test(folder_id=folder.id, title="Joint densities", test_type="FRQ_only")
    session.add(test)
    await session.flush()
    group = QuestionGroup(test_id=test.id, label="3", stem="f(x,y) = kxy on 0<y<x<1.", display_order=1)
    session.add(group)
    await session.flush()
    parts = [
        Question(
            test_id=test.id, group_id=group.id, part_label=label, question_text=text,
            question_type="FRQ", display_order=order,
        )
        for order, (label, text) in enumerate([("a", "Find k."), ("b", "(b) Find g(x)."), ("c", "Find h(y).")], 1)
    ]
    session.add_all(parts)
    await session.commit()
    return user, test, parts


@pytest.mark.asyncio
async def test_kojo_reads_every_part_and_marks_the_current_one(db_session_maker, monkeypatch) -> None:
    seen: dict[str, str] = {}

    async def fake_llm(llm, prompt, provider, turn):
        seen["prompt"] = prompt
        return "Try x = 1/4.", {}

    monkeypatch.setattr(ks, "_call_kojo_tutored", fake_llm)
    monkeypatch.setattr(ks, "_load_user_memory", AsyncMock(return_value=""))
    async with db_session_maker() as session:
        user, test, parts = await _seed(session)
        chat = await KojoRepository(session).create_general_conversation(user.id)
        await session.commit()
        await ks.KojoService().general_chat(
            user.id, chat.id, "help", session, test_id=test.id, question_id=parts[1].id,
            work_text="g(x) = integral of 8xy dy",
        )

    prompt = seen["prompt"]
    assert "f(x,y) = kxy" in prompt
    assert "(a) Find k." in prompt
    assert "(b) [the student is on this part] Find g(x)." in prompt
    assert "(c) Find h(y)." in prompt
    assert "g(x) = integral of 8xy dy" in prompt


@pytest.mark.asyncio
async def test_a_test_finds_its_chat_again(db_session_maker) -> None:
    async with db_session_maker() as session:
        user, test, parts = await _seed(session)
        repo = KojoRepository(session)
        assert await repo.find_test_conversation_id(user.id, test.id) is None

        chat = await repo.create_general_conversation(user.id)
        await repo.add_message(chat.id, "user", "help")
        await repo.add_message(chat.id, "assistant", "ok", tutor_problem=f"q:{parts[2].id}")
        await repo.create_general_conversation(user.id)  # an empty chat must not win
        await session.commit()

        assert await repo.find_test_conversation_id(user.id, test.id) == chat.id
        assert await repo.find_test_conversation_id(user.id + 1, test.id) is None


def test_unreadable_pad_is_said_and_no_pad_is_silent() -> None:
    assert ks._pad_work_block(None) == ""
    assert "could not be read" in ks._pad_work_block("")


@pytest.mark.asyncio
async def test_free_only_never_calls_the_paid_engine(monkeypatch) -> None:
    paid = AsyncMock()
    free = AsyncMock(side_effect=RuntimeError("rate limited"))
    monkeypatch.setitem(ocr_service._OCR_ENGINES, "claude", paid)
    monkeypatch.setitem(ocr_service._OCR_ENGINES, "gemini", free)
    monkeypatch.setattr(ocr_service, "_engine_has_key", lambda name: True)

    assert await ocr_service.OcrService().transcribe("aW1n", free_only=True) is None
    free.assert_awaited_once()
    paid.assert_not_awaited()

    # With no free key at all, nothing is called either.
    monkeypatch.setattr(ocr_service, "_engine_has_key", lambda name: False)
    assert await ocr_service.OcrService().transcribe("aW1n", free_only=True) is None
    paid.assert_not_awaited()
