export interface ErrorResponse {
  success: false;
  message: string;
  status_code: number;
  error_code: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginData {
  user_id: string;
  email: string;
}

export interface LoginResponse {
  success: boolean;
  message: string;
  data: LoginData;
}

export interface LogoutResponse {
  success: boolean;
  message: string;
}

export type DepartmentType =
  | "general"
  | "hr"
  | "engineering"
  | "finance"
  | "security";

export type AccessLevelType = "public" | "employee" | "admin";

export type ChatMode = "document" | "enterprise";

export type UserRole = "intern" | "employee" | "admin";

export type DocumentStatus =
  | "pending"
  | "processing"
  | "ready"
  | "failed"
  | "retired";

export interface DocumentData {
  document_id: string;
  user_id: string;
  filename: string;
  department: DepartmentType;
  access_level: AccessLevelType;
  status: DocumentStatus;
  created_at: string;
}

export interface DocumentUploadResponse {
  success: boolean;
  message: string;
  data: DocumentData;
}

export interface DocumentListResponse {
  success: boolean;
  message: string;
  data: DocumentData[];
}

export interface DocumentDeleteResponse {
  success: boolean;
  message: string;
}

export interface DocumentDownloadData {
  url: string;
  expires_in: number;
}

export interface DocumentDownloadResponse {
  success: boolean;
  message: string;
  data: DocumentDownloadData;
}

export interface SourceCitation {
  document_id: string;
  file_name: string;
  page_number: number | null;
  snippet: string;
}

export interface AskRequest {
  user_query: string;
  mode?: ChatMode;
  document_id?: string | null;
  role?: UserRole;
  department?: DepartmentType | null;
  conversation_id?: string | null;
}

export interface AskData {
  conversation_id: string | null;
  document_id: string | null;
  mode?: ChatMode;
  role?: UserRole;
  department?: DepartmentType | null;
  answer: string;
  sources: SourceCitation[];
  created_at: string;
}

export interface AskResponse {
  success: boolean;
  message: string;
  data: AskData;
}

export interface ChatTurn {
  id: string;
  conversation_id?: string;
  document_id: string | null;
  query: string;
  answer: string;
  sources: SourceCitation[];
  created_at: string;
}

export interface ConversationSummary {
  conversation_id: string;
  title: string;
  document_id: string | null;
  mode?: ChatMode;
  role?: UserRole;
  department?: DepartmentType | null;
  filename: string | null;
  updated_at: string;
}

export interface ConversationListResponse {
  success: boolean;
  message: string;
  data: ConversationSummary[];
}

export interface ConversationMessagesData {
  conversation_id: string;
  document_id: string | null;
  mode?: ChatMode;
  role?: UserRole;
  department?: DepartmentType | null;
  messages: ChatTurn[];
}

export interface ConversationMessagesResponse {
  success: boolean;
  message: string;
  data: ConversationMessagesData;
}

export interface ConversationDeleteResponse {
  success: boolean;
  message: string;
}
