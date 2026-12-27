using System;
using System.Linq;
using System.Threading.Tasks;
using Bm.Match;

// Watches the ten players as a camera would: who stands about, for how long, and what happens before a shot goes up.
static class Flow
{
    sealed class Tally
    {
        public double Off, Still, Ball, BallStill, Def, DefStill, Spells, SpellTime, Longest, Set, SetTime, Pass, Touch, Quick, Acts, Speed, Break, BreakPack, OneAndDone, Sharp, Steps, Room, Near, Looks, Crowd, OneHand, TwoHand, Lob, Spread, Paint;
        public void Add(Tally t) { foreach (var f in typeof(Tally).GetFields()) f.SetValue(this, (double)f.GetValue(this) + (double)f.GetValue(t)); }
    }

    public static int Run(Func<int, MatchSpec> spec, int games)
    {
        var all = new Tally();
        int[,] tried = new int[4, 11], worked = new int[4, 11];
        Parallel.For(0, games, i =>
        {
            var s = spec(i);
            s.seed = i + 1;
            var m = new MatchSim(s) { AutoCoach = true };
            var t = Watch(m);
            lock (all)
            {
                all.Add(t);
                foreach (var a in m.Sides.SelectMany(x => x.Roster))
                    for (int k = 0; k < 4; k++) for (int j = 0; j < Moves.Ids[k].Length; j++) { tried[k, j] += a.Moves.Tried(k, j); worked[k, j] += a.Moves.Worked(k, j); }
            }
        });
        Console.WriteLine($"{games} games, in the half court with the ball live:");
        Console.WriteLine($"  without the ball: standing (under 2 ft/s) {all.Still / all.Off:P0} of the time, average speed {all.Speed / all.Off:0.0} ft/s, standing spells last {all.SpellTime / all.Spells:0.0} s, {all.Longest / all.Spells:P0} of them over 3 s");
        Console.WriteLine($"  with the ball: standing {all.BallStill / all.Ball:P0}; defenders standing {all.DefStill / all.Def:P0}");
        Console.WriteLine($"  a trip: {all.SetTime / all.Set:0.0} s in the half court, {all.Pass / all.Set:0.0} passes, {all.Acts / all.Set:0.0} dribble moves and screens; {all.OneAndDone / all.Set:P0} end without a pass; the ball is passed on after {all.Touch / all.Pass:0.0} s, within a second {all.Quick / all.Pass:P0} of the time");
        Console.WriteLine($"  room: the nearest team-mate is {all.Room / all.Looks:0.0} ft away, within 8 ft {all.Near / all.Looks:P0} of the time; {all.Crowd / all.Looks:0.0} others within 10 ft of the ball; the five cover {all.Spread / all.Looks:0} sq ft, {all.Paint / all.Looks:0.0} of them in the paint");
        Console.WriteLine($"  bringing it up: {all.BreakPack / all.Break:0.0} of the other nine within 8 ft of the ball");
        Console.WriteLine($"  jerks: {1000 * all.Sharp / all.Steps:0.0} in a thousand steps change speed by more than 45 ft/s²");
        Console.WriteLine($"  dunks a game: one hand {all.OneHand / games:0.0}, two hands {all.TwoHand / games:0.0}, alley-oops {all.Lob / games:0.0}");
        for (int k = 0; k < 4; k++)
            Console.WriteLine($"  {Moves.Kinds[k]} a game (worked): " + string.Join(", ", Moves.Ids[k].Select((id, j) => $"{id} {(double)tried[k, j] / games:0.0} ({(double)worked[k, j] / Math.Max(1, tried[k, j]):P0})")));
        return 0;
    }

    /// <summary>The floor inside a string pulled round the five: the area of their convex hull.</summary>
    static double Cover(System.Collections.Generic.List<Vec2> at)
    {
        at = at.OrderBy(p => p.x).ThenBy(p => p.z).ToList();
        double Half(System.Collections.Generic.IEnumerable<Vec2> run)
        {
            var edge = new System.Collections.Generic.List<Vec2>();
            foreach (var p in run)
            {
                while (edge.Count > 1 && (edge[^1].x - edge[^2].x) * (p.z - edge[^2].z) - (edge[^1].z - edge[^2].z) * (p.x - edge[^2].x) <= 0) edge.RemoveAt(edge.Count - 1);
                edge.Add(p);
            }
            double sum = 0;
            for (int i = 1; i < edge.Count; i++) sum += edge[i - 1].x * edge[i].z - edge[i].x * edge[i - 1].z;
            return sum;
        }
        return (Half(at) + Half(Enumerable.Reverse(at))) / 2;
    }

    static Tally Watch(MatchSim m)
    {
        const float dt = 1 / 15f;
        var t = new Tally();
        var idle = new float[10];
        var was = new Vec2[10];
        var acts = new Act[10];
        int trip = -1, passes = 0, before = m.Shots.Count;
        double inSet = 0, held = 0;
        var state = BallState.Dead;
        for (int guard = 0; m.Phase != Phase.Over && guard < 400000; guard++)
        {
            m.Step(dt);
            if (m.Phase == Phase.Break) m.Resume();
            if (m.Trip != trip)
            {
                if (inSet > 1) { t.Set++; t.SetTime += inSet; t.Pass += passes; if (passes == 0) t.OneAndDone++; }
                trip = m.Trip;
                inSet = 0;
                passes = 0;
            }
            if (m.Phase != Phase.Live) { state = m.Ball.State; Array.Clear(idle, 0, 10); for (int i = 0; i < 10; i++) was[i] = m.Floor[i].Vel; continue; }
            if (m.Ball.State == BallState.Pass && state != BallState.Pass && m.Ball.X * m.Dir(m.Offense) > 8) { passes++; t.Touch += held; if (held < 1) t.Quick++; }
            held = m.Ball.State == BallState.Held ? held + dt : 0;
            state = m.Ball.State;
            bool carried = state == BallState.Held || state == BallState.Pass;
            float dir = m.Dir(m.Offense), x = m.Ball.X * dir;
            if (carried && x < 0) { t.Break++; for (int i = 0; i < 10; i++) if (m.Floor[i] != m.Ball.Holder && Vec2.Distance(m.Floor[i].Pos, m.Ball.Floor) < 8) t.BreakPack++; }
            if (carried && x > 14) inSet += dt;
            if (carried && x > 14)
            {
                // Room to play: how far apart the five attackers are, and how many bodies are around the ball.
                t.Looks++;
                foreach (var a in m.Floor.Where(p => p.Team.Index == m.Offense))
                {
                    float d = m.Floor.Where(p => p != a && p.Team == a.Team).Min(p => Vec2.Distance(p.Pos, a.Pos));
                    t.Room += d / 5;
                    if (d < 8) t.Near += 0.2;
                }
                var five = m.Floor.Where(p => p.Team.Index == m.Offense).ToList();
                t.Spread += Cover(five.Select(p => p.Pos).ToList());
                t.Paint += five.Count(p => p.Pos.x * dir > 28 && Math.Abs(p.Pos.z) < 8);
                t.Crowd += m.Floor.Count(p => p != m.Ball.Holder && Vec2.Distance(p.Pos, m.Ball.Floor) < 10);
            }
            for (int i = 0; i < 10; i++)
            {
                var a = m.Floor[i];
                float v = a.Vel.Length;
                t.Steps++;
                if ((a.Vel - was[i]).Length / dt > 45) t.Sharp++;
                was[i] = a.Vel;
                bool off = a.Team.Index == m.Offense;
                if (off && a.Act != acts[i] && (a.Act >= Act.Crossover && a.Act <= Act.PostBack || a.Act == Act.Screen) && x > 14) t.Acts++;
                if (a.Act != acts[i]) { if (a.Act == Act.DunkOne) t.OneHand++; else if (a.Act == Act.DunkTwo) t.TwoHand++; else if (a.Act == Act.AlleyOop) t.Lob++; }
                acts[i] = a.Act;
                if (!carried || x < 14) { idle[i] = 0; continue; }
                if (!off) { t.Def++; if (v < 2) t.DefStill++; continue; }
                if (a == m.Ball.Holder) { t.Ball++; if (v < 2) t.BallStill++; idle[i] = 0; continue; }
                t.Off++;
                t.Speed += v;
                if (v < 2) { t.Still++; idle[i] += dt; }
                else if (idle[i] > 0) { if (idle[i] > 0.4f) { t.Spells++; t.SpellTime += idle[i]; if (idle[i] > 3) t.Longest++; } idle[i] = 0; }
            }
        }
        return t;
    }
}
