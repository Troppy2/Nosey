"""Small helpers for turning statement HTML into text."""
import re

_SCRIPT_RE = re.compile(r"<(sup|sub)\b[^>]*>(.*?)</\1\s*>", re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")


def spell_out_scripts(markup: str) -> str:
    """Write powers and indexes as text: 10<sup>4</sup> is 10^4 (never 104) and
    a<sub>i</sub> is a_i. Run it before the tags are stripped."""

    def _spell(match: re.Match) -> str:
        text = _TAG_RE.sub("", match.group(2)).strip()
        if not text:
            return ""
        mark = "^" if match.group(1).lower() == "sup" else "_"
        return f"{mark}{text}" if re.fullmatch(r"-?[\w*.]+", text) else f"{mark}({text})"

    return _SCRIPT_RE.sub(_spell, markup)
