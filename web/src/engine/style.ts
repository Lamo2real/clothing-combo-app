// What OutfitContext.style changes. A style only changes which of the passing outfits come first and whether a
// tie is put on: the hard rules (H13 included, on the occasion's own target), the score of style.md section 4
// and the preferences of prefer.ts are the same for every style, so no style can let a clash through.
import type { StyleId } from "../shared/types";

export interface StyleRules {
  /** Added to the occasion's formality target (style.md section 7) to get what the style aims for. */
  shift: number;
  /** Ranking points lost per point of formality further than FORMALITY_SLACK from that aim. */
  pull: number;
  /** A tie at work. An event has one in every style. */
  workTie: boolean;
  /** Ranking points for any jacket at work. */
  workJacket: number;
  /** Ranking points per piece of a subcategory. */
  pieces: Readonly<Record<string, number>>;
}

export const FORMALITY_SLACK = 0.25;

// All numbers are design choices, to tune against the owner's reactions.
//
//                                  old-money   smart-casual   relaxed-tailoring
//   formality shift                     0          -0.6             -0.25
//   pull to the aim (per point)         0            8                 6
//   tie at work                        yes          no                no
//   any jacket at work                   4           2                 4
//   suit jacket / suit trousers        0 / 0      -6 / -3          -4 / 0
//   sport coat, unstructured blazer     0            0                +5
//   casual suit / linen suit jacket     0            0                +5
//   dress shirt / oxford shirt          0          -3 / 0           -3 / 0
//   knit polo, long-sleeve knit polo    0           +2                +3
//   fine knit sweater                   0            0                +2
//   overshirt                           0           +4                 0
//   jeans / chinos                    0 / 0       +4 / +2             0
//   casual suit / linen trousers        0            0                +2
//   sneakers / suede chukka           0 / 0       +4 / +2             0
//   loafers, leather or suede           0           +1                +3
//
// An event keeps its dress code: there every style ranks and ties as old-money does.
export const STYLES: Readonly<Record<StyleId, StyleRules>> = {
  "old-money": { shift: 0, pull: 0, workTie: true, workJacket: 4, pieces: {} },
  "smart-casual": {
    shift: -0.6, pull: 8, workTie: false, workJacket: 2,
    pieces: {
      "suit jacket": -6, "suit trousers": -3, "dress shirt": -3, "knit polo": 2, "long-sleeve knit polo": 2,
      overshirt: 4, jeans: 4, chinos: 2, "minimal leather sneakers": 4, "suede chukka": 2,
      "leather loafers": 1, "suede loafers": 1,
    },
  },
  "relaxed-tailoring": {
    shift: -0.25, pull: 6, workTie: false, workJacket: 4,
    pieces: {
      "suit jacket": -4, "sport coat": 5, "unstructured blazer": 5, "casual suit jacket": 5, "linen suit jacket": 5,
      "dress shirt": -3, "knit polo": 3, "long-sleeve knit polo": 3, "fine knit sweater": 2,
      "casual suit trousers": 2, "linen trousers": 2, "leather loafers": 3, "suede loafers": 3,
    },
  },
};
