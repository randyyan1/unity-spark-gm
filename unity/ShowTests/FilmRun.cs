using System;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text.Json;
using Bm.Match;

/// <summary>Runs a film session with its bodies, as the page would.</summary>
static class FilmRun
{
    static readonly string Res = Path.Combine(AppContext.BaseDirectory, "../../../../Assets/Match/Resources/");

    static Show Stage(MatchSpec spec)
    {
        var bodies = new BodyData(File.ReadAllBytes(Res + "bodies.bytes"));
        bodies.Skeleton.People = new People(File.ReadAllBytes(Res + "people.bytes"), bodies.Skeleton);
        return new Show(spec, bodies, new MotionLibrary(File.ReadAllBytes(Res + "motion.bytes"), bodies.Skeleton), new Letters(File.ReadAllBytes(Res + "letters.bytes")));
    }

    public static void Checks(Action<bool, string> check)
    {
        Console.WriteLine("Film");
        var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true });
        check(Stage(spec).Film == null, "an ordinary match is not a film session");
        string mine = spec.teams[0].starters[1], star = spec.teams[1].starters[0];
        var board = new BoardSpec { at = new float[] { 27, 28, 42, 8, 9, 8, 12, 20, 29, 17 }, against = new float[] { 28, 31, 46, 5, 4, 5, 6, 24, 33, 25 }, runs = new[] { new RunSpec { man = 0, path = new float[] { 36, 21 } } }, pass = new int[0] };
        spec.film = new FilmSpec
        {
            clips = new[]
            {
                new ClipSpec { side = 0, want = "stop", board = board },
                new ClipSpec { side = 1, want = "score", playerId = star, play = "iso", big = "STAR", title = "1" },
                new ClipSpec { side = 0, want = "score", big = "116-104", title = "LAST GAME" }
            }
        };
        var show = Stage(spec);
        check(show.Film != null && show.Outbox.Any(m => m.Contains("\"film\"") && m.Contains("\"clips\"")), "it says it knows how to show film");
        bool Whole() => show.Actors.Count > 0 && show.Actors.All(a => !float.IsNaN(a.Body.Chest.X) && a.Body.Chest.Y > 0.1f) && !float.IsNaN(show.Eye.At.X);
        void Say(string name, string a = "", string b = "") => show.Command("", name, a, b, "");
        string Wait(string part, float most)
        {
            for (float t = 0; t < most; t += 0.05f)
            {
                show.Update(0.05f);
                if (!Whole()) return null;
                while (show.Outbox.Count > 0) { string m = show.Outbox.Dequeue(); if (m.Contains(part)) return m; }
            }
            return null;
        }
        Wait("nothing", 2);
        check(show.Indoors != null && show.Actors.Count >= 11, $"everybody sits in the cinema ({show.Actors.Count} people)");
        check(show.Actors.Any(a => a.Body.World.Y > 0.5f), "the back rows are higher");
        Say("clip", "0", "1");
        Wait("nothing", 0.5f);
        Say("skip");
        check(Wait("\"on\":false", 0.5f) != null && Wait("\"on\":true", 4) == null, "the look at the room before a clip can be skipped");
        for (int i = 0; i < 3; i++)
        {
            Say("clip", i.ToString(), i == 0 ? "1" : "");
            check(Wait("\"on\":true", 6) != null && show.Indoors != null && show.Film.OnScreen, $"clip {i + 1} runs on the screen in the room");
            Vector3 at = show.Eye.At, look = show.Eye.Look;
            int before = show.Film.Pictures;
            Wait("nothing", 1);
            check(show.Eye.At == at && show.Eye.Look == look && show.Film.Pictures > before + 8, "the camera stands still while the film runs");
            check(show.Film.Court.Count == 10 && show.Film.Court.All(a => a.Body.World.Y < 0.3f && !show.Actors.Contains(a)), "nobody has to be in the film and in the room at once");
            var rep = show.Sim.Reps.Last();
            check(i == 0 ? rep.Points == 0 : rep.Points > 0, $"clip {i + 1} shows what it is about ({rep.Points} points)");
            Say("back"); Say("speed", "0.5"); Say("speed", "1");
            if (i == 1)
            {
                Say("full", "1");
                Wait("nothing", 0.3f);
                check(show.Indoors == null && show.Actors.Count(a => a.Player != null && a.Body.World.Y < 0.3f) >= 10, "the film can fill the picture");
                Say("full", "0");
                Wait("nothing", 0.3f);
                check(show.Indoors != null && show.Actors.Any(a => a.Body.World.Y > 0.5f), "and go back on the wall");
            }
            check(Wait("\"on\":false", 60) != null && show.Indoors != null, $"clip {i + 1} ends and the room comes back");
        }
        Say("again");
        check(Wait("\"on\":true", 2) != null, "a clip can be watched again");
        Say("skip");
        check(Wait("\"on\":false", 2) != null, "and cut short");
        foreach (var (name, a, b) in new[] { ("speak", "1", ""), ("speak", "0", ""), ("ask", mine, ""), ("answer", "1", ""), ("ask", mine, ""), ("answer", "1", "1"), ("helper", "0", ""), ("single", mine, "criticize:0"), ("single", mine, "praise:1"), ("single", "0", "praise:1"), ("single", "nobody", "praise:1"), ("watch", "", "") })
        {
            Say(name, a, b);
            Wait("nothing", 2.5f);
            int cuts = 0;
            Vector3 eye = show.Eye.At;
            for (int k = 0; k < 8; k++) { Wait("nothing", 1); if (show.Eye.At != eye) { cuts++; eye = show.Eye.At; } }
            check(cuts >= 1, "the picture cuts to another angle");
            check(Whole() && show.Indoors != null, $"{name} {(a == mine ? "a player" : a)} {b}".Trim());
        }
    }
}
