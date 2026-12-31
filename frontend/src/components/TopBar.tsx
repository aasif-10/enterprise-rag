import { Building2, FileText, Loader2, LogIn, LogOut, PanelLeft } from "lucide-react";
import { motion } from "motion/react";

import type { Theme } from "../hooks/useTheme";
import type { ChatMode, LoginData } from "../types/api";
import { BrandLogo } from "./BrandLogo";
import { ThemeToggle } from "./ThemeToggle";

interface TopBarProps {
  user: LoginData | null;
  theme: Theme;
  chatMode: ChatMode;
  isSigningOut?: boolean;
  onChangeMode: (mode: ChatMode) => void;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
}

export function TopBar({
  user,
  theme,
  chatMode,
  isSigningOut = false,
  onChangeMode,
  onToggleTheme,
  onToggleSidebar,
  onOpenLogin,
  onLogout,
}: TopBarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between bg-transparent px-4 lg:px-6">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-3 lg:hidden">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Toggle documents panel"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
          </button>

          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-7 w-7" />
            <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Quarry
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Workspace mode"
          className="hidden items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-1 sm:flex"
        >
          <button
            type="button"
            role="tab"
            aria-selected={chatMode === "document"}
            onClick={() => onChangeMode("document")}
            className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              chatMode === "document"
                ? "bg-[var(--bg-invert)] text-[var(--text-invert)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Document Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={chatMode === "enterprise"}
            onClick={() => onChangeMode("enterprise")}
            className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              chatMode === "enterprise"
                ? "bg-[var(--bg-invert)] text-[var(--text-invert)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Enterprise KB</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        {user && (
          <div className="hidden items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 sm:flex">
            <span className="text-xs text-[var(--text-secondary)]">
              {user.email}
            </span>
          </div>
        )}

        <ThemeToggle theme={theme} onToggle={onToggleTheme} />

        {user ? (
          <motion.button
            type="button"
            disabled={isSigningOut}
            onClick={onLogout}
            whileTap={{ scale: 0.96 }}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSigningOut ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                <span className="hidden sm:inline">Signing out...</span>
              </>
            ) : (
              <>
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Sign out</span>
              </>
            )}
          </motion.button>
        ) : (
          <motion.button
            type="button"
            onClick={onOpenLogin}
            whileTap={{ scale: 0.96 }}
            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--bg-invert)] px-3 text-xs font-medium text-[var(--text-invert)] transition-opacity hover:opacity-90"
          >
            <LogIn className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Sign in</span>
          </motion.button>
        )}
      </div>
    </header>
  );
}
