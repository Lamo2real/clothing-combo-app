// Our own set, drawn by hand: 24 px grid, 1.75 round line, outline; filled when on or current.

const PATHS = {
  // A shirt: what to wear today.
  today: "M9 4 4.5 6l-1.75 4.5L6 12v8h12v-8l3.25-1.5L19.500 6 15 4c-.4 1.5-1.5 2.5-3 2.500S9.400 5.500 9 4z",
  wardrobe: "M12 9v-.7a2.400 2.400 0 1 0-2.400-2.400M12 9l8.600 6.400c1 .8.500 2.600-.9 2.600H4.300c-1.4 0-1.9-1.8-.9-2.6z",
  add: "M8 3.500h8A4.500 4.500 0 0 1 20.500 8v8a4.500 4.500 0 0 1-4.500 4.500H8A4.500 4.500 0 0 1 3.500 16V8A4.500 4.500 0 0 1 8 3.500zM12 8v8M8 12h8",
  account: "M15.750 8a3.750 3.750 0 1 1-7.500 0a3.750 3.750 0 1 1 7.500 0zM4.500 20c0-3.700 3.300-6 7.500-6s7.500 2.300 7.500 6z",
  heart: "M12 19.500C5.500 15.600 3.500 12.200 4.200 9.100 5 5.700 9.600 4.800 12 8c2.400-3.200 7-2.300 7.800 1.100.7 3.100-1.3 6.500-7.8 10.4z",
  bookmark: "M7 4.500h10V20l-5-3.800L7 20z",
  up: "M6.500 14.500 12 9l5.500 5.500",
  down: "M6.500 9.500 12 15l5.500-5.500",
  back: "M14.500 5.500 8 12l6.500 6.500",
  next: "M9.500 5.500 16 12l-6.500 6.500",
  close: "M6.500 6.500l11 11M17.500 6.500l-11 11",
  check: "M5 12.800 9.600 17 19 7.500",
  plus: "M12 5v14M5 12h14",
  more: "M5 11v2M12 11v2M19 11v2",
  // Turn the figure around: an orbit about an upright axis.
  turn: "M12 3.500v7.500M15.500 9.200c2.700.6 4.500 1.800 4.500 3.300 0 2-3.600 3.500-8 3.500s-8-1.500-8-3.500c0-1.500 1.800-2.700 4.500-3.300M10 13.500l2.500 2.500-2.5 2.5M12 19.500V21",
  pin: "M12 20.500s6.500-5.800 6.500-10.500a6.500 6.500 0 0 0-13 0c0 4.700 6.500 10.500 6.500 10.500zM14.300 10a2.300 2.300 0 1 1-4.6 0a2.3 2.3 0 1 1 4.6 0",
  calendar: "M5 6h14v13.500H5zM5 10.500h14M8.500 3.500V7M15.500 3.500V7",
  document: "M6.500 3.500h7.500l3.500 3.500v13.500h-11zM13.500 3.500v4h4M9 12h6M9 15.500h6",
  vibrate: "M8.500 4.500h7v15h-7zM4.500 8.500v7M19.500 8.500v7",
  rotateLeft: "M5.200 9.500a7.300 7.300 0 1 1-.2 4.500M5 5v4.800h4.800",
  rotateRight: "M18.800 9.500a7.300 7.300 0 1 0 .2 4.500M19 5v4.800h-4.800",
  // A tub with water: in the wash.
  wash: "M3 8c1.500 0 1.5 1.500 3 1.5S7.500 8 9 8s1.5 1.500 3 1.5S13.500 8 15 8s1.5 1.500 3 1.500S19.500 8 21 8M4.500 10l1.700 9h11.600l1.7-9",
  thumbDown: "M4 4.500v9M7.500 4.500h9.200a2 2 0 0 1 2 1.600l1.2 6a2 2 0 0 1-2 2.400H14l.5 3.200a2 2 0 0 1-3.800 1.2L7.500 13.500z",
  trash: "M5 7h14M10 7V5h4v2M7 7l.8 12.500h8.400L17 7M10.200 10.500V16M13.800 10.500V16",
  edit: "M5 19l.8-3.700 9.700-9.700a2 2 0 0 1 2.900 2.900l-9.7 9.700zM13.800 7.300l2.900 2.9",
  camera: "M4 8.500A1.500 1.500 0 0 1 5.500 7H8l1.500-2h5L16 7h2.500A1.500 1.500 0 0 1 20 8.500V18a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18zM15.200 13a3.200 3.200 0 1 1-6.4 0a3.200 3.200 0 1 1 6.4 0",
  photos: "M4 6.500A1.500 1.500 0 0 1 5.500 5h13A1.500 1.500 0 0 1 20 6.500v11a1.500 1.500 0 0 1-1.5 1.500h-13A1.500 1.500 0 0 1 4 17.500zM4.500 17l5-5 4 4 2.500-2.500 3.500 3.500M16.300 9a1.200 1.200 0 1 1-2.4 0a1.200 1.200 0 1 1 2.4 0",
  search: "M17 10.800a6.200 6.200 0 1 1-12.4 0a6.200 6.200 0 1 1 12.4 0M15.400 15.400 20 20",
  select: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 12.300l2.800 2.700L16 9.500",
  sort: "M7.500 5v14M4.500 16l3 3 3-3M16.500 19V5M13.500 8l3-3 3 3",
  filter: "M4.500 7h15M7.500 12h9M10.500 17h3",
  settings: "M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4",
  sun: "M16 12a4 4 0 1 1-8 0a4 4 0 1 1 8 0M12 3v2.200M12 18.800V21M3 12h2.200M18.800 12H21M5.600 5.600l1.600 1.6M16.800 16.800l1.6 1.6M5.600 18.400l1.600-1.6M16.800 7.200l1.6-1.6",
  rain: "M7 14.500a4 4 0 0 1-.4-8 5.500 5.500 0 0 1 10.700 1A3.500 3.500 0 0 1 17 14.500zM8.500 17.500l-1 2.500M13 17.500 12 20M17.500 17.500l-1 2.500",
  undo: "M9 6l-4.500 4.500L9 15M5 10.500h9a5 5 0 0 1 0 10h-2",
  retry: "M19 12a7 7 0 1 1-2.1-5M17.500 3.500v4h-4",
  alert: "M12 4.500l9 15H3zM12 10v4.500M12 17.200v.1",
  info: "M20.500 12a8.500 8.500 0 1 1-17 0a8.500 8.500 0 1 1 17 0zM12 11v5.500M12 7.700v.1",
  eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
  eyeOff: "M9.500 6a9 9 0 0 1 2.5-.5c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-2.400 3.2M6.200 7.500A16 16 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-.9M4 4l16 16",
  download: "M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 19.500h14",
  logout: "M10 4.500H5.500v15H10M15 8l4 4-4 4M19 12H9",
  link: "M10 14l4-4M8.500 11 6 13.500a3.200 3.200 0 0 0 4.500 4.500l2.500-2.500M15.500 13 18 10.500A3.200 3.200 0 0 0 13.500 6L11 8.500",
  soundOn: "M4 9.500h3.500l4.500-4v13l-4.500-4H4zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11",
  soundOff: "M4 9.500h3.500l4.500-4v13l-4.500-4H4zM15.500 9.500l5 5M20.500 9.500l-5 5",
} as const;

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

/** A hanger cannot be filled and stay a hanger: when on, its line is heavy instead. */
const HEAVY: Partial<Record<IconName, number>> = { wardrobe: 2.75 };
/** A line cut out of the filled shape, in the page's colour. */
const CUT: Partial<Record<IconName, [shape: string, cut: string]>> = {
  add: ["M8 3.500h8A4.500 4.500 0 0 1 20.500 8v8a4.500 4.500 0 0 1-4.5 4.500H8A4.500 4.500 0 0 1 3.500 16V8A4.500 4.500 0 0 1 8 3.500z", "M12 8v8M8 12h8"],
};

export function Icon({ name, size = 24, filled }: { name: IconName; size?: number; filled?: boolean }) {
  const heavy = filled ? HEAVY[name] : undefined;
  const cut = filled ? CUT[name] : undefined;
  return (
    <svg
      className={`icon icon--${name}${filled ? " icon--on" : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled && !heavy && !cut ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={heavy ?? 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {cut ? (
        <>
          <path d={cut[0]} fill="currentColor" />
          <path d={cut[1]} stroke="var(--bg)" />
        </>
      ) : <path d={PATHS[name]} />}
    </svg>
  );
}
