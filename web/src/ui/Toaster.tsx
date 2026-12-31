import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "./Button";
import { Icon } from "./icons";
import { spring } from "./motion";
import { dismiss, toasts, type ToastData } from "./toast";

function Toast({ data }: { data: ToastData }) {
  const ref = useRef<HTMLDivElement>(null);
  // Reading or reaching for the button stops the clock.
  const [held, setHeld] = useState(false);
  const left = useRef(data.duration);
  useEffect(() => {
    void spring(ref.current!, { y: 0, opacity: 1 }, { from: { y: 16, opacity: 0 } });
  }, []);
  useEffect(() => {
    if (held) return;
    const from = Date.now();
    const timer = setTimeout(() => dismiss(data.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - from));
    };
  }, [held, data.id]);
  return (
    <div ref={ref} className="toast" data-error={data.error || undefined} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {data.error && <Icon name="alert" size={20} />}
      <p>{data.message}</p>
      {data.action && (
        <Button variant="quiet" onClick={() => { data.action!.run(); dismiss(data.id); }}>{data.action.label}</Button>
      )}
      <IconButton icon="close" label="Dismiss" onClick={() => dismiss(data.id)} />
    </div>
  );
}

export function Toaster() {
  const list = useSyncExternalStore(toasts.subscribe, toasts.get, toasts.get);
  // Outside the app's root, which goes inert under a sheet: Undo must keep working.
  return createPortal(
    <div className="toaster" role="status" aria-live="polite">
      {list.map((t) => <Toast key={t.id} data={t} />)}
    </div>,
    document.body,
  );
}
