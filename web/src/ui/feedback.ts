// Click sounds and short vibrations, each with its own switch. "Screen Tap" answers a press and "Double Buzz" one that
// fails, made with Web Audio (no files). One sound an action. A bonus only: nothing depends on them (iPhones do not
// vibrate at all), and an audio error never reaches the app.

const switches = { sounds: true, haptics: true };
export function setFeedback(next: { sounds: boolean; haptics: boolean }): void {
  switches.sounds = next.sounds;
  switches.haptics = next.haptics;
  if (!next.sounds) hush();
}

type SoundName = "success" | "error";
/** A tone, or noise through a band-pass filter at `freq` of width `q`; start and length in seconds, peak gain. */
export interface Layer { wave: "sine" | "square" | "noise"; freq: number; q?: number; start: number; dur: number; gain: number }

export const RECIPES: Record<SoundName, readonly Layer[]> = {
  // Screen Tap
  success: [
    { wave: "sine", freq: 1200, start: 0, dur: 0.035, gain: 0.5 },
    { wave: "noise", freq: 3000, q: 2, start: 0, dur: 0.012, gain: 0.3 },
  ],
  // Double Buzz
  error: [
    { wave: "square", freq: 150, start: 0, dur: 0.08, gain: 0.3 },
    { wave: "square", freq: 150, start: 0.11, dur: 0.1, gain: 0.3 },
  ],
};

const VOLUME = 0.7 ** 2;
/** A sound starts this long (s) after it is asked for, so a press that fails straight away can take its tap back. */
const LEAD = 0.02;
const THROTTLE_MS = 60;
const STRAIGHT_AWAY_MS = 100;
const SAME_ACTION_MS = 2000;
/** A button and a message can report the same failure. */
const SAME_FAIL_MS = 500;

const now = () => performance.now();
const activated = () => navigator.userActivation?.hasBeenActive !== false;

let audio: AudioContext | null = null;
let gestureAt = -Infinity;
const lastAt: Partial<Record<SoundName, number>> = {};
/** The sound that began last, so a failure can take its place. */
let latest: { name: SoundName; at: number; stop(): void } | null = null;
/** When a click or a failure was heard, until the next press. */
let heardAt: number | null = null;
let failedAt: number | null = null;

const canSound = () => switches.sounds && typeof AudioContext === "function";

function hush(): void {
  latest?.stop();
  latest = null;
}

/**
 * Opening the audio device can take over a tenth of a second, so it never happens inside a tap: it is made while the
 * app is idle, where it waits silently until the first gesture resumes it.
 */
function create(): AudioContext | null {
  if (!canSound()) return null;
  try {
    if (!audio) {
      // On iPhone: mix with the person's music instead of stopping it, and follow the silent switch.
      const { audioSession } = navigator as { audioSession?: { type: string } };
      if (audioSession) audioSession.type = "ambient";
      audio = new AudioContext();
    }
    return audio;
  } catch {
    return null;
  }
}

function resume(ctx: AudioContext): void {
  // Not only "suspended": after a call an iPhone leaves it "interrupted".
  if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume()?.catch(() => {});
}

/** iOS only lets audio start inside a gesture. */
function unlock(): void {
  gestureAt = now();
  if (!canSound() || !activated()) return;
  try {
    if (audio) resume(audio);
    else setTimeout(create);
  } catch {
    // Sound never breaks the app.
  }
}

function source(ctx: AudioContext, layer: Layer, start: number, out: AudioNode): AudioScheduledSourceNode {
  if (layer.wave !== "noise") {
    const tone = ctx.createOscillator();
    tone.type = layer.wave;
    tone.frequency.setValueAtTime(layer.freq, start);
    tone.connect(out);
    return tone;
  }
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * layer.dur), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = layer.freq;
  band.Q.value = layer.q ?? 1;
  noise.connect(band);
  band.connect(out);
  return noise;
}

function render(ctx: AudioContext, name: SoundName): () => void {
  // A context still held back would keep the sound for the next tap: drop it, unless a gesture is just resuming it.
  if (ctx.state !== "running") {
    resume(ctx);
    if (now() - gestureAt > 1000) return () => {};
  }
  const master = ctx.createGain();
  master.gain.value = VOLUME;
  master.connect(ctx.destination);
  const from = ctx.currentTime + LEAD;
  for (const layer of RECIPES[name]) {
    const start = from + layer.start;
    const end = start + layer.dur;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(layer.gain, start + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    envelope.connect(master);
    const sound = source(ctx, layer, start, envelope);
    sound.start(start);
    sound.stop(end + 0.02);
  }
  return () => master.disconnect();
}

/** True when the sound is heard, now or just before. */
function play(name: SoundName): boolean {
  // Before the first gesture a browser refuses to start audio.
  if (!canSound() || !activated()) return false;
  if (now() - (lastAt[name] ?? -Infinity) < THROTTLE_MS) return true;
  lastAt[name] = now();
  const emit = (ctx: AudioContext) => {
    try {
      return render(ctx, name);
    } catch {
      return () => {};
    }
  };
  if (audio) latest = { name, at: now(), stop: emit(audio) };
  else {
    // Made once the tap has been answered.
    let stop = () => {};
    const timer = setTimeout(() => {
      const made = create();
      if (made) stop = emit(made);
    });
    latest = { name, at: now(), stop: () => (clearTimeout(timer), stop()) };
  }
  return true;
}

/** A press on something that works. */
export function tapSound(): void {
  // What failed while the button went down is heard alone.
  if ((failedAt !== null && now() - failedAt < SAME_ACTION_MS) || play("success")) heardAt = now();
}

/** The work succeeded. Quiet when the click that asked for it was heard already. */
export function successSound(): void {
  if (heardAt === null || now() - heardAt >= SAME_ACTION_MS) play("success");
}

/** Something the person did failed or was refused: one Double Buzz and one vibration, however many places report it. */
export function failed(): void {
  if (failedAt !== null && now() - failedAt < SAME_FAIL_MS) return;
  failedAt = now();
  haptic("error");
  if (latest?.name === "success" && now() - latest.at < STRAIGHT_AWAY_MS) hush();
  play("error");
}

const PATTERNS = { success: 10, step: 10, wear: [12, 40, 18], captured: 20, uploaded: [10, 60, 10], error: [14, 50, 14] };
export function haptic(kind: keyof typeof PATTERNS): void {
  if (switches.haptics && activated()) navigator.vibrate?.(PATTERNS[kind]);
}

const PRESSABLE = [
  "[data-press]", "[data-sound]", "button", "a[href]", "summary", "select", "label",
  ...["checkbox", "radio", "button", "submit", "reset", "file", "color"].map((t) => `input[type='${t}']`),
  ...["button", "link", "switch", "checkbox", "radio", "tab", "option", "menuitem"].map((r) => `[role='${r}']`),
].join(",");

/** The control an event is on, if it is one that is pressed. A label counts as the control it belongs to. */
function pressed(target: EventTarget | null): Element | null {
  const el = target instanceof Element ? target.closest(PRESSABLE) : null;
  if (!(el instanceof HTMLLabelElement)) return el;
  if (!el.control?.matches(PRESSABLE)) return null;
  return el.control.matches(":disabled") ? el.control : el;
}

/** Silent: opted out with data-sound="off" (a drag handle), or busy, where a tap does nothing. */
const silent = (el: Element) => el.matches("[data-sound='off'], [aria-busy='true']");

/**
 * The one place presses get their sound, for every control. It hears them before the app does, so an app that then
 * says it failed takes the tap back. A disabled control gets no click, so its press is heard from the pointer.
 */
export function installTapSound(root: Document = document): () => void {
  let off: { el: Element; x: number; y: number } | null = null;
  const newPress = () => {
    heardAt = null;
    failedAt = null;
  };
  const down = (e: PointerEvent) => {
    newPress();
    unlock();
    const el = !e.button && e.target instanceof Element ? e.target.closest(":disabled") : null;
    off = el?.matches(PRESSABLE) && !silent(el) ? { el, x: e.clientX, y: e.clientY } : null;
  };
  const up = (e: PointerEvent) => {
    const same = off && e.target instanceof Element && e.target.closest(":disabled") === off.el;
    if (same && Math.hypot(e.clientX - off!.x, e.clientY - off!.y) < 10) failed();
    off = null;
  };
  const cancel = () => void (off = null);
  const key = () => {
    newPress();
    unlock();
  };
  const click = (e: Event) => {
    const el = pressed(e.target);
    if (!el || silent(el)) return;
    if (el.matches(":disabled") || el.closest("[aria-disabled='true']")) failed();
    else tapSound();
  };
  const change = (e: Event) => {
    if (e.target instanceof HTMLSelectElement) tapSound();
    // A file picked or a photo taken is an action of its own, some time after the click that asked.
    else if (e.target instanceof HTMLInputElement && e.target.type === "file") newPress();
  };
  // A form the app refuses marks its fields; one the browser refuses fires "invalid".
  const submit = (e: Event) => {
    const form = e.target as Element;
    setTimeout(() => form.querySelector("[aria-invalid='true']") && failed(), 40);
  };
  const events: [string, (e: never) => void][] = [
    ["pointerdown", down], ["pointerup", up], ["pointercancel", cancel], ["touchend", unlock], ["keydown", key],
    ["click", click], ["change", change], ["invalid", failed], ["submit", submit],
  ];
  const options = { capture: true, passive: true } as const;
  for (const [type, fn] of events) root.addEventListener(type, fn as EventListener, options);
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => void create(), { timeout: 3000 });
  else setTimeout(create, 1000);
  return () => events.forEach(([type, fn]) => root.removeEventListener(type, fn as EventListener, options));
}
