from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, StringConstraints, model_validator

from app.schemas.document import DepartmentType

ChatMode = Literal["document", "enterprise"]
UserRole = Literal["intern", "employee", "admin"]


class AskRequest(BaseModel):
    user_query: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            min_length=1,
            max_length=2000,
        ),
    ]
    mode: ChatMode = "document"
    document_id: UUID | None = None
    role: UserRole = "employee"
    department: DepartmentType | None = None
    conversation_id: UUID | None = None

    @model_validator(mode="after")
    def validate_mode_document(self) -> "AskRequest":
        if self.mode == "document" and self.document_id is None:
            raise ValueError("document_id is required when mode is 'document'.")
        return self


class SourceCitation(BaseModel):
    document_id: UUID
    file_name: str
    page_number: int | None = None
    snippet: str


class AskData(BaseModel):
    conversation_id: UUID | None = None
    document_id: UUID | None = None
    mode: ChatMode = "document"
    role: UserRole = "employee"
    department: DepartmentType | None = None
    answer: str
    sources: list[SourceCitation] = []
    created_at: datetime


class AskResponse(BaseModel):
    success: bool
    message: str
    data: AskData


class ChatTurnData(BaseModel):
    id: UUID
    conversation_id: UUID
    document_id: UUID | None = None
    query: str
    answer: str
    sources: list[SourceCitation] = []
    created_at: datetime


class ConversationSummary(BaseModel):
    conversation_id: UUID
    title: str
    document_id: UUID | None = None
    mode: ChatMode = "document"
    role: UserRole = "employee"
    department: DepartmentType | None = None
    filename: str | None = None
    updated_at: datetime


class ConversationListResponse(BaseModel):
    success: bool
    message: str
    data: list[ConversationSummary]


class ConversationMessagesData(BaseModel):
    conversation_id: UUID
    document_id: UUID | None = None
    mode: ChatMode = "document"
    role: UserRole = "employee"
    department: DepartmentType | None = None
    messages: list[ChatTurnData] = []


class ConversationMessagesResponse(BaseModel):
    success: bool
    message: str
    data: ConversationMessagesData


class ConversationDeleteResponse(BaseModel):
    success: bool
    message: str
