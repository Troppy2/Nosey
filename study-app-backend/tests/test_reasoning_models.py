"""Reasoning-model harness: profiles, request switches, think-tag cleanup, and the
Kojo paths that depend on it (per-provider prompt, empty-stream fallback)."""
from __future__ import annotations

import pytest

from src.services import kojo_service, reasoning_models
from src.services.llm_service import LLMService, _gemini_thinking_config, _groq_reasoning_params
from src.services.reasoning_models import ThinkTagFilter, profile_for, strip_think_tags
from src.utils.exceptions import LLMException


# -- profiles --------------------------------------------------------------------

@pytest.mark.parametrize(
    ("provider", "model", "native"),
    [
        ("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b", True),
        ("nvidia", "deepseek-ai/deepseek-v4.1-flash", True),
        ("groq", "openai/gpt-oss-20b", True),
        ("groq", "qwen/qwen3-32b", True),
        ("groq", "llama-3.3-70b-versatile", False),
        ("minimax", "minimax/minimax-m3", True),
        ("gemini", "gemini-3.1-flash-lite", False),
        ("claude", "claude-haiku-4-5-20251001", False),
        ("someone-new", "model-x", False),
    ],
)
def test_profiles_know_which_models_think_natively(provider: str, model: str, native: bool) -> None:
    assert profile_for(provider, model).native is native


def test_is_native_reasoner_reads_the_configured_chat_model(monkeypatch) -> None:
    monkeypatch.setattr(reasoning_models.settings, "groq_chat_model", "llama-3.3-70b-versatile")
    assert reasoning_models.is_native_reasoner("groq") is False
    monkeypatch.setattr(reasoning_models.settings, "groq_chat_model", "openai/gpt-oss-20b")
    assert reasoning_models.is_native_reasoner("groq") is True
    assert reasoning_models.is_native_reasoner(None) is False


def test_provider_switches_are_unchanged_by_the_move() -> None:
    assert _groq_reasoning_params("openai/gpt-oss-20b") == {"reasoning_format": "hidden", "reasoning_effort": "low"}
    assert _groq_reasoning_params("qwen/qwen3-32b") == {"reasoning_format": "hidden"}
    assert _groq_reasoning_params("llama-3.3-70b-versatile") == {}
    assert _gemini_thinking_config("gemini-3.1-flash-lite") == {"thinkingConfig": {"thinkingLevel": "low"}}
    assert _gemini_thinking_config("gemini-2.5-flash") == {}
    assert reasoning_models.chat_template_kwargs(False, 2048) == {"enable_thinking": False, "thinking": False}
    assert reasoning_models.chat_template_kwargs(True, 512) == {
        "enable_thinking": True, "thinking": True, "reasoning_budget": 512,
    }


# -- think tags ------------------------------------------------------------------

def test_strip_think_tags() -> None:
    assert strip_think_tags("<think>the answer is 4</think>\n\nHello") == "Hello"
    assert strip_think_tags("<think>never closed") == ""
    assert strip_think_tags("No tags here") == "No tags here"


def test_think_tag_filter_handles_tags_split_across_chunks() -> None:
    f = ThinkTagFilter()
    out = "".join(f.feed(c) for c in ["<thi", "nk>secret plan", " 42</th", "ink>\n\nHi ", "there"]) + f.flush()
    assert out == "Hi there"


def test_think_tag_filter_passes_plain_text_and_drops_an_unclosed_block() -> None:
    f = ThinkTagFilter()
    assert "".join(f.feed(c) for c in ["Plain ", "answer <", "b>ok</b>"]) + f.flush() == "Plain answer <b>ok</b>"
    g = ThinkTagFilter()
    assert g.feed("<think>still thinking when it stopped") + g.flush() == ""


# -- native tool calls -----------------------------------------------------------

def _tool_error(failed_generation: str, code: str = "tool_use_failed") -> dict:
    return {"error": {"message": "Tool choice is none, but model called a tool", "code": code,
                      "failed_generation": failed_generation}}


@pytest.mark.parametrize("generation", [
    # What gpt-oss actually sent (2026-12-04): a function named after the tag.
    '{"name": "tool", "arguments": {"name": "list_folders", "args": {"include_archived": false}}}',
    '{"name": "list_folders", "arguments": {"include_archived": false}}',
    '{"name": "list_folders", "arguments": "{\\"include_archived\\": false}"}',
    '[{"name": "list_folders", "arguments": {"include_archived": false}}]',
])
def test_a_native_tool_call_is_rebuilt_as_kojo_text(generation: str) -> None:
    import json

    text = reasoning_models.recover_tool_call(_tool_error(generation))
    assert text and text.startswith("<tool>") and text.endswith("</tool>")
    assert json.loads(text[len("<tool>"):-len("</tool>")]) == {"name": "list_folders", "args": {"include_archived": False}}


@pytest.mark.parametrize("payload", [
    _tool_error('{"name": "list_folders"}', code="rate_limit_exceeded"),
    _tool_error("not json"),
    _tool_error('{"name": "tool", "arguments": {"args": {}}}'),
    {"error": "plain string"},
    {"choices": []},
])
def test_other_errors_are_not_turned_into_tool_calls(payload: dict) -> None:
    assert reasoning_models.recover_tool_call(payload) is None


async def test_the_groq_stream_recovers_a_native_tool_call(monkeypatch) -> None:
    import json as _json

    lines = [
        'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":""}}]}',
        "event: error",
        "data: " + _json.dumps(_tool_error('{"name": "tool", "arguments": {"name": "list_folders", "args": {}}}')),
    ]
    _fake_groq_stream(monkeypatch, lines)
    out = [c async for c in LLMService()._stream_text_kojo_groq("P")]
    assert out == ['<tool>{"name": "list_folders", "args": {}}</tool>']


async def test_a_groq_stream_error_is_raised_not_swallowed(monkeypatch) -> None:
    _fake_groq_stream(monkeypatch, ['data: {"error": {"message": "over capacity", "code": "service_unavailable"}}'])
    with pytest.raises(LLMException, match="over capacity"):
        _ = [c async for c in LLMService()._stream_text_kojo_groq("P")]


def test_only_native_tool_models_on_tool_rounds_get_a_function() -> None:
    from src.services import kojo_tools

    tool_round = "BASE\n\n" + kojo_tools.build_tools_block() + "\nRespond now:"
    params = reasoning_models.native_tool_params("groq", "openai/gpt-oss-20b", tool_round)
    assert params["tool_choice"] == "auto" and params["tools"][0]["function"]["name"] == "tool"
    assert reasoning_models.native_tool_params("groq", "openai/gpt-oss-20b", "BASE\nRespond now:") == {}
    assert reasoning_models.native_tool_params("groq", "llama-3.3-70b-versatile", tool_round) == {}
    assert reasoning_models.native_tool_params("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b", tool_round) == {}


def test_streamed_tool_call_pieces_become_kojo_text() -> None:
    calls = reasoning_models.NativeToolCalls()
    calls.feed([{"index": 0, "id": "c1", "type": "function", "function": {"name": "tool", "arguments": ""}}])
    calls.feed([{"index": 0, "function": {"arguments": '{"name": "list_fol'}}])
    calls.feed([{"index": 0, "function": {"arguments": 'ders", "args": {}}'}}])
    calls.feed([{"index": 1, "function": {"name": "functions.get_weak_spots", "arguments": "{}"}}])
    assert calls.texts() == [
        '<tool>{"name": "list_folders", "args": {}}</tool>',
        '<tool>{"name": "get_weak_spots", "args": {}}</tool>',
    ]


async def test_the_groq_stream_turns_tool_call_deltas_into_tool_text(monkeypatch) -> None:
    import json as _json

    delta = {"tool_calls": [{"index": 0, "function": {"name": "tool", "arguments": '{"name": "list_folders", "args": {}}'}}]}
    _fake_groq_stream(monkeypatch, ["data: " + _json.dumps({"choices": [{"index": 0, "delta": delta}]}), "data: [DONE]"])
    out = [c async for c in LLMService()._stream_text_kojo_groq("P")]
    assert out == ['<tool>{"name": "list_folders", "args": {}}</tool>']


def _fake_groq_stream(monkeypatch, lines: list[str]) -> None:
    import httpx

    class Response:
        status_code = 200

        def raise_for_status(self) -> None:
            return None

        async def aiter_lines(self):
            for line in lines:
                yield line

    class Stream:
        async def __aenter__(self):
            return Response()

        async def __aexit__(self, *exc):
            return False

    class Client:
        def __init__(self, *a, **k) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        def stream(self, *a, **k):
            return Stream()

    monkeypatch.setattr(httpx, "AsyncClient", Client)


# -- stream_kojo -----------------------------------------------------------------

def _streams(monkeypatch, replies: dict[str, list[str]], seen: list[tuple[str, str]]) -> None:
    def make(name):
        async def gen(prompt):
            seen.append((name, prompt))
            for chunk in replies[name]:
                yield chunk
        return gen

    for name in replies:
        monkeypatch.setattr(LLMService, f"_stream_text_kojo_{'anthropic' if name == 'claude' else name}",
                            lambda self, prompt, _g=make(name): _g(prompt))


async def test_an_empty_stream_falls_through_to_the_next_provider(monkeypatch) -> None:
    seen: list[tuple[str, str]] = []
    _streams(monkeypatch, {"nvidia": [], "groq": ["Hello"]}, seen)

    async def candidates(self, _p):
        return ["nvidia", "groq"]

    monkeypatch.setattr(LLMService, "_candidate_providers", candidates)
    llm = LLMService()
    out = [c async for c in llm.stream_kojo(lambda provider: f"prompt for {provider}")]
    assert out == ["Hello"]
    assert seen == [("nvidia", "prompt for nvidia"), ("groq", "prompt for groq")]
    assert llm.last_kojo_provider == "groq"


async def test_an_explicit_provider_that_returns_nothing_raises(monkeypatch) -> None:
    _streams(monkeypatch, {"nvidia": []}, [])
    with pytest.raises(LLMException):
        _ = [c async for c in LLMService().stream_kojo("prompt", provider="nvidia")]


# -- Kojo reasoning pass ----------------------------------------------------------

def test_reasoning_models_get_a_format_they_can_follow() -> None:
    pick = kojo_service._kojo_prompts("BASE Respond now:", tutor_labels=False, show_reasoning=True)
    assert pick("nvidia") == "BASE Respond now:"
    assert kojo_service._REASONING_START in pick("claude")

    labelled = kojo_service._kojo_prompts("BASE", tutor_labels=True, show_reasoning=True)
    native = labelled("nvidia")
    assert "INTENT:" in native and "contains only classification labels" in native
    assert "student-facing approach summary" in labelled("claude")


class _Llm:
    def __init__(self, provider: str) -> None:
        self.last_kojo_provider = provider


def _run(split, chunks):
    events = [e for c in chunks for e in split.feed(c)] + split.flush()
    return "".join(t for ch, t in events if ch == "answer"), [t for ch, t in events if ch == "reasoning"]


def test_a_native_reasoner_without_labels_streams_straight_through() -> None:
    answer, reasoning = _run(kojo_service._ProviderSplit(_Llm("nvidia"), tutor_labels=False), ["Mitochondria ", "make ATP."])
    assert answer == "Mitochondria make ATP."
    assert reasoning == []


def test_a_native_reasoner_with_labels_and_no_start_marker_still_parses() -> None:
    # What Nemotron actually sends: its thinking ate the opening marker.
    raw = ["INTENT: concept\nSUBTYPE: none\nATTEMPT: none\n", f"{kojo_service._REASONING_ANSWER}\n", "Here is how it works."]
    split = kojo_service._ProviderSplit(_Llm("nvidia"), tutor_labels=True)
    answer, reasoning = _run(split, raw)
    assert answer.strip() == "Here is how it works."
    assert reasoning == []
    assert split.labels.get("intent") == "concept"


def test_a_native_reasoner_may_skip_the_answer_line_after_its_labels() -> None:
    # What gpt-oss on Groq sends: labels, a blank line, then the reply.
    raw = ["INTENT: con", "cept\nSUBTYPE: none\nATTEMPT: none\n", "\nMitochondria ", "make ATP."]
    split = kojo_service._ProviderSplit(_Llm("nvidia"), tutor_labels=True)
    answer, reasoning = _run(split, raw)
    assert answer.strip() == "Mitochondria make ATP."
    assert reasoning == []
    assert split.labels.get("intent") == "concept"


@pytest.mark.parametrize("raw", [
    ["Just prose with no labels at all, long enough to rule out a late label line arriving."],
    ["INTENT: concept\nSUBTYPE: none\nATTEMPT: none\n\n"],
])
def test_a_native_reasoner_still_fails_closed_without_labels_or_a_reply(raw) -> None:
    split = kojo_service._ProviderSplit(_Llm("nvidia"), tutor_labels=True)
    with pytest.raises(kojo_service._MalformedKojoReply):
        _run(split, raw)


def test_marker_providers_still_need_the_answer_line() -> None:
    split = kojo_service._ProviderSplit(_Llm("claude"), tutor_labels=True)
    with pytest.raises(kojo_service._MalformedKojoReply):
        _run(split, ["INTENT: concept\nSUBTYPE: none\nATTEMPT: none\n\nThe reply."])


async def test_the_non_streamed_tutor_call_reads_a_native_reply() -> None:
    class Llm:
        last_kojo_provider = None

        async def call_kojo(self, prompt, provider=None):
            self.last_kojo_provider = "nvidia"
            return "INTENT: concept\nSUBTYPE: none\nATTEMPT: none\n\nThe reply."

    turn = type("T", (), {"force_wrapper": True})()
    answer, labels = await kojo_service._call_kojo_tutored(Llm(), "P", None, turn)
    assert answer == "The reply."
    assert labels.get("intent") == "concept"


def test_other_providers_keep_the_marker_splitter() -> None:
    raw = [f"{kojo_service._REASONING_START}\nStart from the definition.\n{kojo_service._REASONING_ANSWER}\n", "The answer."]
    answer, reasoning = _run(kojo_service._ProviderSplit(_Llm("claude"), tutor_labels=False), raw)
    assert answer.strip() == "The answer."
    assert "Start from the definition." in "".join(reasoning)
