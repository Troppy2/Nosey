from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from src.schemas.attempt_schema import WORK_IMAGE_MAX_B64_CHARS, check_work_image


class KojoMessageDTO(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    role: str
    content: str
    created_at: datetime


class KojoConversationDTO(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folder_id: Optional[int] = None
    messages: list[KojoMessageDTO]
    created_at: datetime
    cleared_at: Optional[datetime] = None


class KojoConversationSummaryDTO(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: Optional[str] = None
    folder_id: Optional[int] = None
    created_at: datetime


class RenameConversationRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class BulkDeleteConversationsRequest(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)


class BulkDeleteConversationsResponse(BaseModel):
    deleted: int


class KojoChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=80000)
    provider: Optional[str] = Field(default=None, description="Optional LLM provider override: 'auto', 'nvidia', 'groq', 'gemini', 'claude', or 'minimax'")
    strictness: Optional[str] = Field(default="medium", description="Constitution strictness: 'strict', 'medium', or 'none'")
    conversation_id: Optional[int] = Field(default=None, description="Specific conversation to continue; if omitted uses latest for folder")
    reasoning: Optional[bool] = Field(default=False, description="Stream a visible reasoning pass before the answer (streaming endpoints only)")
    custom_instruction: Optional[str] = Field(default=None, max_length=500, description="User's standing instruction for how Kojo should behave in chat")


class KojoChatResponse(BaseModel):
    response: str
    conversation_id: int
    message_id: int
    flagged_uncertain: bool = False
    conversation_name: Optional[str] = None


class KojoClearResponse(BaseModel):
    conversation_id: int
    folder_id: int
    cleared_at: datetime
    restore_expires_at: datetime


class KojoRestoreResponse(BaseModel):
    folder_id: int
    restored: bool


class KojoClearedConversationDTO(BaseModel):
    conversation_id: int
    folder_id: Optional[int] = None
    folder_name: str
    cleared_at: datetime
    restore_expires_at: datetime


class ConversationFileDTO(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_name: str
    file_type: str
    size_bytes: int
    uploaded_at: datetime


class KojoBootstrapDTO(BaseModel):
    """Combined payload for the chat screen's initial load.

    Collapses the previous conversation-list, active-conversation, and
    session-files fetches into a single round-trip. `active` and `files`
    describe the most recent conversation (the one the UI opens by default).
    """

    conversations: list[KojoConversationSummaryDTO]
    active: Optional[KojoConversationDTO] = None
    files: list[ConversationFileDTO] = Field(default_factory=list)


class GeneralChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=8000)
    provider: Optional[str] = Field(default=None)
    strictness: Optional[str] = Field(default="medium")
    reasoning: Optional[bool] = Field(default=False, description="Stream a visible reasoning pass before the answer (streaming endpoints only)")
    custom_instruction: Optional[str] = Field(default=None, max_length=500, description="User's standing instruction for how Kojo should behave in chat")
    context: Optional[str] = Field(default=None, max_length=8000, description="Ephemeral per-turn grounding (e.g. the current problem statement and code, or test question) mixed into the prompt but never persisted as a visible message")
    interviewer_mode: Optional[str] = Field(default=None, description="KojoCode interviewer persona controlling how much Kojo helps: 'startup' | 'local' | 'bigtech'. Absent for the general study chat.")
    test_id: Optional[int] = Field(default=None, description="In-test Kojo: the Nosey test being taken. Sent with question_id.")
    question_id: Optional[int] = Field(default=None, description="In-test Kojo: the current question. The backend loads it (ownership checked) and applies the in-test tutor rules: no answer, no confirm/deny, no option elimination.")
    tools: Optional[bool] = Field(default=False, description="Kojo tools (GH #205): let Kojo read and act on the account. Beta only, plain study chat only; ignored otherwise.")
    work_image: Optional[str] = Field(default=None, max_length=WORK_IMAGE_MAX_B64_CHARS, description="In-test Kojo: the scratch pad as a base64 PNG, read with the free OCR engine. Ignored without question_id; never stored.")

    @field_validator("work_image")
    @classmethod
    def validate_work_image(cls, value: Optional[str]) -> Optional[str]:
        if value:
            check_work_image(value)
        return value


class KojoTestConversationDTO(BaseModel):
    """The chat linked to a practice test, if it has one."""
    conversation_id: Optional[int] = None


class RegenerateRequest(BaseModel):
    """Regenerate the last assistant turn. Carries no message: the backend reuses
    the conversation's most recent user prompt."""
    provider: Optional[str] = Field(default=None)
    strictness: Optional[str] = Field(default="medium")
    reasoning: Optional[bool] = Field(default=False)
    custom_instruction: Optional[str] = Field(default=None, max_length=500)


class KojoMemoryDTO(BaseModel):
    """Weekly recap of the student's study activity, shown in Settings and fed
    into Kojo's prompt. `stale` marks it as due for regeneration."""
    content: Optional[str] = None
    generated_at: Optional[datetime] = None
    stale: bool = True


ACTION_TYPES = {"create_folder", "create_flashcards", "create_module", "start_matching"}


class KojoActionCardDTO(BaseModel):
    id: int
    conversation_id: int
    message_id: Optional[int] = None
    action_type: str
    status: str
    payload: dict
    entity_type: Optional[str] = None
    entity_id: Optional[int] = None
    # True when the created entity no longer exists (deleted from its own page)
    entity_deleted: bool = False
    created_at: datetime
    resolved_at: Optional[datetime] = None


class ProposeActionRequest(BaseModel):
    action_type: str = Field(..., description="create_folder | create_flashcards | create_module | start_matching")
    message: str = Field(..., min_length=1, max_length=8000)
    provider: Optional[str] = Field(default=None)
    message_id: Optional[int] = Field(default=None, description="User message the card anchors to")


class ResolveActionRequest(BaseModel):
    status: str = Field(..., description="confirmed | dismissed")
    entity_type: Optional[str] = Field(default=None, max_length=40)
    entity_id: Optional[int] = None
    payload: Optional[dict] = Field(default=None, description="Merged into the stored payload (edited fields, created entity title, etc.)")


class TestBlueprintRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=8000)
    provider: Optional[str] = Field(default=None)


class TestBlueprintResponse(BaseModel):
    title: str
    test_type: str
    count_mcq: int
    count_frq: int
    difficulty: str
    topic_focus: Optional[str] = None
    intro: str


class KojoActionConfirmRequest(BaseModel):
    """Confirm a Kojo tool card (GH #205). The token carries the tool + args."""
    token: str = Field(..., min_length=10, max_length=20000)


class KojoActionConfirmResponse(BaseModel):
    ok: bool
    message: str
    message_id: Optional[int] = None
    url: Optional[str] = None
