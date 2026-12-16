"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "success" | "info" | "warning" | "error";

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, variant: ToastVariant = "success") => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      setTimeout(() => {
        dismiss(id);
      }, 3600);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none no-print"
      >
        {toasts.map((t) => {
          const styles =
            t.variant === "success"
              ? "bg-[#09090B] text-white border-emerald-500/40"
              : t.variant === "error"
                ? "bg-rose-950 text-rose-50 border-rose-500/50"
                : t.variant === "warning"
                  ? "bg-amber-950 text-amber-50 border-amber-500/50"
                  : "bg-[#09090B] text-white border-zinc-700";
          const Icon =
            t.variant === "success"
              ? CheckCircle2
              : t.variant === "error"
                ? XCircle
                : t.variant === "warning"
                  ? AlertTriangle
                  : Info;
          const iconCls =
            t.variant === "success"
              ? "text-emerald-400"
              : t.variant === "error"
                ? "text-rose-400"
                : t.variant === "warning"
                  ? "text-amber-400"
                  : "text-[#FF6600]";

          return (
            <div
              key={t.id}
              role="status"
              data-testid="toast-notification"
              className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${styles}`}
            >
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconCls}`} />
              <span className="flex-1 leading-relaxed">{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="text-zinc-400 hover:text-white p-0.5 shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { pushToast: () => undefined };
  }
  return ctx;
}
