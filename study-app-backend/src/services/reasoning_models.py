"""Reasoning-model harness: one place that knows how each thinking model is driven.

Reasoning models (Nemotron on NVIDIA, gpt-oss and qwen3 on Groq, MiniMax on
OpenRouter, DeepSeek and others) think before they answer, and each host exposes
that thinking differently: a chat-template switch with a token budget, an effort
level, a "hidden" format, or raw <think> tags inside the answer text. Before this
module those rules lived inline in each provider's body builder, and nothing told
the rest of the app which models think natively.

That second gap broke Kojo (2026-12-04): Kojo's reasoning pass asks the model to
write its approach between text markers. A native reasoner does that thinking in
its own channel instead and drops the markers, so every such reply failed closed
("Kojo got tangled up") on NVIDIA and Groq.

Adding a model: add a ReasoningProfile to _PROFILES (most specific prefix first).
Callers ask for `profile_for(provider, model)` or `is_native_reasoner(provider)`;
they never test model names themselves.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Optional

from src.config import settings

# How the host switches thinking on or off.
CHAT_TEMPLATE = "chat_template"  # chat_template_kwargs.enable_thinking (+ reasoning_budget)
GROQ = "groq"  # reasoning_format=hidden, optional reasoning_effort
OPENROUTER = "openrouter"  # reasoning: {effort, exclude}
GEMINI = "gemini"  # generationConfig.thinkingConfig.thinkingLevel
NONE = "none"  # not a reasoning model, or no switch: send nothing


@dataclass(frozen=True)
class ReasoningProfile:
    name: str
    provider: str
    model_prefix: str
    switch: str
    # Thinks in its own channel before answering. Kojo must not ask it to write
    # its reasoning between text markers (it drops them); see kojo_service.
    native: bool
    # Some hosts put the thinking inside the answer as <think>...</think>.
    think_tags: bool = False
    effort: Optional[str] = None  # Groq / OpenRouter effort level, when accepted
    # Trained on native function calling and unreliable with Kojo's <tool> text
    # protocol: tool rounds declare a real function instead (native_tool_params).
    native_tools: bool = False


# Ordered: the first profile whose provider matches and whose prefix starts the
# model id wins, so put specific prefixes before a provider's catch-all.
_PROFILES: tuple[ReasoningProfile, ...] = (
    # NVIDIA catalog models (Nemotron, and DeepSeek/Qwen/GLM if NVIDIA_*_MODEL
    # changes family) all read the chat-template switch. Some inline <think>.
    ReasoningProfile("nvidia", "nvidia", "", CHAT_TEMPLATE, native=True, think_tags=True),
    # gpt-oss accepts only low/medium/high effort; low keeps latency down. With
    # the text tool protocol it failed 5 of 6 tool rounds (2026-12-04): it emits
    # harmony function calls Groq rejects, or an unparsable "Need list_folders."
    ReasoningProfile("gpt-oss", "groq", "openai/gpt-oss", GROQ, native=True, effort="low", native_tools=True),
    ReasoningProfile("qwen3", "groq", "qwen/qwen3", GROQ, native=True, think_tags=True),
    ReasoningProfile("groq", "groq", "", NONE, native=False),
    # MiniMax M-series on OpenRouter: thinking excluded from the content.
    ReasoningProfile("minimax", "minimax", "", OPENROUTER, native=True, effort="low"),
    # Gemini 3 thinks at "low"; its thinking never reaches the text parts, and the
    # marker format works there, so Kojo keeps the marker pass for it.
    ReasoningProfile("gemini-3", "gemini", "gemini-3", GEMINI, native=False),
    ReasoningProfile("gemini", "gemini", "", NONE, native=False),
    ReasoningProfile("claude", "claude", "", NONE, native=False),
)

_PLAIN = ReasoningProfile("plain", "", "", NONE, native=False)


def chat_model_for(provider: str) -> Optional[str]:
    """The model Kojo chat uses on a provider (the one that answers students)."""
    return {
        "nvidia": settings.nvidia_chat_model,
        "groq": settings.groq_chat_model,
        "minimax": settings.openrouter_model,
        "gemini": settings.google_ai_model,
        "claude": settings.anthropic_model,
    }.get(provider)


def profile_for(provider: str, model: Optional[str]) -> ReasoningProfile:
    model = model or ""
    for profile in _PROFILES:
        if profile.provider == provider and model.startswith(profile.model_prefix):
            return profile
    return _PLAIN


def is_native_reasoner(provider: Optional[str]) -> bool:
    """True when the provider's chat model thinks in its own channel."""
    if not provider:
        return False
    return profile_for(provider, chat_model_for(provider)).native


# -- request switches ----------------------------------------------------------

def chat_template_kwargs(think: bool, budget: int) -> dict[str, object]:
    """chat_template_kwargs for CHAT_TEMPLATE hosts.

    Both spellings of the switch: Nemotron/GLM/Qwen templates read
    enable_thinking, DeepSeek reads thinking, and a template ignores the other.
    reasoning_budget is the cutoff: the model stops thinking and answers.
    """
    template: dict[str, object] = {"enable_thinking": think, "thinking": think}
    if think:
        template["reasoning_budget"] = budget
    return template


def groq_params(model: str) -> dict[str, object]:
    """Groq reasoning controls. "hidden" keeps reasoning out of the content and
    out of Kojo's deltas. Non-reasoning models reject these fields: nothing."""
    profile = profile_for("groq", model)
    if profile.switch != GROQ:
        return {}
    params: dict[str, object] = {"reasoning_format": "hidden"}
    if profile.effort:
        params["reasoning_effort"] = profile.effort
    return params


def gemini_thinking_config(model: str) -> dict[str, object]:
    """Gemini 3 thinks by default and those tokens come out of maxOutputTokens.
    "low" is the smallest level gemini-3.8-flash accepts. Older models reject
    thinkingLevel, so they get nothing."""
    if profile_for("gemini", model).switch == GEMINI:
        return {"thinkingConfig": {"thinkingLevel": "low"}}
    return {}


# -- native tool calls -----------------------------------------------------------

# Names a model gives a function when it turns Kojo's <tool> tag itself into one.
_WRAPPER_NAMES = {"tool", "call_tool", "use_tool"}
# Namespaces native-tool models put in front of a function name (gpt-oss's
# harmony format calls functions as "functions.x"; it also writes "tool.x").
_TOOL_NAMESPACES = ("functions.", "function.", "tools.", "tool.")


def strip_tool_namespace(name: str) -> str:
    """'tool.list_folders' -> 'list_folders'; other names are unchanged."""
    for prefix in _TOOL_NAMESPACES:
        if name.startswith(prefix) and len(name) > len(prefix):
            return name[len(prefix):]
    return name


# The sentence kojo_tools.build_tools_block opens its protocol with. A prompt
# that contains it is a tool round (tools are on); shared so the two never drift.
TEXT_TOOL_PROTOCOL = "To call a tool, start your answer with ONLY this, nothing before it:"

# One generic function standing in for every Kojo tool: the prompt still lists
# the tools; the model passes the chosen one's name and args.
_KOJO_TOOL_FUNCTION = {
    "type": "function",
    "function": {
        "name": "tool",
        "description": "Call one of the Nosey tools listed in the prompt.",
        "parameters": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "The tool's name, exactly as listed."},
                "args": {"type": "object", "description": "The tool's args."},
            },
            "required": ["name"],
        },
    },
}


def native_tool_params(provider: str, model: str, prompt: str) -> dict[str, object]:
    """Request fields that let a native-tools model call Kojo's tools as a real
    function on a tool round. Nothing for other models or other rounds."""
    if not profile_for(provider, model).native_tools or TEXT_TOOL_PROTOCOL not in prompt:
        return {}
    return {"tools": [_KOJO_TOOL_FUNCTION], "tool_choice": "auto"}


def tool_call_text(name: object, arguments: object) -> Optional[str]:
    """A native function call as Kojo's <tool>{...}</tool> text, or None.

    Accepts the generic "tool" function ({"name", "args"}), any wrapper the model
    invents around those two keys ("tool_list_folders"), a direct call by tool
    name, arguments as a JSON string, and namespaced names ("functions.x").
    """
    if isinstance(arguments, str):
        try:
            arguments = json.loads(arguments) if arguments.strip() else {}
        except ValueError:
            return None
    if not isinstance(name, str) or not isinstance(arguments, dict):
        return None
    name = strip_tool_namespace(name)
    inner = arguments.get("name")
    if isinstance(inner, str) and set(arguments) <= {"name", "args", "arguments"}:
        name, arguments = strip_tool_namespace(inner), arguments.get("args", arguments.get("arguments", {}))
    if not name or name in _WRAPPER_NAMES or not isinstance(arguments, dict):
        return None
    return "<tool>" + json.dumps({"name": name, "args": arguments}) + "</tool>"


class NativeToolCalls:
    """Collects OpenAI-style streamed tool_calls deltas (name and arguments
    arrive in pieces, keyed by index) and turns them into Kojo <tool> text."""

    def __init__(self) -> None:
        self._calls: dict[int, list[str]] = {}

    def feed(self, tool_calls: object) -> None:
        if not isinstance(tool_calls, list):
            return
        for i, call in enumerate(tool_calls):
            if not isinstance(call, dict):
                continue
            fn = call.get("function") or {}
            slot = self._calls.setdefault(int(call.get("index", i)), ["", ""])
            slot[0] += fn.get("name") or ""
            args = fn.get("arguments")
            slot[1] += args if isinstance(args, str) else (json.dumps(args) if args else "")

    def texts(self) -> list[str]:
        out = []
        for index in sorted(self._calls):
            name, args = self._calls[index]
            text = tool_call_text(name, args)
            if text:
                out.append(text)
        return out


def recover_tool_call(payload: object) -> Optional[str]:
    """Rebuild a native function call as Kojo's text tool call.

    gpt-oss was trained on native function calling, so when a prompt describes
    Kojo's <tool>{...}</tool> protocol it sometimes emits a real function call
    instead. Groq then rejects the generation (error code tool_use_failed, no
    tools were declared) and puts the attempted call in failed_generation, often
    as a function named "tool" wrapping {"name", "args"}. Returns the call as
    <tool>{"name": ..., "args": {...}}</tool>, or None when the error is anything
    else (the caller then fails as before).
    """
    error = payload.get("error") if isinstance(payload, dict) else None
    if not isinstance(error, dict) or error.get("code") != "tool_use_failed":
        return None
    try:
        call = json.loads(error.get("failed_generation") or "")
    except (TypeError, ValueError):
        return None
    if isinstance(call, list) and call:
        call = call[0]
    if not isinstance(call, dict):
        return None
    return tool_call_text(call.get("name"), call.get("arguments", call.get("args", {})))


# -- response cleanup ------------------------------------------------------------

_THINK_OPEN = "<think>"
_THINK_CLOSE = "</think>"
_THINK_BLOCK_RE = re.compile(r"<think>.*?(?:</think>|\Z)", re.S)


def strip_think_tags(text: str) -> str:
    """Remove inline <think>...</think> blocks (an unclosed one runs to the end)."""
    return _THINK_BLOCK_RE.sub("", text).lstrip() if _THINK_OPEN in text else text


class ThinkTagFilter:
    """Streaming counterpart of strip_think_tags.

    Holds back a chunk tail that could be the start of a tag, so a tag split
    across chunks never leaks, and drops everything inside a think block.
    """

    def __init__(self) -> None:
        self._buf = ""
        self._inside = False
        self._started = False  # leading whitespace after a think block is dropped

    def feed(self, chunk: str) -> str:
        self._buf += chunk
        out: list[str] = []
        while self._buf:
            tag = _THINK_CLOSE if self._inside else _THINK_OPEN
            at = self._buf.find(tag)
            if at == -1:
                keep = _partial_suffix(self._buf, tag)
                if not self._inside:
                    out.append(self._buf[: len(self._buf) - keep])
                self._buf = self._buf[len(self._buf) - keep:]
                break
            if not self._inside:
                out.append(self._buf[:at])
            self._buf = self._buf[at + len(tag):]
            self._inside = not self._inside
        return self._emit("".join(out))

    def flush(self) -> str:
        rest = "" if self._inside else self._buf
        self._buf = ""
        return self._emit(rest)

    def _emit(self, text: str) -> str:
        if not self._started:
            text = text.lstrip()
            if text:
                self._started = True
        return text


def _partial_suffix(text: str, tag: str) -> int:
    """Length of the longest tail of `text` that is a proper prefix of `tag`."""
    for n in range(min(len(tag) - 1, len(text)), 0, -1):
        if text.endswith(tag[:n]):
            return n
    return 0
