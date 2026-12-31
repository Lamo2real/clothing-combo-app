// Short messages at the bottom, with an optional Undo. Call toast(), or toastError() for a failure; <Toaster /> draws them.
import { failed } from "./feedback";

export interface ToastData {
  id: number;
  message: string;
  action?: { label: string; run(): void };
  duration: number;
  /** A failure: it is heard and felt once. */
  error?: boolean;
  /** Called once, however the message leaves. */
  closed?(): void;
}

let list: ToastData[] = [];
let next = 0;
const listeners = new Set<() => void>();
const publish = (value: ToastData[]) => {
  const gone = list.filter((t) => !value.includes(t));
  list = value;
  listeners.forEach((l) => l());
  gone.forEach((t) => t.closed?.());
};

export function toast(message: string, options: Partial<Pick<ToastData, "action" | "duration" | "closed" | "error">> = {}): () => void {
  const id = ++next;
  if (options.error) failed();
  publish([...list.slice(-2), { ...options, id, message, duration: options.duration ?? (options.action ? 7000 : 4000) }]);
  return () => dismiss(id);
}

export const toastError = (message: string, options: Parameters<typeof toast>[1] = {}) => toast(message, { ...options, error: true });

export function dismiss(id: number): void {
  if (list.some((t) => t.id === id)) publish(list.filter((t) => t.id !== id));
}

export const toasts = {
  get: () => list,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
