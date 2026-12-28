using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Bm.Match;

// Usage: dotnet run -c Release -- <spec.json> [games]          averages over many games
//        dotnet run -c Release -- <spec.json> windows [games] [alone]  baskets in each two minutes, on the game clock and on a watch
//        dotnet run -c Release -- <spec.json> flow [games]     how much the players move, pass and work for a shot
//        dotnet run -c Release -- <spec.json> stars [rounds]   what the biggest scorers average
//        dotnet run -c Release -- <spec.json> posters [rounds] who dunks on people, by archetype and by dunk rating
//        dotnet run -c Release -- <spec.json> check [games]    ratings, archetypes and orders all have to matter
//        dotnet run -c Release -- <spec.json> sets [games] [raw]   whether every set can beat every other, on twin squads
// The spec comes from the game itself (see scripts/export-match-specs.js), so the balance is checked on real rosters.
static class Program
{
    static MatchSpec[] Load(string path) => JsonSerializer.Deserialize<MatchSpec[]>(File.ReadAllText(path), new JsonSerializerOptions { IncludeFields = true });

    static MatchSpec Copy(MatchSpec spec) => JsonSerializer.Deserialize<MatchSpec>(JsonSerializer.Serialize(spec, new JsonSerializerOptions { IncludeFields = true }), new JsonSerializerOptions { IncludeFields = true });

    /// <summary>What somebody watching sees: how often two minutes go by with hardly a basket.</summary>
    static int Windows(Func<int, MatchSpec> spec, int games, bool alone)
    {
        var clock = new List<int>(); var first = new List<int>(); var watch = new List<int>(); double seconds = 0, dead = 0;
        for (int g = 0; g < games; g++)
        {
            var s = spec(g); s.seed = g + 1; if (alone) s.userSide = 0;
            var m = new MatchSim(s) { AutoCoach = !alone };
            int total = 0, q = 1, atClock = 0, atWatch = 0, made = 0; float mark = m.Clock, t = 0, next = 120;
            for (int guard = 0; m.Phase != Phase.Over && guard < 400000; guard++)
            {
                m.Step(1 / 15f);
                if (m.Phase == Phase.Break) { m.Resume(); }
                t += 1 / 15f; seconds += 1 / 15.0; if (m.Phase != Phase.Live) dead += 1 / 15.0;
                int score = m.Sides[0].Score + m.Sides[1].Score;
                if (score > total) { if (score - total > 1) made++; total = score; }
                if (m.Q != q) { q = m.Q; mark = m.Clock; atClock = made; }
                if (mark - m.Clock >= 120) { clock.Add(made - atClock); if (q == 1 && mark > 700) first.Add(made); atClock = made; mark -= 120; }
                if (t >= next) { watch.Add(made - atWatch); atWatch = made; next += 120; }
            }
        }
        string Show(List<int> l) => $"{l.Average():0.0} on average, none {l.Count(x => x == 0) / (double)l.Count:P0}, one {l.Count(x => x == 1) / (double)l.Count:P0}, two {l.Count(x => x == 2) / (double)l.Count:P0}";
        Console.WriteLine($"baskets in two minutes of game clock: {Show(clock)}");
        Console.WriteLine($"  in the first two of the game: {Show(first)}");
        Console.WriteLine($"  in two minutes on a watch: {Show(watch)}; the ball is dead {dead / seconds:P0} of the time, a game lasts {seconds / games / 60:0} minutes");
        return 0;
    }

    static int Main(string[] args)
    {
        if (args.Length > 1 && args[1] == "check")
        {
            var pool = Load(args[0]);
            return Checks.Run(i => Copy(pool[i % pool.Length]), args.Length > 2 ? int.Parse(args[2]) : 100);
        }
        if (args.Length > 1 && args[1] == "sets")
        {
            var pool = Load(args[0]);
            return Sets.Run(i => Copy(pool[i % pool.Length]), args.Length > 2 ? int.Parse(args[2]) : 200, args.Contains("raw"));
        }
        if (args.Length > 1 && args[1] == "habits") { var pool = Load(args[0]); return Sets.Habits(i => Copy(pool[i % pool.Length]), args.Length > 2 ? int.Parse(args[2]) : 100); }
        if (args.Length > 1 && args[1] == "flow") return Flow.Run(i => { var pool = Load(args[0]); return Copy(pool[i % pool.Length]); }, args.Length > 2 ? int.Parse(args[2]) : 24);
        if (args.Length > 1 && args[1] == "windows") return Windows(i => { var pool = Load(args[0]); return Copy(pool[i % pool.Length]); }, args.Length > 2 ? int.Parse(args[2]) : 24, args.Length > 3);
        if (args.Length > 1 && args[1] == "stars") return Stars(Load(args[0]), args.Length > 2 ? int.Parse(args[2]) : 12);
        if (args.Length > 1 && args[1] == "posters") return Posters(Load(args[0]), args.Length > 2 ? int.Parse(args[2]) : 5);
        int games = args.Length > 1 ? int.Parse(args[1]) : 60;
        int count = Load(args[0]).Length;
        var watch = Stopwatch.StartNew();
        var sims = new MatchSim[games];
        Parallel.For(0, games, () => Load(args[0]), (i, _, specs) =>
        {
            var spec = specs[i % count];
            // Specs hold live tactics, so each game gets its own copy.
            spec = Copy(spec);
            spec.seed = i + 1;
            var sim = new MatchSim(spec) { AutoCoach = true };
            sim.SimToEnd();
            sims[i] = sim;
            return specs;
        }, _ => { });
        double Avg(Func<BoxLine, double> f) => sims.Sum(s => s.Sides.Sum(t => t.Roster.Sum(a => f(a.Box)))) / (games * 2.0);
        double fga = Avg(b => b.fga), tpa = Avg(b => b.tpa);
        Console.WriteLine($"{games} games in {watch.Elapsed.TotalSeconds:0.0}s, finished {sims.Count(s => s.Phase == Phase.Over)}");
        Console.WriteLine($"PTS {Avg(b => b.pts):0.0}  FG {Avg(b => b.fgm):0.0}/{fga:0.0} {Avg(b => b.fgm) / fga:P1}  3P {Avg(b => b.tpm):0.0}/{tpa:0.0} {Avg(b => b.tpm) / tpa:P1}  FT {Avg(b => b.ftm):0.0}/{Avg(b => b.fta):0.0} {Avg(b => b.ftm) / Avg(b => b.fta):P1}");
        Console.WriteLine($"OREB {Avg(b => b.oreb):0.0}  DREB {Avg(b => b.dreb):0.0}  AST {Avg(b => b.ast):0.0}  STL {Avg(b => b.stl):0.0}  BLK {Avg(b => b.blk):0.0}  TO {Avg(b => b.to):0.0}  PF {Avg(b => b.pf):0.0}  trips {sims.Average(s => s.Trip) / 2:0.0}  OT {sims.Count(s => s.Q > 4) * 100.0 / games:0}%");
        var totals = sims.SelectMany(s => s.Sides.Select(t => (double)t.Score)).OrderBy(x => x).ToList();
        double middle = totals.Average();
        Console.WriteLine($"spread {Math.Sqrt(totals.Average(x => (x - middle) * (x - middle))):0.0}, from {totals[0]:0} to {totals[^1]:0}, one in twenty over {totals[totals.Count * 19 / 20]:0}, trips from {sims.Min(s => s.Trip) / 2} to {sims.Max(s => s.Trip) / 2}");
        foreach (var z in new[] { "rim", "mid", "three" })
        {
            var l = sims.SelectMany(s => s.Shots).Where(s => s.zone == z).ToList();
            Console.WriteLine($"  {z,-6}{l.Count / (games * 2.0),6:0.0} a game, {l.Count(s => s.made) * 100.0 / Math.Max(1, l.Count):0.0}%");
        }
        Console.WriteLine($"timeouts a side {sims.Sum(s => s.Events.Count(e => e.type == "timeout")) / (games * 2.0):0.0}, most threes taken by a side {sims.Max(s => s.Sides.Max(t => t.Roster.Sum(a => a.Box.tpa)))}");
        Console.WriteLine($"margin {sims.Average(s => Math.Abs(s.Margin(0))):0.0}, highest scorer avg {sims.Average(s => s.Sides.Max(t => t.Roster.Max(a => a.Box.pts))):0}, home wins {sims.Count(s => s.Margin(0) > 0) * 100.0 / games:0}%, better team wins {sims.Count(s => s.Margin(0) * (Strength(s, 0) - Strength(s, 1)) > 0) * 100.0 / games:0}%, wall seconds/game {sims.Average(s => s.Time) / 60:0} min");
        var words = new[] { "picks off", "strips", "throws it away", "loses the handle", "charge", "Shot-clock" };
        Console.WriteLine("turnovers: " + string.Join(", ", words.Select(w => $"{w} {sims.Sum(s => s.Events.Count(e => e.type == "turnover" && e.text.Contains(w))) / (games * 2.0):0.0}")));
        double Gap(MatchSim s) => (Strength(s, 0) - Strength(s, 1)) / 240;
        Console.WriteLine($"margin per point of team rating {sims.Sum(s => Gap(s) * s.Margin(0)) / sims.Sum(s => Gap(s) * Gap(s)):0.00}, typical rating gap {sims.Average(s => Math.Abs(Gap(s))):0.0}");
        Console.WriteLine("per 36 by archetype: PTS, 3PA, rim FGA share, AST, REB, STL, BLK, TO");
        foreach (var g in sims.SelectMany(s => s.Sides.SelectMany(t => t.Roster.Select(a => (s, a)))).Where(x => x.a.Box.min > 8).GroupBy(x => x.a.Archetype))
        {
            double min = g.Sum(x => x.a.Box.min) / 36;
            double rim = g.Sum(x => x.s.Shots.Count(h => h.playerId == x.a.Spec.id && h.zone == "rim"));
            Console.WriteLine($"  {g.Key,-15}{g.Sum(x => x.a.Box.pts) / min,6:0.0}{g.Sum(x => x.a.Box.tpa) / min,6:0.0}{rim / Math.Max(1, g.Sum(x => x.a.Box.fga)),6:P0}{g.Sum(x => x.a.Box.ast) / min,6:0.0}{g.Sum(x => x.a.Box.oreb + x.a.Box.dreb) / min,6:0.0}{g.Sum(x => x.a.Box.stl) / min,6:0.0}{g.Sum(x => x.a.Box.blk) / min,6:0.0}{g.Sum(x => x.a.Box.to) / min,6:0.0}");
        }
        return sims.All(s => s.Phase == Phase.Over) ? 0 : 1;
    }

    /// <summary>Season averages of the biggest scorers. Around the real thing: a leader near 32 to 35 on under 25 shots, a handful at 30.</summary>
    static int Stars(MatchSpec[] pool, int rounds)
    {
        var sims = new MatchSim[pool.Length * rounds];
        Parallel.For(0, sims.Length, i =>
        {
            var spec = Copy(pool[i % pool.Length]);
            spec.seed = i + 1;
            sims[i] = new MatchSim(spec) { AutoCoach = true };
            sims[i].SimToEnd();
        });
        var rows = sims.SelectMany(s => s.Sides.SelectMany(t => t.Roster)).GroupBy(a => a.Spec.id)
            .Select(g => (who: g.First(), pts: g.Average(a => a.Box.pts), fga: g.Average(a => a.Box.fga), min: g.Average(a => a.Box.min), ast: g.Average(a => a.Box.ast))).OrderByDescending(r => r.pts).ToList();
        foreach (var r in rows.Take(8)) Console.WriteLine($"{r.who.Spec.pos} {r.who.Spec.overall} {r.who.Archetype,-15} {r.pts,5:0.0} points on {r.fga:0.0} shots, {r.ast:0.0} assists in {r.min:0} minutes");
        Console.WriteLine($"players at 30 or more: {rows.Count(r => r.pts >= 30)}, 25 or more: {rows.Count(r => r.pts >= 25)}, 20 or more: {rows.Count(r => r.pts >= 20)}");
        return 0;
    }

    /// <summary>Dunks on somebody: a couple a game at most, nearly all by those who are built for it.</summary>
    static int Posters(MatchSpec[] pool, int rounds)
    {
        var sims = new MatchSim[pool.Length * rounds];
        Parallel.For(0, sims.Length, i =>
        {
            var spec = Copy(pool[i % pool.Length]);
            spec.seed = i + 1;
            sims[i] = new MatchSim(spec) { AutoCoach = true };
            sims[i].SimToEnd();
        });
        var men = sims.SelectMany(s => s.Sides.SelectMany(t => t.Roster)).Where(a => a.Box.min > 4).ToList();
        double games = sims.Length, all = sims.Sum(s => s.Events.Count(e => e.type == "score" && (e.text.Contains("throws it down") || e.text.Contains("dunks on"))));
        Console.WriteLine($"a game, both sides: {all / games:0.0} dunks, {men.Sum(a => a.PosterTries) / games:0.00} tries over a man, {men.Sum(a => a.Posters) / games:0.00} of them in");
        void Row(string name, IEnumerable<Agent> who)
        {
            double min = who.Sum(a => a.Box.min) / 36, tries = who.Sum(a => a.PosterTries), made = who.Sum(a => a.Posters);
            if (min > 0) Console.WriteLine($"  {name,-16}{tries / min,6:0.00} tries{made / min,6:0.00} in per 36 minutes, {made / Math.Max(1, tries):P0}");
        }
        foreach (var g in men.GroupBy(a => a.Archetype)) Row(g.Key, g);
        foreach (var g in men.GroupBy(a => Math.Min(9, (int)(a.Rt.dunk / 10))).OrderBy(g => g.Key)) Row($"dunk {g.Key * 10}s", g);
        Row("with the badge", men.Where(a => a.Badge("posterizer") > 0));
        foreach (var g in men.GroupBy(a => a.Spec.id).OrderByDescending(g => g.Sum(a => a.Posters)).Take(5)) Console.WriteLine($"  {g.First().Spec.pos} {g.First().Archetype}, {g.First().HeightFt:0.0} ft, dunk {g.First().Rt.dunk:0}: {g.Average(a => a.Posters):0.00} a game");
        return 0;
    }

    static double Strength(MatchSim s, int i) => s.Sides[i].Roster.Sum(a => a.Spec.overall * a.Spec.targetMin);
}
