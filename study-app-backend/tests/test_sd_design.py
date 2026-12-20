"""System Design "Your design": the shared rubric, the grading route, and how a
graded design feeds module completion.

The LLM is never called: SDDesignGrader.grade is patched, the same way the quiz
route tests patch the quiz service.
"""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from httpx import AsyncClient

from src.database import get_session
from src.dependencies import get_current_user
from src.limiter import limiter
from src.main import app
from src.models.user import User
from src.services import sd_rubric
from src.services.quota_service import QuotaService
from src.services.sd_module_parts import required_parts
from src.utils.exceptions import LLMException

CASE_STUDY = "bitly"


# ── the rubric ───────────────────────────────────────────────────────────────


def _rows(verdict: str) -> dict[str, str]:
    return {row.id: verdict for row in sd_rubric.ROWS}


def test_rubric_has_the_eight_shared_rows_in_order() -> None:
    assert [row.id for row in sd_rubric.ROWS] == [
        "requirements",
        "estimates",
        "api",
        "data_model",
        "high_level",
        "deep_dive",
        "tradeoffs",
        "communication",
    ]


def test_all_pass_rows_pass_and_all_borderline_rows_do_not() -> None:
    assert sd_rubric.evaluate(_rows("pass")).passed is True
    assert sd_rubric.evaluate(_rows("borderline")).passed is False


def test_one_needs_work_row_fails_even_with_a_high_total() -> None:
    rows = _rows("strong")
    rows["api"] = "needs_work"
    result = sd_rubric.evaluate(rows)
    assert result.total >= sd_rubric.PASS_TOTAL
    assert result.passed is False


def test_total_threshold_decides_a_mixed_design() -> None:
    rows = _rows("borderline")
    # 8 borderline rows = 8; lifting rows to pass adds 1 each.
    for row_id in list(rows)[:5]:
        rows[row_id] = "pass"
    assert sd_rubric.evaluate(rows).total == 13
    assert sd_rubric.evaluate(rows).passed is False
    rows[list(rows)[5]] = "pass"
    assert sd_rubric.evaluate(rows).total == 14
    assert sd_rubric.evaluate(rows).passed is True


def test_missing_or_unknown_verdicts_count_as_needs_work() -> None:
    rows = _rows("pass")
    rows["tradeoffs"] = "excellent"
    del rows["estimates"]
    result = sd_rubric.evaluate(rows)
    assert result.rows["tradeoffs"] == "needs_work"
    assert result.rows["estimates"] == "needs_work"
    assert result.passed is False


# A module's mini design: graded only on the rows it teaches.


def test_focus_grades_only_those_rows_in_rubric_order() -> None:
    result = sd_rubric.evaluate({"tradeoffs": "pass", "api": "pass"}, focus=["tradeoffs", "api"])
    assert list(result.rows) == ["api", "tradeoffs"]
    assert (result.total, result.max_total) == (4, 6)


def test_focus_pass_mark_scales_with_the_row_count() -> None:
    assert [sd_rubric.pass_total(n) for n in (2, 3, 4, 8)] == [4, 6, 7, 14]
    ok = sd_rubric.evaluate({"api": "pass", "tradeoffs": "pass"}, focus=["api", "tradeoffs"])
    assert ok.passed is True and ok.pass_total == 4
    short = sd_rubric.evaluate({"api": "pass", "tradeoffs": "borderline"}, focus=["api", "tradeoffs"])
    assert short.total == 3 and short.passed is False


def test_focus_needs_work_row_still_fails_and_missing_focus_rows_count_as_needs_work() -> None:
    result = sd_rubric.evaluate({"api": "strong"}, focus=["api", "tradeoffs"])
    assert result.rows["tradeoffs"] == "needs_work"
    assert result.passed is False


def test_empty_or_unknown_focus_means_the_whole_rubric() -> None:
    assert sd_rubric.focus_ids(None) == sd_rubric.ROW_IDS
    assert sd_rubric.focus_ids(["nope"]) == sd_rubric.ROW_IDS
    assert len(sd_rubric.evaluate(_rows("pass"), focus=[]).rows) == 8


def test_overall_verdict_uses_the_mock_interview_ladder() -> None:
    assert sd_rubric.evaluate(_rows("strong")).verdict == "strong"
    assert sd_rubric.evaluate(_rows("pass")).verdict == "pass"
    assert sd_rubric.evaluate(_rows("borderline")).verdict == "borderline"
    assert sd_rubric.evaluate(_rows("needs_work")).verdict == "needs_work"


# ── parts manifest ───────────────────────────────────────────────────────────


def test_case_study_requires_the_design_part() -> None:
    assert required_parts(CASE_STUDY) == ("notes", "video", "design", "quiz")


def test_unlisted_modules_keep_the_original_five_parts() -> None:
    assert required_parts("custom-12") == ("notes", "video", "visualizer", "project", "quiz")


def test_exercise_modules_gain_a_practice_design_after_the_exercises() -> None:
    assert required_parts("caching") == ("notes", "video", "visualizer", "project", "design", "quiz")


# ── the route ────────────────────────────────────────────────────────────────


class _Slot:
    released = 0

    def release(self) -> None:
        _Slot.released += 1


@pytest_asyncio.fixture
async def client(db_session_maker, monkeypatch):
    session = db_session_maker()
    user = User(email="design@example.com", google_id="google-design", is_beta=True)
    session.add(user)
    await session.commit()

    async def _acquire(self, session, user):
        return _Slot()

    monkeypatch.setattr(QuotaService, "acquire_kojo", _acquire)
    monkeypatch.setattr(limiter, "enabled", False)
    _Slot.released = 0

    async def _override_session():
        yield session

    async def _override_user():
        return user

    app.dependency_overrides[get_session] = _override_session
    app.dependency_overrides[get_current_user] = _override_user
    try:
        async with AsyncClient(app=app, base_url="http://test") as http_client:
            yield SimpleNamespace(http=http_client, session=session, user=user)
    finally:
        app.dependency_overrides.clear()
        await session.close()


def _body(**overrides) -> dict:
    body = {
        "prompt": "Design a URL shortener.",
        "reference": "Hash or counter based codes, a key value store, a cache for redirects.",
        "sections": {
            "requirements": "Shorten a URL, redirect. Low latency redirects, highly available.",
            "estimates": "100M new links a day, 10B redirects a day.",
            "api": "POST /links, GET /{code}",
            "data_model": "Link(code, long_url, created_at, user_id)",
            "high_level": "LB, app servers, KV store, Redis cache.",
            "deep_dive": "Counter with base62 for unique codes.",
            "tradeoffs": "302 over 301 to keep analytics.",
        },
    }
    body.update(overrides)
    return body


def _grade(verdict: str, feedback: str = "Clear and complete."):
    return {
        "rows": {row.id: verdict for row in sd_rubric.ROWS},
        "notes": {row.id: f"{row.label} note" for row in sd_rubric.ROWS},
        "summary": feedback,
    }


async def test_a_passing_design_marks_the_part_done_and_keeps_the_best(client) -> None:
    with patch(
        "src.services.sd_design_service.SDDesignGrader.grade",
        new=AsyncMock(return_value=_grade("pass")),
    ):
        response = await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body())
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["passed"] is True
    assert data["verdict"] == "pass"
    assert data["total"] == 16
    assert [row["id"] for row in data["rows"]] == [row.id for row in sd_rubric.ROWS]
    assert data["rows"][0]["note"] == "Requirements note"
    assert _Slot.released == 1

    progress = (await client.http.get("/system-design/progress")).json()["concepts"][CASE_STUDY]
    assert progress["designDone"] is True
    assert progress["designBestScore"] == 16

    # A worse attempt later never takes the pass or the best score away.
    with patch(
        "src.services.sd_design_service.SDDesignGrader.grade",
        new=AsyncMock(return_value=_grade("borderline")),
    ):
        worse = await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body())
    assert worse.json()["passed"] is False
    progress = (await client.http.get("/system-design/progress")).json()["concepts"][CASE_STUDY]
    assert progress["designDone"] is True
    assert progress["designBestScore"] == 16


async def test_the_latest_attempt_can_be_read_back(client) -> None:
    empty = await client.http.get(f"/system-design/design/{CASE_STUDY}")
    assert empty.status_code == 200
    assert empty.json()["attempt"] is None

    with patch(
        "src.services.sd_design_service.SDDesignGrader.grade",
        new=AsyncMock(return_value=_grade("pass")),
    ):
        await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body())
    saved = (await client.http.get(f"/system-design/design/{CASE_STUDY}")).json()
    assert saved["attempt"]["sections"]["api"] == "POST /links, GET /{code}"
    assert saved["attempt"]["verdict"] == "pass"
    assert saved["attempts"] == 1


async def test_design_completes_the_module_only_with_the_other_parts(client) -> None:
    for part in ("notes", "video"):
        await client.http.put(f"/system-design/progress/{CASE_STUDY}", json={"subModule": part, "done": True})
    with patch(
        "src.services.sd_design_service.SDDesignGrader.grade",
        new=AsyncMock(return_value=_grade("strong")),
    ):
        await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body())
    progress = (await client.http.get("/system-design/progress")).json()["concepts"][CASE_STUDY]
    # Quiz is still outstanding.
    assert progress["completedAt"] is None


async def test_a_module_design_is_graded_on_the_servers_focus_rows(client) -> None:
    # The client sends every section and nothing about focus; the server decides.
    seen: dict = {}

    async def _grader(self, prompt, image_b64):
        seen["prompt"] = prompt
        return {"rows": {"api": "pass", "tradeoffs": "pass", "estimates": "needs_work"}, "notes": {}, "summary": "ok"}

    with patch("src.services.sd_design_service.SDDesignGrader.grade", new=_grader):
        response = await client.http.post("/system-design/design/dataflow/grade", json=_body())
    assert response.status_code == 200
    data = response.json()
    assert [row["id"] for row in data["rows"]] == ["api", "tradeoffs"]
    assert (data["total"], data["maxTotal"], data["passTotal"]) == (4, 6, 4)
    assert data["passed"] is True
    assert "- estimates (" not in seen["prompt"]
    progress = (await client.http.get("/system-design/progress")).json()["concepts"]["dataflow"]
    assert progress["designDone"] is True


async def test_a_case_study_still_reports_the_full_rubric(client) -> None:
    with patch(
        "src.services.sd_design_service.SDDesignGrader.grade",
        new=AsyncMock(return_value=_grade("pass")),
    ):
        data = (await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body())).json()
    assert len(data["rows"]) == 8
    assert (data["maxTotal"], data["passTotal"]) == (24, 14)


async def test_design_cannot_be_marked_done_directly(client) -> None:
    response = await client.http.put(
        f"/system-design/progress/{CASE_STUDY}", json={"subModule": "design", "done": True}
    )
    assert response.status_code == 400


async def test_an_empty_design_is_rejected_without_a_model_call(client) -> None:
    grade = AsyncMock(return_value=_grade("pass"))
    with patch("src.services.sd_design_service.SDDesignGrader.grade", new=grade):
        response = await client.http.post(
            f"/system-design/design/{CASE_STUDY}/grade",
            json=_body(sections={key: "  " for key in _body()["sections"]}),
        )
    assert response.status_code == 400
    grade.assert_not_awaited()


async def test_a_malformed_image_is_rejected(client) -> None:
    response = await client.http.post(
        f"/system-design/design/{CASE_STUDY}/grade", json=_body(imageB64="not-a-png")
    )
    assert response.status_code == 400


async def test_grader_outage_is_a_503_and_nothing_is_stored(client) -> None:
    with patch(
        "src.services.sd_design_service.SDDesignGrader.grade",
        new=AsyncMock(side_effect=LLMException("down")),
    ):
        response = await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body())
    assert response.status_code == 503
    assert _Slot.released == 1
    saved = (await client.http.get(f"/system-design/design/{CASE_STUDY}")).json()
    assert saved["attempt"] is None


@pytest.mark.parametrize("bad_id", ["Bitly!", "a" * 81])
async def test_a_malformed_concept_id_is_rejected(client, bad_id) -> None:
    response = await client.http.post(f"/system-design/design/{bad_id}/grade", json=_body())
    assert response.status_code in (400, 404)


# ── the grader call ──────────────────────────────────────────────────────────

from src.services.llm_service import LLMService  # noqa: E402
from src.services.sd_design_service import SDDesignGrader, build_prompt  # noqa: E402
from src.schemas.system_design_schema import SDDesignGradeRequest  # noqa: E402


async def test_text_only_designs_use_the_json_provider_chain(monkeypatch) -> None:
    complete_json = AsyncMock(return_value={"rows": {"api": "pass"}})
    monkeypatch.setattr(LLMService, "complete_json", complete_json)
    data = await SDDesignGrader().grade("prompt", None)
    assert data == {"rows": {"api": "pass"}}
    complete_json.assert_awaited_once()


async def test_a_failing_vision_engine_falls_through_to_the_next(monkeypatch) -> None:
    from src.config import settings

    monkeypatch.setattr(settings, "google_ai_api_key", "g")
    monkeypatch.setattr(settings, "anthropic_api_key", "a")
    monkeypatch.setattr(settings, "ocr_engine_order", "gemini,claude")
    monkeypatch.setattr(LLMService, "_complete_vision_gemini", AsyncMock(side_effect=RuntimeError("503")))
    claude = AsyncMock(return_value='{"rows": {"api": "strong"}, "summary": "ok"}')
    monkeypatch.setattr(LLMService, "_complete_vision_anthropic", claude)
    data = await SDDesignGrader().grade("prompt", "iVBORw0KGgo=")
    assert data["rows"] == {"api": "strong"}
    claude.assert_awaited_once()


async def test_every_vision_engine_failing_is_an_llm_exception(monkeypatch) -> None:
    from src.config import settings

    monkeypatch.setattr(settings, "google_ai_api_key", "g")
    monkeypatch.setattr(settings, "anthropic_api_key", "a")
    monkeypatch.setattr(LLMService, "_complete_vision_gemini", AsyncMock(side_effect=RuntimeError("x")))
    monkeypatch.setattr(LLMService, "_complete_vision_anthropic", AsyncMock(return_value="not json at all"))
    with pytest.raises(LLMException):
        await SDDesignGrader().grade("prompt", "iVBORw0KGgo=")


def test_a_mini_design_prompt_carries_only_its_rows_and_sections() -> None:
    body = SDDesignGradeRequest(prompt="Design X", reference="Ref", sections={})
    sections = {key: "" for key in ("requirements", "estimates", "api", "data_model", "high_level", "deep_dive", "tradeoffs")}
    sections["api"] = "GET /x"
    prompt = build_prompt(body, sections, has_image=False, focus=("api", "tradeoffs"))
    assert "- api (" in prompt and "- tradeoffs (" in prompt
    assert "- estimates (" not in prompt and "- communication (" not in prompt
    assert "## API" in prompt and "## Trade-offs" in prompt and "## Estimates" not in prompt
    assert "Grade ONLY the rubric rows" in prompt
    assert "Grade ONLY" not in build_prompt(body, sections, has_image=False)


def test_the_prompt_carries_every_rubric_row_and_marks_empty_sections() -> None:
    body = SDDesignGradeRequest(prompt="Design X", reference="Ref", sections={})
    sections = {key: "" for key in ("requirements", "estimates", "api", "data_model", "high_level", "deep_dive", "tradeoffs")}
    sections["api"] = "GET /x"
    prompt = build_prompt(body, sections, has_image=False)
    for row in sd_rubric.ROWS:
        assert f"- {row.id} (" in prompt
    assert "GET /x" in prompt
    assert "(left empty)" in prompt
    assert "whiteboard" not in prompt
    assert "whiteboard" in build_prompt(body, sections, has_image=True)


@pytest.mark.asyncio
async def test_the_reference_is_moderated_with_the_design(client, monkeypatch) -> None:
    seen: list[str] = []

    async def _screen(user, feature, *texts, **_kw):
        seen.extend(t for t in texts if t)

    monkeypatch.setattr("src.routes.system_design.screen_user_input", _screen)
    monkeypatch.setattr(SDDesignGrader, "grade", AsyncMock(return_value=_grade("pass")))
    response = await client.http.post(f"/system-design/design/{CASE_STUDY}/grade", json=_body(reference="REFERENCE-TEXT"))
    assert response.status_code == 200, response.text
    assert "REFERENCE-TEXT" in seen
