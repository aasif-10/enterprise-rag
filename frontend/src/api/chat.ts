import type {
  AskRequest,
  ChatMode,
  ConversationDeleteResponse,
  ConversationListResponse,
  ConversationMessagesResponse,
  DepartmentType,
  SourceCitation,
  UserRole,
} from "../types/api";
import { ApiError, apiRequest, throwApiError } from "./client";

export interface StreamHandlers {
  onSources: (sources: SourceCitation[]) => void;
  onToken: (text: string) => void;
  onDone: (meta: {
    conversation_id: string;
    document_id: string | null;
    mode?: ChatMode;
    role?: UserRole;
    department?: DepartmentType | null;
    created_at: string;
  }) => void;
}

export function listConversations(): Promise<ConversationListResponse> {
  return apiRequest<ConversationListResponse>("/api/conversations");
}

export function getConversationMessages(
  conversationId: string
): Promise<ConversationMessagesResponse> {
  return apiRequest<ConversationMessagesResponse>(
    `/api/conversations/${conversationId}/messages`
  );
}

export async function askQuestionStream(
  payload: AskRequest,
  handlers: StreamHandlers
): Promise<void> {
  const path = "/api/stream";
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    return throwApiError(response, path);
  }
  if (!response.body) {
    throw new ApiError("Missing response stream.", 500, "STREAM_ERROR");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = (frame: string) => {
    let eventName = "";
    const dataLines: string[] = [];

    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (!eventName || dataLines.length === 0) return;
    const parsed = JSON.parse(dataLines.join("\n"));

    if (eventName === "sources") {
      handlers.onSources(parsed as SourceCitation[]);
    } else if (eventName === "token") {
      handlers.onToken(parsed.text as string);
    } else if (eventName === "done") {
      handlers.onDone(parsed);
    } else if (eventName === "error") {
      throw new ApiError(
        parsed.message || "Streaming failed.",
        500,
        "STREAM_ERROR"
      );
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      if (frame.trim()) {
        processFrame(frame);
      }
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }
}

export function deleteConversation(
  conversationId: string
): Promise<ConversationDeleteResponse> {
  return apiRequest<ConversationDeleteResponse>(
    `/api/conversations/${conversationId}`,
    {
      method: "DELETE",
    }
  );
}
