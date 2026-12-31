// Quiet synthesised sounds and short vibrations, each with its own switch. A bonus only: nothing depends on them
// (iPhones do not vibrate at all).

const switches = { sounds: true, haptics: true };
export function setFeedback(next: { sounds: boolean; haptics: boolean }): void {
  switches.sounds = next.sounds;
  switches.haptics = next.haptics;
}

let audio: AudioContext | null = null;
const canSound = () => switches.sounds && typeof AudioContext === "function";

/**
 * Opening the audio device can take over a tenth of a second, so it never happens inside a tap: it is made while the
 * app is idle, where it waits silently until the first tap resumes it.
 */
function create(): AudioContext | null {
  return canSound() ? (audio ??= new AudioContext()) : null;
}

/** Runs `use` with the audio context. If there is none yet, it is made once the tap has been answered. */
function withAudio(play: (ctx: AudioContext) => void): void {
  // Before the first tap a browser refuses to start audio.
  if (!canSound() || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
  if (!audio) return void setTimeout(() => {
    const made = create();
    if (made) play(made);
  });
  if (audio.state === "suspended") void audio.resume();
  play(audio);
}

function note(ctx: AudioContext, frequency: number, delay: number, length: number, volume: number): void {
  const start = ctx.currentTime + delay;
  const tone = ctx.createOscillator();
  const gain = ctx.createGain();
  tone.type = "sine";
  tone.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  tone.connect(gain).connect(ctx.destination);
  tone.start(start);
  tone.stop(start + length + 0.02);
}

export function tapSound(): void {
  withAudio((ctx) => note(ctx, 420, 0, 0.05, 0.035));
}

export function successSound(): void {
  withAudio((ctx) => {
    note(ctx, 523.25, 0, 0.16, 0.05);
    note(ctx, 783.99, 0.09, 0.28, 0.05);
  });
}

const PATTERNS = { step: 10, wear: [12, 40, 18], captured: 20, uploaded: [10, 60, 10], error: 30 };
export function haptic(kind: keyof typeof PATTERNS): void {
  if (switches.haptics && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(PATTERNS[kind]);
}

/** A tap sound for every working control. data-sound="off" opts out (the control plays its own). */
export function installTapSound(root: Document = document): () => void {
  const click = (e: Event) => {
    const el = e.target instanceof Element ? e.target.closest("button, a[href], label.check, [data-sound]") : null;
    if (el && el.getAttribute("data-sound") !== "off" && !el.matches(":disabled, [aria-disabled='true']")) tapSound();
  };
  root.addEventListener("click", click, true);
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => void create(), { timeout: 3000 });
  else setTimeout(create, 1000);
  return () => root.removeEventListener("click", click, true);
}
