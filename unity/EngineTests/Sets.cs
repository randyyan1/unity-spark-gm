using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bm.Match;

/// <summary>
/// Any set has to be able to beat any other. Here a squad plays its own twin, so the only thing that differs is what
/// the two benches run. Fit and set against set are switched off, which leaves how the sets move and the numbers that
/// even them out. `raw` leaves those out too: MATCH_LEVEL in src/data/planData.js is set from it.
/// </summary>
static class Sets
{
    static readonly string[] Offence = { "5-Out Pace", "Motion 2K", "Horns Flare", "Triangle Split", "Pick & Roll Spread" };
    static readonly string[] Defence = { "Drop Coverage", "Switch Everything", "Ice Side P&R", "2-3 Zone", "Full-Court Press" };

    static List<double> Margins(Func<int, MatchSpec> load, int games, bool raw, Action<Tactics> mine, Action<Tactics> theirs)
    {
        var margins = new double[games];
        Parallel.For(0, games, i =>
        {
            var spec = load(i);
            var twin = load(i);
            // The twins need names of their own, or a pass could go to the other side.
            foreach (var p in twin.teams[0].players) p.id += "-twin";
            twin.teams[0].starters = twin.teams[0].starters.Select(id => id + "-twin").ToArray();
            twin.teams[0].id += "-twin";
            spec.teams = new[] { spec.teams[0], twin.teams[0] };
            spec.seed = 5000 + i;
            if (raw) spec.plan = null;
            else spec.plan.fit = spec.plan.counter = 0;
            // Both squads know everything equally well.
            foreach (var t in spec.teams) { t.tactics = new Tactics(); t.knownOffense = t.knownDefense = Enumerable.Repeat(65f, 5).ToArray(); }
            mine(spec.teams[i % 2].tactics);
            theirs(spec.teams[1 - i % 2].tactics);
            var sim = new MatchSim(spec) { AutoSubs = true };
            foreach (var s in sim.Sides) s.Ai = false;
            sim.SimToEnd();
            margins[i] = sim.Margin(i % 2);
        });
        return margins.ToList();
    }

    static string Line(List<double> v)
    {
        double m = v.Average(), luck = Math.Sqrt(v.Sum(x => (x - m) * (x - m)) / (v.Count - 1) / v.Count);
        return $"{m,6:+0.0;-0.0} (luck {luck:0.0})  wins {v.Count(x => x > 0) * 100.0 / v.Count:0}%";
    }

    public static int Run(Func<int, MatchSpec> load, int games, bool raw)
    {
        Console.WriteLine($"Twin squads, {games} games each, points a game against Motion 2K and Drop Coverage{(raw ? ", without the plan" : "")}:");
        foreach (var o in Offence.Where(o => o != "Motion 2K")) Console.WriteLine($"  {o,-20}{Line(Margins(load, games, raw, t => t.offense = o, t => { }))}");
        foreach (var d in Defence.Where(d => d != "Drop Coverage")) Console.WriteLine($"  {d,-20}{Line(Margins(load, games, raw, t => t.defense = d, t => { }))}");
        return 0;
    }
}
