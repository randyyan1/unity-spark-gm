using System.Collections.Generic;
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
        var apartBy = new Dictionary<string, int>();
        int slips = 0; double palmGap = 0; int palmN = 0, palmFar = 0; int crosses = 0, lastSide = 0, lastHolderP = -1, dribFrames = 0; int frames = 0, close = 0, overlap = 0, nan = 0;
        double minGap = 9, slide = 0; int slideN = 0;
        var lastFoot = new Vector3[10, 2]; var wasDown = new bool[10, 2]; var lastWorld = new Vector3[10]; var bSlide = new double[6]; var bN = new int[6];
        // A joint that is thrown one way and straight back between three pictures: what the eye sees as a glitch.
        string[] watched = { "Hips", "Head", "ForearmL", "ForearmR", "HandL", "HandR", "ShinL", "ShinR", "FootL", "FootR" };
        var bone = watched.Select(bodies.Skeleton.Find).ToArray();
        var was = new Vector3[10, bone.Length]; var speedWas = new Vector3[10, bone.Length]; var pushWas = new Vector3[10, bone.Length];
        var whoWas = new Agent[10]; var known = new int[10]; int jumps = 0; float worst = 0; var thrown = new Dictionary<string, int>();
        // The ball: never faster than it can be thrown, never bent in the air except by gravity, floor and iron.
        Vector3 ballWas = default, ballSpeed = default; int leaps = 0, bends = 0, airborne = 0, throughOnMiss = 0, floorHits = 0, rimHits = 0; float fastest = 0; int lastTotal = 0, netAt = -99, sinceNet = 0; double catchGap = 0; int catches = 0; var stateWas = BallState.Dead;
        while (play < tape.End - 0.5f)
        {
            stage.Update(tape, play, dt);
            if (args.Length > 2 && Math.Abs(play - float.Parse(args[2])) < 0.45f) { var q = tape[tape.IndexAt(play)]; int z = args.Length > 3 ? int.Parse(args[3]) : q.Holder; if (z >= 0) { var h = stage.OnFloor[z]; Console.WriteLine($"   # {play:0.00} {q.Ball} h{q.Holder} z{z} act {q.Agents[z].ActTime:0.00}/{q.Agents[z].ActLength:0.00} ball {stage.Ball.Y:0.00} palms {h.Palm(true).Y:0.00} {h.Palm(false).Y:0.00} chest {h.Chest.Y:0.00} foot {h.Foot(true).Y:0.00} lift {h.Lift:0.00} at {stage.Ball - h.World} dr {q.Dribbling} {q.Agents[z].Act}"); } }
            {
                Vector3 v = (stage.Ball - ballWas) / dt; var g = tape[tape.IndexAt(play)];
                if (frames > 2)
                {
                    if (g.Ball == BallState.Held && stateWas == BallState.Loose && args.Length > 1)
                    {
                        var h = stage.OnFloor[g.Holder];
                        Console.WriteLine($"  t={play:0.00} board: ball {ballWas.Y:0.00}, palms {h.Palm(true).Y:0.00} {h.Palm(false).Y:0.00}, off {Vector3.Distance(ballWas, h.Palm(true)):0.00} {Vector3.Distance(ballWas, h.Palm(false)):0.00}, chest {h.Chest.Y:0.00} lift {h.Lift:0.00} scale {h.Scale:0.00} feet {h.Foot(true).Y:0.00} body off {new Vector2(ballWas.X - h.World.X, ballWas.Z - h.World.Z).Length():0.00}");
                    }
                    fastest = Math.Max(fastest, v.Length());
                    if (v.Length() > 22) { leaps++; if (args.Length > 1) Console.WriteLine($"  t={play:0.00} ball at {v.Length():0} m/s, {g.Ball} {g.Phase} holder {g.Holder} act {(g.Holder >= 0 ? g.Agents[g.Holder].Act : Act.None)}"); }
                    if (g.Flight != null && stateWas == g.Ball && stage.Touched.Count == 0 && play - dt - g.Flight.Began > 0.04f && play - dt - g.Flight.Began < g.Flight.Length - 0.02f)
                    {
                        airborne++;
                        var a = (v - ballSpeed) / dt + new Vector3(0, 9.81f, 0);
                        if (a.Length() > 30) { bends++; if (args.Length > 1 && bends % 8 == 0) Console.WriteLine($"  t={play:0.00} bent {a.Length():0} m/s2, {g.Ball} {g.Phase} leg {play - dt - g.Flight.Began:0.00} of {g.Flight.Length:0.00}"); }
                    }
                    if (g.Ball == BallState.Held && stateWas == BallState.Pass) { catches++; catchGap += Math.Min(Vector3.Distance(stage.Ball, stage.OnFloor[g.Holder].Palm(true)), Vector3.Distance(stage.Ball, stage.OnFloor[g.Holder].Palm(false))); }
                    foreach (var on in stage.Touched) { if (on == Hit.Floor) floorHits++; if (on == Hit.Rim) rimHits++; if (on == Hit.Net) netAt = frames; }
                    int total = g.HomeScore + g.AwayScore;
                    bool inNet = Math.Abs(Math.Abs(stage.Ball.X) - MatchSim.RimX * 0.3048f) < 0.12f && Math.Abs(stage.Ball.Z) < 0.12f && stage.Ball.Y < 2.95f && stage.Ball.Y > 2.7f;
                    if (total != lastTotal) { lastTotal = total; sinceNet = 60; }
                    if (sinceNet > 0) sinceNet--;
                    if (inNet && sinceNet == 0 && netAt < frames - 30 && v.Y < 0) { throughOnMiss++; netAt = frames; if (args.Length > 1) Console.WriteLine($"  t={play:0.00} through the net without a score, {g.Phase} {g.Ball}"); }
                }
                ballWas = stage.Ball; ballSpeed = v; stateWas = g.Ball;
            }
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
            if (fr.Holder >= 0 && fr.Ball == BallState.Held && !fr.Dribbling && !(fr.Agents[fr.Holder].Act >= Act.JumpShot && fr.Agents[fr.Holder].Act <= Act.FreeThrow))
            {
                var h = stage.OnFloor[fr.Holder];
                float g = Math.Min(Vector3.Distance(stage.Ball, h.Palm(true)), Vector3.Distance(stage.Ball, h.Palm(false)));
                palmGap += g; palmN++;
                if (g > 0.25f)
                {
                    palmFar++;
                    if (args.Length > 1) { var q = fr.Agents[fr.Holder]; string what = $"{q.Act} {fr.Phase} {(q.Act == Act.None ? "" : q.ActTime.ToString("0.0"))}"; apartBy[what] = apartBy.GetValueOrDefault(what) + 1; }
                }
            }
            for (int i = 0; i < 10; i++)
            {
                var p = stage.OnFloor[i];
                if (whoWas[i] != fr.Agents[i].Who) { whoWas[i] = fr.Agents[i].Who; known[i] = 0; }
                known[i]++;
                for (int k = 0; k < bone.Length; k++)
                {
                    Vector3 at = p.Joint(bone[k]), v = (at - was[i, k]) / dt, push = v - speedWas[i, k];
                    float back = -Vector3.Dot(push, pushWas[i, k]);
                    if (known[i] > 3 && back > 9) 
                    {
                        jumps++;
                        worst = Math.Max(worst, MathF.Sqrt(back));
                        string what = $"{fr.Agents[i].Act} {p.Showing}";
                        thrown[what] = thrown.TryGetValue(what, out int times) ? times + 1 : 1;
                        if (args.Length > 1 && back > 36) Console.WriteLine($"  t={play:0.00} man {i}: {watched[k]} jumps {MathF.Sqrt(back):0.0} m/s, {what}");
                    }
                    was[i, k] = at; speedWas[i, k] = v; pushWas[i, k] = push;
                }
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
                if (frames > 1 && i == 9) { }
                for (int k = 0; k < p.Pose.Pos.Length; k++) if (float.IsNaN(p.Joint(k).X)) { nan++; break; }
                // Foot slide while low on the floor.
                for (int s = 0; s < 2; s++)
                {
                    var f = p.Joint(bodies.Skeleton.Find(s == 0 ? "FootL" : "FootR"));
                    bool down = (p.Pose.Contact & (1 << s)) != 0 && f.Y < 0.13f;
                    if (frames > 1 && down && wasDown[i, s])
                    {
                        float m = Vector2.Distance(new Vector2(f.X, f.Z), new Vector2(lastFoot[i, s].X, lastFoot[i, s].Z));
                        slide += m; slideN++;
                        int bk = Math.Min(5, (int)(Vector3.Distance(p.World, lastWorld[i]) * 60 / 1.5f)); bSlide[bk] += m; bN[bk]++;
                        if (m > 0.012f) slips++;
                        if (args.Length > 1 && m > 0.15f) Console.WriteLine($"  t={play:0.00} man {i}: a planted foot goes {m:0.00} m, {fr.Agents[i].Act} {p.Showing}");
                    }
                    lastFoot[i, s] = f;
                    wasDown[i, s] = down;
                }
                lastWorld[i] = p.World;
            }
        }
        if (args.Length > 1) for (int b = 0; b < 6; b++) Console.WriteLine($"  speed {b * 1.5f:0.0}-{b * 1.5f + 1.5f:0.0} m/s: planted foot {bSlide[b] / Math.Max(1, bN[b]) * 1000:0.0} mm a frame over {bN[b]} frames");
        Console.WriteLine($"frames {frames} ({frames / 60f:0}s)  NaN {nan}");
        Console.WriteLine($"chest pairs under 0.50 m: {close}   under 0.36 m (bodies inside each other): {overlap}   closest {minGap:0.000} m");
        Console.WriteLine($"dribbling {dribFrames / 60f:0}s, ball crossed sides {crosses} times");
        Console.WriteLine($"planted foot movement per frame: {slide / Math.Max(1, slideN) * 1000:0.00} mm, slips over 12 mm: {slips} of {slideN}");
        Console.WriteLine($"jumps of a joint, over 3 m/s there and back in three pictures: {jumps} ({jumps / (frames / 60f):0.0} a second for all ten), worst {worst:0.0} m/s");
        if (args.Length > 1) foreach (var t in thrown.OrderByDescending(t => t.Value).Take(25)) Console.WriteLine($"  {t.Value,4} {t.Key}");
        foreach (var q in apartBy.OrderByDescending(q => q.Value).Take(12)) Console.WriteLine($"  ball apart from the hands {q.Value,4} frames: {q.Key}");
        Console.WriteLine($"ball held: {palmN / 60f:0}s, nearest palm {palmGap / Math.Max(1, palmN) * 100:0.0} cm on average, over 25 cm {palmFar * 100.0 / Math.Max(1, palmN):0.0}% of the time");
        Console.WriteLine($"ball: fastest {fastest:0.0} m/s, leaps {leaps}; in the air {airborne / 60f:0}s, bent {bends} times; floor {floorHits}, rim {rimHits}; through the net without a score {throughOnMiss}; palm to ball at the catch {catchGap / Math.Max(1, catches) * 100:0} cm over {catches}");
        // The same counter the game has under Options, Metrics. It must agree with the count above.
        var trial = new Trial(JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true }), lib, bodies.Skeleton, seconds);
        while (!trial.Done) trial.Next();
        var own = trial.Meter;
        Console.WriteLine($"in the game's own meter: {own.Seconds:0}s, {own.JerksAMinute:0} jerks a minute, feet slide {own.Slide:0.0} cm/s, bodies overlap {own.Overlap:0.00}% of the time, ball away from the hands {own.BallAway:0.0}%, leaps {own.Leaps}");
        return nan > 0 | !Greetings(lib, bodies.Skeleton) ? 1 : 0;
    }

    /// <summary>A guard and a centre greet each other every way there is: their palms have to meet and their bodies must not.</summary>
    static bool Greetings(MotionLibrary lib, Skeleton body)
    {
        bool good = true;
        int small = body.People.Cast(null, 1.83f, 3, 25), tall = body.People.Cast(null, 2.13f, 17, 25);
        foreach (string name in new[] { "HighFive", "LowFive", "Shake", "FiveRunning", "ShakeWalkUp", "FiveAround", "SlapBack" })
        {
            Performer a = new Performer(lib, body, small, 1.83f, false), b = new Performer(lib, body, tall, 2.13f, false);
            Performer.Meet(a, b, name, 0);
            float palms = 9, chests = 9;
            for (float t = 0; a.Busy(t); t += 1f / 60)
            {
                Cue At(float yaw) => new Cue { Now = t, Yaw = yaw, Yaw1 = yaw, Yaw2 = yaw, Yaw3 = yaw, Tags = MotionLibrary.Idle };
                a.Update(At(0), 1f / 60);
                b.Update(At(MathF.PI), 1f / 60);
                if (MathF.Abs(t - lib.Moment(name)) < 0.2f) palms = Math.Min(palms, Vector3.Distance(a.Palm(true), b.Palm(true)));
                chests = Math.Min(chests, Vector3.Distance(a.Chest, b.Chest));
            }
            bool ok = palms < 0.12f && chests > 0.45f;
            good &= ok;
            Console.WriteLine($"  {(ok ? "ok  " : "FAIL")} {name}: palms {palms * 100:0.0} cm apart, chests {chests:0.00} m");
        }
        return good;
    }
}
