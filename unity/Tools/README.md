# Bodies and movement

`bodies.bytes`, `motion.bytes` and `Textures/` in `Assets/Match/Resources` are built from free sources by the scripts here.

| What | Source | Licence |
| --- | --- | --- |
| Base body, body shapes, bone weights | github.com/makehumancommunity/makehuman, `makehuman/data` | CC0 |
| Low-poly body, eyes, brows, hair, suit, shoes, skins | MakeHuman community 1.2.0 release, `data` folder inside the Windows installer (download.tuxfamily.org/makehuman/releases, open it with 7-Zip) | CC0 |
| Movement | CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu, as BVH by Bruce Hahne (github.com/una-dinosauria/cmu-mocap) | Free for any use, including commercial |

    python3 build_bodies.py <makehuman repo data> <release data> <out>
    python3 build_motion.py <folder of .bvh files> <out>/bodies.bytes <out>

The jersey, shorts and piping are cut from the body mesh by `build_bodies.py`. The file layouts are read by
`Assets/Match/Motion/BodyData.cs` and `MotionData.cs`; `body.js` reads bodies for the browser.

The CMU data was created with funding from NSF EIA-0196217.
