using System;
using System.IO;
using Bm.Match;

// Checks for the arena and the crowd that run without Unity: dotnet run -c Release --project unity/ShowTests
static class Program
{
    static int failed, passed;

    static void Check(bool ok, string what)
    {
        if (ok) passed++; else failed++;
        Console.WriteLine((ok ? "  ok   " : "  FAIL ") + what);
    }

    static MatchSpec Spec(OccasionSpec night = null) => new MatchSpec
    {
        teams = new[]
        {
            new TeamSpec { id = "BOS", name = "Boston Celtics", shortName = "BOS", primary = "#007a33", secondary = "#ffffff" },
            new TeamSpec { id = "LAL", name = "Los Angeles Lakers", shortName = "LAL", primary = "#552583", secondary = "#fdb927" }
        },
        occasion = night ?? new OccasionSpec()
    };

    static OccasionSpec Playoffs(int homeWins = 1, int awayWins = 1) =>
        new OccasionSpec { kind = "playoffs", round = "Conference finals", game = homeWins + awayWins + 1, homeWins = homeWins, awayWins = awayWins, giveaway = "#ffffff", towel = "#007a33" };

    /// <summary>Lets the crowd settle on one moment for half a minute.</summary>
    static void Hold(Crowd c, int q, float clock, int home, int away, Phase phase = Phase.Live, int offense = 0, float end = 1, bool started = true, bool atBreak = false, bool over = false, float seconds = 30)
    {
        for (float t = 0; t < seconds; t += 0.25f) c.Update(0.25f, q, clock, home, away, phase, offense, end, started, atBreak, over);
    }

    static int Main(string[] args)
    {
        Console.WriteLine("Pregame");
        var c = new Crowd(Spec());
        Check(c.Now.Empty > 0.3f, $"doors open with seats still filling ({c.Now.Empty:P0} empty)");
        Hold(c, 1, 720, 0, 0, Phase.Tip, started: false, seconds: 40);
        Check(c.Now.Empty < 0.1f, $"the building fills before the anthem ({c.Now.Empty:P0} empty)");
        c.Pregame("anthem");
        Hold(c, 1, 720, 0, 0, Phase.Tip, started: false, seconds: 10);
        Check(c.Now.Stand > 0.9f && c.Now.Noise < 0.12f, $"anthem: standing and quiet (stand {c.Now.Stand:F2}, noise {c.Now.Noise:F2})");
        c.Pregame("visitors");
        Hold(c, 1, 720, 0, 0, Phase.Tip, started: false, seconds: 8);
        Check(c.Now.Boo > 0.3f, "visitors are booed");
        c.Pregame("callout");
        Hold(c, 1, 720, 0, 0, Phase.Tip, started: false, seconds: 8);
        Check(c.Now.Lights < 0.2f && c.Now.Phones > 0.6f && c.Now.Spots > 0.8f, "home starters: lights out, phones up, spotlights");
        Hold(c, 1, 720, 0, 0, Phase.Tip, started: true, seconds: 6);
        Check(c.Scene == "tip" && c.Now.Lights > 0.9f, "the tip brings the lights back up");

        var p = new Crowd(Spec(Playoffs()));
        Hold(p, 1, 720, 0, 0, Phase.Tip, started: true, seconds: 8);
        Check(p.Now.Stand > 0.95f, "playoffs: everyone stands for the tip");
        Check(p.Uniform > 0.9f && new Crowd(Spec()).Uniform == 0, "playoffs: matching shirts on nearly everyone; none on a plain night");
        p.Scored(0, 2, "p1", 1, 700);
        Hold(p, 1, 700, 2, 0, seconds: 20);
        Check(p.Scene == "live" && p.Now.Stand < 0.6f, $"after the first basket they sit down again (stand {p.Now.Stand:F2})");

        Console.WriteLine("In the game");
        var r = new Crowd(Spec());
        r.Scored(0, 2, "p1", 1, 700);
        Hold(r, 2, 400, 40, 44, seconds: 20);
        float calm = r.Now.Noise;
        for (int i = 0; i < 5; i++) r.Scored(0, 2, "p1", 2, 380 - i * 20);
        Hold(r, 2, 280, 50, 44, seconds: 8);
        Check(r.ChantText == "LET'S GO CELTICS" && r.Now.Noise > calm + 0.2f, $"a 10-0 home run starts the chant ({r.Label})");
        for (int i = 0; i < 5; i++) r.Scored(1, 2, "x", 2, 260 - i * 20);
        Hold(r, 2, 150, 50, 54, seconds: 20);
        Check(r.Now.Noise < 0.25f && r.Now.Stand < 0.1f, "an away run goes quiet");
        Hold(r, 4, 300, 90, 92, Phase.Live, offense: 1, seconds: 10);
        Check(r.ChantText == "DE-FENSE", "late and close on defense: DE-FENSE");
        Hold(r, 4, 300, 90, 92, Phase.FreeThrows, offense: 1, end: -1, seconds: 2);
        Check(r.Now.Distract == -1, "away free throws: the fans behind that basket wave");
        Hold(r, 4, 90, 98, 100, seconds: 15);
        Check(r.Now.Stand > 0.95f && r.Now.Spin < 1.5f, $"regular season clutch: everyone up, towels waved not spun ({r.Label})");

        var pc = new Crowd(Spec(Playoffs(2, 2)));
        pc.Scored(0, 2, "p1", 1, 700);
        Hold(pc, 4, 90, 98, 100, seconds: 15);
        Check(pc.Now.Stand > 0.95f && pc.Now.Spin > 1.8f && pc.Now.Towels > 0.85f, $"playoff clutch: every towel spinning ({pc.Label})");

        var b = new Crowd(Spec());
        b.Scored(0, 2, "p1", 1, 700);
        Hold(b, 4, 400, 70, 98, seconds: 120);
        Check(b.Now.Empty > 0.2f && b.Now.Noise < 0.2f, $"down 28 late: people head for the exits ({b.Now.Empty:P0} empty)");
        var bp = new Crowd(Spec(Playoffs()));
        bp.Scored(0, 2, "p1", 1, 700);
        Hold(bp, 4, 400, 70, 98, seconds: 240);
        Check(bp.Now.Empty <= 0.26f, $"in the playoffs most of them stay ({bp.Now.Empty:P0} empty)");

        var cb = new Crowd(Spec());
        cb.Scored(1, 2, "x", 1, 700);
        Hold(cb, 3, 500, 60, 76, seconds: 5);
        Hold(cb, 4, 300, 88, 90, offense: 0, seconds: 15);
        Check(cb.Label.StartsWith("Comeback") || cb.Contexts.Contains("Comeback: the crowd senses it"), "back from 16 down: comeback");

        var rec = new Crowd(Spec(new OccasionSpec { watch = new[] { new WatchSpec { playerId = "star", careerHigh = 38 } } }));
        for (int i = 0; i < 12; i++) rec.Scored(0, 3, "star", 3, 600 - i * 30);
        Hold(rec, 3, 200, 70, 60, seconds: 4);
        Check(rec.PointsOf("star") == 36 && rec.ChantText == "M-V-P", $"36 points, close to his career high: M-V-P chant ({rec.Label})");
        rec.Scored(0, 3, "star", 3, 180);
        Hold(rec, 3, 170, 73, 60, seconds: 3);
        Check(rec.Label == "Standing ovation: career high" && rec.Now.Stand > 0.8f, $"breaking it: standing ovation ({rec.Label})");

        var w = new Crowd(Spec(Playoffs(3, 2)));
        w.Scored(0, 2, "p1", 4, 1.2f);
        Hold(w, 4, 0, 101, 100, Phase.Over, over: true, seconds: 5);
        Check(w.Label.StartsWith("Buzzer beater") && w.Now.Spin > 1.8f, $"winner at the horn ({w.Label})");
        var l = new Crowd(Spec());
        l.Scored(0, 2, "p1", 1, 700);
        Hold(l, 4, 0, 90, 110, Phase.Over, over: true, seconds: 60);
        Check(l.Now.Empty > 0.4f && l.Now.Noise < 0.15f, "a home loss: fans file out");

        Console.WriteLine("Arena");
        var letters = new Letters(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "letters.bytes")));
        var arena = new Arena(Spec(), letters);
        int fans = 0;
        foreach (var f in arena.Fans) if (f.Luck < 1) fans++;
        Check(fans >= 17000 && fans <= 21000, $"an NBA-size crowd: {fans:N0} fans (real arenas seat 17,000 to 21,000)");

        Console.WriteLine($"{passed} passed, {failed} failed");
        return failed == 0 ? 0 : 1;
    }
}
