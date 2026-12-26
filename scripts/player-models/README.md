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

## The coach's clothes

`build_wardrobe.py` cuts the suit, the shirt with slacks, the zip-neck top and the dress shoes on the same body, and writes
`data/players/wardrobe.bin` and `textures/wear_*.webp`. It runs `build_players.py` first, so run it again after the body changes:

    python3 build_wardrobe.py <MakeHuman 1.2.0 data folder> ../../data/players

The pictures hold amounts, not colours: light and shade in red, the tie or zip in green, the shirt or collar strip in blue.
`src/figure/wardrobe.js` hangs the clothes on a shaped body and dyes them.

## Source and licence

Body, face shapes, skins, eyes, brows, lashes, hair cards, socks and the coach's clothes come from the MakeHuman community release 1.2.0.
Every asset used here was released as CC0 in September 2020 (the notice is at the top of each `.mhclo` and `.mhmat` file).
The jersey, shorts, shoes, short hair, beards, braids, locs and headband are made by this script and by `src/figure/`.
https://static.makehumancommunity.org/about/license.html
