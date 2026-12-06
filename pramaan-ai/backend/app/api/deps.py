from __future__ import annotations

from fastapi import Request

from app.config import Settings
from app.services.llm import LLMClient
from app.services.repo import Repository
from app.services.runtime import Runtime


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_repo(request: Request) -> Repository:
    return request.app.state.repo


def get_runtime(request: Request) -> Runtime:
    return request.app.state.runtime


def get_llm(request: Request) -> LLMClient:
    return request.app.state.runtime.llm
