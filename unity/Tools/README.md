# Bodies and movement

`bodies.bytes`, `motion.bytes` and `Textures/` in `Assets/Match/Resources` are built from free sources by the scripts here.

| What | Source | Licence |
| --- | --- | --- |
| Base body, body shapes, bone weights | github.com/makehumancommunity/makehuman, `makehuman/data` | CC0 |
| Low-poly body, eyes, brows, hair, suit, shoes, skins | MakeHuman community 1.2.0 release, `data` folder inside the Windows installer (download.tuxfamily.org/makehuman/releases, open it with 7-Zip) | CC0 |
| Movement | CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu, as BVH by Bruce Hahne (github.com/una-dinosauria/cmu-mocap) | Free for any use, including commercial |
| Shots followed from video (clips named `Video...`) | Videos S1 to S9 of Erčulj and Štrumbelj, "Basketball Shot Types and Shot Success in Different Levels of Competitive Basketball", PLOS ONE 2015, doi.org/10.1371/journal.pone.0128885 | CC BY 4.0: free for any use, the authors must be named in the game's credits |
| Walking, jogging, stops, backpedals and slides | 100STYLE, Ian Mason and others, zenodo.org/records/8127870 | CC BY 4.0: free for any use, the authors must be named in the game's credits |
| Run-ups, greetings, dances and celebrations before a game (named in `show_motion.py`); rebounds, contests, steals, falls and reactions in a game (named in `play_motion.py`); standing about, first steps and endless runs (named in `stand_motion.py` and `loop_motion.py`); loosening up, rituals and sitting in the locker room (named in `room_motion.py`); talking with the hands (named in `talk_motion.py`); team celebrations, more ways to sit and friendly moves between team-mates (named in `team_motion.py`) | The same CMU database, in the 30 pictures a second "Ecstasy Motion" conversion of 2012, archive.org/details/cmu-ecstasy-motion-bvh-poser-friendly-2012 | Free for any use, including commercial |
| Dunks, blocks, shots, passes, dribbles and defence (clips named `Suit...`) | Anderson Rohr, Free Mocap Pack 09: Basketball, andersonrohr.gumroad.com/l/mocap_pack9 | Free in personal and commercial projects, no credit needed. The pack itself may not be passed on: never add its files to the repository |
| Lettering on jerseys, floor and scoreboard | Inter, github.com/rsms/inter | SIL Open Font License 1.1 |

    python3 build_bodies.py <makehuman repo data> <release data> <out>
    python3 build_motion.py <folder of .bvh files> <out>/bodies.bytes <out>
    python3 video_track.py <pose_landmarker_heavy.task> <clip.mp4> <tracks>/<name>.npz
    python3 video_motion.py <tracks> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 style_motion.py <folder of 100STYLE .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 pack_motion.py <Rokoko_Default folder of the pack> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 show_motion.py <folder of Ecstasy Motion .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 play_motion.py <folder of Ecstasy Motion .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 stand_motion.py <folder with both kinds of .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 loop_motion.py <folder of Ecstasy Motion .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 room_motion.py <folder of Ecstasy Motion .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 talk_motion.py <folder of Ecstasy Motion .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 team_motion.py <folder of Ecstasy Motion .bvh files> <out>/bodies.bytes <out>/motion.bytes <out>/motion.bytes
    python3 steady_motion.py <out>/motion.bytes <out>/bodies.bytes <out>/motion.bytes     (last, after any of the others)

`build_show.py` makes the lettering (`letters.bytes`) and the wood grain (`wood.png`). `build_crowd.py` makes sixteen fans in six poses from MakeHuman data (CC0) and `crowd.html` draws them into `crowd.png` and `crowd_mask.png` (where the shirt takes the team colour). Save them at 4096x2048 and 1024x512: Unity only compresses sides that are powers of two.

The jersey, shorts and piping are cut from the body mesh by `build_bodies.py`. The file layouts are read by
`Assets/Match/Motion/BodyData.cs` and `MotionData.cs`; `body.js` reads bodies for the browser.

The CMU data was created with funding from NSF EIA-0196217.

`lighten_people.py` writes `people_light.bytes`: fewer triangles for the wide view, shadows and reflections. Run it again
whenever `build_people.py` has made a new `people.bytes`, because its lists point at that file's corners.

## Movement from video

`video_track.py` finds 33 points on one player in every frame, and how far the camera turned. `video_motion.py` puts them on our
skeleton: planted feet stay on the floor, jumps follow gravity, and left-handed shots are turned round, because the game expects
right-handed clips. Run it after `build_motion.py`, which writes a new file without these clips. To add a video, put it in the
list at the top of `video_motion.py`. It works best with one player, whole body in view and a camera that stays in one place.
Use only footage whose licence allows it: YouTube's rules forbid downloading, and match broadcasts belong to the league.
