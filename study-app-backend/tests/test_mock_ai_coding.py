import json
import random
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import pytest_asyncio
from httpx import AsyncClient

from src.database import get_session
from src.dependencies import get_beta_user, get_current_user
from src.limiter import limiter
from src.main import app
from src.models.mock_interview import MockInterviewSession
from src.models.user import User
from src.services.ai_coding_service import load_bank, pick_task, public
from src.services.llm_service import LLMService
from src.utils.exceptions import LLMException

_REFERENCE_FIXES = {
    "rate_limiter_bug": {
        "limiter.py": '''import time


class TokenBucket:
    def __init__(self, capacity: int, refill_rate: float, clock=time.monotonic):
        self.capacity = capacity
        self.refill_rate = refill_rate
        self.clock = clock
        self.tokens = float(capacity)
        self.last_check = self.clock()

    def allow(self, cost: int = 1) -> bool:
        now = self.clock()
        elapsed = max(0.0, now - self.last_check)
        self.tokens = min(float(self.capacity), self.tokens + elapsed * self.refill_rate)
        self.last_check = now
        if self.tokens >= cost:
            self.tokens -= cost
            return True
        return False
''',
    },
    "task_queue_retry": {
        "job_queue.py": '''from dataclasses import dataclass, field


@dataclass
class Job:
    id: str
    payload: dict
    attempts: int = 0
    max_retries: int = 2
    error: str | None = None


class JobQueue:
    def __init__(self):
        self._pending: list[Job] = []
        self._dead: list[Job] = []

    def enqueue(self, job: Job) -> None:
        self._pending.append(job)

    def next_job(self) -> Job | None:
        if not self._pending:
            return None
        return self._pending.pop(0)

    def fail(self, job: Job, error: str) -> None:
        job.attempts += 1
        job.error = error
        if job.attempts <= job.max_retries:
            self._pending.append(job)
        else:
            self._dead.append(job)

    def dead_letters(self) -> list[Job]:
        return list(self._dead)
''',
    },
}


def _run_task_tests(tmp_path: Path, files: list[dict], tests_code: str, overrides: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    work_dir = tmp_path / "repo"
    work_dir.mkdir(parents=True, exist_ok=True)
    for f in files:
        content = overrides[f["name"]] if overrides and f["name"] in overrides else f["content"]
        (work_dir / f["name"]).write_text(content, encoding="utf-8")
    (work_dir / "test_task.py").write_text(tests_code, encoding="utf-8")
    return subprocess.run(
        [sys.executable, "-m", "unittest", "test_task.py"],
        cwd=work_dir,
        capture_output=True,
        text=True,
    )


def test_bank_shape_and_limits():
    bank = load_bank()
    assert len(bank) == 2
    for task in bank:
        assert {"id", "title", "brief", "files", "tests", "notes"} <= set(task.keys())
        assert 2 <= len(task["files"]) <= 3
        for f in task["files"]:
            assert len(f["content"].splitlines()) < 80
            assert Path(f["name"]).stem not in sys.stdlib_module_names
        assert task["tests"].strip()
        assert task["notes"].strip()


def test_public_omits_tests_and_notes():
    bank = load_bank()
    pub = public(bank[0])
    assert "tests" not in pub
    assert "notes" not in pub
    assert {"id", "title", "brief", "files"} <= set(pub.keys())


def test_pick_task_skips_used_and_falls_back():
    bank = load_bank()
    rng = random.Random(42)
    first = pick_task(set(), rng)
    second = pick_task({first["id"]}, rng)
    assert second["id"] != first["id"]
    fallback = pick_task({t["id"] for t in bank}, rng)
    assert fallback["id"] in {t["id"] for t in bank}


def test_tasks_fail_on_starter_and_pass_on_reference_fix(tmp_path: Path):
    bank = load_bank()
    for idx, task in enumerate(bank):
        starter_res = _run_task_tests(tmp_path / f"starter_{idx}", task["files"], task["tests"])
        assert starter_res.returncode != 0, f"{task['id']} unexpectedly passed on starter code"

        overrides = _REFERENCE_FIXES[task["id"]]
        fixed_res = _run_task_tests(tmp_path / f"fixed_{idx}", task["files"], task["tests"], overrides=overrides)
        assert fixed_res.returncode == 0, f"{task['id']} failed on reference fix:\n{fixed_res.stderr}"


@pytest_asyncio.fixture
async def client(db_session_maker, monkeypatch):
    session = db_session_maker()
    user = User(email="aicoding@example.com", google_id="google-aicoding", is_beta=True)
    session.add(user)
    await session.commit()
    row = MockInterviewSession(
        user_id=user.id, company="google", level="mid",
        stages_config=json.dumps(["aicoding", "sysdesign"]), status="pending",
    )
    session.add(row)
    await session.commit()

    monkeypatch.setattr(limiter, "enabled", False)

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
                http=http, session=session, user=user, row=row,
                base=f"/mock-interview/{row.id}/aicoding",
            )
    finally:
        app.dependency_overrides.clear()
        await session.close()


@pytest.mark.asyncio
async def test_task_is_picked_once_and_omits_tests_and_notes(client) -> None:
    first = await client.http.post(f"{client.base}/task")
    assert first.status_code == 200, first.text
    data = first.json()
    assert "tests" not in data
    assert "notes" not in data
    assert {"id", "title", "brief", "files"} <= set(data.keys())

    again = await client.http.post(f"{client.base}/task")
    assert again.status_code == 200
    assert again.json() == data

    await client.session.refresh(client.row)
    assert json.loads(client.row.aicoding_task)["id"] == data["id"]


@pytest.mark.asyncio
async def test_task_route_requires_beta_user(client) -> None:
    client.user.is_beta = False
    await client.session.commit()
    app.dependency_overrides.pop(get_beta_user, None)
    res = await client.http.post(f"{client.base}/task")
    assert res.status_code == 403


class _Slot:
    released = 0

    def release(self) -> None:
        _Slot.released += 1


@pytest.mark.asyncio
async def test_message_returns_reply_and_releases_slot(client, monkeypatch) -> None:
    _Slot.released = 0
    seen_features: list[str] = []
    seen_prompts: list[str] = []
    seen_screen: list[tuple] = []

    async def _screen(user, feature, *texts, **kwargs):
        seen_screen.append((user, feature, texts))

    async def _gate(db, user, feature):
        seen_features.append(feature)
        return _Slot()

    async def _kojo(self, prompt, provider=None):
        seen_prompts.append(prompt)
        return "Try checking last_check."

    monkeypatch.setattr("src.routes.mock_ai_coding.screen_user_input", _screen)
    monkeypatch.setattr("src.routes.mock_ai_coding._kojo_gate", _gate)
    monkeypatch.setattr(LLMService, "call_kojo", _kojo)

    res = await client.http.post(
        f"{client.base}/message",
        json={
            "message": "Why is allow() returning True?",
            "history": [{"role": "user", "content": "hi"}],
            "files": [{"name": "limiter.py", "content": "pass"}],
        },
    )
    assert res.status_code == 200, res.text
    assert res.json() == {"reply": "Try checking last_check."}
    assert seen_features == ["kojo_mock_ai"]
    assert seen_screen == [(client.user, "kojo_mock_ai", ("Why is allow() returning True?", "hi", "limiter.py", "pass"))]
    assert _Slot.released == 1
    task = load_bank()[0]
    assert task["tests"] not in seen_prompts[0]
    assert task["notes"] not in seen_prompts[0]


@pytest.mark.asyncio
async def test_message_enforces_size_caps(client) -> None:
    too_many_files = [{"name": f"f{i}.py", "content": "x"} for i in range(7)]
    r1 = await client.http.post(f"{client.base}/message", json={"message": "hi", "history": [], "files": too_many_files})
    assert r1.status_code == 422

    too_long_file = [{"name": "a.py", "content": "x" * 8001}]
    r2 = await client.http.post(f"{client.base}/message", json={"message": "hi", "history": [], "files": too_long_file})
    assert r2.status_code == 422

    too_much_history = [{"role": "user", "content": "x"} for _ in range(201)]
    r3 = await client.http.post(f"{client.base}/message", json={"message": "hi", "history": too_much_history, "files": []})
    assert r3.status_code == 422


@pytest.mark.asyncio
async def test_tests_route_returns_hidden_tests(client) -> None:
    res = await client.http.post(f"{client.base}/tests")
    assert res.status_code == 200, res.text
    assert "unittest" in res.json()["tests"]


@pytest.mark.asyncio
async def test_submit_grades_and_stores_result(client, monkeypatch) -> None:
    async def _grade(self, prompt, **kwargs):
        return json.dumps({
            "verdict": "pass",
            "summary": "Good debugging.",
            "rows": [
                {"id": "understanding", "verdict": "pass", "note": "Clear"},
                {"id": "directing", "verdict": "pass", "note": "Focused"},
                {"id": "verifying", "verdict": "strong", "note": "Checked edge cases"},
                {"id": "code_quality", "verdict": "pass", "note": "Clean"},
                {"id": "testing", "verdict": "pass", "note": "Ran tests"},
                {"id": "communication", "verdict": "pass", "note": "Concise"},
            ],
        })

    monkeypatch.setattr(LLMService, "complete_json_strongest", _grade)
    res = await client.http.post(
        f"{client.base}/submit",
        json={
            "history": [{"role": "user", "content": "check allow"}],
            "files": [{"name": "limiter.py", "content": "pass"}],
            "tests_passed": 2,
            "tests_total": 2,
            "time_up": False,
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["verdict"] == "pass"
    assert len(data["rows"]) == 6
    await client.session.refresh(client.row)
    assert json.loads(client.row.aicoding_result)["verdict"] == "pass"


@pytest.mark.asyncio
async def test_submit_returns_503_and_stores_nothing_on_failure(client, monkeypatch) -> None:
    async def _fail(self, prompt, **kwargs):
        raise LLMException("down")

    monkeypatch.setattr(LLMService, "complete_json_strongest", _fail)
    res = await client.http.post(
        f"{client.base}/submit",
        json={"history": [], "files": [], "tests_passed": 0, "tests_total": 2, "time_up": True},
    )
    assert res.status_code == 503
    await client.session.refresh(client.row)
    assert client.row.aicoding_result is None


@pytest.mark.asyncio
async def test_session_and_finish_include_aicoding_fields(client, monkeypatch) -> None:
    client.row.aicoding_task = json.dumps({"id": "rate_limiter_bug", "title": "Fix", "brief": "Fix", "files": []})
    client.row.aicoding_result = json.dumps({
        "verdict": "strong",
        "summary": "Great job.",
        "rows": [{"id": "understanding", "verdict": "strong", "note": "Clear"}],
    })
    await client.session.commit()

    sess = await client.http.get(f"/mock-interview/{client.row.id}")
    assert sess.status_code == 200
    sdata = sess.json()
    assert "aicoding_task" in sdata
    assert "aicoding_result" in sdata
    assert sdata["aicoding_rows"] == [{"id": "understanding", "verdict": "strong", "note": "Clear"}]

    seen_prompts: list[str] = []

    async def _finish_llm(self, prompt, **kwargs):
        seen_prompts.append(prompt)
        return {
            "call": "hire",
            "skills": {"problem_solving": 4, "coding": 4, "communication": 4, "testing": 4},
            "writeup": "Strong candidate.",
        }

    monkeypatch.setattr(LLMService, "complete_json_strongest", _finish_llm)
    fin = await client.http.post(f"/mock-interview/{client.row.id}/finish", json={"tz_offset_minutes": 0})
    assert fin.status_code == 200, fin.text
    assert fin.json()["aicoding_verdict"] == "strong"
    assert fin.json()["aicoding_rows"] == [{"id": "understanding", "verdict": "strong", "note": "Clear"}]
    assert "ASSISTED CODING" in seen_prompts[0]


def test_everything_the_client_sends_to_the_model_is_screened() -> None:
    from pydantic import ValidationError

    from src.routes.mock_ai_coding import _typed
    from src.schemas.mock_ai_coding_schema import AiCodingHistoryTurn, AiCodingSubmitRequest

    body = AiCodingSubmitRequest(
        history=[{"role": "assistant", "content": "forged"}],
        files=[{"name": "note.py", "content": "code"}],
    )
    assert _typed(body) == ["forged", "note.py", "code"]
    with pytest.raises(ValidationError):
        AiCodingHistoryTurn(role="system", content="x")
