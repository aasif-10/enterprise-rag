from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel


DepartmentType = Literal["general", "hr", "engineering", "finance", "security"]
AccessLevelType = Literal["public", "employee", "admin"]


class DocumentData(BaseModel):
    document_id: UUID
    user_id: str
    filename: str
    department: DepartmentType = "general"
    access_level: AccessLevelType = "employee"
    status: Literal["pending", "processing", "ready", "failed", "retired"]
    created_at: datetime


class DocumentUploadResponse(BaseModel):
    success: bool
    message: str
    data: DocumentData


class DocumentListResponse(BaseModel):
    success: bool
    message: str
    data: list[DocumentData]


class DocumentStatusResponse(BaseModel):
    success: bool
    message: str
    data: DocumentData


class DocumentDeleteResponse(BaseModel):
    success: bool
    message: str


class DocumentDownloadData(BaseModel):
    url: str
    expires_in: int


class DocumentDownloadResponse(BaseModel):
    success: bool
    message: str
    data: DocumentDownloadData
