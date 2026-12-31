import { useCallback, useState } from "react";
import { Icon } from "./icons";

/** A garment picture on its neutral backing. `retryKey` changing tries a failed image again. */
export function Thumb({ src, alt, retryKey = 0, onError }: { src?: string | Blob; alt: string; retryKey?: number; onError?(): void }) {
  const [result, setResult] = useState<{ source: string | Blob; retryKey: number; ok: boolean }>();
  const url = typeof src === "string" ? src : undefined;
  // A local photo gets its address when the image appears and loses it when the image goes.
  const local = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !(src instanceof Blob)) return;
      const made = URL.createObjectURL(src);
      img.src = made;
      return () => URL.revokeObjectURL(made);
    },
    [src],
  );
  const state = result && result.source === src && result.retryKey === retryKey ? result.ok : undefined;
  const settle = (ok: boolean) => src && setResult({ source: src, retryKey, ok });
  return (
    <span className="thumb">
      {src && state !== false && (
        <img
          key={retryKey}
          ref={local}
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={state ? "is-loaded" : ""}
          onLoad={() => settle(true)}
          onError={() => {
            settle(false);
            onError?.();
          }}
        />
      )}
      {(!src || state === false) && (
        // With an empty alt the words beside it say what it is, so it is decoration.
        <span className="thumb__none" {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}><Icon name="wardrobe" /></span>
      )}
    </span>
  );
}
