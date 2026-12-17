import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { subscribeToToasts, ToastMessage } from '../lib/toast';

export const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    return subscribeToToasts((incoming) => {
      setToasts((prev) => {
        // Deduplicate identical consecutive messages within active window
        const withoutDuplicate = prev.filter(
          (item) => !(item.variant === incoming.variant && item.message === incoming.message)
        );
        return [...withoutDuplicate.slice(-4), incoming];
      });

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== incoming.id));
      }, incoming.variant === 'error' ? 7000 : 4000);
    });
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2 max-w-md w-full pointer-events-none px-4 sm:px-0"
      role="status"
      aria-live="polite"
    >
      {toasts.map((item) => {
        const styles =
          item.variant === 'error'
            ? 'bg-rose-950 border-rose-700 text-rose-50'
            : item.variant === 'success'
            ? 'bg-emerald-950 border-emerald-700 text-emerald-50'
            : 'bg-slate-900 border-slate-700 text-slate-50';

        const Icon =
          item.variant === 'error'
            ? AlertTriangle
            : item.variant === 'success'
            ? CheckCircle2
            : Info;

        return (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-xl text-xs font-medium ${styles}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed break-words">{item.message}</div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== item.id))}
              className="opacity-70 hover:opacity-100 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
