using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>Both benches and both coaches. Your coach walks the touchline with the play.</summary>
    public sealed class Sideline
    {
        struct BenchEvent { public float From, Until; public int Style; public bool Bad; }

        public readonly Actor[] Coaches = new Actor[2];
        readonly Gesturer[] hands = { new Gesturer(), new Gesturer() };
        readonly Gesturer[] assistHands = { new Gesturer(), new Gesturer() };
        readonly Random rng = new Random(3);
        readonly float[] nextIdle = { 3, 5 };
        readonly float[] nextAssist = { 8, 12 };
        readonly float[] assistStandUntil = { -9, -9 };
        readonly Dictionary<Agent, BenchEvent> events = new Dictionary<Agent, BenchEvent>();
        readonly MatchSim sim;
        readonly MotionLibrary lib;
        readonly Func<Agent, Actor> actorOf;
        readonly List<Actor> assistants = new List<Actor>();
        /// <summary>When true, PracticeScene owns the assistants on their feet instead of seating them on the bench.</summary>
        public bool Practice;
        /// <summary>The coach's box: from the mark 28 feet out to the end of the bench.</summary>
        const float BoxIn = 5.95f, BoxOut = 11.4f;

        static readonly string[] SeatClose = { "SeatLean", "SeatChin", "SeatRest", "SeatPray" };
        static readonly string[] SeatAhead = { "SeatEasy", "SeatLegs", "SeatTalk", "SeatRest" };
        static readonly string[] SeatBehind = { "SeatSad", "SeatThink", "SeatChin", "SeatChinLap", "SeatRest" };
        static readonly string[] SeatTired = { "SeatSweat", "SeatRest", "SeatThink", "SeatChinLap", "SeatEasy", "SeatLegs" };
        static readonly string[] CheerClips = { "SuitCheer", "ArmsWide", "ClapFast", "Point" };
        static readonly string[] BadClips = { "Upset", "HeadDown", "Shrug", "What" };

        public Sideline(MatchSim sim, MotionLibrary lib, Skeleton body, Func<Agent, Actor> actorOf)
        {
            this.sim = sim;
            this.lib = lib;
            this.actorOf = actorOf;
            for (int s = 0; s < 2; s++)
            {
                var spec = sim.Sides[s].Spec;
                int seed = 0;
                foreach (char c in spec.id ?? "") seed += c;
                float tall = spec.coachLook != null && spec.coachLook.heightCm > 100f ? spec.coachLook.heightCm / 100f : 1.84f + 0.03f * (seed % 4);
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

        /// <summary>Bench erupts with staggered timing and varied standing celebrations (clips, towel waves, claps, fist pumps).</summary>
        public void Cheer(int side, float now, float seconds, bool huge = false)
        {
            float chance = huge ? 0.92f : 0.78f;
            int idx = 0;
            foreach (var a in sim.Sides[side].Roster)
            {
                if (a.OnFloor) continue;
                idx++;
                if (rng.NextDouble() < chance)
                {
                    float delay = 0.04f + (float)rng.NextDouble() * 0.28f;
                    float dur = seconds * (0.65f + 0.55f * (float)rng.NextDouble());
                    int style = huge && idx % 3 == 0 ? 1 : rng.Next(0, 5); // 1 = towel wave, 0/2/3/4 = clip or fist pump
                    events[a] = new BenchEvent { From = now + delay, Until = now + delay + dur, Style = style, Bad = false };
                }
            }
            hands[side].Do(rng.NextDouble() < 0.5 ? Gesture.Clap : Gesture.Fists, now, 1.6f);
            if (rng.NextDouble() < 0.55) hands[1 - side].Do(Gesture.Hands, now + 0.2f, 1.4f);
        }

        /// <summary>Bench reacts negatively to a foul, turnover, or opponent highlight (groans, hands on head, shrugs).</summary>
        public void React(int side, float now, float seconds, bool bad = true)
        {
            if (side < 0 || side > 1) return;
            foreach (var a in sim.Sides[side].Roster)
            {
                if (a.OnFloor) continue;
                if (rng.NextDouble() < 0.55)
                {
                    float delay = 0.06f + (float)rng.NextDouble() * 0.25f;
                    events[a] = new BenchEvent { From = now + delay, Until = now + delay + seconds * (0.6f + 0.5f * (float)rng.NextDouble()), Style = rng.Next(0, BadClips.Length), Bad = bad };
                }
            }
        }

        string SeatClip(int margin, float energy, int seatIdx, float now, out float yawBias)
        {
            yawBias = 0f;
            int slot = (int)(now / 15f + seatIdx * 3.7f);
            string[] pool = energy < 65f ? SeatTired
                : Math.Abs(margin) <= 6 ? SeatClose
                : margin > 6 ? SeatAhead : SeatBehind;
            string pick = pool[Math.Abs(slot) % pool.Length];
            if (pick == "SeatTalk") yawBias = seatIdx % 2 == 0 ? 0.28f : -0.28f;
            return lib != null && lib.Has(pick) ? pick : null;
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
            bool shotAloft = ball.Y > 3.25f;
            for (int s = 0; s < 2; s++)
            {
                int margin = sim.Sides[s].Score - sim.Sides[1 - s].Score;
                bool tense = shotAloft || (Math.Abs(margin) <= 6 && sim.Q >= 4 && sim.Clock < 180f);
                int k = 0;
                if (!Practice)
                {
                    if (now > nextAssist[s])
                    {
                        if (rng.NextDouble() < 0.55)
                        {
                            assistStandUntil[s] = now + 3.5f + 3.5f * (float)rng.NextDouble();
                            assistHands[s].Do(rng.NextDouble() < 0.6 ? Gesture.Point : Gesture.Clap, now + 0.4f, 2.0f, ball);
                        }
                        nextAssist[s] = now + 11f + 10f * (float)rng.NextDouble();
                    }
                    for (; k < Assistants; k++)
                    {
                        var actor = assistants[s * Assistants + k];
                        var seat = Arena.Seat(s, k);
                        actor.Body.LookAt = ball;
                        if (k == 0 && now < assistStandUntil[s])
                        {
                            if (actor.Walk == null) actor.Walk = new Walker { At = seat + new Vector2(0, 0.42f), Goal = seat + new Vector2(0, 0.42f) };
                            actor.Walk.At = actor.Walk.Goal = seat + new Vector2(0, 0.42f);
                            actor.Walk.Face = MathF.Atan2(ball.X - seat.X, Math.Max(2.5f, ball.Z - seat.Y)) * 0.7f;
                            assistHands[s].Apply(actor.Body, now);
                            actor.Walk.Update(actor.Body, now, dt);
                        }
                        else
                        {
                            string aWay = SeatClip(margin, 95f, k, now, out float aYaw);
                            float aLean = (tense ? 0.25f : 0f) + 0.22f + 0.14f * k;
                            actor.Body.Sit(seat, 0.1f * (s == 0 ? 1 : -1) + aYaw, Arena.SeatHeight, aLean, now, dt, 1, aWay, 95f);
                        }
                        into.Add(actor);
                    }
                }
                foreach (var a in sim.Sides[s].Roster)
                {
                    if (a.OnFloor || k >= Arena.Seats) continue;
                    var actor = actorOf(a);
                    var p = actor.Body;
                    int seatIdx = k;
                    var at = Arena.Seat(s, k++);
                    p.LookAt = ball;
                    if (events.TryGetValue(a, out var ev) && now >= ev.From && now < ev.Until)
                    {
                        if (ev.Bad)
                        {
                            // Seated groan / head-down reaction on bad calls or opponent highlights.
                            string badWay = lib != null && lib.Has("SeatSad") ? "SeatSad" : null;
                            p.Sit(at, 0.08f * MathF.Sin(seatIdx * 5f), Arena.SeatHeight, 0.62f, now, dt, 1, badWay, a.Energy);
                            if (ev.Style % 2 == 0)
                            {
                                p.ReachFrom(true, new Vector3(0.18f, 0.36f, 0.14f), 0.7f);
                                p.ReachFrom(false, new Vector3(-0.18f, 0.36f, 0.14f), 0.7f);
                            }
                        }
                        else
                        {
                            if (actor.Walk == null) actor.Walk = new Walker();
                            actor.Walk.At = actor.Walk.Goal = at + new Vector2(0, 0.48f);
                            actor.Walk.Yaw = actor.Walk.Face = MathF.Atan2(ball.X - at.X, Math.Max(3f, ball.Z - at.Y)) * 0.45f;
                            if (ev.Style == 1)
                            {
                                // Overhead towel-wave / spin celebration.
                                float ang = now * 11f + seatIdx * 1.3f;
                                p.ReachFrom(true, new Vector3(0.24f + 0.18f * MathF.Cos(ang), 0.84f + 0.14f * MathF.Sin(ang), 0.12f), 1f);
                                p.Shape(true, HandShape.Fist);
                                p.ReachFrom(false, new Vector3(-0.28f, 0.46f + 0.06f * MathF.Sin(ang * 0.5f), 0.18f), 0.85f);
                                p.Shape(false, HandShape.Wave);
                            }
                            else if (ev.Style == 2 && lib != null && lib.Has(CheerClips[seatIdx % CheerClips.Length]))
                            {
                                if (!p.Busy(now)) p.Play(CheerClips[seatIdx % CheerClips.Length], now, seatIdx % 2 == 1, false, true, 1f);
                            }
                            else
                            {
                                float t = now * (8.2f + (seatIdx % 3) * 0.9f) + seatIdx;
                                p.ReachFrom(true, new Vector3(0.24f, 0.76f + 0.09f * MathF.Sin(t), 0.14f), 1f);
                                p.Shape(true, seatIdx % 3 == 0 ? HandShape.Fist : HandShape.Wave);
                                if (seatIdx % 2 == 0)
                                {
                                    p.ReachFrom(false, new Vector3(-0.24f, 0.72f + 0.09f * MathF.Sin(t + 1.1f), 0.14f), 1f);
                                    p.Shape(false, HandShape.Flat);
                                }
                            }
                            actor.Walk.Update(p, now, dt);
                        }
                    }
                    else
                    {
                        string way = SeatClip(margin, a.Energy, seatIdx, now, out float yawBias);
                        float baseLean = (tense ? 0.24f : 0f) + 0.20f + 0.18f * MathF.Sin(seatIdx * 3.1f + now * 0.04f);
                        p.Sit(at, 0.12f * MathF.Sin(seatIdx * 5 + now * 0.05f) + yawBias, Arena.SeatHeight, Math.Max(0.05f, baseLean), now, dt, 1, way, a.Energy);
                    }
                    actor.Near = false;
                    into.Add(actor);
                }
            }
        }
    }
}
