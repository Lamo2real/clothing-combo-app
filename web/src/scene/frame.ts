// The camera of visual-direction.md section 3: an 85 mm portrait lens, level, framed above the sheet.

export const FOV = 24;
export type Area = "full" | "torso" | "legs" | "feet";

export interface Pose {
  /** Height the camera looks at. */
  y: number;
  /** Height of the camera. */
  eye: number;
  distance: number;
}

/** `width` is what must still fit across a narrow frame. */
const AREAS: Record<Area, Pose & { width: number }> = {
  full: { y: 0.98, eye: 1.05, distance: 5.3, width: 0.94 },
  torso: { y: 1.3, eye: 1.4, distance: 2.8, width: 0.78 },
  legs: { y: 0.6, eye: 0.86, distance: 3.1, width: 0.62 },
  feet: { y: 0.11, eye: 0.68, distance: 1.7, width: 0.56 },
};

export function poseFor(area: Area, aspect: number): Pose {
  const { y, eye, distance, width } = AREAS[area];
  const needed = width / (2 * Math.tan((FOV * Math.PI) / 360) * Math.max(0.2, aspect));
  const d = Math.max(distance, needed);
  return { y, eye: y + ((eye - y) * d) / distance, distance: d };
}

export const mixPose = (a: Pose, b: Pose, t: number): Pose => ({
  y: a.y + (b.y - a.y) * t,
  eye: a.eye + (b.eye - a.eye) * t,
  distance: a.distance + (b.distance - a.distance) * t,
});

/**
 * With the bottom `inset` of the canvas covered, the picture is framed in what is left and simply goes
 * on below it: a shifted view, not a tilted camera. These are the arguments of setViewOffset.
 */
export function viewWindow(width: number, height: number, inset: number) {
  const visible = Math.max(height - Math.max(0, inset), height * 0.4);
  return { fullWidth: width, fullHeight: visible, x: 0, y: 0, width, height, aspect: width / visible };
}
