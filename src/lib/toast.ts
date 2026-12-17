export type ToastVariant = 'error' | 'success' | 'info';

export interface ToastMessage {
  id: string;
  variant: ToastVariant;
  message: string;
}

type ToastListener = (toast: ToastMessage) => void;

const listeners = new Set<ToastListener>();

function emitToast(variant: ToastVariant, message: string) {
  const cleanMessage = message.trim() || 'Unexpected error occurred';
  const payload: ToastMessage = {
    id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    variant,
    message: cleanMessage,
  };
  listeners.forEach((listener) => listener(payload));
}

export function subscribeToToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const toast = {
  error(message: string) {
    emitToast('error', message);
  },
  success(message: string) {
    emitToast('success', message);
  },
  info(message: string) {
    emitToast('info', message);
  },
};
