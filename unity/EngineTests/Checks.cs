using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bm.Match;

/// <summary>
/// Checks that the match answers to the people and orders in it. Every comparison plays the same fixtures
/// with one thing changed, on alternating sides, so home edge and squad quality cancel out.
/// </summary>
static class Checks
{
    static readonly List<string> failed = new List<string>();

    static void Expect(bool ok, string what)
    {
        Console.WriteLine($"{(ok ? "ok  " : "FAIL")} {what}");
        if (!ok) failed.Add(what);
    }

    static MatchSim[] Play(Func<int, MatchSpec> load, int games, Action<TeamSpec> change)
    {
        var sims = new MatchSim[games];
        Parallel.For(0, games, i =>
        {
            var spec = load(i);
            spec.seed = 1000 + i;
            foreach (var t in spec.teams) t.tactics = new Tactics();
            change(spec.teams[i % 2]);
            var sim = new MatchSim(spec) { AutoSubs = true };
            foreach (var s in sim.Sides) s.Ai = false;
            sim.SimToEnd();
            sims[i] = sim;
        });
        return sims;
    }

    static double Mean(MatchSim[] sims, Func<MatchSim, Side, double> f) => sims.Select((s, i) => f(s, s.Sides[i % 2])).Average();
    static double Edge(MatchSim[] sims) => Mean(sims, (s, t) => s.Margin(t.Index));
    static double Sum(Side t, Func<BoxLine, double> f) => t.Roster.Sum(a => f(a.Box));

    public static int Run(Func<int, MatchSpec> load, int games)
    {
        var plain = Play(load, games, t => { });
        double zero = Edge(plain);
        Expect(plain.All(s => s.Phase == Phase.Over), "every game finishes");
        Expect(plain.All(s => s.Sides.All(t => t.Score == Sum(t, b => b.pts) && t.Score == t.ByQuarter.Sum())), "box scores add up");
        Expect(plain.All(s => s.Sides.All(t => Math.Abs(Sum(t, b => b.min) - 5 * (48 + 5 * Math.Max(0, s.Q - 4))) < 2)), "minutes add up");
        Expect(plain.All(s => s.Shots.All(x => x.x > -47 && x.x < 48 && Math.Abs(x.z) < 27)), "shots come from inside the court");
        var again = Play(load, 4, t => { });
        Expect(again.Select((s, i) => s.Margin(0) == plain[i].Margin(0) && s.Events.Count == plain[i].Events.Count).All(x => x), "the same seed replays the same game");

        Console.WriteLine($"\nOrders, as points a game against the balanced plan ({games} games each):");
        void Order(string name, Action<Tactics> set, double limit = 7)
        {
            var sims = Play(load, games, t => set(t.tactics));
            double e = Edge(sims) - zero;
            Expect(Math.Abs(e) < limit, $"{name,-24}{e,6:+0.0;-0.0}  3PA {Mean(sims, (s, t) => Sum(t, b => b.tpa)):0}  opp 3PA {Mean(sims, (s, t) => Sum(s.Sides[1 - t.Index], b => b.tpa)):0}  opp TO {Mean(sims, (s, t) => Sum(s.Sides[1 - t.Index], b => b.to)):0.0}  OREB {Mean(sims, (s, t) => Sum(t, b => b.oreb)):0.0}  PF {Mean(sims, (s, t) => Sum(t, b => b.pf)):0}  pts {Mean(sims, (s, t) => t.Score):0}-{Mean(sims, (s, t) => s.Sides[1 - t.Index].Score):0}");
        }
        foreach (var o in new[] { "5-Out Pace", "Horns Flare", "Triangle Split", "Pick & Roll Spread" }) Order(o, t => t.offense = o);
        foreach (var d in new[] { "Switch Everything", "Ice Side P&R", "2-3 Zone", "Full-Court Press" }) Order(d, t => t.defense = d);
        foreach (var v in new[] { "Low", "High" }) Order("threes " + v, t => t.threeVolume = v);
        foreach (var v in new[] { "Conservative", "Aggressive" }) Order("defence " + v, t => t.defIntensity = v);
        foreach (var v in new[] { "Get Back", "Crash" }) Order("boards " + v, t => t.crashBoards = v);
        foreach (var v in new[] { 92, 108 }) Order("pace " + v, t => t.pace = v);

        Console.WriteLine("\nPeople: the same starter with one thing about them changed.");
        double Star(Action<PlayerSpec> change, Func<MatchSim, Agent, double> f) =>
            Mean(Play(load, games * 3 / 5, t => change(t.players.First(p => p.id == t.starters[1]))), (s, t) => f(s, t.Players[t.Spec.starters[1]]));
        void Compare(string what, Action<PlayerSpec> a, Action<PlayerSpec> b, Func<MatchSim, Agent, double> f)
        {
            double x = Star(a, f), y = Star(b, f);
            Expect(y > x, $"{what}: {x:0.00} to {y:0.00}");
        }
        double Rim(MatchSim s, Agent a) => s.Shots.Count(h => h.playerId == a.Spec.id && h.zone == "rim");
        double Share(MatchSim s, Agent a, string z) => s.Shots.Count(h => h.playerId == a.Spec.id && h.zone == z) / Math.Max(1.0, a.Box.fga);
        Compare("three 60 to 95, threes taken", p => p.ratings.three = 60, p => p.ratings.three = 95, (s, a) => a.Box.tpa);
        Compare("pass and vision 55 to 95, assists", p => p.ratings.pass = p.ratings.vision = 55, p => p.ratings.pass = p.ratings.vision = 95, (s, a) => a.Box.ast);
        Compare("rebounding 40 to 95, boards", p => p.ratings.orb = p.ratings.drb = 40, p => p.ratings.orb = p.ratings.drb = 95, (s, a) => a.Box.oreb + a.Box.dreb);
        Compare("block 40 to 95, blocks", p => p.ratings.block = 40, p => p.ratings.block = 95, (s, a) => a.Box.blk);
        Compare("steal 40 to 95, steals", p => p.ratings.steal = 40, p => p.ratings.steal = 95, (s, a) => a.Box.stl);
        Compare("handle 50 to 95, attempts at the rim", p => p.ratings.handle = p.ratings.speedBall = 50, p => p.ratings.handle = p.ratings.speedBall = 95, Rim);
        Compare("3&D Wing against Shot Creator, share of mid-range", p => p.archetype = "3&D Wing", p => p.archetype = "Shot Creator", (s, a) => Share(s, a, "mid"));
        Compare("Shot Creator against Rim Runner, share at the rim", p => p.archetype = "Shot Creator", p => p.archetype = "Rim Runner", (s, a) => Share(s, a, "rim"));
        Compare("Shot Creator against Floor General, assists", p => p.archetype = "Shot Creator", p => p.archetype = "Floor General", (s, a) => a.Box.ast);
        Compare("perimeter defence 40 to 95, plus-minus", p => p.ratings.perimD = p.ratings.interiorD = 40, p => p.ratings.perimD = p.ratings.interiorD = 95, (s, a) => a.Box.pm);
        Compare("Gold Deadeye, points a shot", p => p.badges = new BadgeSpec[0], p => p.badges = new[] { new BadgeSpec { id = "deadeye", tier = 3 }, new BadgeSpec { id = "limitless_range", tier = 3 } }, (s, a) => a.Box.pts);

        double Boards(MatchSim s, Agent a) => a.Box.oreb + a.Box.dreb;
        Action<PlayerSpec> Only(string id, int tier) => p => p.badges = new[] { new BadgeSpec { id = id, tier = tier } };
        Action<PlayerSpec> none = p => p.badges = new BadgeSpec[0];
        Compare("Gold Pick Pocket, steals", none, Only("pick_pocket", 4), (s, a) => a.Box.stl);
        Compare("Reaches In, fouls", none, Only("reaches_in", 1), (s, a) => a.Box.pf);
        Compare("Rebound Chaser, boards", none, Only("rebound_chaser", 4), Boards);
        Compare("Quick Trigger, shots", none, Only("quick_trigger", 1), (s, a) => a.Box.fga);
        Compare("Ball Stopper against none, assists", Only("ball_stopper", 1), none, (s, a) => a.Box.ast);
        var all = new[] { "limitless_range", "deadeye", "ankle_breaker", "posterizer", "catch_shoot", "clutch_shooter", "acrobat", "floor_general" };
        double Points(Action<PlayerSpec> change) => Star(change, (s, a) => a.Box.pts);
        double bare = Points(none), stacked = Points(p => p.badges = all.Select(id => new BadgeSpec { id = id, tier = 3 }).ToArray());
        Expect(stacked > bare && stacked < bare + 9, $"eight Gold badges help without taking over: {bare:0.0} to {stacked:0.0} points");
        double shown = plain.Average(s => s.BadgeMoments.Count);
        Expect(shown < 60, $"badges name themselves {shown:0} times a game");

        Console.WriteLine(failed.Count == 0 ? "\nAll checks passed." : $"\n{failed.Count} failed.");
        return failed.Count == 0 ? 0 : 1;
    }
}
