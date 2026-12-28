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
        readonly List<Actor> assistants = new List<Actor>();
        /// <summary>When true, PracticeScene owns the assistants on their feet instead of seating them on the bench.</summary>
        public bool Practice;
        /// <summary>The coach's box: from the mark 28 feet out to the end of the bench.</summary>
        const float BoxIn = 5.95f, BoxOut = 11.4f;

        public Sideline(MatchSim sim, MotionLibrary lib, Skeleton body, Func<Agent, Actor> actorOf)
        {
            this.sim = sim;
            this.actorOf = actorOf;
            for (int s = 0; s < 2; s++)
            {
                var spec = sim.Sides[s].Spec;
                int seed = 0;
                foreach (char c in spec.id ?? "") seed += c;
                float tall = 1.84f + 0.03f * (seed % 4);
                int build = body.People?.Cast(spec.coachLook, tall, seed + s, 52) ?? 1;
                var p = new Performer(lib, body, build, tall, false) { Jacket = true };
                Coaches[s] = new Actor
                {
                    Body = p, Name = "Coach", Near = true, Outfit = Outfit.Coach(seed + s, Shape.Rgb(spec.primary), build).As(body.People?.At(build)),
                    Walk = new Walker { At = Home(s), Goal = Home(s), Top = 2.6f }
                };
                for (int i = 0; i < Assistants; i++)
                {
                    // Your own assistants sit on your bench; everyone else's are made up.
                    var known = spec.staff != null && i < spec.staff.Length ? spec.staff[i] : null;
                    assistants.Add(Helper(lib, body, spec, known, seed + s * 7 + i + 31, seed + s + i + 1, known != null ? known.heightCm / 100 : 1.80f + 0.04f * i, 44 - i * 8));
                }
                crews[s] = assistants.GetRange(s * Assistants, Assistants);
                for (int i = Assistants; spec.staff != null && i < spec.staff.Length; i++)
                    crews[s].Add(Helper(lib, body, spec, spec.staff[i], seed + i + 31, seed + s + i + 1, spec.staff[i].heightCm / 100, 40));
            }
        }

        readonly List<Actor>[] crews = new List<Actor>[2];
        /// <summary>The head coach's people, the assistant first.</summary>
        public List<Actor> Staff(int side) => crews[side];

        static Actor Helper(MotionLibrary lib, Skeleton body, TeamSpec spec, StaffSpec who, int luck, int suit, float tall, int age)
        {
            int own = body.People?.Cast(who?.look, tall, luck, age) ?? luck % 2;
            return new Actor { Body = new Performer(lib, body, own, tall, false) { Jacket = true }, Name = who?.name ?? "Assistant", Outfit = Outfit.Coach(suit, Shape.Rgb(spec.primary), own).As(body.People?.At(own)) };
        }
        public const int Assistants = 2;
        static Vector2 Home(int side) => new Vector2((side == 0 ? -1 : 1) * 7.6f, Arena.SidelineZ);

/// <summary>Your coach is back on the sideline at once, after a break.</summary>
        public void Place()
        {
            int s = Math.Max(0, sim.UserSide);
            var w = Coaches[s].Walk;
            w.At = w.Goal = Home(s);
            w.Speed = Vector2.Zero;
            w.Yaw = 0;
        }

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
                // Up and down the box with the play, and out to its edge when the play is at the far end.
                float end = s == 0 ? -1 : 1, out_ = Math.Max(BoxIn, Math.Min(BoxOut, 7.6f + (ball.X * end - 5) * 0.42f));
                if (MathF.Abs(w.Goal.X - out_ * end) > 0.75f) w.Goal = new Vector2(out_ * end, Arena.SidelineZ);
                w.Top = 0.95f + Math.Min(0.75f, MathF.Abs(w.Goal.X - w.At.X) * 0.3f);
                w.Face = MathF.Atan2(ball.X - w.At.X, Math.Max(2.2f, ball.Z - w.At.Y)) * 0.92f;
                if (now > nextIdle[s] && !hands[s].Busy(now))
                {
                    double r = rng.NextDouble();
                    if (offense == s && r < 0.45) hands[s].Do(Gesture.Point, now, 1.3f, ball);
                    else if (r < 0.75) hands[s].Do(Gesture.Arms, now, 5 + 3 * (float)rng.NextDouble());
                    else hands[s].Do(r < 0.88 ? Gesture.Clap : Gesture.Palms, now, 1.5f);
                    nextIdle[s] = now + 6 + 7 * (float)rng.NextDouble();
                }
                if (w.There) Gesturer.Rest(c.Body, now, s * 5 + 2);
                hands[s].Apply(c.Body, now);
                c.Body.LookAt = ball;
                w.Update(c.Body, now, dt);
                into.Add(c);
            }
            if (!benches) return;
            for (int s = 0; s < 2; s++)
            {
                int k = 0;
                if (!Practice)
                {
                    for (; k < Assistants; k++)
                    {
                        var actor = assistants[s * Assistants + k];
                        actor.Body.LookAt = ball;
                        actor.Body.Sit(Arena.Seat(s, k), 0.1f * (s == 0 ? 1 : -1), Arena.SeatHeight, 0.5f + 0.2f * k, now, dt);
                        into.Add(actor);
                    }
                }
                foreach (var a in sim.Sides[s].Roster)
                {
                    if (a.OnFloor || k >= Arena.Seats) continue;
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
                        p.ReachFrom(true, new Vector3(0.24f, 0.78f + 0.08f * MathF.Sin(t), 0.14f), 1);
                        p.Shape(true, k % 3 == 0 ? HandShape.Fist : HandShape.Flat);
                        if (k % 2 == 0) p.ReachFrom(false, new Vector3(-0.24f, 0.74f + 0.08f * MathF.Sin(t + 1), 0.14f), 1);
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
