import {
  ArrowUpFromLine,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Lock,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import type {
  AccessLevelType,
  DepartmentType,
  DocumentData,
  UserRole,
} from "../types/api";

export const ROLE_ACCESS_MAP: Record<UserRole, AccessLevelType[]> = {
  intern: ["public"],
  employee: ["public", "employee"],
  admin: ["public", "employee", "admin"],
};

export function isDocAccessible(
  doc: DocumentData,
  role: UserRole,
  department: DepartmentType | "all"
): boolean {
  if (doc.status !== "ready") return false;
  if (!ROLE_ACCESS_MAP[role].includes(doc.access_level)) return false;
  if (department !== "all" && doc.department !== department) return false;
  return true;
}

interface EnterpriseKbPanelProps {
  isOpen: boolean;
  documents: DocumentData[];
  enterpriseRole: UserRole;
  enterpriseDepartment: DepartmentType | "all";
  isUploading: boolean;
  deletingDocId: string | null;
  docUrlAction: "preview" | "download" | null;
  onTriggerUpload: () => void;
  onOpenDocument: (doc: DocumentData, download: boolean) => void;
  onDeleteDocument: (documentId: string) => void;
}

const ACCESS_BADGE_STYLES: Record<AccessLevelType, string> = {
  public:
    "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]",
  employee:
    "border-[var(--border-strong)]/60 bg-[var(--bg-elevated)] text-[var(--text-primary)]",
  admin:
    "border-[var(--text-primary)]/40 bg-[var(--bg-invert)] text-[var(--text-invert)]",
};

export function EnterpriseKbPanel({
  isOpen,
  documents,
  enterpriseRole,
  enterpriseDepartment,
  isUploading,
  deletingDocId,
  docUrlAction,
  onTriggerUpload,
  onOpenDocument,
  onDeleteDocument,
}: EnterpriseKbPanelProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16 }}
          className="mb-6 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 shadow-sm backdrop-blur-sm"
        >
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                <Building2 className="h-4 w-4" strokeWidth={1.7} />
              </div>
              <div>
                <h3 className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                  Knowledge Base Inventory
                </h3>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Active role{" "}
                  <span className="font-mono-tech text-[var(--text-primary)]">
                    {enterpriseRole}
                  </span>{" "}
                  can query{" "}
                  <span className="font-mono-tech">
                    {ROLE_ACCESS_MAP[enterpriseRole].join(" + ")}
                  </span>
                  {enterpriseDepartment !== "all"
                    ? ` in ${enterpriseDepartment}`
                    : ""}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isUploading}
              onClick={onTriggerUpload}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--bg-invert)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-invert)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUpFromLine className="h-3.5 w-3.5" />
              )}
              <span>Upload Doc</span>
            </button>
          </div>

          {/* Document list */}
          <div className="max-h-56 divide-y divide-[var(--border-subtle)] overflow-y-auto px-4 sm:px-5">
            {documents.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                No company documents uploaded yet. Click{" "}
                <span className="font-medium text-[var(--text-primary)]">
                  Upload Doc
                </span>{" "}
                to add a PDF or DOCX.
              </div>
            ) : (
              documents.map((doc) => {
                const accessible = isDocAccessible(
                  doc,
                  enterpriseRole,
                  enterpriseDepartment
                );
                const isIndexing =
                  doc.status === "pending" || doc.status === "processing";
                const isDeleting = deletingDocId === doc.document_id;

                return (
                  <div
                    key={doc.document_id}
                    className={`flex items-center justify-between gap-3 py-2.5 transition-opacity ${
                      !isIndexing && !accessible ? "opacity-55" : "opacity-100"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isIndexing ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--text-muted)]" />
                      ) : accessible ? (
                        <span
                          title={`Accessible to ${enterpriseRole}`}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-canvas)] text-[var(--status-ready)]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <span
                          title={`Restricted for ${enterpriseRole}`}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                        >
                          <Lock className="h-3 w-3" />
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={isIndexing || docUrlAction !== null}
                        onClick={() => onOpenDocument(doc, false)}
                        title={
                          isIndexing
                            ? "Indexing in progress"
                            : "Preview document"
                        }
                        className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left hover:underline disabled:cursor-default disabled:no-underline"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        <span className="truncate font-mono-tech text-[11px] text-[var(--text-primary)]">
                          {doc.filename}
                        </span>
                      </button>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-mono-tech text-[var(--text-secondary)]">
                        {doc.department}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-mono-tech ${
                          ACCESS_BADGE_STYLES[doc.access_level]
                        }`}
                      >
                        {doc.access_level}
                      </span>

                      <button
                        type="button"
                        disabled={isIndexing || docUrlAction !== null}
                        onClick={() => onOpenDocument(doc, true)}
                        aria-label={`Download ${doc.filename}`}
                        title="Download"
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Download className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        disabled={isIndexing || isDeleting}
                        onClick={() => onDeleteDocument(doc.document_id)}
                        aria-label={`Delete ${doc.filename}`}
                        title="Delete document"
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isDeleting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
