"""Scratch pad calculator: numbers-only evaluator and the /scratchpad/evaluate route."""
from __future__ import annotations

import base64

import pytest
import pytest_asyncio
from httpx import AsyncClient

from src.database import get_session
from src.dependencies import get_current_user
from src.limiter import limiter
from src.main import app
from src.models.user import User
from src.routes import pad_calc as calc_routes
from src.services.pad_calc import CalcError, evaluate
from src.services.pad_calc_reader import _clean


@pytest.mark.parametrize(
    "expr,value,exact",
    [
        ("1+1", "2", None),
        ("3sqrt(25)+1/4", "15.25", None),
        ("1/3", "0.3333", "1/3"),
        ("2^-1", "0.5", None),
        ("-2^2", "-4", None),
        ("5!", "120", None),
        ("nCr(5,2)", "10", None),
        ("phi(1.96)", "0.975", None),
        ("invNorm(0.975)", "1.96", None),
        ("sin(30\u00b0)", "0.5", None),
        ("2pi", "6.2832", None),
        ("\u221a16", "4", None),
        ("3 \u00d7 4 \u00f7 2", "6", None),
        ("2\u00b2+3\u00b3", "31", None),
        ("(1.96*0.4)/sqrt(25)", "0.1568", None),
        ("50%", "0.5", None),
        ("2/3 =", "0.6667", "2/3"),
        ("10^15", "1 x 10^15", None),
        ("P(Z<-1.2)+P(Z>1.4)", "0.1958", None),
        ("P(z < -1.2) + P(Z > 1.4)", "0.1958", None),
        ("P(-1<Z<2)", "0.8186", None),
        ("P(Z<=1.96)", "0.975", None),
        ("z = (209 - 215) / 5", "-1.2", None),
        ("z_1 = (222 - 215) / 5 =", "1.4", None),
        ("2 = (209 - 215) / 5", "-1.2", None),
        ("z1 = (222-215)/5 = 1.4", "1.4", None),
        ("μ = 4(0.2) + 5(0.4)", "2.8", None),
        ("12 * x * 7", "84", None),
        ("12 x 7", "84", None),
        ("(6 - 2) * x * 5", "20", None),
    ],
)
def test_evaluates_numbers(expr, value, exact):
    r = evaluate(expr)
    assert (r.value, r.exact) == (value, exact)


@pytest.mark.parametrize(
    "expr,kind",
    [
        ("x+1", "variable"),
        ("P(Z<x)", "variable"),
        ("2x=4", "variable"),
        ("3+4 = 2+5", "variable"),
        ("solve(x)", "variable"),
        ("d/dx(3)", "variable"),
        ("1/0", "math"),
        ("ln(-1)", "math"),
        ("(-8)^(1/3)", "math"),
        ("10^400", "too_big"),
        ("9999!", "too_big"),
        ("2^100000", "too_big"),
        ("1+" * 120, "too_big"),
        ("(1+2", "syntax"),
        ("", "syntax"),
        ("__import__('os')", "syntax"),
    ],
)
def test_refuses(expr, kind):
    with pytest.raises(CalcError) as info:
        evaluate(expr)
    assert info.value.kind == kind


def test_z_probability_keeps_what_was_written():
    assert evaluate("P(Z<-1.2)+P(Z>1.4)").expression == "P(Z<-1.2)+P(Z>1.4)"


def test_huge_exact_fractions_stay_fast():
    import time

    start = time.perf_counter()
    assert evaluate("((1/7)^1000)^1000").value == "0"
    assert evaluate("(0.123456789^999)*(0.987654321^999)*(1/2^900)").value == "0"
    with pytest.raises(CalcError):
        evaluate("nCr(10000,5000)")
    assert time.perf_counter() - start < 1


def test_clean_reader_reply():
    assert _clean("```\n3*4\n```") == "3*4"
    assert _clean("NONE") is None
    assert _clean("Expression: $2+2$") == "2+2"


PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 32).decode()


class _Slot:
    def __init__(self) -> None:
        self.released = 0

    def release(self) -> None:
        self.released += 1


@pytest_asyncio.fixture
async def client(db_session_maker, monkeypatch):
    async with db_session_maker() as session:
        user = User(email="calc@example.com", google_id="g-calc", is_beta=False, is_admin=False)
        session.add(user)
        await session.commit()
    state: dict[str, object] = {"read": ("3*4", True), "slots": [], "reads": 0}

    async def _session():
        async with db_session_maker() as s:
            yield s

    async def _user():
        return user

    async def _gate(session, u, feature):
        assert feature == "kojo_calc"
        slot = _Slot()
        state["slots"].append(slot)  # type: ignore[union-attr]
        return slot

    async def _read(image_b64):
        state["reads"] += 1  # type: ignore[operator]
        return state["read"]

    monkeypatch.setattr(calc_routes, "_kojo_gate", _gate)
    monkeypatch.setattr(calc_routes, "read_expression", _read)
    app.dependency_overrides[get_session] = _session
    app.dependency_overrides[get_current_user] = _user
    limiter.reset()
    try:
        async with AsyncClient(app=app, base_url="http://test") as http:
            yield http, state
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_image_is_read_then_calculated(client):
    http, state = client
    res = await http.post("/scratchpad/evaluate", json={"image_b64": PNG})
    assert res.status_code == 200
    assert res.json()["value"] == "12" and res.json()["expression"] == "3*4"
    assert [s.released for s in state["slots"]] == [1]


@pytest.mark.asyncio
async def test_typed_expression_skips_the_reader_and_gate(client):
    http, state = client
    res = await http.post("/scratchpad/evaluate", json={"expression": "1/3"})
    assert res.json() == {"ok": True, "expression": "1/3", "value": "0.3333", "exact": "1/3",
                          "error": None, "error_kind": None}
    assert state["reads"] == 0 and state["slots"] == []


@pytest.mark.asyncio
async def test_variable_is_refused(client):
    http, state = client
    state["read"] = ("2x+1", True)
    body = (await http.post("/scratchpad/evaluate", json={"image_b64": PNG})).json()
    assert body["ok"] is False and body["error_kind"] == "variable" and body["expression"] == "2x+1"


@pytest.mark.asyncio
async def test_unreadable_and_down(client):
    http, state = client
    state["read"] = (None, True)
    body = (await http.post("/scratchpad/evaluate", json={"image_b64": PNG})).json()
    assert body["error_kind"] == "unreadable"
    state["read"] = (None, False)
    res = await http.post("/scratchpad/evaluate", json={"image_b64": PNG})
    assert res.status_code == 503
    assert all(s.released == 1 for s in state["slots"])


@pytest.mark.asyncio
async def test_bad_bodies(client):
    http, _ = client
    assert (await http.post("/scratchpad/evaluate", json={})).status_code == 400
    both = {"image_b64": PNG, "expression": "1"}
    assert (await http.post("/scratchpad/evaluate", json=both)).status_code == 400
    not_png = base64.b64encode(b"GIF89a....").decode()
    assert (await http.post("/scratchpad/evaluate", json={"image_b64": not_png})).status_code == 400
    assert (await http.post("/scratchpad/evaluate", json={"image_b64": "%%%"})).status_code == 400
