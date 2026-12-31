// How the figure turns: drag with a little inertia, eased button turns, and the 30 degree swing of
// next and back. No three.js and no clock of its own, so it can be tested.

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const easeBoth = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const DEG_PER_PX = 0.45;
/** Inertia: the speed falls to 37 % in this many milliseconds. */
const COAST = 280;
const MAX_SPEED = 0.72; // degrees per millisecond
const EASE_MS = 320;

/** The turn the user chose, in degrees about the vertical axis. */
export class Turntable {
  yaw: number;
  private held = false;
  private speed = 0;
  private ease: { from: number; to: number; t: number } | null = null;
  private trail: [time: number, yaw: number][] = [];

  constructor(yaw = 0) {
    this.yaw = yaw;
  }
  get moving() {
    return !this.held && (this.speed !== 0 || this.ease !== null);
  }
  /** Under a finger, coasting or easing: the figure is not at rest. */
  get busy() {
    return this.held || this.moving;
  }
  grab(now: number) {
    this.held = true;
    this.speed = 0;
    this.ease = null;
    this.trail = [[now, this.yaw]];
  }
  drag(px: number, now: number) {
    if (!this.held) return;
    this.yaw += px * DEG_PER_PX;
    this.trail.push([now, this.yaw]);
    while (this.trail.length > 2 && now - this.trail[0]![0] > 100) this.trail.shift();
  }
  release(now: number, inertia: boolean) {
    if (!this.held) return;
    this.held = false;
    const first = this.trail[0]!, last = this.trail[this.trail.length - 1]!;
    // A finger that rested before lifting has no momentum.
    const fresh = now - last[0] < 80 && last[0] > first[0];
    this.speed = inertia && fresh ? clamp((last[1] - first[1]) / (last[0] - first[0]), -MAX_SPEED, MAX_SPEED) : 0;
  }
  /** Where the turn will end up once it has settled. */
  get target() {
    return this.ease ? this.ease.to : this.yaw;
  }
  turnTo(degrees: number, instant: boolean) {
    this.held = false;
    this.speed = 0;
    if (instant) {
      this.yaw = degrees;
      this.ease = null;
    } else this.ease = { from: this.yaw, to: degrees, t: 0 };
  }
  rotateBy(degrees: number, instant: boolean) {
    this.turnTo(this.target + degrees, instant);
  }
  /** The nearest way round to a view given in degrees. */
  faceTo(degrees: number, instant: boolean) {
    const delta = ((((degrees - this.yaw) % 360) + 540) % 360) - 180;
    this.turnTo(this.yaw + delta, instant);
  }
  step(dt: number) {
    if (this.held) return;
    if (this.ease) {
      this.ease.t = Math.min(1, this.ease.t + dt / EASE_MS);
      const e = 1 - (1 - this.ease.t) ** 3;
      this.yaw = this.ease.from + (this.ease.to - this.ease.from) * e;
      if (this.ease.t === 1) this.ease = null;
    } else if (this.speed) {
      this.yaw += this.speed * dt;
      this.speed *= Math.exp(-dt / COAST);
      if (Math.abs(this.speed) < 0.008) this.speed = 0;
    }
  }
  /** Jump to the end of whatever is moving. */
  settle() {
    if (this.ease) this.yaw = this.ease.to;
    this.ease = null;
    this.speed = 0;
    this.held = false;
  }
}

export const SWING_DEGREES = 30;
/** Time to turn out, and the moment the clothes change: halfway through it. */
const OUT_MS = 120;
export const SWAP_AFTER_MS = OUT_MS / 2;
// spring-soft of the motion tokens: stiffness 170, damping 24, mass 1.
const STIFFNESS = 170;
const DAMPING = 24;

/** Next turns 30 degrees one way and springs home, back the other: the pose the user chose is kept. */
export class Swing {
  offset = 0;
  private speed = 0;
  private from = 0;
  private dir: -1 | 1 = 1;
  private out = -1;
  active = false;

  start(direction: -1 | 1) {
    this.from = this.offset;
    this.dir = direction;
    this.out = 0;
    this.speed = 0;
    this.active = true;
  }
  get direction() {
    return this.dir;
  }
  step(dt: number) {
    if (!this.active) return;
    let left = dt;
    if (this.out >= 0) {
      const used = Math.min(left, OUT_MS - this.out);
      this.out += used;
      left -= used;
      const t = this.out / OUT_MS;
      this.offset = this.from + (this.dir * SWING_DEGREES - this.from) * t * t * (3 - 2 * t);
      if (this.out >= OUT_MS) this.out = -1;
    }
    while (left > 0 && this.out < 0) {
      const h = Math.min(4, left) / 1000;
      left -= 4;
      this.speed += (-STIFFNESS * this.offset - DAMPING * this.speed) * h;
      this.offset += this.speed * h;
    }
    if (this.out < 0 && Math.abs(this.offset) < 0.08 && Math.abs(this.speed) < 1) this.stop();
  }
  stop() {
    this.offset = 0;
    this.speed = 0;
    this.out = -1;
    this.active = false;
  }
}
