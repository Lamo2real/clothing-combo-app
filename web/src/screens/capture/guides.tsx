// A thin outline to lay the piece inside. Drawn here, 300 by 400, and only a guide: nothing is cropped to it.
import type { Kind, Side } from "./drafts";

const OUTLINES: Record<Kind, string> = {
  top: "M112 80 Q150 100 188 80 L232 96 L268 190 L236 204 L214 160 L214 320 L86 320 L86 160 L64 204 L32 190 L68 96 Z",
  jacket: "M115 66 L150 150 L185 66 L232 84 L270 300 L236 308 L212 160 L214 334 L86 334 L88 160 L64 308 L30 300 L68 84 Z M150 150 L150 334",
  trousers: "M96 50 L204 50 L226 350 L172 352 L150 150 L128 352 L74 350 Z M96 68 L204 68",
  shoes: "M62 96 Q96 82 128 100 L134 250 Q136 316 100 318 Q62 318 60 268 Z M172 100 Q204 82 238 96 L240 268 Q238 318 200 318 Q164 316 166 250 Z",
  other: "M70 90 H230 Q240 90 240 100 V300 Q240 310 230 310 H70 Q60 310 60 300 V100 Q60 90 70 90 Z",
};
const SHOE_SIDE = "M40 250 L48 176 Q82 168 112 192 Q170 206 236 218 Q268 228 262 252 Z M40 250 H262";

export function Guide({ kind, side }: { kind: Kind; side: Side }) {
  return (
    <svg className="cam__guide" viewBox="0 0 300 400" aria-hidden="true">
      <path d={side === "side" ? SHOE_SIDE : OUTLINES[kind]} />
    </svg>
  );
}
