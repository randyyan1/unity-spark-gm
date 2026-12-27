using System;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text.Json;
using Bm.Match;

/// <summary>Every club's mascot and the dancers: whether the files are whole, and whether they keep where they belong during a match.</summary>
static class SpiritRun
{
    static readonly string Res = Path.Combine(AppContext.BaseDirectory, "../../../../Assets/Match/Resources/");

    static readonly string[] clubs = ("ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS").Split(' ');

    static Show Stage(string home, string drill = null)
    {
        var bodies = new BodyData(File.ReadAllBytes(Res + "bodies.bytes"));
        bodies.Skeleton.People = new People(File.ReadAllBytes(Res + "people.bytes"), bodies.Skeleton);
        var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true });
        if (drill != null) spec.practice = new PracticeSpec { drills = new[] { new DrillSpec { id = drill, kind = drill, reps = 4, seconds = 40 } } };
        return new Show(spec, bodies, new MotionLibrary(File.ReadAllBytes(Res + "motion.bytes"), bodies.Skeleton), new Letters(File.ReadAllBytes(Res + "letters.bytes")),
            home == null ? null : File.ReadAllBytes(Res + "Mascots/" + home + ".bytes"), File.ReadAllBytes(Res + "squad.bytes"));
    }

    static bool Ours(Actor a) => a.Costume != null || a.Dancer >= 0;
    static bool Sound(Actor a) => !float.IsNaN(a.Body.Chest.X) && a.Body.Chest.Y > 0.5f && a.Body.Chest.Y < 2.6f && MathF.Abs(a.Body.World.X) < 17 && MathF.Abs(a.Body.World.Z) < 11;

    public static void Checks(Action<bool, string> check)
    {
        Console.WriteLine("Mascots and dancers");
        var files = Directory.GetFiles(Res + "Mascots", "*.bytes").Select(f => new Costume(File.ReadAllBytes(f), Vector3.One, Vector3.One)).ToArray();
        check(clubs.All(c => File.Exists(Res + "Mascots/" + c + ".bytes")), "every club of the league has a mascot");
        check(files.Select(f => f.Name).Distinct().Count() == files.Length, $"no two of the {files.Length} mascots share a name");
        check(files.All(f => f.Triangles.Max() < f.P.Length && f.Faint.Concat(f.Furry).All(i => i < f.P.Length) && f.P.All(p => p.Length() < 4) && f.Hold.All(h => h.X < 27 && h.Y < 27 && h.Z >= 0 && h.Z <= 1)), "their files are whole");
        check(files.All(f => f.Triangles.Length / 3 < 22000), $"none is too heavy to draw ({files.Max(f => f.Triangles.Length / 3)} triangles at most)");

        check(Stage("LAL", "scrimmage").Spirit == null, "nobody of them at practice");
        check(Stage(null).Spirit == null, "a match without a mascot goes on without");
        var show = Stage("LAL");
        bool sound = true;
        void Run(float seconds, Action each = null)
        {
            for (float t = 0; t < seconds; t += 1 / 20f) { show.Update(1 / 20f); sound &= show.Actors.Where(Ours).All(Sound); each?.Invoke(); }
        }
        int There() => show.Actors.Count(Ours);
        Run(3);
        check(There() == 1 && show.Actors.All(a => a.Dancer < 0) && show.Spirit.Dancers.Length == 8, "warm-ups: the mascot, and no dancers yet");
        var her = show.Spirit.Dancers[0];
        int near = (her.Squad.Dress(0, Detail.Full).T.Count + her.Squad.HairOf(0, Detail.Full).T.Count) / 3, far = (her.Squad.Dress(0, Detail.Light).T.Count + her.Squad.HairOf(0, Detail.Light).T.Count) / 3;
        int faint = (her.Squad.Dress(0, Detail.Faint).T.Count + her.Squad.HairOf(0, Detail.Faint).T.Count) / 3;
        check(faint < 6000 && show.Spirit.Mascot.Costume.Faint.Length / 3 < 8000, $"across the floor she is {faint} and the mascot {show.Spirit.Mascot.Costume.Faint.Length / 3}");
        check(near < 45000 && far < 13500, $"a dancer is {near} triangles up close, {far} from afar");

        show.Command("", "intro", "", "", "");
        float back = 9;
        for (int i = 0; i < 40 && show.Intro.Active; i++)
        {
            Run(1, () => { if (show.Intro.Beam > 1.1f && show.Intro.Beam < 1.2f) back = Math.Min(back, show.Intro.Spot.Y); });
            show.Command("", "nextintro", "", "", "");
        }
        check(back > Arena.BenchZ + 0.7f, $"a starter runs out from in front of the chairs ({back:0.0} m, they are at {Arena.BenchZ})");

        show.Command("", "start", "", "", "");
        int on = 0, most = 0, inside = 0;
        float deep = 0;
        Run(150, () =>
        {
            if (show.Huddle.Active || show.Cutscenes.Active || show.InReplay || show.Sim.Phase != Phase.Live) return;
            most = Math.Max(most, There());
            foreach (var r in show.Officials.Crew)
            {
                float into = Math.Min(14.33f - MathF.Abs(r.Walk.At.X), 7.62f - MathF.Abs(r.Walk.At.Y));
                deep = Math.Max(deep, into);
                if (into > 0.8f) inside++;
            }
            on += show.Actors.Count(a => Ours(a) && MathF.Abs(a.Body.World.X) < 14.4f && MathF.Abs(a.Body.World.Z) < 7.75f);
        });
        check(on == 0, "nobody of them is on the court while the ball is live");
        check(inside == 0, $"no referee cuts across the floor during play ({inside} pictures, never further in than {deep:0.0} m)");
        check(most > 0 && most < 9, $"only those in the picture are there ({most} at most)");
        show.Command("", "timeout", "", "", "");
        for (int i = 0; i < 2400 && !show.Huddle.Active; i++) Run(1 / 20f);
        Run(8);
        check(show.Huddle.Active && There() == 0, "timeout in front of empty stands: nobody of them");
        show.Fans = true;
        Run(8);
        check(show.Huddle.Active && There() == 9, "timeout with fans: they have the floor");
        float close = 9;
        foreach (var d in show.Actors.Where(Ours)) foreach (var o in show.Actors.Where(a => !Ours(a))) close = MathF.Min(close, Vector3.Distance(d.Body.World, o.Body.World));
        check(close > 0.6f, $"and stay clear of the huddle ({close:F1} m)");
        Flag(check);
        check(sound, "every joint stays where a joint can be");
    }

    /// <summary>The flag is cloth: it streams when it is carried, hangs when it is not, and never stretches or gets away.</summary>
    static void Flag(Action<bool, string> check)
    {
        var flag = new Banner();
        Vector3 far = new Vector3(0, 50, 0);
        float worst = 0, quick = 0;
        void Carry(float seconds, float frame, Func<float, (Vector3 foot, Vector3 up)> how)
        {
            Vector3 was = default;
            for (float t = 0; t < seconds; t += frame)
            {
                var (foot, up) = how(t);
                flag.Step(frame, foot, Vector3.Normalize(up), far, 0.1f, far, 0.1f);
                worst = MathF.Max(worst, flag.Stretch);
                if (t > 0) quick = MathF.Max(quick, Vector3.Distance(was, flag.Corner(1, 1)) / frame);
                was = flag.Corner(1, 1);
            }
        }
        Vector3 Trail() => flag.Corner(1, 0) - flag.Corner(0, 0);
        Carry(6, 1 / 30f, t => (Vector3.UnitY, Vector3.UnitY));
        Vector3 still = Trail();
        Carry(4, 1 / 30f, t => (new Vector3(t * 3.9f, 1, 0), Vector3.UnitY));
        Vector3 run = Trail();
        check(still.Y < -1.0f, $"held still, the flag hangs ({-still.Y:F2} m down)");
        check(run.X < -0.9f && run.Y > still.Y, $"on the run it streams behind him ({-run.X:F2} m)");
        foreach (float frame in new[] { 1 / 60f, 1 / 30f, 1 / 8f }) { flag.Restart(); Carry(8, frame, t => (Vector3.UnitY, new Vector3(MathF.Sin(t * 2.5f), 1, 0.4f))); }
        check(worst < 0.25f && quick < 16, $"waved, no thread gives more than a little ({worst * 100:F0} % for a moment) and nothing flies off ({quick:F0} m/s)");
    }
}
