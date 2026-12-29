# 3D players

`data/players/` holds the one body every player is made from. The game shapes it into each man from his look
(`GM.core.lookOf` in `src/core/appearance.js`), which depends on his id, country, position, size and age.

## Rebuilding the files

You only need this to change the body, the uniform or the skins. It takes about a minute and a half, most of it for the cloth.

    pip install numpy scipy pillow trimesh embreex
    python3 build_players.py <MakeHuman 1.2.0 data folder> ../../data/players

Then raise `EDITION` in `src/figure/photos.js`, or the game keeps showing the pictures it already took.

- `build_players.py`: puts it all together.
- `drape.py`: hangs the jersey and the shorts on the body as real cloth, so they fold where cloth would.
- `shoes.py`: draws the basketball shoes, laces and all: a plain pair and one for each brand in `src/data/shoeData.js`, for the menus
  and the match. Run it alone after changing a mark or a panel: `python3 shoes.py ../../data/players/textures ../../unity/Assets/Match/Resources/Textures`.
  The brands are our own; don't draw real ones.
- `genes.json`: what each build, face gene, sign of age and mood is mixed from.
- `players.bin`: `BMPLAY1`, the length of a JSON header, the header, then the numbers it points to.
- `textures/`: skins stored as the difference from the man's own tone, so one set fits every tone.

## The sculpt

The MakeHuman body is smooth and soft, so its shape, muscles and hands come from a detailed sculpt: the realistic male body of
Blender Studio's Human Base Meshes v1.4.1 (CC0, https://www.blender.org/download/demo-files/). Only two results are kept here:

- `sculpt.npz`: how far each of the 19,158 body points moves. `build_players.py` adds it. Big joints never move, so recordings fit as before.
- `sculpt_relief.png`: slopes (red, green) and hollows (blue) of the sculpt, plus skin creases and veins, on the skin sheet. One hand stands
  for both, larger, at (1351, 600). The menus read it as `relief.webp`, the match as `people_relief.png`.

The scripts in `sculpt/` made them, in this order: `dump_mh.py` (our body out of its files; the sculpt was exported from Blender by hand), `fit.py` (poses our body
onto the sculpt, settles it and takes the pose out again; needs PyTorch), `uvs.py`, `bake.py`, `compose.py` and `pack.py`. They read and write
folders next to their own, `data/` and `out/`, and are kept as a record of how it was done; you need them only to change the sculpt.

Body types (lanky, normal, buff, stocky) are `PHYSIQUES` in `src/core/appearance.js`; `look.cut` is how clearly muscles show.

## The scan

Hands, forearms, face, ears and neck are a real man's: the free sample scan of Ten24 (https://ten24.info/sample-scan/), "free to use" for commercial and personal work, with a credit wherever it is used. The credit is on the opening screen and in Settings (`CREDITS` in `src/ui/front.js`) and must stay. The scan itself (2 GB) is not in the repo. He wears a sweater, so there are no upper arms.

`scan/` made it:
- Hands and forearms: `load.py` (each OBJ into numbers), `tips.py`, `fit.py` (poses our left hand like his, lets the skin settle on it, takes the pose out; 0.18 mm off on average), `bake.py` (his colour and fine shape on our skin sheet), `pack.py` (into `sculpt.npz`, `sculpt_relief.png`, `hand_skin.png` and `arm_skin.png`). It starts from the sculpt's own `sculpt.npz` and `sculpt_relief.png`, saved as `sculpt-old.npz` and `relief-old.png` (they are in git at 41c6662). The right side is the left one mirrored.
- Head, ears and neck: `head_fit.py` (non-rigid ICP fitting above the sweater collar with inner-cavity masking and lip/eyelid stiffness; 0.496 mm mean / 0.285 mm median residual), `head_bake.py` (16K pore/crease slopes, Laplacian hollows, and hair-scrubbed de-lit skin ratios into `head_relief.png` `752x1408` and `head_skin.png` `1504x1408` matching `CROP = (1296, 352, 2048, 1760)`, kept separate from `sculpt_relief.png` because the hand relief slot occupies `(1351, 600)` inside the same UV box).
- Athletic anatomy: `athletic_pack.py` layers subtle symmetric Ten24 neck/ear/jawline anatomy (leaving cranium and identity zones untouched) plus Apache-2.0 NAVER LABS Europe `Anny` / MPFB2 lean athletic limb shapes (deltoids, arms, quads, calves, knees) onto `sculpt.npz` without shifting major skeleton joints.

The skin pictures hold light skin on the left and dark on the right, as ratios to his own tone: darker people get less of his pink, lighter palms and lighter nails. After any change to the hand's shape run `scan/joints.py` and copy its numbers into `unity/Assets/Match/Motion/Hands.cs`, or fingers tear when they bend.

## Real proportions

The body everything is cut on (`builds` and `athletic` in genes.json) is broader than any player. The `real` section says what each build becomes on a person: about 0.4 of the training, narrower shoulders and wrists, larger hands. Aim, for a player of 2 m: upper arm 36 cm round (42 for the strongest), forearm 32, wrist 19, calf 39, 41 to 43 cm between the shoulder joints, hand 22 cm long. The clothes stay cut on the old body and follow the shapes.

## The coach's clothes

`build_wardrobe.py` cuts the suit, the shirt with slacks, the zip-neck top and the dress shoes on the same body, and writes
`data/players/wardrobe.bin` and `textures/wear_*.webp`. It runs `build_players.py` first, so run it again after the body changes:

    python3 build_wardrobe.py <MakeHuman 1.2.0 data folder> ../../data/players

The pictures hold amounts, not colours: light and shade in red, the tie or zip in green, the shirt or collar strip in blue.
`src/figure/wardrobe.js` hangs the clothes on a shaped body and dyes them.
`unity/Tools/build_people.py` takes the same clothes into the match, so a coach wears one outfit all night.

## Source and licence

Body, face shapes, skins, eyes, brows, lashes, hair cards, socks and the coach's clothes come from the MakeHuman community release 1.2.0.
Every asset used here was released as CC0 in September 2020 (the notice is at the top of each `.mhclo` and `.mhmat` file).
The jersey, shorts, shoes, short hair, beards, braids, locs and headband are made by this script and by `src/figure/`.
https://static.makehumancommunity.org/about/license.html

The sculpted body and hands come from Blender Studio's Human Base Meshes, released as CC0.
