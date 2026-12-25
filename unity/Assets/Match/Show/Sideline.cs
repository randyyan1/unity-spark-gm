using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>Both benches and both coaches. Your coach walks the touchline with the play.</summary>
    public sealed class Sideline
    {
        public readonly Actor[] Coaches = new Actor[2];
        readonly Gesturer[] hands = { new Gesturer(), new Gesturer() };
        readonly Random rng = new Random(3);
        readonly float[] nextIdle = { 3, 5 };
        readonly Dictionary<Agent, float> upUntil = new Dictionary<Agent, float>();
        readonly MatchSim sim;
        readonly Func<Agent, Actor> actorOf;
        /// <summary>Where along the touchline your coach is asked to be. The coach camera sets it.</summary>
        public float Follow;
        public bool Roams;

        public Sideline(MatchSim sim, MotionLibrary lib, Skeleton body, Func<Agent, Actor> actorOf)
        {
            this.sim = sim;
            this.actorOf = actorOf;
            for (int s = 0; s < 2; s++)
            {
                var spec = sim.Sides[s].Spec;
                int seed = 0;
                foreach (char c in spec.id ?? "") seed += c;
                var p = new Performer(lib, body, 1, 1.84f + 0.03f * (seed % 4), false);
                Coaches[s] = new Actor
                {
                    Body = p, Name = "Coach", Near = true, Outfit = Outfit.Coach(seed + s, Shape.Rgb(spec.primary), 1),
                    Walk = new Walker { At = new Vector2(s == 0 ? -5.6f : 5.6f, Arena.SidelineZ), Goal = new Vector2(s == 0 ? -5.6f : 5.6f, Arena.SidelineZ), Top = 2.6f }
                };
            }
        }

        public void Place(float x) { var w = Coaches[Math.Max(0, sim.UserSide)].Walk; w.At = w.Goal = new Vector2(x, Arena.SidelineZ); w.Speed = Vector2.Zero; Follow = x; }

        /// <summary>A coach reacts to a call you make, so orders are seen as well as sent.</summary>
        public void Signal(int side, Gesture g, float now, float seconds, Vector3 at = default) => hands[side].Do(g, now, seconds, at);

        public void Cheer(int side, float now, float seconds)
        {
            foreach (var a in sim.Sides[side].Roster) if (!a.OnFloor && rng.NextDouble() < 0.8) upUntil[a] = now + seconds * (0.6f + 0.6f * (float)rng.NextDouble());
            hands[side].Do(rng.NextDouble() < 0.5 ? Gesture.Clap : Gesture.Fists, now, 1.6f);
            if (rng.NextDouble() < 0.5) hands[1 - side].Do(Gesture.Hands, now + 0.2f, 1.4f);
        }

        public void Update(float now, float dt, Vector3 ball, int offense, List<Actor> into, bool benches)
        {
            for (int s = 0; s < 2; s++)
            {
                var c = Coaches[s];
                var w = c.Walk;
                bool mine = s == sim.UserSide;
                float home = (s == 0 ? -1 : 1) * 6.4f, x;
                if (mine && Roams) x = Math.Max(-12.5f, Math.Min(12.5f, Follow));
                else x = home + Math.Max(-2.6f, Math.Min(2.6f, (ball.X - home) * 0.35f));
                // The other coach gives yours room rather than sharing a spot.
                if (!mine && MathF.Abs(x - Coaches[1 - s].Walk.At.X) < 2.6f) x = Coaches[1 - s].Walk.At.X + (s == 0 ? -2.6f : 2.6f);
                if (MathF.Abs(w.Goal.X - x) > (mine && Roams ? 0.5f : 1.3f)) w.Goal = new Vector2(x, Arena.SidelineZ);
                w.Top = mine && Roams ? 1.3f + MathF.Abs(w.At.X - x) * 0.7f : 1.5f;
                w.Top = Math.Min(4.2f, w.Top);
                w.Face = MathF.Atan2(ball.X - w.At.X, Math.Max(2.5f, ball.Z - w.At.Y)) * 0.8f;
                if (now > nextIdle[s] && !hands[s].Busy(now))
                {
                    double r = rng.NextDouble();
                    if (offense == s && r < 0.45) hands[s].Do(Gesture.Point, now, 1.3f, ball);
                    else if (r < 0.75) hands[s].Do(Gesture.Arms, now, 5 + 3 * (float)rng.NextDouble());
                    else hands[s].Do(r < 0.88 ? Gesture.Clap : Gesture.Palms, now, 1.5f);
                    nextIdle[s] = now + 6 + 7 * (float)rng.NextDouble();
                }
                hands[s].Apply(c.Body, now);
                c.Body.LookAt = ball;
                w.Update(c.Body, now, dt);
                into.Add(c);
            }
            if (!benches) return;
            for (int s = 0; s < 2; s++)
            {
                int k = 0;
                foreach (var a in sim.Sides[s].Roster)
                {
                    if (a.OnFloor || k >= 11) continue;
                    var actor = actorOf(a);
                    var p = actor.Body;
                    var at = Arena.Seat(s, k++);
                    p.LookAt = ball;
                    if (upUntil.TryGetValue(a, out float until) && now < until)
                    {
                        if (actor.Walk == null) actor.Walk = new Walker();
                        actor.Walk.At = actor.Walk.Goal = at + new Vector2(0, 0.5f);
                        actor.Walk.Yaw = actor.Walk.Face = 0;
                        float t = now * 9 + k;
                        p.Reach(true, p.World + new Vector3(0.25f, (2.15f + 0.08f * MathF.Sin(t)) * p.Scale, 0.2f), 1);
                        if (k % 2 == 0) p.Reach(false, p.World + new Vector3(-0.25f, (2.1f + 0.08f * MathF.Sin(t + 1)) * p.Scale, 0.2f), 1);
                        actor.Walk.Update(p, now, dt);
                    }
                    else p.Sit(at, 0.12f * MathF.Sin(k * 5 + now * 0.05f), Arena.SeatHeight, 0.35f + 0.25f * MathF.Sin(k * 3.1f), now, dt);
                    actor.Near = false;
                    into.Add(actor);
                }
            }
        }
    }
}
