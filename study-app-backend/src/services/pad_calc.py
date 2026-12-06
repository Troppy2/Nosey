"""Numbers-only calculator for circled scratch pad work (spec-pad-calculator.md).

The LLM only reads the handwriting into one expression; every value here is
computed in code, so arithmetic is never the model's guess. A whitelist parser
(no eval, no CAS on raw input): numbers, + - * / ^, parentheses, postfix !,
implicit multiplication, and a fixed set of functions and constants. Anything
else, a variable above all, is refused, so the tool cannot solve a problem for
the student. Pure functions, no shared state.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from fractions import Fraction
from statistics import NormalDist
from typing import Callable, Optional, Union

MAX_EXPR_CHARS = 200
MAX_FACTORIAL = 170
MAX_POW_EXPONENT = 1000
MAX_ABS_VALUE = 1e300
MAX_EXACT_BITS = 4096

Num = Union[Fraction, float]


class CalcError(Exception):
    """A plain-language reason the expression cannot be evaluated."""

    def __init__(self, message: str, kind: str = "math"):
        super().__init__(message)
        self.kind = kind  # "math" | "variable" | "syntax" | "too_big"


@dataclass(frozen=True)
class CalcResult:
    expression: str  # normalized expression that was evaluated
    value: str  # decimal, 4 places, trailing zeros trimmed
    exact: Optional[str]  # simpler exact form (e.g. "1/3"), None when not useful


_NORMAL = NormalDist()


def _f(x: Num) -> float:
    return float(x)


def _deg_or_rad(fn: Callable[[float], float]) -> Callable[[Num], float]:
    return lambda x: fn(_f(x))


def _sqrt(x: Num) -> Num:
    if x < 0:
        raise CalcError("Can't take the square root of a negative number.")
    if isinstance(x, Fraction):
        n, d = math.isqrt(x.numerator), math.isqrt(x.denominator)
        if n * n == x.numerator and d * d == x.denominator:
            return Fraction(n, d)
    return math.sqrt(_f(x))


def _log(fn: Callable[[float], float]) -> Callable[[Num], float]:
    def go(x: Num) -> float:
        if x <= 0:
            raise CalcError("Logs need a positive number.")
        return fn(_f(x))
    return go


def _int_arg(x: Num, what: str) -> int:
    if not (isinstance(x, Fraction) and x.denominator == 1) and not (
        isinstance(x, float) and x.is_integer()
    ):
        raise CalcError(f"{what} needs whole numbers.")
    n = int(x)
    if n < 0:
        raise CalcError(f"{what} needs numbers that are not negative.")
    if n > 10_000:
        raise CalcError("That number is too big to work out.", "too_big")
    return n


def _ncr(n: Num, r: Num) -> Fraction:
    a, b = _int_arg(n, "Combinations"), _int_arg(r, "Combinations")
    return Fraction(math.comb(a, b))


def _npr(n: Num, r: Num) -> Fraction:
    a, b = _int_arg(n, "Permutations"), _int_arg(r, "Permutations")
    return Fraction(math.perm(a, b))


def _phi(z: Num) -> float:
    return _NORMAL.cdf(_f(z))


def _invnorm(p: Num) -> float:
    pf = _f(p)
    if not 0 < pf < 1:
        raise CalcError("invNorm needs a probability between 0 and 1.")
    return _NORMAL.inv_cdf(pf)


def _asin(x: Num) -> float:
    if not -1 <= _f(x) <= 1:
        raise CalcError("arcsin needs a number from -1 to 1.")
    return math.asin(_f(x))


def _acos(x: Num) -> float:
    if not -1 <= _f(x) <= 1:
        raise CalcError("arccos needs a number from -1 to 1.")
    return math.acos(_f(x))


def _tan(x: Num) -> float:
    v = _f(x)
    if abs(math.cos(v)) < 1e-12:
        raise CalcError("tan is undefined there.")
    return math.tan(v)


# name -> (arity, function)
_FUNCS: dict[str, tuple[int, Callable[..., Num]]] = {
    "sqrt": (1, _sqrt),
    "cbrt": (1, lambda x: math.copysign(abs(_f(x)) ** (1 / 3), _f(x))),
    "abs": (1, lambda x: abs(x)),
    "sin": (1, _deg_or_rad(math.sin)),
    "cos": (1, _deg_or_rad(math.cos)),
    "tan": (1, _tan),
    "asin": (1, _asin),
    "acos": (1, _acos),
    "atan": (1, _deg_or_rad(math.atan)),
    "ln": (1, _log(math.log)),
    "log": (1, _log(math.log10)),
    "log2": (1, _log(math.log2)),
    "exp": (1, lambda x: math.exp(min(_f(x), 700.0))),
    "ncr": (2, _ncr),
    "npr": (2, _npr),
    "phi": (1, _phi),
    "normcdf": (1, _phi),
    "invnorm": (1, _invnorm),
}

_ALIASES = {
    "arcsin": "asin", "arccos": "acos", "arctan": "atan",
    "c": "ncr", "p": "npr", "choose": "ncr",
    "Φ": "phi", "√": "sqrt", "∛": "cbrt",
}

_CONSTS: dict[str, float] = {"pi": math.pi, "π": math.pi, "e": math.e}

_TOKEN_RE = re.compile(
    r"\s*(?:(?P<num>\d+(?:\.\d*)?|\.\d+)|(?P<name>[A-Za-zπΦ][A-Za-z0-9]*)"
    r"|(?P<op>[-+*/^(),!%√∛°]))"
)

_REPLACE = {
    "×": "*", "·": "*", "⋅": "*", "÷": "/", "−": "-",
    "–": "-", "**": "^", "[": "(", "]": ")", "{": "(", "}": ")",
    "²": "^2", "³": "^3",
}


def normalize(expr: str) -> str:
    s = expr.strip()
    for a, b in _REPLACE.items():
        s = s.replace(a, b)
    s = _strip_labels(s.strip())
    s = _TIMES_X.sub("*", s)
    return s.strip()


# A label before the work: "z =", "z_1 =", "mu =", or a lone character (a
# handwritten z is often read as 2). Starts with a letter, at most 4 chars,
# or a single digit; "2x" is not a label.
_LABEL = re.compile(r"^(?:[A-Za-z\u0370-\u03ff][A-Za-z0-9_\u0370-\u03ff{}]{0,4}|\d)$")
_PLAIN_NUMBER = re.compile(r"^-?\d*\.?\d+$")
_EQUALS = re.compile(r"(?<![<>])=")
# "12 x 7" or "12 * x * 7": a cross read as the letter x, between two numbers.
_TIMES_X = re.compile(r"(?<=[\d).])\s*\*?\s*[xX]\s*\*?\s*(?=[\d(.])")


def _strip_labels(s: str) -> str:
    """z_1 = (222-215)/5 = 1.4  ->  (222-215)/5. Keeps the = when what is
    left is a real equation, so the tokenizer still refuses it."""
    parts = [part.strip() for part in _EQUALS.split(s)]
    parts = [part for part in parts if part]
    while len(parts) > 1 and _LABEL.match(parts[0]):
        parts.pop(0)
    # A written answer after the work ("= 1.4") is dropped.
    while len(parts) > 1 and _PLAIN_NUMBER.match(parts[-1]):
        parts.pop()
    return " = ".join(parts)


# Standard normal probabilities as written by hand: P(Z<a), P(Z>a), P(a<Z<b),
# with <= / >= too. Rewritten to phi() in code, so the reader copies the
# notation as written and never has to translate it.
_NUM = r"(-?\d*\.?\d+)"
_LT = r"(?:<=|<|\u2264)"
_GT = r"(?:>=|>|\u2265)"
_Z_RULES = [
    (re.compile(r"P\s*\(\s*" + _NUM + r"\s*" + _LT + r"\s*[Zz]\s*" + _LT + r"\s*" + _NUM + r"\s*\)"),
     r"(phi(\2)-phi(\1))"),
    (re.compile(r"P\s*\(\s*[Zz]\s*" + _LT + r"\s*" + _NUM + r"\s*\)"), r"phi(\1)"),
    (re.compile(r"P\s*\(\s*[Zz]\s*" + _GT + r"\s*" + _NUM + r"\s*\)"), r"(1-phi(\1))"),
]


def _rewrite_z_probabilities(s: str) -> str:
    for pattern, repl in _Z_RULES:
        s = pattern.sub(repl, s)
    return s


def _tokenize(s: str) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    pos = 0
    while pos < len(s):
        if s[pos].isspace():
            pos += 1
            continue
        m = _TOKEN_RE.match(s, pos)
        if not m or m.end() == pos:
            ch = s[pos]
            if ch == "=":
                raise CalcError("Numbers only: circle just the calculation, not an equation.", "variable")
            if ch in "<>":
                raise CalcError("Numbers only: Kojo works out P(Z<number) but not other comparisons.", "variable")
            raise CalcError(f"Kojo can't calculate the symbol '{ch}'.", "syntax")
        kind = m.lastgroup or ""
        out.append((kind, m.group(kind)))
        pos = m.end()
    return out


class _Parser:
    def __init__(self, tokens: list[tuple[str, str]]):
        self.t = tokens
        self.i = 0

    def peek(self) -> Optional[tuple[str, str]]:
        return self.t[self.i] if self.i < len(self.t) else None

    def take(self, value: Optional[str] = None) -> tuple[str, str]:
        tok = self.peek()
        if tok is None or (value is not None and tok[1] != value):
            raise CalcError("Kojo couldn't follow that expression.", "syntax")
        self.i += 1
        return tok

    def parse(self) -> Num:
        if not self.t:
            raise CalcError("There's nothing to calculate.", "syntax")
        v = self.expr()
        if self.peek() is not None:
            raise CalcError("Kojo couldn't follow that expression.", "syntax")
        return v

    def expr(self) -> Num:
        v = self.term()
        while (tok := self.peek()) and tok[1] in "+-":
            self.take()
            r = self.term()
            v = v + r if tok[1] == "+" else v - r
            v = _check(v)
        return v

    def _starts_factor(self) -> bool:
        tok = self.peek()
        return tok is not None and (
            tok[0] in ("num", "name") or tok[1] in ("(", "√", "∛")
        )

    def term(self) -> Num:
        v = self.unary()
        while True:
            tok = self.peek()
            if tok and tok[1] in "*/":
                self.take()
                r = self.unary()
                if tok[1] == "*":
                    v = v * r
                else:
                    if r == 0:
                        raise CalcError("Can't divide by zero.")
                    v = _div(v, r)
            elif self._starts_factor():  # implicit multiplication: 3sqrt(2), 2(3), 2pi
                v = v * self.power()
            else:
                return v
            v = _check(v)

    def unary(self) -> Num:
        tok = self.peek()
        if tok and tok[1] in "+-":
            self.take()
            v = self.unary()
            return -v if tok[1] == "-" else v
        return self.power()

    def power(self) -> Num:
        base = self.postfix()
        if (tok := self.peek()) and tok[1] == "^":
            self.take()
            exp = self.unary()  # right associative, allows 2^-1
            return _pow(base, exp)
        return base

    def postfix(self) -> Num:
        v = self.atom()
        while (tok := self.peek()) and tok[1] in ("!", "%", "°"):
            self.take()
            if tok[1] == "!":
                n = _int_arg(v, "Factorial")
                if n > MAX_FACTORIAL:
                    raise CalcError("That factorial is too big to work out.", "too_big")
                v = Fraction(math.factorial(n))
            elif tok[1] == "%":
                v = _div(v, Fraction(100))
            else:
                v = _f(v) * math.pi / 180
        return v

    def atom(self) -> Num:
        tok = self.take()
        kind, val = tok
        if kind == "num":
            return Fraction(val)
        if val == "(":
            v = self.expr()
            self.take(")")
            return v
        if kind == "name" or val in ("√", "∛"):
            name = _ALIASES.get(val, _ALIASES.get(val.lower(), val.lower()))
            if name in _CONSTS and not (self.peek() and self.peek()[1] == "("):  # type: ignore[index]
                return _CONSTS[name]
            if name in _FUNCS:
                arity, fn = _FUNCS[name]
                if val in ("√", "∛") and not (self.peek() and self.peek()[1] == "("):  # type: ignore[index]
                    return _check(fn(self.power()))
                self.take("(")
                args = [self.expr()]
                while self.peek() and self.peek()[1] == ",":  # type: ignore[index]
                    self.take()
                    args.append(self.expr())
                self.take(")")
                if len(args) != arity:
                    raise CalcError(f"{val} needs {arity} number{'s' if arity > 1 else ''}.", "syntax")
                return _check(fn(*args))
            raise CalcError(
                "Numbers only: Kojo won't work out letters or variables. Circle just the numbers.",
                "variable",
            )
        raise CalcError("Kojo couldn't follow that expression.", "syntax")


def _div(a: Num, b: Num) -> Num:
    if isinstance(a, Fraction) and isinstance(b, Fraction):
        return a / b
    return _f(a) / _f(b)


def _pow(base: Num, exp: Num) -> Num:
    if abs(_f(exp)) > MAX_POW_EXPONENT:
        raise CalcError("That power is too big to work out.", "too_big")
    if base == 0 and exp < 0:
        raise CalcError("Can't divide by zero.")
    if isinstance(base, Fraction) and isinstance(exp, Fraction) and exp.denominator == 1:
        if abs(base) > 1 and abs(int(exp)) * math.log10(float(abs(base))) > 300:
            raise CalcError("That number is too big to work out.", "too_big")
        bits = max(base.numerator.bit_length(), base.denominator.bit_length())
        if abs(int(exp)) * bits > MAX_EXACT_BITS:
            # Small in value but huge in digits, e.g. (1/7)^1000: go inexact.
            return _check(_f(base) ** int(exp))
        return _check(base ** int(exp))
    if base < 0:
        raise CalcError("Can't raise a negative number to a fractional power.")
    try:
        return _check(_f(base) ** _f(exp))
    except OverflowError as exc:
        raise CalcError("That number is too big to work out.", "too_big") from exc


def _check(v: Num) -> Num:
    # Exact fractions keep their digits through every step; past a few
    # thousand bits they are converted to float so no chain of steps can
    # build a number too long to work with.
    if isinstance(v, Fraction) and max(v.numerator.bit_length(), v.denominator.bit_length()) > MAX_EXACT_BITS:
        try:
            v = float(v)
        except OverflowError as exc:
            raise CalcError("That number is too big to work out.", "too_big") from exc
    if isinstance(v, complex) or (isinstance(v, float) and not math.isfinite(v)):
        raise CalcError("That doesn't have a real answer.")
    if abs(_f(v)) > MAX_ABS_VALUE:
        raise CalcError("That number is too big to work out.", "too_big")
    return v


def format_value(v: Num) -> str:
    f = _f(v)
    if f == 0:
        return "0"
    if abs(f) >= 1e12 or abs(f) < 1e-4:
        mant, exp = f"{f:.4e}".split("e")
        mant = mant.rstrip("0").rstrip(".")
        return f"{mant} x 10^{int(exp)}"
    if isinstance(v, Fraction) and v.denominator == 1:
        return str(v.numerator)
    s = f"{f:.4f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _exact_form(v: Num, value: str) -> Optional[str]:
    if not isinstance(v, Fraction) or v.denominator == 1 or v.denominator > 1000:
        return None
    exact = f"{v.numerator}/{v.denominator}"
    # Only useful when the decimal is rounded (1/3), not when it is exact (1/4 = 0.25).
    return exact if Fraction(value) != v else None


def evaluate(expr: str) -> CalcResult:
    if len(expr) > MAX_EXPR_CHARS:
        raise CalcError("That's too long. Circle one small calculation.", "too_big")
    s = normalize(expr)
    v = _check(_Parser(_tokenize(_rewrite_z_probabilities(s))).parse())
    value = format_value(v)
    try:
        exact = _exact_form(v, value)
    except (ValueError, ZeroDivisionError):
        exact = None
    return CalcResult(expression=s, value=value, exact=exact)
