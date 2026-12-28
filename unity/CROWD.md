# The crowd and the arena

## How it works

- `Assets/Match/Show/Crowd.cs` decides what the home crowd does. It is plain C#, checked by `unity/ShowTests` without Unity.
- The app sends the kind of night as `spec.occasion` (`src/match/occasion.js`): regular, opener, play-in, playoffs, Finals,
  the series score, rivalry, streak, giveaway shirt and towel colours, and players who could break a record.
- The night sets the base. Playoffs put a matching shirt on about 92% of seats (96% in the Finals) and a towel on nearly
  every seat; game colours alternate between games.
- Pregame steps (Unity command `crowd` with `arrival`, `welcome`, `anthem`, `visitors`, `callout`, `starter`, `tip`):
  seats filling, anthem standing and silent, visitors booed, lights out with phones and spotlights for the home starters,
  standing for the tip until the first basket (everyone in the playoffs). If no step is sent, the crowd goes from arrival
  to tip when the match starts.
- In the game: home run (chant), away run (quiet), defence chant in waves, away free throws (the end behind that basket
  waves), clutch time (everyone up; towels waved in the regular season, helicoptered in the playoffs), overtime,
  comeback, record watch (M-V-P chant near 40/50/60 or a watched mark), standing ovation when it falls, blowouts (early
  leavers; mass exits when the home side is buried, fewer in the playoffs), buzzer beater, series won, fans filing out.
- Unity posts `{ "type": "crowd", "scene", "label", "chant" }` to the app whenever the context changes.
- The shaders read `_BmCrowd`, `_BmCrowd2`, `_BmCrowd3`, `_BmGiveaway`, `_BmTowel` (set in `View/Painter.cs`); towels are a
  second quad per fan (`Towel.shader`, `Convert.Towels`). Sound reads the same mood (`View/Speakers.cs`).
- The bowl now seats about 19,000: 24-row lower bowl with tunnels, LED ribbon, 6 rows of club seats, glass-fronted suites,
  second ribbon, a steeper 20-row upper bowl, two courtside rows, a 9 m x 4.6 m centre-hung board with LED rings, banners.

- The sheet `crowd.png` is 4096x4096: sixteen people across, eight poses down, each cell 1.2 m by 2.4 m of a whole person with
  the soles at the bottom. A fan's position is where the feet are, on the step. Never crop the legs or lower a fan to hide
  them: that is what made the crowd look as if it knelt. Seats are in `Arena.Places`, for the lower bowl only.

## Light and finish

- Every shader does its own film and haze (`Film`, `Air` in `Light.hlsl`), so medium and low have no full-screen passes. High
  adds one (`View/Finish.cs`, `Finish.hlsl`): glow, a cool and warm grade, vignette and grain. It sets `_BmLook.x` to 1, which
  tells the shaders to hand over plain light instead. Auto never picks it by itself.
- Shadows are wide and half filled on the floor (`FloorShadow`), with soft dark spots under shoes and bodies (`Arena.Shades`).

Checks: `dotnet run -c Release --project unity/ShowTests`. A crowd timeline for a real simulated game:
`node scripts/export-match-specs.js specs.json && dotnet run -c Release --project unity/ShowTests -- timeline specs.json out.csv playoffs 3 3`.

## Not done yet (needs the Unity editor or a Mac)

1. Compile in Unity 6000.7.1f1. `Crowd.hlsl`, `Towel.shader`, `Painter.cs`, `Convert.cs` and `Speakers.cs` were written without
   the editor. The plain C# (`Show`, `Engine`, `Motion`) compiles and its checks pass.
2. Make a new WebGL build and replace `match-web/`. Until then the app plays the old arena.
3. Look at every camera: the upper bowl now tops out near 30 m while the roof rig hangs at 17 to 19 m (it may need a roof or
   a darker top), the bigger board's clearance in the broadcast and overhead views, the banners at the far end, the tunnel
   blocks over rows 9 to 14, and the suite glass.
4. Frame rate on the 2016 Intel MacBook: fans went from about 10,400 to 19,600 quads, plus one towel quad each when
   towels are up. Quality 1 still halves both. If it slows, drop to Quality 1 sooner or bake the far upper rows.
5. The crowd sheet has no frames for standing still, a towel over the head, a phone up, booing or walking out. Standing
   still uses a clapping frame, and empty seats simply disappear. `Tools/build_crowd.py` makes the sheet: add those rows.
6. PR 15's pregame intro should send each step to Unity: `s.unity.send('crowd', step.kind)`. Its welcome line says
   "50,000 strong"; NBA arenas hold about 18,000 to 21,000 and this one seats about 19,000 (`occasion.capacity`).
7. Show the crowd context in the match screen (from the `crowd` message), and put the chant on the video board.
8. Real chant voices (DE-FENSE, M-V-P, LET'S GO ...). Now a chant only pulses the roar in time, and a boo lowers its pitch.
9. The save keeps no career highs, career points or franchise records, so record watch only uses 40/50/60 points. Add
   `p.careerHigh`, `p.careerPoints` and `team.records.points` and `occasion.js` passes them on.
10. Building details still to come: real banners from the club's history, each club's own seat and court colours, kiss cam
    and dance cam on the board, T-shirt cannon, mascot, confetti when a series is won.

## Bodies near the lens (High only)

- On High, fans up to about 25 m from the lens and in the lower rows are 3D bodies instead of flat pictures. `Show/SolidFans.cs` picks up to 900 of them each frame and says how far they reach; `View/Bodies.cs` draws them, one instanced draw for each person and level of detail; `Fans.shader` moves them.
- They are the same 16 people as on the sheet, in the same seats and the same poses, so a fan does not change into someone else when the camera moves. `Crowd.hlsl` leaves out the flat picture of every fan that has a body (`_BmSolid`).
- `Resources/crowd_people.bytes` holds six poses for every corner, blended in the vertex shader from a texture. `Tools/build_fans.py` writes it and `Textures/crowd_people.png` from the output of `build_crowd.py`: `python3 -I build_fans.py <crowd folder> <Resources folder>`.
- Cost: about 160,000 triangles in the broadcast view and up to about 450,000 when the lens stands right in front of a stand. Medium and low draw none of it.

## The logo at centre court

`node scripts/build-logos.js` draws `Resources/Textures/logo_<club>.png` for every club from `src/data/logoData.js` and
`src/figure/logo.js`: red is the mark and the letters, green the second club colour. `Floor.hlsl` puts the colours in. The marks
are icons from https://game-icons.net, licence CC BY 3.0, so that credit has to stay with the game.
