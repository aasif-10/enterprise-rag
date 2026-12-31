import type {
  AccessLevelType,
  DepartmentType,
  DocumentDeleteResponse,
  DocumentDownloadResponse,
  DocumentListResponse,
  DocumentUploadResponse,
} from "../types/api";
import { apiRequest } from "./client";

export function listDocuments(): Promise<DocumentListResponse> {
  return apiRequest<DocumentListResponse>("/api/documents");
}

export function getDocumentStatus(
  documentId: string
): Promise<DocumentUploadResponse> {
  return apiRequest<DocumentUploadResponse>(`/api/documents/${documentId}`);
}

export function uploadDocument(
  file: File,
  department: DepartmentType = "general",
  accessLevel: AccessLevelType = "employee"
): Promise<DocumentUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("department", department);
  formData.append("access_level", accessLevel);

  return apiRequest<DocumentUploadResponse>("/api/upload", {
    method: "POST",
    body: formData,
  });
}

export function getDocumentDownloadUrl(
  documentId: string,
  download = false
): Promise<DocumentDownloadResponse> {
  const suffix = download ? "?download=true" : "";
  return apiRequest<DocumentDownloadResponse>(
    `/api/documents/${documentId}/download${suffix}`
  );
}

export function deleteDocument(
  documentId: string
): Promise<DocumentDeleteResponse> {
  return apiRequest<DocumentDeleteResponse>(`/api/documents/${documentId}`, {
    method: "DELETE",
  });
}
