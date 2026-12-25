# Bodies and movement

`bodies.bytes`, `motion.bytes` and `Textures/` in `Assets/Match/Resources` are built from free sources by the scripts here.

| What | Source | Licence |
| --- | --- | --- |
| Base body, body shapes, bone weights | github.com/makehumancommunity/makehuman, `makehuman/data` | CC0 |
| Low-poly body, eyes, brows, hair, suit, shoes, skins | MakeHuman community 1.2.0 release, `data` folder inside the Windows installer (download.tuxfamily.org/makehuman/releases, open it with 7-Zip) | CC0 |
| Movement | CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu, as BVH by Bruce Hahne (github.com/una-dinosauria/cmu-mocap) | Free for any use, including commercial |
| Lettering on jerseys, floor and scoreboard | Inter, github.com/rsms/inter | SIL Open Font License 1.1 |

    python3 build_bodies.py <makehuman repo data> <release data> <out>
    python3 build_motion.py <folder of .bvh files> <out>/bodies.bytes <out>

`build_show.py` makes the lettering (`letters.bytes`) and the wood grain (`wood.png`). `build_crowd.py` makes sixteen fans in six poses from MakeHuman data (CC0) and `crowd.html` draws them into `crowd.png` and `crowd_mask.png` (where the shirt takes the team colour). Save them at 4096x2048 and 1024x512: Unity only compresses sides that are powers of two.

The jersey, shorts and piping are cut from the body mesh by `build_bodies.py`. The file layouts are read by
`Assets/Match/Motion/BodyData.cs` and `MotionData.cs`; `body.js` reads bodies for the browser.

The CMU data was created with funding from NSF EIA-0196217.

`lighten_people.py` writes `people_light.bytes`: fewer triangles for the wide view, shadows and reflections. Run it again
whenever `build_people.py` has made a new `people.bytes`, because its lists point at that file's corners.
