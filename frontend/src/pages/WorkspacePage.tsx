import {
  ArrowUp,
  ArrowUpFromLine,
  ArrowUpRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  FileUp,
  Loader2,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import {
  askQuestionStream,
  deleteConversation,
  getConversationMessages,
  listConversations,
} from "../api/chat";
import { ApiError } from "../api/client";
import {
  deleteDocument,
  getDocumentDownloadUrl,
  getDocumentStatus,
  listDocuments,
  uploadDocument,
} from "../api/documents";
import { ChatMessage } from "../components/ChatMessage";
import { DocumentSidebar } from "../components/DocumentSidebar";
import { LoginModal } from "../components/LoginModal";
import { TopBar } from "../components/TopBar";
import type { Theme } from "../hooks/useTheme";
import type {
  AccessLevelType,
  ChatMode,
  ChatTurn,
  ConversationSummary,
  DepartmentType,
  DocumentData,
  LoginData,
  LoginRequest,
  SourceCitation,
  UserRole,
} from "../types/api";

interface WorkspacePageProps {
  user: LoginData | null;
  theme: Theme;
  onToggleTheme: () => void;
  onLogin: (credentials: LoginRequest) => Promise<LoginData>;
  onLogout: () => Promise<void>;
  onError: (message: string) => void;
}

const SAMPLE_DOCUMENT = {
  title: "Northstar Labs Company Handbook",
  filename: "Northstar_Labs_Comprehensive_Company_Handbook.pdf",
  url: "/samples/Northstar_Labs_Comprehensive_Company_Handbook.pdf",
};

const ENTERPRISE_DEMO_DOCS: Array<{
  filename: string;
  url: string;
  department: DepartmentType;
  accessLevel: AccessLevelType;
}> = [
  {
    filename: "Northstar_General_Onboarding_Public.docx",
    url: "/samples/Northstar_General_Onboarding_Public.docx",
    department: "general",
    accessLevel: "public",
  },
  {
    filename: "Northstar_HR_Security_Policy_Employee.docx",
    url: "/samples/Northstar_HR_Security_Policy_Employee.docx",
    department: "hr",
    accessLevel: "employee",
  },
  {
    filename: "Northstar_Executive_Finance_Plan_Admin.docx",
    url: "/samples/Northstar_Executive_Finance_Plan_Admin.docx",
    department: "finance",
    accessLevel: "admin",
  },
];

const STARTER_PROMPTS = [
  "Summarize the key points in this document",
  "List the main topics and key takeaways",
  "What key details, dates, or figures are mentioned?",
];

const ENTERPRISE_STARTER_PROMPTS = [
  "What are the core collaboration hours and onboarding timeline?",
  "What are the annual leave entitlements and hotel reimbursement limits?",
  "What is Project Horizon and the executive bonus pool percentage?",
];

const DEPARTMENTS: DepartmentType[] = [
  "general",
  "hr",
  "engineering",
  "finance",
  "security",
];

const ROLES: Array<{ value: UserRole; label: string; scope: string }> = [
  { value: "intern", label: "Intern", scope: "public only" },
  { value: "employee", label: "Employee", scope: "public + employee" },
  { value: "admin", label: "Admin", scope: "all access levels" },
];

export function WorkspacePage({
  user,
  theme,
  onToggleTheme,
  onLogin,
  onLogout,
  onError,
}: WorkspacePageProps) {
  const [documents, setDocuments] = useState<DocumentData[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [messagesByConv, setMessagesByConv] = useState<
    Record<string, ChatTurn[]>
  >({});

  const [chatMode, setChatMode] = useState<ChatMode>("document");
  const [enterpriseRole, setEnterpriseRole] = useState<UserRole>("employee");
  const [enterpriseDepartment, setEnterpriseDepartment] = useState<
    DepartmentType | "all"
  >("all");
  const [uploadDepartment, setUploadDepartment] =
    useState<DepartmentType>("general");
  const [uploadAccessLevel, setUploadAccessLevel] =
    useState<AccessLevelType>("employee");
  const [showKbPanel, setShowKbPanel] = useState(false);

  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(Boolean(user));
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [isLoadingEnterpriseDemo, setIsLoadingEnterpriseDemo] = useState(false);
  const [docUrlAction, setDocUrlAction] = useState<"preview" | "download" | null>(
    null
  );
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pendingQuery, setPendingQuery] = useState<string | null>(null);
  const [streamingTurn, setStreamingTurn] = useState<ChatTurn | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadedConversationsRef = useRef<Set<string>>(new Set());
  const documentsRef = useRef<DocumentData[]>([]);
  documentsRef.current = documents;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [query]);

  useEffect(() => {
    if (!user) {
      loadedConversationsRef.current.clear();
      setDocuments([]);
      setConversations([]);
      setMessagesByConv({});
      setActiveDocId(null);
      setActiveConversationId(null);
      setQuery("");
      setIsLoadingWorkspace(false);
      return;
    }

    let cancelled = false;
    setIsLoadingWorkspace(true);

    const loadWorkspace = async () => {
      try {
        const [docsRes, convsRes] = await Promise.all([
          listDocuments(),
          listConversations(),
        ]);
        if (cancelled) return;
        setDocuments(docsRes.data);
        setConversations(convsRes.data);
      } catch (err) {
        if (!cancelled) {
          onError(
            err instanceof ApiError
              ? err.message
              : "Failed to load workspace data."
          );
        }
      } finally {
        if (!cancelled) setIsLoadingWorkspace(false);
      }
    };

    void loadWorkspace();
    return () => {
      cancelled = true;
    };
  }, [user, onError]);

  useEffect(() => {
    if (
      !activeConversationId ||
      loadedConversationsRef.current.has(activeConversationId)
    ) {
      return;
    }

    let cancelled = false;
    setIsLoadingMessages(true);

    const loadMessages = async () => {
      try {
        const res = await getConversationMessages(activeConversationId);
        if (cancelled) return;
        loadedConversationsRef.current.add(activeConversationId);
        setMessagesByConv((prev) => ({
          ...prev,
          [activeConversationId]: res.data.messages,
        }));
        const loadedMode: ChatMode = res.data.mode ?? "document";
        setChatMode(loadedMode);
        if (loadedMode === "enterprise") {
          setEnterpriseRole(res.data.role ?? "employee");
          setEnterpriseDepartment(res.data.department ?? "all");
          setActiveDocId(null);
        } else {
          setActiveDocId(
            res.data.document_id &&
              documentsRef.current.some(
                (d) => d.document_id === res.data.document_id
              )
              ? res.data.document_id
              : null
          );
        }
      } catch (err) {
        if (!cancelled) {
          onError(
            err instanceof ApiError
              ? err.message
              : "Failed to load conversation."
          );
        }
      } finally {
        if (!cancelled) setIsLoadingMessages(false);
      }
    };

    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, onError]);

  const activeDocument =
    documents.find((d) => d.document_id === activeDocId) ?? null;

  const isActiveDocIndexing =
    activeDocument?.status === "pending" ||
    activeDocument?.status === "processing";
  const isActiveDocReady = activeDocument?.status === "ready";

  const readyDocuments = documents.filter((d) => d.status === "ready");
  const indexingDocuments = documents.filter(
    (d) => d.status === "pending" || d.status === "processing"
  );

  const canUploadDocument =
    chatMode === "enterprise" || (!activeDocument && !activeConversationId);

  useEffect(() => {
    if (!user || indexingDocuments.length === 0) {
      return;
    }

    let cancelled = false;
    const pendingIds = indexingDocuments.map((d) => d.document_id);

    const timer = window.setTimeout(async () => {
      for (const targetDocId of pendingIds) {
        if (cancelled) return;
        try {
          const res = await getDocumentStatus(targetDocId);
          if (cancelled) return;

          if (res.data.status === "failed") {
            setDocuments((prev) =>
              prev.filter((d) => d.document_id !== targetDocId)
            );
            setActiveDocId((prev) => (prev === targetDocId ? null : prev));
            onError(
              `Indexing failed for ${res.data.filename}. Please try uploading again.`
            );
            continue;
          }

          setDocuments((prev) =>
            prev.map((d) => (d.document_id === targetDocId ? res.data : d))
          );
        } catch (err) {
          if (cancelled) return;
          if (err instanceof ApiError && err.statusCode === 404) {
            setDocuments((prev) =>
              prev.filter((d) => d.document_id !== targetDocId)
            );
            setActiveDocId((prev) => (prev === targetDocId ? null : prev));
          }
        }
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, indexingDocuments, onError]);

  const activeTurns = activeConversationId
    ? (messagesByConv[activeConversationId] ?? [])
    : [];

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeTurns.length, pendingQuery, streamingTurn?.answer, isAsking]);

  const handleUpload = async (
    file: File,
    department: DepartmentType = uploadDepartment,
    accessLevel: AccessLevelType = uploadAccessLevel
  ) => {
    setIsUploading(true);
    try {
      const res = await uploadDocument(file, department, accessLevel);
      setDocuments((prev) => [res.data, ...prev]);
      if (chatMode === "document") {
        setActiveDocId(res.data.document_id);
        setActiveConversationId(null);
      }
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Failed to upload document."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleLoadEnterpriseDemo = async () => {
    if (!user) {
      setLoginModalOpen(true);
      return;
    }
    if (isUploading || isLoadingEnterpriseDemo) return;

    const existingNames = new Set(documents.map((d) => d.filename));
    const missing = ENTERPRISE_DEMO_DOCS.filter(
      (item) => !existingNames.has(item.filename)
    );
    if (missing.length === 0) {
      onError("All 3 Enterprise demo documents are already loaded.");
      return;
    }

    setIsLoadingEnterpriseDemo(true);
    try {
      for (const item of missing) {
        const res = await fetch(item.url);
        if (!res.ok) {
          throw new Error(`Failed to fetch ${item.filename}.`);
        }
        const blob = await res.blob();
        const file = new File([blob], item.filename, {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        const uploaded = await uploadDocument(
          file,
          item.department,
          item.accessLevel
        );
        setDocuments((prev) => [uploaded.data, ...prev]);
      }
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to load Enterprise demo documents."
      );
    } finally {
      setIsLoadingEnterpriseDemo(false);
    }
  };

  const handleUploadSample = async () => {
    if (!user) {
      setLoginModalOpen(true);
      return;
    }
    if (!canUploadDocument || isUploading || isLoadingSample) return;

    setIsLoadingSample(true);
    try {
      const res = await fetch(SAMPLE_DOCUMENT.url);
      if (!res.ok) {
        throw new Error("Failed to load sample PDF.");
      }
      const blob = await res.blob();
      const file = new File([blob], SAMPLE_DOCUMENT.filename, {
        type: "application/pdf",
      });
      await handleUpload(file);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : "Failed to load sample PDF."
      );
    } finally {
      setIsLoadingSample(false);
    }
  };

  const handleOpenDocument = async (
    document: DocumentData,
    download: boolean
  ) => {
    const mode = download ? "download" : "preview";
    setDocUrlAction(mode);
    const previewTab = !download ? window.open("", "_blank") : null;
    if (previewTab) {
      previewTab.opener = null;
    }

    try {
      const response = await getDocumentDownloadUrl(
        document.document_id,
        download
      );
      const signedUrl = response.data.url;

      if (download) {
        const link = window.document.createElement("a");
        link.href = signedUrl;
        link.download = document.filename;
        link.rel = "noopener noreferrer";
        window.document.body.appendChild(link);
        link.click();
        link.remove();
      } else if (previewTab) {
        previewTab.location.href = signedUrl;
      } else {
        window.open(signedUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      previewTab?.close();
      onError(
        err instanceof ApiError
          ? err.message
          : `Failed to ${mode} document.`
      );
    } finally {
      setDocUrlAction(null);
    }
  };

  const handleDeleteDocument = async (documentId: string) => {
    setDeletingDocId(documentId);
    try {
      await deleteDocument(documentId);
      setDocuments((prev) => prev.filter((d) => d.document_id !== documentId));
      if (activeDocId === documentId) {
        setActiveDocId(null);
      }
    } catch (err) {
      onError(
        err instanceof ApiError ? err.message : "Failed to delete document."
      );
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleSelectConversation = (conversationId: string) => {
    setActiveConversationId(conversationId);
    const matched = conversations.find(
      (c) => c.conversation_id === conversationId
    );
    const mode: ChatMode = matched?.mode ?? "document";
    setChatMode(mode);
    if (mode === "enterprise") {
      setEnterpriseRole(matched?.role ?? "employee");
      setEnterpriseDepartment(matched?.department ?? "all");
      setActiveDocId(null);
    } else if (
      matched?.document_id &&
      documents.some((d) => d.document_id === matched.document_id)
    ) {
      setActiveDocId(matched.document_id);
    } else {
      setActiveDocId(null);
    }
  };

  const handleChangeMode = (nextMode: ChatMode) => {
    if (nextMode === chatMode) return;
    setChatMode(nextMode);
    setActiveConversationId(null);
    if (nextMode === "enterprise") {
      setActiveDocId(null);
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    setDeletingConvId(conversationId);
    try {
      await deleteConversation(conversationId);
      loadedConversationsRef.current.delete(conversationId);
      setConversations((prev) =>
        prev.filter((c) => c.conversation_id !== conversationId)
      );
      setMessagesByConv((prev) => {
        const next = { ...prev };
        delete next[conversationId];
        return next;
      });
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
      }
    } catch (err) {
      onError(
        err instanceof ApiError
          ? err.message
          : "Failed to delete conversation."
      );
    } finally {
      setDeletingConvId(null);
    }
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setActiveDocId(null);
  };

  const submitQuery = async (text: string) => {
    if (!user) {
      setLoginModalOpen(true);
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || isAsking) return;

    if (chatMode === "document") {
      if (!activeDocId || !isActiveDocReady) {
        onError(
          isActiveDocIndexing
            ? "Please wait until document indexing finishes."
            : "Upload or select a document first."
        );
        return;
      }
    } else if (readyDocuments.length === 0) {
      onError(
        indexingDocuments.length > 0
          ? "Please wait until at least one company document finishes indexing."
          : "Upload or load Enterprise demo documents first."
      );
      return;
    }

    const targetConversationId = activeConversationId;
    const targetDocId = chatMode === "document" ? activeDocId : null;
    const targetDept =
      chatMode === "enterprise" && enterpriseDepartment !== "all"
        ? enterpriseDepartment
        : null;

    setPendingQuery(trimmed);
    setStreamingTurn(null);
    setIsAsking(true);
    setQuery("");

    let currentSources: SourceCitation[] = [];
    let currentAnswer = "";
    const turnId = crypto.randomUUID();

    try {
      await askQuestionStream(
        {
          user_query: trimmed,
          mode: chatMode,
          document_id: targetDocId,
          role: enterpriseRole,
          department: targetDept,
          conversation_id: targetConversationId,
        },
        {
          onSources: (sources) => {
            currentSources = sources;
          },
          onToken: (text) => {
            currentAnswer += text;
            setPendingQuery(null);
            setStreamingTurn({
              id: turnId,
              document_id: targetDocId,
              query: trimmed,
              answer: currentAnswer,
              sources: currentSources,
              created_at: new Date().toISOString(),
            });
          },
          onDone: (meta) => {
            loadedConversationsRef.current.add(meta.conversation_id);
            setActiveConversationId(meta.conversation_id);

            const turn: ChatTurn = {
              id: turnId,
              conversation_id: meta.conversation_id,
              document_id: meta.document_id,
              query: trimmed,
              answer: currentAnswer,
              sources: currentSources,
              created_at: meta.created_at,
            };

            setMessagesByConv((prev) => ({
              ...prev,
              [meta.conversation_id]: [
                ...(prev[meta.conversation_id] ?? []),
                turn,
              ],
            }));

            setConversations((prev) => {
              const existing = prev.find(
                (c) => c.conversation_id === meta.conversation_id
              );
              const updatedItem: ConversationSummary = {
                conversation_id: meta.conversation_id,
                title: existing?.title ?? trimmed,
                document_id: targetDocId,
                mode: chatMode,
                role: enterpriseRole,
                department: targetDept,
                filename:
                  chatMode === "document"
                    ? (activeDocument?.filename ?? existing?.filename ?? null)
                    : null,
                updated_at: meta.created_at,
              };
              return [
                updatedItem,
                ...prev.filter(
                  (c) => c.conversation_id !== meta.conversation_id
                ),
              ];
            });

            setStreamingTurn(null);
          },
        }
      );
    } catch (err) {
      setStreamingTurn(null);
      if (!currentAnswer) {
        setQuery(trimmed);
      }
      onError(
        err instanceof ApiError ? err.message : "Failed to generate answer."
      );
    } finally {
      setPendingQuery(null);
      setIsAsking(false);
    }
  };

  const handleLogout = async () => {
    setIsSigningOut(true);
    try {
      await onLogout();
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setLoginModalOpen(true);
      return;
    }
    void submitQuery(query);
  };

  return (
    <div className="bg-dot-grid flex h-full bg-[var(--bg-canvas)]">
      <DocumentSidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        deletingConvId={deletingConvId}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={(conversationId) =>
          void handleDeleteConversation(conversationId)
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          user={user}
          theme={theme}
          chatMode={chatMode}
          isSigningOut={isSigningOut}
          onChangeMode={handleChangeMode}
          onToggleTheme={onToggleTheme}
          onToggleSidebar={() => setMobileSidebarOpen((v) => !v)}
          onOpenLogin={() => setLoginModalOpen(true)}
          onLogout={() => void handleLogout()}
        />

        <div className="flex items-center justify-center border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]/70 px-4 py-1.5 sm:hidden">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => handleChangeMode("document")}
              className={`flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                chatMode === "document"
                  ? "bg-[var(--bg-invert)] text-[var(--text-invert)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <FileText className="h-3 w-3" />
              <span>Document Chat</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeMode("enterprise")}
              className={`flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                chatMode === "enterprise"
                  ? "bg-[var(--bg-invert)] text-[var(--text-invert)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Building2 className="h-3 w-3" />
              <span>Enterprise KB</span>
            </button>
          </div>
        </div>

        {chatMode === "enterprise" && (
          <div className="border-y border-[var(--border-subtle)] bg-[var(--bg-panel)]/85 px-4 py-2 sm:px-8">
            <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                  <Shield className="h-3.5 w-3.5" />
                  <span>Role:</span>
                </span>
                <div className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                  {ROLES.map((r) => (
                    <button
                      key={r.value}
                      type="button"
                      title={r.scope}
                      onClick={() => setEnterpriseRole(r.value)}
                      className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        enterpriseRole === r.value
                          ? "bg-[var(--bg-invert)] text-[var(--text-invert)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Filter by department"
                  value={enterpriseDepartment}
                  onChange={(e) =>
                    setEnterpriseDepartment(
                      e.target.value as DepartmentType | "all"
                    )
                  }
                  className="cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                >
                  <option value="all">All Departments</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setShowKbPanel((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>KB Docs ({documents.length})</span>
                {showKbPanel ? (
                  <ChevronUp className="h-3 w-3 text-[var(--text-muted)]" />
                ) : (
                  <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" />
                )}
              </button>
            </div>
          </div>
        )}

        <main className="relative flex min-h-0 flex-1 flex-col">
          {/* Scrollable answer feed */}
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto max-w-3xl">
              {chatMode === "enterprise" && showKbPanel && (
                <div className="mb-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Enterprise Knowledge Base ({readyDocuments.length} ready)
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Role filter ({enterpriseRole}): searches{" "}
                        {ROLES.find((r) => r.value === enterpriseRole)?.scope}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Upload department"
                        value={uploadDepartment}
                        onChange={(e) =>
                          setUploadDepartment(e.target.value as DepartmentType)
                        }
                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                      >
                        {DEPARTMENTS.map((dept) => (
                          <option key={dept} value={dept}>
                            Dept: {dept}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Upload access level"
                        value={uploadAccessLevel}
                        onChange={(e) =>
                          setUploadAccessLevel(e.target.value as AccessLevelType)
                        }
                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                      >
                        <option value="public">Access: public</option>
                        <option value="employee">Access: employee</option>
                        <option value="admin">Access: admin</option>
                      </select>
                      <button
                        type="button"
                        disabled={isUploading || isLoadingEnterpriseDemo}
                        onClick={() => void handleLoadEnterpriseDemo()}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
                      >
                        {isLoadingEnterpriseDemo && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        <span>Load Demo (3 Docs)</span>
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 space-y-1.5 max-h-48 overflow-y-auto">
                    {documents.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        No documents uploaded yet.
                      </p>
                    ) : (
                      documents.map((doc) => (
                        <div
                          key={doc.document_id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                            <span className="truncate font-mono-tech text-[11px] text-[var(--text-primary)]">
                              {doc.filename}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-tech text-[var(--text-secondary)]">
                              {doc.department}
                            </span>
                            <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono-tech text-[var(--text-primary)]">
                              {doc.access_level}
                            </span>
                            {doc.status !== "ready" && (
                              <Loader2 className="h-3 w-3 animate-spin text-[var(--text-muted)]" />
                            )}
                            <button
                              type="button"
                              disabled={deletingDocId === doc.document_id}
                              onClick={() =>
                                void handleDeleteDocument(doc.document_id)
                              }
                              aria-label={`Delete ${doc.filename}`}
                              className="cursor-pointer rounded p-1 text-[var(--text-muted)] hover:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {isLoadingWorkspace || isLoadingMessages ? (
                <div className="mt-20 flex justify-center">
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] font-mono-tech">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {isLoadingWorkspace
                        ? "Loading workspace..."
                        : "Loading conversation..."}
                    </span>
                  </div>
                </div>
              ) : activeTurns.length > 0 ||
                pendingQuery ||
                streamingTurn ||
                isAsking ? (
                <div className="space-y-7 pb-4">
                  {(streamingTurn
                    ? [...activeTurns, streamingTurn]
                    : activeTurns
                  ).map((turn) => (
                    <ChatMessage key={turn.id} turn={turn} />
                  ))}

                  {pendingQuery && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex justify-end"
                    >
                      <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-[var(--bg-invert)] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-[var(--text-invert)]">
                        {pendingQuery}
                      </div>
                    </motion.div>
                  )}

                  {isAsking && !streamingTurn && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex justify-start"
                    >
                      <div className="flex items-center gap-2.5 rounded-2xl rounded-bl-sm border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-3 text-xs text-[var(--text-secondary)] font-mono-tech">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Thinking...</span>
                      </div>
                    </motion.div>
                  )}

                  <div ref={feedEndRef} />
                </div>
              ) : chatMode === "enterprise" ? (
                readyDocuments.length === 0 ? (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mx-auto mt-14 max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-8 text-center"
                  >
                    <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                      <Building2 className="h-5 w-5" strokeWidth={1.6} />
                    </div>
                    <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                      Enterprise Knowledge Base
                    </h2>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                      Load the 3 role-tagged sample company docs (Public,
                      Employee, Admin) or upload your own PDF/DOCX files to
                      query across documents with RBAC filtering.
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        disabled={
                          Boolean(user) &&
                          (isUploading || isLoadingEnterpriseDemo)
                        }
                        onClick={() => void handleLoadEnterpriseDemo()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[var(--bg-invert)] px-4 py-2 text-xs font-medium text-[var(--text-invert)] disabled:opacity-50"
                      >
                        {isLoadingEnterpriseDemo ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Building2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isLoadingEnterpriseDemo
                            ? "Loading Demo..."
                            : indexingDocuments.length > 0
                              ? "Indexing Demo Docs..."
                              : "Load Demo (3 Docs)"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(user) && isUploading}
                        onClick={() => {
                          if (!user) {
                            setLoginModalOpen(true);
                            return;
                          }
                          fileInputRef.current?.click();
                        }}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
                      >
                        <ArrowUpFromLine className="h-3.5 w-3.5" />
                        <span>Upload File</span>
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-12 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Enterprise KB · Try RBAC & Multi-Doc Queries
                      </p>
                      <span className="text-[11px] font-mono-tech text-[var(--text-muted)]">
                        Role: {enterpriseRole} (
                        {ROLES.find((r) => r.value === enterpriseRole)?.scope})
                      </span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {ENTERPRISE_STARTER_PROMPTS.map((prompt) => (
                        <motion.button
                          key={prompt}
                          type="button"
                          whileTap={{ scale: 0.985 }}
                          onClick={() => void submitQuery(prompt)}
                          className="group flex cursor-pointer items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 text-left text-xs leading-relaxed text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <span>{prompt}</span>
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                        </motion.button>
                      ))}
                    </div>
                  </motion.div>
                )
              ) : !activeDocument ? (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mx-auto mt-16 max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-8 text-center"
                >
                  <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                    <FileUp className="h-5 w-5" strokeWidth={1.6} />
                  </div>
                  <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                    Upload a document to begin
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Upload a PDF or DOCX using the button in the chat bar below
                    to ask questions with source citations.
                  </p>
                  <button
                    type="button"
                    disabled={
                      Boolean(user) &&
                      (isUploading || isLoadingSample || !canUploadDocument)
                    }
                    onClick={() => {
                      if (!user) {
                        setLoginModalOpen(true);
                        return;
                      }
                      fileInputRef.current?.click();
                    }}
                    className="mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-[var(--bg-invert)] px-4 py-2 text-xs font-medium text-[var(--text-invert)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowUpFromLine className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isUploading ? "Uploading..." : "Upload PDF or DOCX"}
                    </span>
                  </button>

                  <div className="mt-6 border-t border-[var(--border-subtle)] pt-5 text-left">
                    <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Sample Document
                    </p>
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileText
                          className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                          strokeWidth={1.6}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {SAMPLE_DOCUMENT.title}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-muted)] font-mono-tech">
                            PDF · 572 KB
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <a
                          href={SAMPLE_DOCUMENT.url}
                          download={SAMPLE_DOCUMENT.filename}
                          title="Download sample PDF"
                          aria-label={`Download ${SAMPLE_DOCUMENT.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </a>
                        <button
                          type="button"
                          disabled={
                            Boolean(user) &&
                            (isUploading ||
                              isLoadingSample ||
                              !canUploadDocument)
                          }
                          onClick={() => void handleUploadSample()}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isLoadingSample ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : null}
                          <span>
                            {isLoadingSample ? "Loading..." : "Try sample"}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ) : isActiveDocIndexing ? (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mx-auto mt-16 max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-8 text-center"
                >
                  <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.6} />
                  </div>
                  <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                    {activeDocument.status === "pending"
                      ? "Queued for indexing..."
                      : "Indexing document..."}
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Parsing and indexing{" "}
                    <span className="font-mono-tech text-[var(--text-primary)]">
                      {activeDocument.filename}
                    </span>{" "}
                    so you can ask questions with citations.
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-14 space-y-2"
                >
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    Suggested Questions
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {STARTER_PROMPTS.map((prompt) => (
                      <motion.button
                        key={prompt}
                        type="button"
                        whileTap={{ scale: 0.985 }}
                        onClick={() => void submitQuery(prompt)}
                        className="group flex cursor-pointer items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 text-left text-xs leading-relaxed text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <span>{prompt}</span>
                        <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}
            </div>
          </div>

          {/* Floating pill composer with transparent container */}
          <div className="bg-transparent px-4 pt-2 pb-5 sm:px-8">
            <form
              onSubmit={handleFormSubmit}
              className="mx-auto max-w-3xl space-y-2"
            >
              {chatMode === "document" && activeDocument && (
                <div className="flex items-center justify-start px-2">
                  <div className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 py-1 pr-2 pl-3 text-[11px] text-[var(--text-primary)] font-mono-tech shadow-sm">
                    <button
                      type="button"
                      disabled={
                        !isActiveDocReady ||
                        docUrlAction !== null ||
                        deletingDocId === activeDocument.document_id
                      }
                      onClick={() =>
                        void handleOpenDocument(activeDocument, false)
                      }
                      title={
                        isActiveDocReady
                          ? "Preview document"
                          : "Available once indexing completes"
                      }
                      className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left transition-colors hover:underline disabled:cursor-not-allowed disabled:opacity-60 disabled:no-underline"
                    >
                      {docUrlAction === "preview" || isActiveDocIndexing ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--text-muted)]" />
                      ) : (
                        <FileText className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span className="max-w-[240px] truncate">
                        {activeDocument.filename}
                      </span>
                    </button>
                    {isActiveDocIndexing && (
                      <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {activeDocument.status === "pending"
                          ? "Queued"
                          : "Indexing"}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={
                        !isActiveDocReady ||
                        docUrlAction !== null ||
                        deletingDocId === activeDocument.document_id
                      }
                      onClick={() =>
                        void handleOpenDocument(activeDocument, true)
                      }
                      aria-label={`Download ${activeDocument.filename}`}
                      title="Download document"
                      className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {docUrlAction === "download" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3" strokeWidth={2} />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={
                        isActiveDocIndexing ||
                        deletingDocId === activeDocument.document_id ||
                        docUrlAction !== null ||
                        isAsking
                      }
                      onClick={() =>
                        void handleDeleteDocument(activeDocument.document_id)
                      }
                      aria-label={`Remove ${activeDocument.filename}`}
                      title="Delete document"
                      className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] transition-all hover:bg-[var(--bg-elevated)] hover:text-red-400 disabled:cursor-not-allowed ${
                        deletingDocId === activeDocument.document_id
                          ? "opacity-100"
                          : "opacity-100 lg:w-0 lg:overflow-hidden lg:opacity-0 lg:group-hover:w-4 lg:group-hover:opacity-100 lg:focus-visible:w-4 lg:focus-visible:opacity-100"
                      }`}
                    >
                      {deletingDocId === activeDocument.document_id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <X className="h-3 w-3" strokeWidth={2} />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-end gap-2 rounded-[26px] border border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 py-1.5 pr-1.5 pl-2 shadow-sm backdrop-blur-sm transition-colors focus-within:border-[var(--border-strong)]">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && canUploadDocument && !isUploading) {
                      void handleUpload(file);
                    }
                    e.target.value = "";
                  }}
                />

                <button
                  type="button"
                  disabled={
                    Boolean(user) &&
                    (!canUploadDocument || isUploading || isAsking)
                  }
                  onClick={() => {
                    if (!user) {
                      setLoginModalOpen(true);
                      return;
                    }
                    fileInputRef.current?.click();
                  }}
                  aria-label="Upload document"
                  title={
                    !user
                      ? "Sign in to upload PDF or DOCX"
                      : canUploadDocument
                        ? "Upload PDF or DOCX"
                        : "1 document per chat — click New chat to upload another"
                  }
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
                >
                  {isUploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUpFromLine className="h-4 w-4" strokeWidth={1.85} />
                  )}
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={query}
                  readOnly={!user}
                  disabled={
                    Boolean(user) &&
                    (chatMode === "document"
                      ? !isActiveDocReady || isAsking
                      : readyDocuments.length === 0 || isAsking)
                  }
                  onClick={() => {
                    if (!user) {
                      setLoginModalOpen(true);
                    }
                  }}
                  onChange={(e) => {
                    if (!user) {
                      setLoginModalOpen(true);
                      return;
                    }
                    setQuery(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (!user) {
                      e.preventDefault();
                      setLoginModalOpen(true);
                      return;
                    }
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void submitQuery(query);
                    }
                  }}
                  placeholder={
                    !user
                      ? "Sign in to start chatting..."
                      : chatMode === "enterprise"
                        ? readyDocuments.length > 0
                          ? `Ask across ${readyDocuments.length} company docs as ${enterpriseRole}...`
                          : indexingDocuments.length > 0
                            ? "Indexing Enterprise documents..."
                            : "Load demo or upload company docs first..."
                        : activeDocument
                          ? isActiveDocIndexing
                            ? `Indexing ${activeDocument.filename}...`
                            : `Ask about ${activeDocument.filename}...`
                          : activeConversationId
                            ? "Document deleted — start a new chat to upload another..."
                            : "Upload a document first..."
                  }
                  className={`max-h-32 min-h-[38px] flex-1 resize-none bg-transparent py-2 text-sm leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                    !user ? "cursor-pointer" : ""
                  }`}
                />

                <motion.button
                  type="submit"
                  disabled={
                    Boolean(user) &&
                    ((chatMode === "document"
                      ? !isActiveDocReady
                      : readyDocuments.length === 0) ||
                      !query.trim() ||
                      isAsking)
                  }
                  whileTap={{ scale: 0.94 }}
                  aria-label="Send question"
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-invert)] text-[var(--text-invert)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  {isAsking ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4" strokeWidth={2} />
                  )}
                </motion.button>
              </div>

              <div className="flex items-center justify-end px-3 text-[11px] text-[var(--text-muted)] font-mono-tech">
                <span>{query.length}/2000</span>
              </div>
            </form>
          </div>
        </main>
      </div>

      <LoginModal
        isOpen={loginModalOpen && !user}
        onClose={() => setLoginModalOpen(false)}
        onLogin={onLogin}
        onError={onError}
      />
    </div>
  );
}
