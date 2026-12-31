export function Progress({ value, label }: { value: number; label: string }) {
  const part = Math.max(0, Math.min(1, value));
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
      <span className="progress__fill" style={{ transform: `scaleX(${part})` }} />
    </div>
  );
}

/** Still on purpose: nothing in this app loops. */
export function Skeleton({ width, height, ratio, radius }: { width?: number | string; height?: number | string; ratio?: string; radius?: number }) {
  return <span className="skeleton" style={{ width, height, aspectRatio: ratio, borderRadius: radius }} aria-hidden="true" />;
}
