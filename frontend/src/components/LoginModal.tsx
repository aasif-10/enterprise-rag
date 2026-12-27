import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useEffect, useState } from "react";

import { ApiError } from "../api/client";
import type { LoginData, LoginRequest } from "../types/api";
import { BrandLogo } from "./BrandLogo";

const DEMO_EMAIL = import.meta.env.VITE_DEMO_EMAIL || "user1@example.com";
const DEMO_PASSWORD = import.meta.env.VITE_DEMO_PASSWORD || "demo123";

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogin: (credentials: LoginRequest) => Promise<LoginData>;
  onError: (message: string) => void;
}

export function LoginModal({
  isOpen,
  onClose,
  onLogin,
  onError,
}: LoginModalProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const fillDemoCredentials = () => {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      await onLogin({ email: email.trim(), password });
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        onError(err.message);
      } else {
        onError("Unable to reach server. Is the backend running?");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-modal-title"
          className="fixed inset-0 z-40 flex items-center justify-center px-4 py-6"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !isSubmitting && onClose()}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="relative z-10 w-full max-w-[400px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 shadow-xl sm:p-7"
          >
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              aria-label="Close sign in dialog"
              className="absolute top-4 right-4 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mb-5 flex items-center gap-3 pr-8">
              <BrandLogo className="h-8 w-8" />
              <h2
                id="login-modal-title"
                className="text-base font-semibold tracking-tight text-[var(--text-primary)]"
              >
                Sign in to Quarry
              </h2>
            </div>

            <div className="mb-5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <KeyRound className="h-3 w-3" />
                  <span>Demo Account</span>
                </div>
                <button
                  type="button"
                  onClick={fillDemoCredentials}
                  className="cursor-pointer rounded-md bg-[var(--bg-invert)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-invert)] transition-opacity hover:opacity-90"
                >
                  Auto-fill
                </button>
              </div>
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                <div className="flex items-center justify-between gap-3 px-3.5 py-2">
                  <span className="text-[var(--text-muted)]">Email</span>
                  <code className="select-all text-[var(--text-primary)] font-mono-tech">
                    {DEMO_EMAIL}
                  </code>
                </div>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2">
                  <span className="text-[var(--text-muted)]">Password</span>
                  <code className="select-all text-[var(--text-primary)] font-mono-tech">
                    {DEMO_PASSWORD}
                  </code>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={DEMO_EMAIL}
                  className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2.5 pr-10 pl-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <motion.button
                type="submit"
                disabled={isSubmitting}
                whileTap={{ scale: 0.985 }}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[var(--bg-invert)] px-4 py-2.5 text-sm font-medium text-[var(--text-invert)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Continue</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                  </>
                )}
              </motion.button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
