using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The pregame, played out on the floor with the camera following it, like a TV broadcast:
    /// layup lines at both baskets, both teams lined up on the free-throw lines for the anthem, the visitors'
    /// starters announced, the lights out and a tunnel of teammates, then each home starter running out to do
    /// his ritual, and everyone heading to the tip.
    ///
    /// The coach's screen drives it one part at a time with "pregame" commands (warmup, anthem, visitors,
    /// callout, starter + index, tip, end), the same names the crowd's pregame uses, and lays short captions over it.
    /// Metres, x along the court, z across it, benches at negative z.
    /// </summary>
    public sealed class Pregame
    {
        public enum Part { None, Warmup, Anthem, Visitors, Callout, Starter, Tip }
        enum Task { Wait, Drive, Rebound, Stand, Run }

        sealed class Spot
        {
            public Actor Who;
            public int Side, Line;              // which team, and which layup line
            public bool Starter;
            public int Order;                   // in the five, or in the line-up
            public Task Task;
            public float TaskAt;
            public readonly Gesturer Hands = new Gesturer();
        }

        const float FreeThrowX = Arena.HalfX - 5.8f, Elbow = 2.45f, Gap = 0.9f;
        readonly MatchSim sim;
        readonly Func<Agent, Actor> actorOf;
        readonly Actor[] coaches;
        readonly List<Spot> spots = new List<Spot>();
        readonly List<Spot>[,] lines = { { new List<Spot>(), new List<Spot>() }, { new List<Spot>(), new List<Spot>() } };
        readonly float[] nextLayup = new float[2];
        readonly Gesturer[] coachHands = { new Gesturer(), new Gesturer() };
        float clock, partAt;
        int starter = -1;
        Spot focus;

        public Part Now { get; private set; } = Part.None;
        public bool Active => Now != Part.None;

        public Pregame(MatchSim sim, Actor[] coaches, Func<Agent, Actor> actorOf) { this.sim = sim; this.coaches = coaches; this.actorOf = actorOf; }

        /// <summary>The basket each team warms up at: its own end, nearest its bench seats.</summary>
        static float End(int side) => side == 0 ? -1 : 1;
        static Vector2 Rim(int side) => new Vector2(End(side) * (Arena.RimX - 0.9f), 0);

        void Begin()
        {
            spots.Clear();
            for (int s = 0; s < 2; s++)
            {
                lines[s, 0].Clear();
                lines[s, 1].Clear();
                var side = sim.Sides[s];
                int n = 0;
                foreach (var a in side.Roster)
                {
                    var actor = actorOf(a);
                    if (actor.Walk == null) actor.Walk = new Walker();
                    var spot = new Spot { Who = actor, Side = s, Line = n % 2, Starter = side.IndexOnFloor(a) >= 0, Order = side.IndexOnFloor(a) >= 0 ? side.IndexOnFloor(a) : 5 + n };
                    lines[s, spot.Line].Add(spot);
                    spots.Add(spot);
                    var w = actor.Walk;
                    w.At = w.Goal = LinePlace(s, spot.Line, lines[s, spot.Line].Count - 1);
                    w.Speed = Vector2.Zero;
                    w.Via.Clear();
                    w.Yaw = w.Face = End(s) > 0 ? MathF.PI / 2 : -MathF.PI / 2;
                    actor.Body.Restart();
                    n++;
                }
                nextLayup[s] = 0.4f + 0.6f * s;
            }
        }

        /// <summary>Where the k-th player stands in a layup line: out from the elbow toward half court.</summary>
        static Vector2 LinePlace(int side, int line, int k)
        {
            float e = End(side);
            return new Vector2(e * (FreeThrowX - 0.6f - k * Gap * 0.55f), (line == 0 ? Elbow : -Elbow) * (1 + k * 0.18f));
        }

        public void Go(string kind, string index)
        {
            if (!Active) Begin();
            Part was = Now;
            Now = kind switch
            {
                "warmup" => Part.Warmup, "welcome" => Part.Warmup, "arrival" => Part.Warmup,
                "anthem" => Part.Anthem, "visitors" => Part.Visitors, "callout" => Part.Callout,
                "starter" => Part.Starter, "tip" => Part.Tip, _ => Now
            };
            partAt = clock;
            if (Now == Part.Starter) starter = int.TryParse(index, out int i) ? i : starter + 1;
            if (Now == Part.Anthem && was != Part.Anthem) LineUp();
            if (Now == Part.Visitors) AnnounceVisitors();
            if (Now == Part.Callout) Tunnel();
            if (Now == Part.Starter) RunOut();
            if (Now == Part.Tip) ToTip();
        }

        public void End() { Now = Part.None; starter = -1; focus = null; }

        // ---- the parts ------------------------------------------------------------

        /// <summary>Each team on its free-throw line extended, facing centre court, where the anthem is sung under the video board.</summary>
        void LineUp()
        {
            for (int s = 0; s < 2; s++)
            {
                var team = Team(s);
                team.Sort((a, b) => a.Order.CompareTo(b.Order));
                for (int k = 0; k < team.Count; k++)
                {
                    var w = team[k].Who.Walk;
                    w.Via.Clear();
                    // Starters in the middle, the bench outward, so the camera passes the stars first.
                    float z = (k % 2 == 0 ? 1 : -1) * (0.45f + (k / 2) * 0.82f);
                    w.Goal = new Vector2(End(s) * FreeThrowX, z);
                    w.Face = End(s) > 0 ? -MathF.PI / 2 : MathF.PI / 2;
                    w.Top = 1.5f;
                    team[k].Task = Task.Stand;
                }
            }
        }

        /// <summary>The visitors' five step forward toward centre court as each name is read.</summary>
        void AnnounceVisitors()
        {
            int away = 1;
            foreach (var p in Team(away))
            {
                if (!p.Starter) continue;
                var w = p.Who.Walk;
                w.Via.Clear();
                w.Goal = new Vector2(1.4f + p.Order * 0.95f, 1.6f);
                w.Face = MathF.PI;
                w.Top = 2.2f;
                p.TaskAt = clock + p.Order * 0.7f;
                p.Task = Task.Run;
            }
        }

        /// <summary>Lights out. The home bench makes a tunnel from the bench to centre court; the five wait at its far end.</summary>
        void Tunnel()
        {
            int home = 0, k = 0;
            foreach (var p in Team(home))
            {
                var w = p.Who.Walk;
                w.Via.Clear();
                w.Top = 2.2f;
                if (p.Starter)
                {
                    w.Goal = new Vector2(-2.3f + p.Order * 0.55f, Arena.SidelineZ + 0.4f);
                    w.Face = 0;
                }
                else
                {
                    // Two facing rows across the floor, a step apart, from the sideline in.
                    bool left = k % 2 == 0;
                    w.Goal = new Vector2(-1.6f + (left ? -0.75f : 0.75f), Arena.SidelineZ + 1.8f + (k / 2) * 0.9f);
                    w.Face = left ? MathF.PI / 2 : -MathF.PI / 2;
                    k++;
                }
                p.Task = Task.Stand;
            }
        }

        /// <summary>One home starter runs through the tunnel to centre court, does his thing, and takes his place in the row.</summary>
        void RunOut()
        {
            focus = null;
            foreach (var p in Team(0)) if (p.Starter && p.Order == starter) focus = p;
            if (focus == null) return;
            var w = focus.Who.Walk;
            w.Via.Clear();
            w.Via.Add(new Vector2(-1.6f, Arena.SidelineZ + 1.4f));
            w.Via.Add(new Vector2(-1.6f, -1.2f));
            w.Goal = new Vector2(-1.4f - starter * 0.95f, 1.6f);
            w.Face = 0;
            w.Top = 3.2f;
            focus.Task = Task.Run;
            focus.TaskAt = clock;
        }

        /// <summary>Starters to the centre circle, everyone else to the bench.</summary>
        void ToTip()
        {
            for (int s = 0; s < 2; s++)
            {
                int seat = 0;
                foreach (var p in Team(s))
                {
                    var w = p.Who.Walk;
                    w.Via.Clear();
                    w.Top = 1.6f;
                    if (p.Starter)
                    {
                        float a = (p.Order - 2) * 0.5f;
                        w.Goal = new Vector2(End(s) * (1.2f + 1.5f * MathF.Cos(a)), 2.2f * MathF.Sin(a));
                        w.Face = End(s) > 0 ? -MathF.PI / 2 : MathF.PI / 2;
                    }
                    else
                    {
                        w.Goal = Arena.Seat(s, seat++) + new Vector2(0, 0.6f);
                        w.Face = 0;
                    }
                    p.Task = Task.Stand;
                }
            }
        }

        List<Spot> Team(int side) { var l = new List<Spot>(); foreach (var p in spots) if (p.Side == side) l.Add(p); return l; }

        // ---- every frame ------------------------------------------------------------

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            float t = clock - partAt;
            if (Now == Part.Warmup) Layups();
            foreach (var p in spots)
            {
                var body = p.Who.Body;
                var w = p.Who.Walk;
                p.Hands.Apply(body, clock);
                if (Now == Part.Anthem && w.There)
                {
                    // Right hand over the heart, eyes up to the flag.
                    Vector3 f = body.Forward, r = new Vector3(f.Z, 0, -f.X);
                    body.Reach(true, body.Chest + f * 0.13f - r * 0.07f + new Vector3(0, 0.04f, 0), Math.Min(1, (t - 1) / 0.6f));
                    body.LookAt = new Vector3(0, 6.5f, 0);
                }
                else body.LookAt = Now == Part.Starter && focus != null && p != focus ? focus.Who.Body.Chest + new Vector3(0, 0.2f, 0) : (Vector3?)null;
                if (Now == Part.Visitors && p.Task == Task.Run && clock < p.TaskAt) { w.Update(body, clock, 0.0001f); }
                else w.Update(body, clock, dt);
                if (Now == Part.Starter && p == focus && w.There && !p.Hands.Busy(clock) && clock - p.TaskAt > 1) p.Hands.Do(Ritual(p), clock, 1.8f);
                if (Now == Part.Starter && !p.Starter && focus != null && Vector2.Distance(w.At, focus.Who.Walk.At) < 1.6f) p.Hands.Do(Gesture.Clap, clock, 0.9f);
                if (Now == Part.Starter && p.Starter && p != focus && p.Side == 0 && w.There && p.Order < starter && focus != null && focus.Who.Walk.There) p.Hands.Do(Gesture.Fists, clock, 0.6f);
                p.Who.Near = true;
                into.Add(p.Who);
            }
            for (int s = 0; s < 2; s++)
            {
                var c = coaches[s];
                c.Walk.Goal = new Vector2(End(s) * (Now == Part.Anthem ? FreeThrowX : 6.5f), Now == Part.Anthem ? -6.2f : Arena.SidelineZ);
                c.Walk.Face = Now == Part.Anthem ? (End(s) > 0 ? -MathF.PI / 2 : MathF.PI / 2) : 0;
                coachHands[s].Apply(c.Body, clock);
                if (Now == Part.Anthem && c.Walk.There) c.Body.Reach(true, c.Body.Chest + c.Body.Forward * 0.13f, 1);
                if (Now == Part.Starter && s == 0 && !coachHands[s].Busy(clock) && focus != null && focus.Who.Walk.There) coachHands[s].Do(Gesture.Clap, clock, 1.2f);
                c.Walk.Update(c.Body, clock, dt);
                c.Near = true;
                into.Add(c);
            }
            Frame(t, dt, eye);
        }

        /// <summary>Two lines at the elbows; the front of one drives for a layup while the front of the other rebounds, then they swap lines.</summary>
        void Layups()
        {
            for (int s = 0; s < 2; s++)
            {
                var shoot = lines[s, 0];
                var board = lines[s, 1];
                if (clock >= nextLayup[s] && shoot.Count > 0 && board.Count > 0)
                {
                    nextLayup[s] = clock + 1.9f;
                    var a = shoot[0];
                    var b = board[0];
                    shoot.RemoveAt(0);
                    board.RemoveAt(0);
                    Start(a, Task.Drive, Rim(s) + new Vector2(-End(s) * 0.2f, 0.35f));
                    Start(b, Task.Rebound, Rim(s) + new Vector2(-End(s) * 0.5f, -0.6f));
                }
                foreach (var p in spots)
                {
                    if (p.Side != s) continue;
                    var w = p.Who.Walk;
                    if ((p.Task == Task.Drive || p.Task == Task.Rebound) && w.There)
                    {
                        if (p.TaskAt > clock) p.TaskAt = clock;
                        // At the rim: the shooter lays it up, the rebounder catches it as it comes through.
                        float up = clock - p.TaskAt;
                        if (up < 0.6f)
                        {
                            Vector3 rim = new Vector3(End(s) * Arena.RimX, p.Task == Task.Drive ? Arena.RimY - 0.1f : 2.3f, 0);
                            p.Who.Body.Reach(true, rim, Math.Min(1, up / 0.25f));
                            if (p.Task == Task.Rebound) p.Who.Body.Reach(false, rim, Math.Min(1, up / 0.25f));
                            continue;
                        }
                        // To the back of the other line.
                        var to = p.Task == Task.Drive ? lines[s, 1] : lines[s, 0];
                        p.Line = p.Task == Task.Drive ? 1 : 0;
                        to.Add(p);
                        p.Task = Task.Wait;
                    }
                }
                for (int line = 0; line < 2; line++)
                    for (int k = 0; k < lines[s, line].Count; k++)
                    {
                        var w = lines[s, line][k].Who.Walk;
                        w.Goal = LinePlace(s, line, k);
                        w.Face = End(s) > 0 ? MathF.PI / 2 : -MathF.PI / 2;
                        w.Top = 2.4f;
                    }
            }
        }

        void Start(Spot p, Task task, Vector2 goal)
        {
            var w = p.Who.Walk;
            w.Via.Clear();
            w.Goal = goal;
            w.Top = task == Task.Drive ? 3.6f : 3.0f;
            w.Face = End(p.Side) > 0 ? MathF.PI / 2 : -MathF.PI / 2;
            p.Task = task;
            // Set again when the player gets to the rim.
            p.TaskAt = clock + 99;
        }

        /// <summary>The same ritual every night: it comes from who he is.</summary>
        static Gesture Ritual(Spot p)
        {
            int h = 0;
            foreach (char c in p.Who.Player?.Spec.id ?? "") h = h * 31 + c;
            Gesture[] list = { Gesture.Both, Gesture.Fists, Gesture.Up, Gesture.Clap, Gesture.Point, Gesture.Hands };
            return list[Math.Abs(h) % list.Length];
        }

        // ---- the camera ----------------------------------------------------------------

        void Frame(float t, float dt, Eye eye)
        {
            bool cut = t < dt * 1.5f;
            switch (Now)
            {
                case Part.Warmup:
                {
                    // A slow sweep round the bowl, then down low behind whoever is driving to the home basket.
                    if (t < 6)
                    {
                        float a = -0.6f + t * 0.09f;
                        eye.Ease(new Vector3(17 * MathF.Sin(a), 7.5f - t * 0.4f, 15 * MathF.Cos(a)), new Vector3(0, 1.2f, 0), 46, 1.5f, dt, cut);
                    }
                    else
                    {
                        Spot driver = null;
                        foreach (var p in spots) if (p.Side == 0 && p.Task == Task.Drive) driver = p;
                        Vector3 look = driver != null ? driver.Who.Body.Chest : new Vector3(Rim(0).X, 1.6f, 0);
                        eye.Ease(new Vector3(-FreeThrowX + 2.5f, 1.5f, 5.2f), look, 40, 1.8f, dt, t < 6 + dt * 1.5f);
                    }
                    break;
                }
                case Part.Anthem:
                {
                    // Along the home line at eye height, face by face, then across to the visitors, then wide from centre court.
                    if (t < 5)
                    {
                        float z = -4.6f + t * 1.8f;
                        eye.Ease(new Vector3(-FreeThrowX + 1.9f, 1.75f, z), new Vector3(-FreeThrowX, 1.75f, z + 1.3f), 42, 4, dt, cut);
                    }
                    else if (t < 9)
                    {
                        float z = 4.6f - (t - 5) * 1.8f;
                        eye.Ease(new Vector3(FreeThrowX - 1.9f, 1.75f, z), new Vector3(FreeThrowX, 1.75f, z - 1.3f), 42, 4, dt, t < 5 + dt * 1.5f);
                    }
                    else eye.Ease(new Vector3(0, 1.2f, 3.8f), new Vector3(-FreeThrowX, 2.0f, 0), 62, 1.2f, dt, t < 9 + dt * 1.5f);
                    break;
                }
                case Part.Visitors:
                    eye.Ease(new Vector3(3.6f, 1.6f, 7.2f), new Vector3(3.2f, 1.5f, 1.6f), 44, 1.5f, dt, cut);
                    break;
                case Part.Callout:
                    // Low at the centre-court end of the tunnel, looking back down it to the bench.
                    eye.Ease(new Vector3(-1.6f, 1.1f, -1.0f), new Vector3(-1.6f, 1.5f, Arena.SidelineZ + 1), 50, 2, dt, cut);
                    break;
                case Part.Starter:
                {
                    if (focus == null) break;
                    var w = focus.Who.Walk;
                    Vector3 chest = focus.Who.Body.Chest;
                    if (!w.There)
                    {
                        // Backing away in front of him as he comes down the tunnel.
                        Vector2 dir = w.Speed.LengthSquared() > 0.2f ? Vector2.Normalize(w.Speed) : new Vector2(0, 1);
                        eye.Ease(new Vector3(chest.X + dir.X * 3.4f, 1.45f, chest.Z + dir.Y * 3.4f), chest + new Vector3(0, 0.15f, 0), 46, 3.5f, dt, cut);
                    }
                    else eye.Ease(new Vector3(chest.X + 0.4f, 1.55f, chest.Z + 2.6f), chest + new Vector3(0, 0.25f, 0), 38, 2.2f, dt, false);
                    break;
                }
                case Part.Tip:
                    eye.Ease(new Vector3(0, 6.5f, 13.5f), new Vector3(0, 0.8f, 0), 48, 1, dt, cut);
                    break;
            }
        }
    }
}
