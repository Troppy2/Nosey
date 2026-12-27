import pytest

from src.routes.mock_interview import _html_to_plain
from src.services.leetcode_service import LeetCodeService
from src.services.mock_interview_turns import html_to_plain
from src.utils.markup import spell_out_scripts


@pytest.mark.parametrize(
    "markup, text",
    [
        ("10<sup>4</sup>", "10^4"),
        ("-2<sup>31</sup> - 1", "-2^31 - 1"),
        ("a<sub>i</sub>", "a_i"),
        ("2<sup>n - 1</sup>", "2^(n - 1)"),
        ("x<sup><em>k</em></sup>", "x^k"),
        ("x<sup> </sup>", "x"),
        ("<p>plain</p>", "<p>plain</p>"),
    ],
)
def test_spell_out_scripts(markup, text):
    assert spell_out_scripts(markup) == text


@pytest.mark.parametrize("convert", [LeetCodeService()._html_to_text, _html_to_plain, html_to_plain])
def test_every_converter_keeps_powers(convert):
    text = convert("<ul><li><code>1 &lt;= n &lt;= 10<sup>4</sup></code></li><li>a<sub>i</sub></li></ul>")
    assert "1 <= n <= 10^4" in text
    assert "a_i" in text


def test_prompts_read_the_real_limit():
    prompt = LeetCodeService()._build_hint_prompt(
        title="T", statement_html="<p>n is at most 10<sup>5</sup>.</p>", examples=[], user_message="hi", user_code=""
    )
    assert "10^5" in prompt and "105" not in prompt
