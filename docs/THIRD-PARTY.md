# Third-party assets

What in this repository comes from others, under which licence, and what was made from it. Raw model files are never
committed; only small files derived from them.

## Fonts

None: the app uses the fonts already on the device.

## MakeHuman packs

All from the MakeHuman community (<https://static.makehumancommunity.org>): the system assets and the packs `suits01`,
`shirts01`, `pants01` and `shoes01`. The pack lists mark every asset CC0 1.0 except one, `culturalibre_heroine_boots_4`
in `shoes01`, which is CC BY: do not use it without adding its attribution. Some files of other assets in `pants01`,
`shirts01` and `shoes01` still carry an AGPL3 line in their headers although the pack lists say CC0: check a file's own
header before deriving from it. None of the files named below has that line.

## Mannequin

| Derived file | Made by | From |
|---|---|---|
| `web/src/scene/body-mesh.bin` | `scripts/build-mannequin.mjs` | system assets `proxymeshes/male_generic` (Data Collection AB, Joel Palmius, Jonas Hauquier). CC0 1.0. |

The owner approved these packs on 2026-12-31.

## Shoes

| Derived file | Made by | From |
|---|---|---|
| `web/src/scene/templates/shoe-last.ts` | `scripts/build-shoes.mjs` | system assets `shoes01` and `shoes03` (Data Collection AB, Joel Palmius, Jonas Hauquier); `toigo_ankle_boots_male` from pack `shoes01` (MargaretToigo, "MRT"). All CC0 1.0. |

## Garment shapes

| Derived file | Made by | From |
|---|---|---|
| `web/src/scene/templates/folds.ts` | `scripts/build-folds.mjs` | system assets `male_casualsuit01` (with its normal map) and `male_elegantsuit01`; `toigo_male_suit_3` and `toigo_male_double-breasted_suit` (pack `suits01`), `toigo_fisherman_sweater` (`shirts01`) and `toigo_wool_pants` (`pants01`), all by MargaretToigo ("MRT"); `namuhekam_male_polo_shirt` (`shirts01`, Namuhekam). All CC0 1.0. |
