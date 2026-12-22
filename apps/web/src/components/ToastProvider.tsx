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
        style={{ bottom: "calc(5.25rem + env(safe-area-inset-bottom, 0px))" }}
        className="fixed lg:!bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none no-print"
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
              className={`pointer-events-auto flex items-center gap-2.5 pl-4 pr-2 py-2 rounded-card border shadow-elev-2 text-xs font-semibold anim-pop-in ${styles}`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${iconCls}`} />
              <span className="flex-1 leading-relaxed py-1">{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="w-11 h-11 sm:w-8 sm:h-8 grid place-items-center rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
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
