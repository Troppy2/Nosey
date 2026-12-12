from typing import Literal

from pydantic import BaseModel, Field


class AiCodingTaskFile(BaseModel):
    name: str = Field(..., max_length=120)
    content: str = Field(..., max_length=8000)


class AiCodingTaskResponse(BaseModel):
    id: str
    title: str
    brief: str
    files: list[AiCodingTaskFile]


class AiCodingHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=4000)


class AiCodingMessageRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    history: list[AiCodingHistoryTurn] = Field(default_factory=list, max_length=200)
    files: list[AiCodingTaskFile] = Field(default_factory=list, max_length=6)


class AiCodingMessageResponse(BaseModel):
    reply: str


class AiCodingTestsResponse(BaseModel):
    tests: str


class AiCodingSubmitRequest(BaseModel):
    history: list[AiCodingHistoryTurn] = Field(default_factory=list, max_length=200)
    files: list[AiCodingTaskFile] = Field(default_factory=list, max_length=6)
    tests_passed: int = Field(0, ge=0)
    tests_total: int = Field(0, ge=0)
    time_up: bool = False


class AiCodingRubricRow(BaseModel):
    id: str
    verdict: str
    note: str


class AiCodingSubmitResponse(BaseModel):
    verdict: str
    summary: str
    rows: list[AiCodingRubricRow]
