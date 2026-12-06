from __future__ import annotations

from app.main import app


def test_api_routes_are_registered():
    paths = set(app.openapi()["paths"])
    assert "/api/v1/health" in paths
    assert "/api/v1/sessions" in paths
    assert "/api/v1/sessions/{session_id}/messages" in paths
    assert "/api/v1/sessions/{session_id}/assessments" in paths
    assert "/api/v1/receipts/{receipt_id}" in paths
    assert "/api/v1/voice/stt" in paths
