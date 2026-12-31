import { ArrowUpFromLine, Building2, FileText, Loader2, Shield, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useEffect, useState } from "react";

import type { AccessLevelType, DepartmentType } from "../types/api";

interface EnterpriseUploadModalProps {
  file: File | null;
  departments: DepartmentType[];
  defaultDepartment: DepartmentType;
  defaultAccessLevel: AccessLevelType;
  isUploading: boolean;
  onClose: () => void;
  onConfirm: (
    file: File,
    department: DepartmentType,
    accessLevel: AccessLevelType
  ) => Promise<void> | void;
}

const ACCESS_OPTIONS: Array<{
  value: AccessLevelType;
  label: string;
  hint: string;
}> = [
  {
    value: "public",
    label: "Public",
    hint: "Intern, Employee & Admin",
  },
  {
    value: "employee",
    label: "Employee",
    hint: "Employee & Admin",
  },
  {
    value: "admin",
    label: "Admin",
    hint: "Admin only",
  },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EnterpriseUploadModal({
  file,
  departments,
  defaultDepartment,
  defaultAccessLevel,
  isUploading,
  onClose,
  onConfirm,
}: EnterpriseUploadModalProps) {
  const [department, setDepartment] =
    useState<DepartmentType>(defaultDepartment);
  const [accessLevel, setAccessLevel] =
    useState<AccessLevelType>(defaultAccessLevel);

  useEffect(() => {
    if (!file) return;
    setDepartment(defaultDepartment);
    setAccessLevel(defaultAccessLevel);
  }, [file, defaultDepartment, defaultAccessLevel]);

  useEffect(() => {
    if (!file) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isUploading) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [file, isUploading, onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || isUploading) return;
    await onConfirm(file, department, accessLevel);
  };

  return (
    <AnimatePresence>
      {file && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="enterprise-upload-title"
          className="fixed inset-0 z-40 flex items-center justify-center px-4 py-6"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !isUploading && onClose()}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 w-full max-w-[440px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 shadow-xl"
          >
            <button
              type="button"
              disabled={isUploading}
              onClick={onClose}
              aria-label="Close upload options"
              className="absolute top-4 right-4 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                <Building2 className="h-4 w-4" strokeWidth={1.7} />
              </div>
              <div>
                <h2
                  id="enterprise-upload-title"
                  className="text-sm font-semibold tracking-tight text-[var(--text-primary)]"
                >
                  Upload to Enterprise KB
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Set department and access level before indexing.
                </p>
              </div>
            </div>

            <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <FileText className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono-tech text-xs text-[var(--text-primary)]">
                  {file.name}
                </p>
                <p className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                  {formatFileSize(file.size)}
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="upload-dept-select"
                  className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Department
                </label>
                <select
                  id="upload-dept-select"
                  disabled={isUploading}
                  value={department}
                  onChange={(e) =>
                    setDepartment(e.target.value as DepartmentType)
                  }
                  className="w-full cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none disabled:opacity-50"
                >
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept.charAt(0).toUpperCase() + dept.slice(1)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  <Shield className="h-3 w-3 text-[var(--text-muted)]" />
                  <span>Access Level</span>
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {ACCESS_OPTIONS.map((opt) => {
                    const selected = accessLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isUploading}
                        onClick={() => setAccessLevel(opt.value)}
                        className={`flex cursor-pointer flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors disabled:opacity-50 ${
                          selected
                            ? "border-[var(--border-strong)] bg-[var(--bg-invert)] text-[var(--text-invert)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <span className="font-mono-tech text-[11px] font-semibold">
                          {opt.label}
                        </span>
                        <span
                          className={`mt-0.5 text-[10px] leading-tight ${
                            selected
                              ? "text-[var(--text-invert)]/80"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          {opt.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={onClose}
                  className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--bg-invert)] px-4 py-2 text-xs font-medium text-[var(--text-invert)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUpFromLine className="h-3.5 w-3.5" />
                  )}
                  <span>{isUploading ? "Uploading..." : "Upload Document"}</span>
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
