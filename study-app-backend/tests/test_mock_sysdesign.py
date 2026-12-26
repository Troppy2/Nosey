"""The System design stage of a mock interview: prompt picking, turns with
whiteboard snapshots, rubric grading and the debrief."""
from __future__ import annotations

import base64
import json
import random
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.limiter import limiter
from src.main import app
from src.models.lc_sync import LCActivityDate
from src.models.mock_interview import MockInterviewSession
from src.models.user import User
from src.services import sd_mock_service
from src.services.llm_service import LLMService
from src.services.quota_service import QuotaService
from src.services.sd_design_service import SDDesignGrader
from src.services.sd_rubric import ROW_IDS
from src.utils.exceptions import LLMException

PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 16).decode()


# ── Prompt bank and picker ────────────────────────────────────────────────────

def test_bank_entries_are_complete_and_unique() -> None:
    bank = sd_mock_service.load_bank()
    assert len(bank) >= 14
    assert len({p["id"] for p in bank}) == len(bank)
    for p in bank:
        assert p["title"] and p["prompt"] and p["scope"] and p["reference"], p["id"]
        assert p["difficulty"] in (1, 2, 3)
        assert "\u2014" not in json.dumps(p, ensure_ascii=False)


@pytest.mark.parametrize("level,allowed", [("intern", {1, 2}), ("junior", {1, 2}), ("senior", {2, 3})])
def test_picker_fits_the_level(level: str, allowed: set[int]) -> None:
    by_id = {p["id"]: p for p in sd_mock_service.load_bank()}
    for seed in range(60):
        picked = sd_mock_service.pick_prompt("google", level, set(), random.Random(seed))
        assert by_id[picked["id"]]["difficulty"] in allowed


def test_picker_skips_prompts_the_user_already_had() -> None:
    bank = sd_mock_service.load_bank()
    fitting = [p["id"] for p in bank]
    used = set(fitting[1:])
    assert sd_mock_service.pick_prompt("google", "mid", used, random.Random(1))["id"] == fitting[0]


def test_picker_repeats_only_when_every_prompt_is_used() -> None:
    used = {p["id"] for p in sd_mock_service.load_bank()}
    assert sd_mock_service.pick_prompt("google", "mid", used, random.Random(1))["id"] in used


def test_picker_leans_toward_the_company() -> None:
    by_id = {p["id"]: p for p in sd_mock_service.load_bank()}
    hits = sum(
        "netflix" in by_id[sd_mock_service.pick_prompt("netflix", "mid", set(), random.Random(i))["id"]]["companies"]
        for i in range(300)
    )
    share = sum("netflix" in p["companies"] for p in by_id.values()) / len(by_id)
    assert hits / 300 > share * 1.5


def test_the_public_prompt_never_carries_the_reference() -> None:
    picked = sd_mock_service.pick_prompt("google", "mid", set(), random.Random(3))
    assert "reference" not in picked
    assert sd_mock_service.reference_for(picked["id"])


# ── Routes ────────────────────────────────────────────────────────────────────

class _Slot:
    released = 0

    def release(self) -> None:
        _Slot.released += 1


@pytest_asyncio.fixture
async def client(db_session_maker, monkeypatch):
    session = db_session_maker()
    user = User(email="sysd@example.com", google_id="google-sysd", is_beta=True)
    session.add(user)
    await session.commit()
    row = MockInterviewSession(
        user_id=user.id, company="google", level="mid",
        stages_config=json.dumps(["sysdesign", "stage3"]), status="pending",
    )
    session.add(row)
    await session.commit()

    async def _acquire(self, session, user):
        return _Slot()

    features: list[str] = []

    async def _gate(session, user, feature):
        features.append(feature)
        return _Slot()

    monkeypatch.setattr(QuotaService, "acquire_kojo", _acquire)
    monkeypatch.setattr("src.routes.mock_sysdesign._kojo_gate", _gate)
    monkeypatch.setattr(limiter, "enabled", False)
    _Slot.released = 0

    async def _override_session():
        yield session

    async def _override_user():
        return user

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_beta_user] = _override_user
    try:
        async with AsyncClient(app=app, base_url="http://test") as http:
            yield SimpleNamespace(
                http=http, session=session, user=user, row=row, features=features,
                base=f"/mock-interview/{row.id}/sysdesign",
            )
    finally:
        app.dependency_overrides.clear()
        await session.close()


async def _reload(client) -> MockInterviewSession:
    await client.session.refresh(client.row)
    return client.row


@pytest.mark.asyncio
async def test_prompt_is_picked_once_and_kept(client) -> None:
    first = await client.http.post(f"{client.base}/prompt")
    assert first.status_code == 200, first.text
    again = await client.http.post(f"{client.base}/prompt")
    assert again.json() == first.json()
    assert "reference" not in first.json()
    session = await client.http.get(f"/mock-interview/{client.row.id}")
    assert json.loads(session.json()["sysdesign_prompt"])["id"] == first.json()["id"]


@pytest.mark.asyncio
async def test_a_custom_pool_replaces_the_bank(client) -> None:
    client.row.sysdesign_questions = json.dumps({"pool": ["Design a parking garage system."], "picked": None})
    await client.session.commit()
    picked = (await client.http.post(f"{client.base}/prompt")).json()
    assert picked["prompt"] == "Design a parking garage system."
    row = await _reload(client)
    assert json.loads(row.sysdesign_questions)["picked"] == [0]


@pytest.mark.asyncio
async def test_opening_turn_presents_the_prompt_and_releases_the_slot(client, monkeypatch) -> None:
    seen: list[str] = []

    async def _kojo(self, prompt, provider=None):
        seen.append(prompt)
        return json.dumps({"reply": "Hi, I'm Kojo. What are the requirements?", "answered": False})

    monkeypatch.setattr(LLMService, "call_kojo", _kojo)
    res = await client.http.post(f"{client.base}/message", json={})
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["reply"].startswith("Hi, I'm Kojo")
    assert data["covered_goals"] == [] and data["is_done"] is False
    title = json.loads((await _reload(client)).sysdesign_prompt)["title"]
    assert title in seen[0]
    assert client.features == ["kojo_mock_sd"] and _Slot.released == 1
    assert client.row.status == "sysdesign"


@pytest.mark.asyncio
async def test_a_finished_answer_advances_one_phase_and_saves_the_transcript(client, monkeypatch) -> None:
    monkeypatch.setattr(
        LLMService, "call_kojo",
        AsyncMock(return_value=json.dumps({"reply": "Good. Now estimate the load.", "answered": True})),
    )
    res = await client.http.post(
        f"{client.base}/message",
        json={"message": "Functional: shorten and redirect.", "history": [{"role": "interviewer", "content": "Go."}]},
    )
    assert res.json()["covered_goals"] == ["requirements"]
    lines = json.loads((await _reload(client)).transcripts)["sysdesign"]
    assert [m["content"] for m in lines] == ["Go.", "Functional: shorten and redirect.", "Good. Now estimate the load."]


@pytest.mark.asyncio
async def test_the_drawing_goes_to_a_vision_engine_only_on_request(client, monkeypatch) -> None:
    text = AsyncMock(return_value=json.dumps({"reply": "Go on.", "answered": False}))
    vision = AsyncMock(return_value={"reply": "I see a load balancer.", "answered": False})
    monkeypatch.setattr(LLMService, "call_kojo", text)
    monkeypatch.setattr(sd_mock_service, "vision_json", vision)

    plain = await client.http.post(f"{client.base}/message", json={"message": "Here.", "image_b64": PNG})
    assert plain.json()["saw_drawing"] is False and vision.await_count == 0

    look = await client.http.post(f"{client.base}/message", json={"event": "take_a_look", "image_b64": PNG})
    assert look.json()["saw_drawing"] is True and look.json()["reply"] == "I see a load balancer."
    assert vision.await_args.args[1] == PNG


@pytest.mark.asyncio
async def test_a_look_does_not_advance_a_phase(client, monkeypatch) -> None:
    monkeypatch.setattr(
        LLMService, "call_kojo",
        AsyncMock(return_value=json.dumps({"reply": "Looks fine.", "answered": True})),
    )
    res = await client.http.post(f"{client.base}/message", json={"event": "take_a_look"})
    assert res.json()["covered_goals"] == []


@pytest.mark.asyncio
async def test_a_bad_drawing_is_rejected(client) -> None:
    res = await client.http.post(f"{client.base}/message", json={"event": "take_a_look", "image_b64": "nope"})
    assert res.status_code == 400


def _graded(verdict: str = "pass") -> dict:
    return {
        "rows": {row: verdict for row in ROW_IDS},
        "notes": {row: "Fine." for row in ROW_IDS},
        "summary": "Solid design.",
        "writeup": {
            "rating": "LEAN HIRE",
            "signals": {"system_design": "LEAN HIRE", "communication": "HIRE"},
            "evidence": ["Chose a key value store."],
            "concerns": [],
        },
    }


_SUBMIT = {
    "history": [
        {"role": "interviewer", "content": "Design it."},
        {"role": "user", "content": "I would use a cache."},
    ],
    "sections": {"requirements": "Shorten and redirect."},
}


@pytest.mark.asyncio
async def test_submit_grades_on_the_shared_rubric(client, monkeypatch) -> None:
    grade = AsyncMock(return_value=_graded())
    monkeypatch.setattr(SDDesignGrader, "grade", grade)
    res = await client.http.post(f"{client.base}/submit", json=_SUBMIT)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["verdict"] == "pass" and data["total"] == 16 and data["passed"] is True
    assert [r["id"] for r in data["rows"]] == list(ROW_IDS)
    prompt = grade.await_args.args[0]
    assert "I would use a cache." in prompt and "Shorten and redirect." in prompt
    row = await _reload(client)
    saved = json.loads(row.sysdesign_result)
    assert saved["writeup"]["signals"]["system_design"] == "LEAN HIRE"
    assert row.status == "sysdesign_complete"
    assert json.loads(row.transcripts)["sysdesign"][-1]["content"] == "I would use a cache."


@pytest.mark.asyncio
async def test_submit_with_nothing_to_grade_is_rejected(client, monkeypatch) -> None:
    grade = AsyncMock()
    monkeypatch.setattr(SDDesignGrader, "grade", grade)
    res = await client.http.post(f"{client.base}/submit", json={"history": [], "sections": {}})
    assert res.status_code == 400 and grade.await_count == 0


@pytest.mark.asyncio
async def test_a_grading_outage_stores_nothing(client, monkeypatch) -> None:
    monkeypatch.setattr(SDDesignGrader, "grade", AsyncMock(side_effect=LLMException("down")))
    res = await client.http.post(f"{client.base}/submit", json=_SUBMIT)
    assert res.status_code == 503
    row = await _reload(client)
    assert row.sysdesign_result is None
    assert _Slot.released == 1


@pytest.mark.asyncio
async def test_the_debrief_carries_the_round(client, monkeypatch) -> None:
    monkeypatch.setattr(SDDesignGrader, "grade", AsyncMock(return_value=_graded("strong")))
    await client.http.post(f"{client.base}/submit", json=_SUBMIT)
    committee: list[str] = []

    async def _strongest(self, prompt):
        committee.append(prompt)
        return {"call": "HIRE", "skills": {"system_design": "HIRE", "coding": None}, "writeup": "Good."}

    monkeypatch.setattr(LLMService, "complete_json_strongest", _strongest)
    res = await client.http.post(f"/mock-interview/{client.row.id}/finish", json={})
    assert res.status_code == 200, res.text
    assert res.json()["sysdesign_verdict"] == "strong"
    assert res.json()["skill_ratings"] == {"system_design": "HIRE"}
    assert "SYSTEM DESIGN" in committee[0] and '"system_design"' in committee[0]


@pytest.mark.asyncio
async def test_the_new_stage_key_can_be_chosen(client) -> None:
    res = await client.http.post(
        "/mock-interview", json={"company": "google", "level": "mid", "stages": ["stage2", "sysdesign"]}
    )
    assert res.status_code == 201
    assert json.loads(res.json()["stages_config"]) == ["stage2", "sysdesign"]


@pytest.mark.asyncio
async def test_a_checkpoint_snapshot_travels_with_a_normal_answer(client, monkeypatch) -> None:
    vision = AsyncMock(return_value={"reply": "Good. Now go deeper.", "answered": True})
    monkeypatch.setattr(sd_mock_service, "vision_json", vision)
    res = await client.http.post(
        f"{client.base}/message",
        json={"message": "Here are the boxes.", "event": "checkpoint", "image_b64": PNG},
    )
    assert res.json()["saw_drawing"] is True
    assert res.json()["covered_goals"] == ["requirements"]
    assert "Here are the boxes." in vision.await_args.args[0]


@pytest.mark.asyncio
async def test_the_debrief_returns_the_rubric_rows(client, monkeypatch) -> None:
    monkeypatch.setattr(SDDesignGrader, "grade", AsyncMock(return_value=_graded()))
    await client.http.post(f"{client.base}/submit", json=_SUBMIT)
    monkeypatch.setattr(
        LLMService, "complete_json_strongest",
        AsyncMock(return_value={"call": "HIRE", "skills": {}, "writeup": "Good."}),
    )
    first = await client.http.post(f"/mock-interview/{client.row.id}/finish", json={})
    cached = await client.http.post(f"/mock-interview/{client.row.id}/finish", json={})
    for res in (first, cached):
        assert [r["id"] for r in res.json()["sysdesign_rows"]] == list(ROW_IDS)


@pytest.mark.asyncio
async def test_sections_and_history_are_bounded_before_use(client, monkeypatch) -> None:
    grade = AsyncMock(return_value=_graded())
    monkeypatch.setattr(SDDesignGrader, "grade", grade)
    res = await client.http.post(
        f"{client.base}/submit",
        json={
            "history": [{"role": "user", "content": "h" * 20000}],
            "sections": {"requirements": "r" * 20000, "junk_key": "JUNK-VALUE"},
        },
    )
    assert res.status_code == 200, res.text
    prompt = grade.await_args.args[0]
    assert "JUNK-VALUE" not in prompt
    saved = json.loads((await _reload(client)).sysdesign_result)
    assert list(saved["sections"]) == ["requirements"]
    assert len(saved["sections"]["requirements"]) == 6000
    assert "h" * 12001 not in prompt


# ── Unit mocks ────────────────────────────────────────────────────────────────

async def _start_unit(client, unit: str = "foundations") -> dict:
    res = await client.http.post(f"/system-design/unit-mocks/{unit}")
    assert res.status_code == 200, res.text
    return res.json()


def test_every_unit_mock_question_is_in_the_bank() -> None:
    ids = {p["id"] for p in sd_mock_service.load_bank()}
    for unit in sd_mock_service.UNIT_MOCKS.values():
        assert unit["questions"] and set(unit["questions"]) <= ids


@pytest.mark.asyncio
async def test_a_unit_mock_opens_one_run_and_resumes_it(client) -> None:
    first = await _start_unit(client)
    assert json.loads(first["stages_config"]) == ["sysdesign"]
    prompt = json.loads(first["sysdesign_prompt"])
    assert prompt["id"] == "rate-limiter" and prompt["unit"] == "foundations" and "reference" not in prompt
    assert (await _start_unit(client))["id"] == first["id"]
    units = (await client.http.get("/system-design/unit-mocks")).json()["units"]
    assert units["foundations"] == {"done": False, "in_progress": True}
    assert units["interview"] == {"done": False, "in_progress": False}


@pytest.mark.asyncio
async def test_a_unit_mock_skips_a_question_already_had(client) -> None:
    client.row.sysdesign_prompt = json.dumps({"id": "rate-limiter", "title": "t", "prompt": "p", "scope": ""})
    await client.session.commit()
    assert json.loads((await _start_unit(client))["sysdesign_prompt"])["id"] == "nearby"


@pytest.mark.asyncio
async def test_an_unwritten_unit_has_no_mock(client) -> None:
    assert (await client.http.post("/system-design/unit-mocks/files-search")).status_code == 404


@pytest.mark.asyncio
async def test_kojo_runs_a_unit_mock_as_practice(client, monkeypatch) -> None:
    kojo = AsyncMock(return_value=json.dumps({"reply": "Hi.", "answered": False}))
    monkeypatch.setattr(LLMService, "call_kojo", kojo)
    run = await _start_unit(client)
    await client.http.post(f"/mock-interview/{run['id']}/sysdesign/message", json={})
    prompt = kojo.await_args.args[0]
    assert "25-minute" in prompt and "caching" in prompt and "45-minute" not in prompt


@pytest.mark.asyncio
async def test_finishing_a_unit_mock_counts_one_solved_once(client, monkeypatch) -> None:
    grade = AsyncMock(return_value=_graded("needs_work"))
    monkeypatch.setattr(SDDesignGrader, "grade", grade)
    run = await _start_unit(client)
    for _ in range(2):
        res = await client.http.post(f"/mock-interview/{run['id']}/sysdesign/submit", json=_SUBMIT)
        assert res.status_code == 200, res.text
    assert "Never say they passed or failed" in grade.await_args.args[0]
    counts = (await client.session.execute(
        select(LCActivityDate.count).where(LCActivityDate.user_id == client.user.id)
    )).scalars().all()
    assert counts == [1]
    units = (await client.http.get("/system-design/unit-mocks")).json()["units"]
    assert units["foundations"] == {"done": True, "in_progress": False}
    # A finished one can be done again, on the other question.
    again = await _start_unit(client)
    assert again["id"] != run["id"] and json.loads(again["sysdesign_prompt"])["id"] == "nearby"


@pytest.mark.asyncio
async def test_an_ordinary_round_is_not_counted_at_submit(client, monkeypatch) -> None:
    monkeypatch.setattr(SDDesignGrader, "grade", AsyncMock(return_value=_graded()))
    await client.http.post(f"{client.base}/submit", json=_SUBMIT)
    assert (await _reload(client)).status == "sysdesign_complete"
    assert (await client.session.execute(select(LCActivityDate))).scalars().all() == []
