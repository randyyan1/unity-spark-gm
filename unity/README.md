# The match in Unity

Open this folder with Unity 6000.7.1f1 (Web Build Support installed). The app does not need Unity: it plays the finished
build in `match-web/`.

## Making a new build

```
Unity -batchmode -quit -projectPath unity -buildTarget WebGL -executeMethod Bm.Match.EditorTools.WebBuild.Run -logFile build.log
```

Then replace `match-web/` at the root of the repository with the contents of `unity/Build/web/`. The same files serve Mac and
Windows.

## Where things are

- `Assets/Match/Engine`: the basketball. Plain C#, in feet.
- `Assets/Match/Motion`: skeleton, movement and bodies. Plain C#, in metres.
- `Assets/Match/Show`: cameras, huddles, benches, referees, arena. Plain C#.
- `Assets/Match/View`: draws the show and talks to the app. Needs Unity.
- `EngineTests`: checks that tactics, ratings and badges do what they say. Runs without Unity:
  `node scripts/export-match-specs.js specs.json && dotnet run -c Release --project unity/EngineTests -- specs.json check 80`
- `MotionTests`: plays the sample match through the bodies without Unity and counts bodies inside each other, crossover
  dribbles and broken joints: `dotnet run -c Release --project unity/MotionTests -- 240`
- `Tools`: how the bodies, movement and pictures were made.
  - `build_mascots.py`: sculpts every club's mascot (`Resources/Mascots`). A new club needs an entry there; without one its
    matches have no mascot and no dancers. `python3 build_mascots.py ../Assets/Match/Resources/bodies.bytes
    ../Assets/Match/Resources/Mascots BOS LAL` does two of them, no names does all.
  - `build_squad.py`: the eight dancers (`Resources/squad.bytes`) from MakeHuman's CC0 people.
- Mascot and dancers in the match: `Show/Spirit.cs` says what they do and when, `Show/Costume.cs` and `Show/Squad.cs` read their
  files, `View/Costumes.cs` draws them. `dotnet run -c Release --project unity/ShowTests -- spirit` checks only them.
