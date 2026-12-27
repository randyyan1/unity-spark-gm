using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Short scenes round the match: warm-ups before the tip, the bench going up after a big play, the man who made it on his
    /// way back, the coach who saw it happen to him, and the handshakes at the end. Play waits while one is on, so nothing
    /// is missed.
    /// </summary>
    public sealed class Cutscenes
    {
        sealed class Shooter { public Actor Who; public Vector2 Spot; public float End, Phase; public int Turn = -1; public bool Rebounds; }

        readonly Show show;
        readonly Dictionary<Actor, Gesturer> hands = new Dictionary<Actor, Gesturer>();
        readonly List<Shooter> shooters = new List<Shooter>();
        readonly List<Actor> cast = new List<Actor>();
        float clock, length;
        string kind = "";
        Actor hero, friend;
        int side;

        public Cutscenes(Show show) { this.show = show; }

        /// <summary>A scene is on that play waits for.</summary>
        public bool Active { get; private set; }

        Gesturer Hands(Actor a) { if (!hands.TryGetValue(a, out var g)) hands[a] = g = new Gesturer(); return g; }

        static void Put(Actor a, Vector2 at, float yaw)
        {
            if (a.Walk == null) a.Walk = new Walker();
            var w = a.Walk;
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Via.Clear();
            a.Body.Restart();
        }

        void Move(Actor a, float dt, List<Actor> into, Vector3? look, Act act = Act.None, float start = 0, float lasts = 0, float lift = 0)
        {
            Hands(a).Apply(a.Body, clock);
            a.Body.LookAt = look;
            a.Walk.Update(a.Body, clock, dt, act, start, lasts, lift);
            a.Near = true;
            into.Add(a);
        }

        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
        static Vector3 Rim(float end) => new Vector3(end * MatchSim.RimX * Stage.Foot, 3.05f, 0);

        // ---- warm-ups --------------------------------------------------------------

        const float Beat = 5.4f, Up = 2.1f, Lets = Up + 0.55f, Falls = Lets + 1.0f, Lands = Falls + 0.5f;

        /// <summary>How many of each squad take part; the last of them stands under the basket.</summary>
        public const int Shooting = 6;
        /// <summary>Decides whether a player's next one goes in, by how many he has taken. Left out, it is only for show.</summary>
        public Func<Agent, int, bool> Drops;

        /// <summary>Back out to shoot, from the locker room.</summary>
        public void Again() => shooters.Clear();

        void Gather()
        {
            clock = 0;
            shooters.Clear();
            foreach (var team in show.Sim.Sides)
            {
                float end = team.Index == 0 ? 1 : -1;
                var squad = team.Roster.Take(Shooting + 1).ToList();
                for (int i = 0; i < squad.Count; i++)
                {
                    bool under = i == Shooting;
                    // Round the arc, some a step inside it.
                    float a = (i - 2.5f) * 0.52f, r = i % 2 == 0 ? 7.35f : 5.2f;
                    var rim = Rim(end);
                    var spot = under ? new Vector2(rim.X - end * 0.9f, 0.9f) : new Vector2(rim.X - end * r * MathF.Cos(a), r * MathF.Sin(a));
                    var s = new Shooter { Who = show.ActorOf(squad[i]), Spot = spot, End = end, Phase = i * 0.93f + (team.Index == 0 ? 0 : 0.45f), Rebounds = under };
                    Vector2 to = under ? new Vector2(-end, 0) : new Vector2(rim.X, 0) - spot;
                    Put(s.Who, spot, MathF.Atan2(to.X, to.Y));
                    shooters.Add(s);
                }
            }
        }

        /// <summary>Both teams shooting around until somebody starts the night. Looks across the floor from beside the scorer's table.</summary>
        public void WarmUp(float dt, List<Actor> into, Eye eye)
        {
            if (shooters.Count == 0) Gather();
            clock += dt;
            foreach (var s in shooters)
            {
                var b = s.Who.Body;
                var rim = Rim(s.End);
                if (s.Rebounds)
                {
                    // A few claps for a good one, and in between he just waits for the next.
                    if (!Hands(s.Who).Busy(clock)) Hands(s.Who).Do(Gesture.Clap, clock + 4 + 2.5f * MathF.Abs(MathF.Sin(clock * 3 + s.Phase)), 1.6f);
                    s.Who.Walk.Goal = s.Spot + new Vector2(0, 0.9f * MathF.Sin(clock * 0.35f));
                    Move(s.Who, dt, into, new Vector3(rim.X - s.End * 5, 1.6f, 0));
                    continue;
                }
                float at = clock + s.Phase, t = at % Beat, start = clock - t;
                int turn = (int)(at / Beat);
                if (turn != s.Turn)
                {
                    // A step to a new spot for the next one.
                    s.Turn = turn;
                    float slide = 0.55f * MathF.Sin(turn * 2.4f + s.Phase * 7);
                    Vector2 rel = s.Spot - new Vector2(rim.X, 0), across = Vector2.Normalize(new Vector2(-rel.Y, rel.X));
                    s.Who.Walk.Goal = s.Spot + across * slide;
                }
                s.Who.Walk.Sideways = true;
                // Down in the knees before the ball gets to him, up again once he has seen it fall.
                s.Who.Walk.Low = Math.Min(Smooth((t - 0.15f) / 0.6f), 1 - Smooth((t - Falls + 0.3f) / 0.8f));
                b.Crouch = 0.075f * Math.Min(Smooth((t - 0.7f) / 0.6f), 1 - Smooth((t - Up + 0.25f) / 0.3f));
                Vector2 face = new Vector2(rim.X, 0) - s.Who.Walk.At;
                s.Who.Walk.Face = MathF.Atan2(face.X, face.Y);
                Vector3 f = b.Forward, r = new Vector3(f.Z, 0, -f.X), pocket = b.Chest + f * 0.4f * b.Scale - new Vector3(0, 0.22f, 0);
                Vector3 passer = new Vector3(rim.X - s.End * 0.8f, 0.4f, s.Spot.Y * 0.15f), ball;
                bool shot = false;
                bool good = Drops != null ? Drops(s.Who.Player, turn) : MathF.Sin(turn * 5.1f + s.Phase * 11) > -0.35f;
                const float Sent = 0.65f, Caught = 1.6f;
                if (t < Caught)
                {
                    // Out to him off one bounce.
                    float k = Math.Max(0, (t - Sent) / (Caught - Sent)), hop = k < 0.6f ? 1 - k / 0.6f : (k - 0.6f) / 0.4f;
                    ball = Vector3.Lerp(passer, pocket, k);
                    ball.Y = k < 0.6f ? 0.12f + 1.0f * hop * (2 - hop) * 0.6f : 0.12f + (pocket.Y - 0.12f) * (1 - (1 - hop) * (1 - hop));
                    if (k > 0.55f) Hold(b, k > 0.95f ? ball : pocket, Smooth((k - 0.55f) / 0.25f));
                }
                else if (t < Up + 0.12f) { ball = pocket; Hold(b, pocket, 1); }
                else if (t < Lets) { ball = pocket; shot = true; }
                else
                {
                    Vector3 from = b.World + new Vector3(0, 2.4f * b.Scale, 0) + f * 0.35f, to = rim + (good ? Vector3.Zero : new Vector3(-s.End * 0.23f, 0.05f, 0.12f));
                    if (t < Falls)
                    {
                        float k = (t - Lets) / (Falls - Lets);
                        ball = Vector3.Lerp(from, to, k);
                        ball.Y += 4 * 1.5f * k * (1 - k);
                    }
                    else if (t < Lands)
                    {
                        float k = (t - Falls) / (Lands - Falls);
                        ball = to + new Vector3(-s.End * (good ? 0.1f : 1.2f) * k, 0, good ? 0 : 0.6f * k);
                        ball.Y = 0.12f + (to.Y - 0.12f) * (1 - k * k);
                    }
                    else
                    {
                        float k = (t - Lands) / (Beat - Lands);
                        Vector3 down = to + new Vector3(-s.End * (good ? 0.1f : 1.2f), 0, good ? 0 : 0.6f);
                        ball = Vector3.Lerp(down, passer, Smooth(k));
                        ball.Y = 0.12f + 0.85f * MathF.Abs(MathF.Cos(k * MathF.PI * 1.5f - MathF.PI / 2)) * (1 - k * 0.6f);
                    }
                    if (t < Lets + 0.5f) b.Follow(true, Smooth((t - Lets) / 0.11f) * (1 - Smooth((t - Lets - 0.3f) / 0.2f)));
                }
                if (t > Up - 0.5f && t < Lets + 0.9f) b.Leap = 0.3f;
                Move(s.Who, dt, into, t > Caught && t < Lands ? rim : ball, Act.JumpShot, start + Up, 1.05f);
                // The arms are the recorded shot, and the ball lies in his hands.
                if (shot) ball = Vector3.Lerp(pocket, b.Cradle(0.121f, Smooth((b.Palm(true).Y - b.Chest.Y - 0.05f) / 0.35f)), Smooth((t - Up - 0.12f) / 0.14f));
                if (t > Caught - 0.12f && t < Lets) b.Grasp(ball, 0.121f, true, true, !shot ? 0 : Smooth((ball.Y - b.Chest.Y - 0.05f) / 0.3f));
                Globe(show.Props, ball, 0.121f, new Vector3(0.62f, 0.24f, 0.07f));
            }
            float sway = MathF.Sin(clock * 0.09f);
            eye.Set(new Vector3(-4.6f + sway * 1.2f, 1.75f, -8.0f), new Vector3(-9.6f + sway * 1.4f, 1.55f, 2.5f), 50);
        }

        static void Hold(Performer b, Vector3 ball, float w)
        {
            Vector3 f = b.Forward, r = new Vector3(f.Z, 0, -f.X) * 0.13f;
            b.Reach(!b.Lefty, ball + r, w);
            b.Reach(b.Lefty, ball - r, w);
        }

        internal static void Globe(Shape into, Vector3 at, float radius, Vector3 col)
        {
            const int Around = 10, Rows = 6;
            int first = into.P.Count;
            for (int i = 0; i <= Rows; i++)
                for (int k = 0; k <= Around; k++)
                {
                    float v = i / (float)Rows * MathF.PI, u = k / (float)Around * 2 * MathF.PI;
                    var n = new Vector3(MathF.Sin(v) * MathF.Cos(u), MathF.Cos(v), MathF.Sin(v) * MathF.Sin(u));
                    into.P.Add(at + n * radius);
                    into.N.Add(n);
                    into.Uv.Add(new Vector2(0.7f, 0));
                    into.Col.Add(new Vector4(col, 1));
                }
            for (int i = 0; i < Rows; i++)
                for (int k = 0; k < Around; k++)
                {
                    int a = first + i * (Around + 1) + k, b = a + Around + 1;
                    into.T.AddRange(new[] { a, a + 1, b, b, a + 1, b + 1 });
                }
        }

        // ---- between plays -----------------------------------------------------------

        public void Begin(string what, Agent of)
        {
            kind = what;
            clock = 0;
            side = of.Team.Index;
            Active = true;
            hero = show.ActorOf(of);
            float way = hero.Body.World.X >= 0 ? -1 : 1;
            switch (kind)
            {
                case "bench":
                    length = 2.6f;
                    show.Sideline.Cheer(side, show.Play, 5);
                    break;
                case "coach":
                    length = 2.4f;
                    show.Sideline.Signal(1 - side, Gesture.Hands, show.Play + 0.2f, 1.8f);
                    break;
                case "mascot": case "dance": length = 3.4f; break;
                default:
                    // Back up the floor, letting everyone know, with a team-mate coming over to share it.
                    length = 3.3f;
                    Put(hero, new Vector2(-way * 4.5f, 1.2f), way * MathF.PI / 2);
                    hero.Walk.Goal = new Vector2(way * 4, 0.4f);
                    hero.Walk.Top = 2.3f;
                    hero.Walk.Speed = new Vector2(way * 2, 0);
                    friend = show.ActorOf(of.Team.Five.First(a => a != of));
                    Put(friend, new Vector2(way * 2.6f, 2.1f), -way * MathF.PI / 2);
                    friend.Walk.Goal = new Vector2(way * 0.6f, 1.45f);
                    friend.Walk.Top = 1.9f;
                    Hands(hero).Do(of.Rt.swagger > 70 ? Gesture.Fists : of.Rt.swagger > 45 ? Gesture.Up : Gesture.Clap, 0.35f, 1.5f);
                    break;
            }
        }

        /// <summary>The horn has gone for the last time: the winners jump on each other, the coaches shake hands.</summary>
        public void Finish()
        {
            kind = "final";
            clock = 0;
            length = float.MaxValue;
            Active = true;
            int won = show.Sim.Margin(0) > 0 ? 0 : 1;
            side = won;
            cast.Clear();
            var winners = show.Sim.Sides[won].Roster.Take(9).ToList();
            for (int i = 0; i < winners.Count; i++)
            {
                var a = show.ActorOf(winners[i]);
                float g = i * 2 * MathF.PI / winners.Count, r = i == 0 ? 0 : 0.95f + 0.45f * (i % 2);
                Put(a, new Vector2(MathF.Sin(g), MathF.Cos(g)) * (r + 2.6f) + new Vector2(0, 1.5f), g + MathF.PI);
                a.Walk.Goal = new Vector2(MathF.Sin(g), MathF.Cos(g)) * r + new Vector2(0, 1.5f);
                a.Walk.Top = 3.2f;
                cast.Add(a);
            }
            var losers = show.Sim.Sides[1 - won].Five;
            for (int i = 0; i < losers.Length; i++)
            {
                var a = show.ActorOf(losers[i]);
                Put(a, new Vector2(5.5f + i * 1.1f, 2.2f - i * 0.9f), MathF.PI);
                a.Walk.Goal = new Vector2(9 + i * 0.9f, -7.2f);
                a.Walk.Top = 1.25f;
                if (i % 2 == 0) Hands(a).Do(Gesture.Hands, 0.5f + i * 0.4f, 1.6f);
                cast.Add(a);
            }
            for (int s = 0; s < 2; s++)
            {
                var c = show.Sideline.Coaches[s];
                float x = s == 0 ? -1 : 1;
                Put(c, new Vector2(x * 3.6f, -5.4f), -x * MathF.PI / 2);
                c.Walk.Goal = new Vector2(x * 0.42f, -5.4f);
                c.Walk.Top = 1.5f;
            }
        }

        public void Skip() { if (kind != "final") Active = false; }
        public void End() { Active = false; kind = ""; }

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            if (clock > length) { Active = false; return; }
            switch (kind)
            {
                case "bench":
                {
                    float end = side == 0 ? -1 : 1, x = end * 7.0f;
                    show.Sideline.Update(show.Play + clock, dt, new Vector3(x, 1.2f, 0), side, into, true);
                    into.RemoveAll(a => a.Body.World.X * end < 0);
                    eye.Set(new Vector3(x + end * (1.4f - clock * 0.5f), 1.35f, -5.6f), new Vector3(x - end * 0.1f, 1.2f, Arena.BenchZ), 56);
                    break;
                }
                case "coach":
                {
                    show.Sideline.Update(show.Play + clock, dt, new Vector3(0, 1.4f, 0), side, into, true);
                    float end = side == 0 ? 1 : -1;
                    into.RemoveAll(a => a.Body.World.X * end < 0);
                    var c = show.Sideline.Coaches[1 - side].Body.World;
                    eye.Set(new Vector3(c.X - end * (1.3f - clock * 0.12f), 1.62f, c.Z + 2.3f), new Vector3(c.X, 1.45f, c.Z), 40);
                    break;
                }
                case "mascot": case "dance": show.Spirit.Scene(kind, clock, dt, into, eye); break;
                case "final": Final(dt, into, eye); if (side == 0) show.Spirit?.Party(clock, dt, into); break;
                default:
                {
                    Vector3 w = hero.Body.World, f = friend.Body.World;
                    float near = Vector3.Distance(w, f), five = 1 - Smooth((near - 1.0f) / 0.5f);
                    if (five > 0)
                    {
                        // Hands meet between them.
                        Vector3 meet = (hero.Body.Chest + friend.Body.Chest) / 2 + new Vector3(0, 0.12f, 0);
                        hero.Body.Reach(true, meet, five);
                        friend.Body.Reach(true, meet, five);
                    }
                    Move(friend, dt, into, hero.Body.Chest + new Vector3(0, 0.3f, 0));
                    Move(hero, dt, into, clock < 1.8f ? new Vector3(w.X, 5, 14) : friend.Body.Chest + new Vector3(0, 0.3f, 0));
                    float way = hero.Walk.Goal.X > 0 ? 1 : -1;
                    eye.Set(new Vector3(w.X + way * (2.5f - clock * 0.15f), 1.25f, w.Z - 1.2f), new Vector3(w.X, 1.5f, w.Z), 44);
                    break;
                }
            }
        }

        void Final(float dt, List<Actor> into, Eye eye)
        {
            int n = cast.Count - 5;
            Vector3 heart = new Vector3(0, 1.6f, 1.5f);
            for (int i = 0; i < cast.Count; i++)
            {
                var a = cast[i];
                var b = a.Body;
                float calm = 1 - 0.75f * Smooth((clock - 9) / 5);
                if (i < n && a.Walk.There)
                {
                    float t = clock * 6.2f + i * 0.35f;
                    Vector3 r = new Vector3(b.Forward.Z, 0, -b.Forward.X);
                    b.Reach(true, b.World + new Vector3(0, (1.95f + 0.16f * MathF.Sin(t)) * b.Scale, 0) + b.Forward * 0.3f + r * 0.15f, calm);
                    if (i % 3 == 0) b.Reach(false, b.World + new Vector3(0, (1.9f + 0.16f * MathF.Sin(t + 1)) * b.Scale, 0) + b.Forward * 0.3f - r * 0.2f, calm);
                    Move(a, dt, into, heart, lift: 0.13f * calm * MathF.Abs(MathF.Sin(t * 0.5f)));
                }
                else Move(a, dt, into, i < n ? heart : b.World + b.Forward * 2 + new Vector3(0, 0.6f, 0));
            }
            for (int s = 0; s < 2; s++)
            {
                var c = show.Sideline.Coaches[s];
                var o = show.Sideline.Coaches[1 - s];
                float shake = Smooth((1.35f - Vector3.Distance(c.Body.World, o.Body.World)) / 0.3f) * (1 - Smooth((clock - 7) / 1));
                if (shake > 0) c.Body.Reach(true, (c.Body.World + o.Body.World) / 2 + new Vector3(0, 1.12f + 0.03f * MathF.Sin(clock * 9), 0), shake);
                if (clock > 7.5f) { c.Walk.Goal = new Vector2((s == 0 ? -1 : 1) * 8, -7.6f); c.Walk.Top = 1.3f; }
                Move(c, dt, into, clock < 7.5f ? o.Body.Chest + new Vector3(0, 0.3f, 0) : (Vector3?)null);
            }
            if (clock < 5.5f) eye.Set(new Vector3(0.9f - clock * 0.12f, 1.55f, -8.1f), new Vector3(0, 1.35f, -4.6f), 44);
            else
            {
                float turn = 0.4f + (clock - 5.5f) * 0.05f;
                eye.Set(new Vector3(7.2f * MathF.Sin(turn), 1.9f, 1.5f - 7.2f * MathF.Cos(turn)), new Vector3(0, 1.35f, 1.5f), 46);
            }
        }
    }
}
