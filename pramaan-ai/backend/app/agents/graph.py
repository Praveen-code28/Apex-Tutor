from __future__ import annotations

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph

from app.agents.analytics import build as build_analytics
from app.agents.assessment import build as build_assessment
from app.agents.critic import build as build_critic
from app.agents.critic import route_after_critic
from app.agents.diagnostic import build as build_diagnostic
from app.agents.motivation import build as build_motivation
from app.agents.socratic import build as build_socratic
from app.agents.state import LearnerSessionState
from app.agents.triage import build as build_triage
from app.agents.tutor import build as build_tutor
from app.services.runtime import Runtime


def route_intent(state: LearnerSessionState) -> str:
    intent = state.get("intent", "tutor")
    return {
        "diagnostic": "diagnostic",
        "tutor": "tutor",
        "hint": "socratic",
        "assess": "assessment",
        "reflect": "motivation",
    }.get(intent, "tutor")


def build_graph(runtime: Runtime):
    """Compile the stateful tutor graph.

    Flow:
      triage ─┬─> diagnostic ─> END
              ├─> tutor ─> critic ─┬─> END
              ├─> socratic ─> critic ┘  (revise loop, max 2)
              ├─> assessment ─> analytics ─> END
              └─> motivation ─> END

    Every answer-bearing branch passes through the Adversarial Critic before
    any token is emitted to the client.
    """
    builder = StateGraph(LearnerSessionState)
    builder.add_node("triage", build_triage(runtime))
    builder.add_node("diagnostic", build_diagnostic(runtime))
    builder.add_node("tutor", build_tutor(runtime))
    builder.add_node("socratic", build_socratic(runtime))
    builder.add_node("critic", build_critic(runtime))
    builder.add_node("assessment", build_assessment(runtime))
    builder.add_node("motivation", build_motivation(runtime))
    builder.add_node("analytics", build_analytics(runtime))

    builder.add_edge(START, "triage")
    builder.add_conditional_edges(
        "triage",
        route_intent,
        {
            "diagnostic": "diagnostic",
            "tutor": "tutor",
            "socratic": "socratic",
            "assessment": "assessment",
            "motivation": "motivation",
        },
    )
    builder.add_edge("tutor", "critic")
    builder.add_edge("socratic", "critic")
    builder.add_conditional_edges(
        "critic",
        route_after_critic,
        {"revise": "socratic", "end": END},
    )
    builder.add_edge("diagnostic", END)
    builder.add_edge("motivation", END)
    builder.add_edge("assessment", "analytics")
    builder.add_edge("analytics", END)

    return builder.compile(checkpointer=InMemorySaver())
