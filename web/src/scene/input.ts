// Horizontal drag and wheel on the canvas. Vertical movement is left to the page (touch-action: pan-y).

export interface TurnInput {
  grab(): void;
  drag(px: number): void;
  release(inertia: boolean): void;
}

const SLOP = 6;

export function attachInput(canvas: HTMLElement, turn: TurnInput): () => void {
  let pointer: { id: number; x: number; y: number; held: boolean } | null = null;
  const off: (() => void)[] = [];
  const on = <E extends Event>(type: string, handler: (e: E) => void, options?: AddEventListenerOptions) => {
    canvas.addEventListener(type, handler as EventListener, options);
    off.push(() => canvas.removeEventListener(type, handler as EventListener, options));
  };

  // A vertical swipe scrolls the page; only sideways movement turns the figure.
  canvas.style.touchAction = "pan-y";

  on<PointerEvent>("pointerdown", (e) => {
    if (pointer || e.button > 0) return;
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, held: false };
    // A mouse has nothing to scroll with, so it takes hold at once.
    if (e.pointerType === "mouse") {
      pointer.held = true;
      canvas.setPointerCapture?.(e.pointerId);
      turn.grab();
    }
  });
  on<PointerEvent>("pointermove", (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    const dx = e.clientX - pointer.x;
    if (!pointer.held) {
      const dy = e.clientY - pointer.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        pointer = null;
        return;
      }
      pointer.held = true;
      canvas.setPointerCapture?.(e.pointerId);
      turn.grab();
    }
    pointer.x = e.clientX;
    turn.drag(dx);
  });
  const end = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    if (pointer.held) turn.release(e.type === "pointerup");
    pointer = null;
  };
  on<PointerEvent>("pointerup", end);
  on<PointerEvent>("pointercancel", end);
  on<PointerEvent>("lostpointercapture", end);
  on<WheelEvent>("wheel", (e) => {
    const sideways = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (!sideways || (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(sideways))) return;
    e.preventDefault();
    turn.grab();
    turn.drag(-sideways * (e.deltaMode === 1 ? 16 : 1) * 0.6);
    turn.release(false);
  }, { passive: false });

  return () => off.forEach((f) => f());
}
