from __future__ import annotations

import re
from typing import Any

from sympy import (
    E,
    Eq,
    I,
    N,
    Symbol,
    cos,
    diff,
    exp,
    expand,
    factor,
    integrate,
    log,
    pi,
    simplify,
    sin,
    solve,
    sqrt,
    sstr,
    tan,
)
from sympy.parsing.sympy_parser import (
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

_TRANSFORMS = standard_transformations + (implicit_multiplication_application,)
_ALLOWED = {
    "x", "y", "z", "a", "b", "c", "n", "t",
    "sin", "cos", "tan", "sqrt", "log", "exp", "pi", "E", "I",
}
_TRIGGERS = re.compile(
    r"\b(solve|factor|factorise|factorize|expand|simplify|differentiate|derivative|integrate|evaluate)\b",
    re.IGNORECASE,
)
_IDENT = re.compile(r"[A-Za-z_][A-Za-z_0-9]*")
_SAFE = re.compile(r"^[0-9A-Za-z_+\-*/^().=\s,]+$")
# Statement separators and interpreter keywords have no place in a maths
# prompt; refusing them up front keeps the SymPy parser on a short leash.
_INJECTION = re.compile(
    r"(__|\b(?:import|eval|exec|lambda|open|compile|globals|locals|"
    r"getattr|setattr|delattr|subprocess|system|popen)\b|[;`])",
    re.IGNORECASE,
)


class MathToolError(ValueError):
    pass


def _normalise(expression: str) -> str:
    value = expression.strip().rstrip("?.!,;:")
    value = value.replace("^", "**").replace("×", "*").replace("÷", "/")
    value = value.replace("−", "-").replace("–", "-")
    value = re.sub(r"\s+", " ", value)
    return value


def _validate(expression: str) -> None:
    if not expression or len(expression) > 300:
        raise MathToolError("expression is empty or too long")
    if not _SAFE.match(expression):
        raise MathToolError("expression contains unsupported characters")
    for name in _IDENT.findall(expression):
        if name not in _ALLOWED and not name.isdigit():
            raise MathToolError(f"symbol '{name}' is not allowed")
    if "__" in expression:
        raise MathToolError("expression contains a forbidden token")


def _symbols(expression: str) -> dict[str, Symbol]:
    names = {
        name
        for name in _IDENT.findall(expression)
        if name in {"x", "y", "z", "a", "b", "c", "n", "t"}
    }
    return {name: Symbol(name) for name in names}


def _parse(expression: str):
    _validate(expression)
    local = _symbols(expression)
    local.update(
        {
            "sqrt": sqrt,
            "log": log,
            "exp": exp,
            "sin": sin,
            "cos": cos,
            "tan": tan,
            "pi": pi,
            "E": E,
            "I": I,
        }
    )
    return parse_expr(expression, local_dict=local, transformations=_TRANSFORMS, evaluate=True)


def _find_expression(message: str) -> tuple[str, str] | None:
    match = _TRIGGERS.search(message)
    operation = match.group(1).lower() if match else "solve"
    if match:
        tail = message[match.end():].strip(" :\n\t")
    else:
        tail = message.strip()

    tail = re.split(r"[?\n]", tail, maxsplit=1)[0]
    tail = re.split(r"\b(?:and|then|explain|show|please|for me)\b", tail, maxsplit=1,
                    flags=re.IGNORECASE)[0]
    tail = _normalise(tail)

    # Prefer an explicit equation, otherwise a compact mathematical run.
    equation = re.search(r"[-+0-9A-Za-z_*/^().\s]+=[-+0-9A-Za-z_*/^().\s]+", tail)
    if equation:
        return operation, equation.group(0).strip()
    run = re.search(r"[-+0-9A-Za-z_*/^().\s]+", tail)
    if run and re.search(r"[0-9x-z]", run.group(0)):
        return operation, run.group(0).strip()
    return None


def analyze(message: str) -> dict[str, Any] | None:
    """Best-effort, sandboxed SymPy analysis of a learner message.

    Returns None when the message is not mathematical. All evaluation is
    restricted to a tiny symbol/function allowlist; Python eval of user input
    never happens outside SymPy's own parser.
    """
    if _INJECTION.search(message):
        return None
    found = _find_expression(message)
    if not found:
        return None
    operation, expression = found
    try:
        if "=" in expression:
            left, right = expression.split("=", 1)
            parsed = Eq(_parse(left), _parse(right))
            symbols = sorted(parsed.free_symbols, key=lambda s: s.name)
            result = solve(parsed, symbols[0]) if symbols else []
            return {
                "ok": True,
                "operation": "solve",
                "input": expression,
                "result": [sstr(value) for value in result],
                "result_text": ", ".join(sstr(value) for value in result),
                "symbols": [s.name for s in symbols],
            }

        parsed = _parse(expression)
        symbols = sorted(parsed.free_symbols, key=lambda s: s.name)
        if operation in {"factor", "factorise", "factorize"}:
            result, label = factor(parsed), "factor"
        elif operation == "expand":
            result, label = expand(parsed), "expand"
        elif operation == "simplify":
            result, label = simplify(parsed), "simplify"
        elif operation in {"differentiate", "derivative"}:
            symbol = symbols[0] if symbols else Symbol("x")
            result, label = diff(parsed, symbol), "derivative"
        elif operation == "integrate":
            symbol = symbols[0] if symbols else Symbol("x")
            result, label = integrate(parsed, symbol), "integral"
        elif operation == "evaluate":
            result, label = N(parsed), "evaluate"
        else:
            if symbols:
                result = solve(parsed, symbols[0])
                label = "solve"
            else:
                result = N(parsed)
                label = "evaluate"

        if isinstance(result, list):
            values = [sstr(value) for value in result]
            text = ", ".join(values)
        else:
            values = [sstr(result)]
            text = sstr(result)

        return {
            "ok": True,
            "operation": label,
            "input": expression,
            "result": values,
            "result_text": text,
            "symbols": [s.name for s in symbols],
            "latex": None,
        }
    except Exception:
        return None


def socratic_hint(message: str) -> str | None:
    """A math-aware hint that deliberately never states the roots."""
    info = analyze(message)
    if not info or not info.get("ok"):
        return None
    expression = info["input"]
    if info["operation"] == "solve" and "^" in expression.replace("**", "^"):
        return (
            "Before solving, name the coefficients a, b and c. "
            "Which pair of numbers multiplies to a*c and adds to b? "
            "That pair splits the middle term without telling us the roots yet."
        )
    if "=" in expression:
        return (
            "Move every term to one side first, then compare the result with "
            "ax^2 + bx + c = 0. What are a, b and c?"
        )
    return (
        "What is the highest power of the variable here, and what operation "
        "would reduce it by one step?"
    )
