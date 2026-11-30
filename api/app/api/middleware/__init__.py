"""Request-authentication dependencies for humans and agents."""

from app.api.middleware.agent_passport import (
    AgentPassport,
    VerifiedAgent,
    record_intercept,
    require_agent_passport,
)
from app.api.middleware.human_session import (
    CurrentUser,
    OptionalUser,
    TrustedOrigin,
    clear_session_cookie,
    get_current_user,
    get_optional_user,
    require_trusted_origin,
    set_session_cookie,
)

__all__ = [
    "AgentPassport",
    "CurrentUser",
    "OptionalUser",
    "TrustedOrigin",
    "VerifiedAgent",
    "clear_session_cookie",
    "get_current_user",
    "get_optional_user",
    "record_intercept",
    "require_agent_passport",
    "require_trusted_origin",
    "set_session_cookie",
]
