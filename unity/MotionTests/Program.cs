using System;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text.Json;
using Bm.Match;

static class Program
{
    static int Main(string[] args)
    {
        string res = Path.Combine(AppContext.BaseDirectory, "../../../../Assets/Match/Resources/");
        var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true });
        var bodies = new BodyData(File.ReadAllBytes(res + "bodies.bytes"));
        bodies.Skeleton.People = new People(File.ReadAllBytes(res + "people.bytes"), bodies.Skeleton);
        var lib = new MotionLibrary(File.ReadAllBytes(res + "motion.bytes"), bodies.Skeleton);
        var sim = new MatchSim(spec) { AutoCoach = true };
        var tape = new Tape();
        var stage = new Stage(lib, bodies.Skeleton);
        tape.Record(sim);
        float seconds = args.Length > 0 ? float.Parse(args[0]) : 240;
        while (tape.End < tape.Start + seconds + 2 && sim.Phase != Phase.Over) { sim.ServeTimeout(); if (sim.Phase == Phase.Break) break; sim.Step(0.1f); tape.Record(sim); }
        float dt = 1f / 60, play = tape.Start + 0.05f;
        // Plays the sample match through the bodies with no Unity and counts what would look wrong on screen.
        // Usage: dotnet run -c Release --project unity/MotionTests -- [seconds of tape]
        int crosses = 0, lastSide = 0, lastHolderP = -1, dribFrames = 0; int frames = 0, close = 0, overlap = 0, nan = 0;
        double minGap = 9, slide = 0; int slideN = 0;
        var lastFoot = new Vector3[10, 2];
        while (play < tape.End - 0.5f)
        {
            stage.Update(tape, play, dt);
            play += dt; frames++;
            var fr = tape[tape.IndexAt(play - dt)];
            if (fr.Holder >= 0 && fr.Dribbling) {
                var h = stage.OnFloor[fr.Holder];
                var sd = new Vector3(h.Forward.Z, 0, -h.Forward.X) * (h.Lefty ? -1 : 1);
                int sg = Math.Sign(Vector3.Dot(stage.Ball - h.World, sd));
                if (fr.Holder == lastHolderP && sg != 0 && lastSide != 0 && sg != lastSide) crosses++;
                if (sg != 0) lastSide = sg; lastHolderP = fr.Holder;
                dribFrames++;
            }
            for (int i = 0; i < 10; i++)
            {
                var p = stage.OnFloor[i];
                for (int j = i + 1; j < 10; j++)
                {
                    var q = stage.OnFloor[j];
                    float g = Vector2.Distance(new Vector2(p.World.X, p.World.Z), new Vector2(q.World.X, q.World.Z));
                    // Chests closer than this go through each other.
                    float c = Vector2.Distance(new Vector2(p.Chest.X, p.Chest.Z), new Vector2(q.Chest.X, q.Chest.Z));
                    minGap = Math.Min(minGap, c);
                    if (c < 0.5f) close++;
                    if (c < 0.36f) { overlap++; if (args.Length > 1 && overlap % 6 == 0) Console.WriteLine($"  t={play:0.0} slot {i}-{j} chest {c:0.00} world {g:0.00} acts {tape[tape.IndexAt(play)].Agents[i].Act}/{tape[tape.IndexAt(play)].Agents[j].Act}"); }
                }
                for (int k = 0; k < p.Pose.Pos.Length; k++) if (float.IsNaN(p.Joint(k).X)) { nan++; break; }
                // Foot slide while low on the floor.
                for (int s = 0; s < 2; s++)
                {
                    var f = p.Joint(bodies.Skeleton.Find(s == 0 ? "FootL" : "FootR"));
                    if (frames > 1 && f.Y < 0.13f && lastFoot[i, s].Y < 0.13f) { slide += Vector2.Distance(new Vector2(f.X, f.Z), new Vector2(lastFoot[i, s].X, lastFoot[i, s].Z)); slideN++; }
                    lastFoot[i, s] = f;
                }
            }
        }
        Console.WriteLine($"frames {frames} ({frames / 60f:0}s)  NaN {nan}");
        Console.WriteLine($"chest pairs under 0.50 m: {close}   under 0.36 m (bodies inside each other): {overlap}   closest {minGap:0.000} m");
        Console.WriteLine($"dribbling {dribFrames / 60f:0}s, ball crossed sides {crosses} times");
        Console.WriteLine($"low foot movement per frame: {slide / Math.Max(1, slideN) * 1000:0.00} mm");
        return nan > 0 ? 1 : 0;
    }
}
