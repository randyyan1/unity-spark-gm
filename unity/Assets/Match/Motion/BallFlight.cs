using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    // The ball when no hand is on it: thrown, bouncing, spinning, dropping through the net. Everything here is in metres.
    public sealed partial class Stage
    {
        const float G = 9.81f;
        /// <summary>What the ball touched in this picture, for the sounds and the rim.</summary>
        public readonly List<Hit> Touched = new List<Hit>();
        /// <summary>How hard it touched, in metres a second.</summary>
        public float TouchedAt;

        Ball.Flight flight;
        int leg;
        bool landed;
        Vector3 lift, home, homeSpeed, spin, rubbed;
        int homeLeg = -1;
        /// <summary>The two rims, the one at the far right first.</summary>
        public readonly Hoop[] Hoops = { new Hoop(1), new Hoop(-1) };
        float faced;

        /// <summary>The flight the ball is on right now. A new one can begin between two frames of the tape.</summary>
        static Ball.Flight Flying(Frame f, Frame next, float now) => next.Flight != null && next.Flight != f.Flight && now >= next.Flight.Began ? next.Flight : f.Flight;

        static Vector3 Along(Ball.Flight way, float time)
        {
            way.At(time, out float x, out float y, out float z);
            return new Vector3(x, y, z) * Foot;
        }

        static Vector3 EndSpeed(Ball.Flight way, int k)
        {
            float t = 0;
            for (int i = 0; i <= k; i++) t += way.Legs[i].Seconds;
            return (Along(way, t - 0.001f) - Along(way, t - 0.011f)) / 0.01f;
        }

        /// <summary>
        /// Where a ball in the air is. It leaves from the hand it was really in and a pass ends in the hands that are really
        /// there; the difference is spread evenly over the flight, so its curve stays the one gravity gives it.
        /// </summary>
        Vector3 Fly(Ball.Flight way, Frame f, Frame next, float dt)
        {
            float t = Now - way.Began;
            bool fresh = way != flight;
            if (fresh)
            {
                flight = way;
                landed = false;
                leg = way.LegAt(t, out _);
                home = homeSpeed = Vector3.Zero;
                homeLeg = -1;
                lift = t < 0.2f && dt > 0.001f ? Ball - Along(way, t) : Vector3.Zero;
                if (lift.Length() > 3) lift = Vector3.Zero;
                Release(way);
            }
            int k = way.LegAt(t, out float into);
            for (; leg < k; leg++) Touch(way.Legs[leg].On, EndSpeed(way, leg));
            bool over = t >= way.Length;
            if (over && !landed && (way.Legs[k].On != Hit.Rim || next.Flight == null || next.Flight == way))
            {
                landed = true;
                Touch(way.Legs[k].On, EndSpeed(way, k));
            }
            Vector3 at = Along(way, t);
            float part = Math.Min(1, into / way.Legs[k].Seconds);
            if (k == 0) at += lift * (1 - part);
            if (k == 0 && way.Kind == BallState.Shot) at = Stuffed(f, at, part);
            bool low = way.Kind == BallState.Loose && way.Legs[k].Y < 6;
            int target = f.Flight == way && f.Target >= 0 ? f.Target : next.Flight == way && next.Target >= 0 ? next.Target : f.Target;
            if ((way.Kind == BallState.Pass || low) && k == way.Legs.Length - 1 && target >= 0 && OnFloor[target] != null)
            {
                // Slowly, since he is moving and breathing while it comes.
                Vector3 there = Meet(OnFloor[target]) - Along(way, way.Length);
                if (low) home += (there - home) * (1 - MathF.Exp(-dt * 9));
                else if (homeLeg != k) { home = there; homeSpeed = Vector3.Zero; homeLeg = k; }
                else { Vector3 hGap = home - there; Performer.Fade(ref hGap, ref homeSpeed, 14f, dt); home = there + hGap; }
                float far = home.Length();
                if (far < 3) at += home * (part * Math.Min(1, (3 - far) / 0.6f));
            }
            // Up in the crowd he has it from the moment it reaches his hands.
            if (over && way.Kind == BallState.Loose && Now >= boardAt && boarder != null && Secured(boarder) != null)
                for (int i = 0; i < 10; i++)
                    if (f.Agents[i].Who == boarder && Vector3.Distance(Between(OnFloor[i]), at) < 0.6f) at = Vector3.Lerp(at, Between(OnFloor[i]), Smooth01((Now - boardAt) / 0.05f));
            // A shot that is over falls on at once, through the net or off the iron.
            if (over && way.Kind == BallState.Shot && (next.Flight == null || next.Flight == way) && dt > 0.001f) Drop(at, way);
            return at;
        }

        /// <summary>A dunk does not leave the hand before it is through: until then the ball rides under his palm.</summary>
        Vector3 Stuffed(Frame f, Vector3 at, float part)
        {
            for (int i = 0; i < 10; i++)
            {
                if (!IsDunk(cues[i].Act) || i == f.Rejected || Now < cues[i].ActStart) continue;
                var p = OnFloor[i];
                Vector3 palm = p.Palm(true), rim = new Vector3(MathF.Sign(p.World.X) * MatchSim.RimX * Foot, 3.1f, 0), down = rim - palm;
                if (cues[i].Act == Act.DunkTwo) palm = (palm + p.Palm(false)) / 2;
                if (down.Length() > 1.2f || down.LengthSquared() < 1e-4f) continue;
                return Vector3.Lerp(at, palm + Vector3.Normalize(down) * 0.13f, Smooth01(part / 0.35f) * Smooth01((1 - part) / 0.3f));
            }
            return at;
        }

        /// <summary>Where a man takes a pass: out in front of his chest.</summary>
        static Vector3 Meet(Performer p) => p.Chest + p.Forward * (0.45f * p.Scale) - new Vector3(0, 0.1f * p.Scale, 0);

        /// <summary>The spin a throw gives it: jumpers turn back two and a half times a second on average (measured between 1.1 and 3.6), passes less.</summary>
        void Release(Ball.Flight way)
        {
            if (way.Kind == BallState.Loose) return;
            Vector3 d = Along(way, way.Legs[0].Seconds) - Along(way, 0);
            d.Y = 0;
            float far = d.Length();
            if (far < 0.05f) return;
            float back = way.Kind == BallState.Shot ? far > 3.2f ? 15.4f + 5 * MathF.Sin(way.Began * 7.3f) : 6 : way.Legs[0].On == Hit.Floor ? 4 : 9;
            spin = Vector3.Cross(Vector3.UnitY, d / far) * -back;
        }

        void Touch(Hit on, Vector3 v)
        {
            if (on == Hit.Nothing) return;
            Touched.Add(on);
            TouchedAt = v.Length();
            if (on == Hit.Rim) Hoops[Ball.X > 0 ? 0 : 1].Knock(TouchedAt);
            if (on == Hit.Floor) { Bounced = true; rubbed = Rub(Vector3.UnitY, v); }
            else if (on == Hit.Rim)
            {
                Vector3 off = Ball - new Vector3(MathF.Sign(Ball.X) * MatchSim.RimX * Foot, 2.93f, 0);
                if (off.LengthSquared() > 1e-4f) Rub(Vector3.Normalize(off), v);
            }
            else if (on == Hit.Glass) Rub(new Vector3(-MathF.Sign(Ball.X), 0, 0), v);
            else spin *= 0.4f;
        }

        /// <summary>
        /// What a bounce does along the surface: the skin rubs until it grips, which trades speed for spin. A ball is a thin
        /// shell, so gripping takes two fifths of the slip off its speed, if friction can. Gives back the change in speed.
        /// </summary>
        Vector3 Rub(Vector3 normal, Vector3 v)
        {
            const float Friction = 0.6f;
            float into = MathF.Abs(Vector3.Dot(v, normal));
            Vector3 slip = v - normal * Vector3.Dot(v, normal) + Vector3.Cross(spin, -normal * BallRadius), change = slip * -0.4f;
            float most = Friction * (1 + Bm.Match.Ball.Bounce) * into, takes = change.Length();
            if (takes > most) change *= most / takes;
            spin += Vector3.Cross(-normal, change) * (1.5f / BallRadius);
            float fast = spin.Length();
            if (fast > 60) spin *= 60 / fast;
            return change;
        }

        void Turn(Performer holder, bool dribbling, float dt)
        {
            if (dt <= 0) return;
            if (holder != null && !dribbling)
            {
                // In the hands it turns with the man.
                spin *= MathF.Exp(-dt * 18);
                float yaw = MathF.Atan2(holder.Forward.X, holder.Forward.Z), by = Near(0, yaw - faced);
                if (MathF.Abs(by) < 0.5f) BallTurn = Quaternion.CreateFromAxisAngle(Vector3.UnitY, by) * BallTurn;
                faced = yaw;
            }
            else if (holder != null) faced = MathF.Atan2(holder.Forward.X, holder.Forward.Z);
            float w = spin.Length();
            if (w > 0.05f) BallTurn = Quaternion.CreateFromAxisAngle(spin / w, w * dt) * BallTurn;
            BallTurn = Quaternion.Normalize(BallTurn);
        }

        // ---- a dead ball -----------------------------------------------------------

        /// <summary>The end of a shot nobody has to catch: down through the net, or off the iron and away.</summary>
        void Drop(Vector3 at, Ball.Flight way)
        {
            if (loose) return;
            var last = way.Legs[way.Legs.Length - 1];
            Vector3 rim = new Vector3(MathF.Sign(at.X) * MatchSim.RimX * Foot, 3.048f, 0);
            loose = true;
            looseFor = 0;
            toss = 0;
            Ball = at;
            speed = EndSpeed(way, way.Legs.Length - 1);
            netted = null;
            if (last.On == Hit.Net) { netted = rim; speed = new Vector3(speed.X * 0.4f, Math.Max(speed.Y, -8), speed.Z * 0.4f); }
            else if (last.On == Hit.Rim)
            {
                Vector3 clear = new Vector3(at.X - rim.X, 0, at.Z - rim.Z);
                clear = clear.LengthSquared() > 1e-4f ? Vector3.Normalize(clear) : new Vector3(-MathF.Sign(rim.X), 0, 0);
                // Never into the glass.
                if (clear.X * rim.X > 0) clear = Vector3.Normalize(new Vector3(-clear.X * 0.5f, 0, clear.Z >= 0 ? 1 : -1));
                speed = clear * 2.1f + new Vector3(0, 2.6f, 0);
            }
        }

        /// <summary>
        /// A dead ball falls, bounces and rolls by itself until somebody who needs it is near, or until it is
        /// time to lob it over to them.
        /// </summary>
        void Fall(Vector3 want, float dt)
        {
            looseFor += dt;
            float far = Vector3.Distance(Ball, want);
            if (looseFor > 0.45f && far < 0.7f || looseFor > 4) { loose = false; offset = Ball - want; return; }
            bool sent = looseFor > (netted != null ? 0.75f : 0.5f);
            if (sent && toss <= 0) toss = Math.Max(0.4f, far / 8.5f);
            // Somebody else is to have it now, further off: it takes the time a throw takes.
            else toss = Math.Max(toss, far / 13);
            if (!sent) toss = 0;
            for (float left = Math.Min(dt, 0.1f); left > 1e-5f; left -= 0.008f)
            {
                float h = Math.Min(left, 0.008f);
                if (sent)
                {
                    // Aimed afresh all the way, since whoever is catching it is on the move.
                    float t = Math.Max(0.05f, toss);
                    speed = (want - Ball) / t + new Vector3(0, G * t / 2, 0);
                    toss -= h;
                }
                speed.Y -= G * h;
                Ball += speed * h;
                if (netted is Vector3 rim && Ball.Y < rim.Y && Ball.Y > rim.Y - 0.45f)
                {
                    // The cords take the speed off it and bring it to the middle.
                    float hold = 1 - MathF.Exp(-h * 13);
                    speed.X += ((rim.X - Ball.X) * 5 - speed.X) * hold;
                    speed.Z += ((rim.Z - Ball.Z) * 5 - speed.Z) * hold;
                    if (speed.Y < -2.8f) speed.Y += (-2.8f - speed.Y) * hold;
                }
                if (Ball.Y < BallRadius && speed.Y < 0)
                {
                    Ball.Y = BallRadius;
                    if (speed.Y < -0.8f) { Touch(Hit.Floor, speed); speed += rubbed; }
                    else { float w = MathF.Exp(-h * 0.5f); speed.X *= w; speed.Z *= w; spin = Vector3.Cross(Vector3.UnitY, speed) / BallRadius; }
                    speed = speed.Y < -0.4f ? new Vector3(speed.X, speed.Y * -Bm.Match.Ball.Bounce, speed.Z) : new Vector3(speed.X, 0, speed.Z);
                }
            }
        }

        // ---- a dribble ---------------------------------------------------------------

        int air;
        float leftAt;
        Vector3 left, plant;

        /// <summary>
        /// A dribble between two pushes of the hand. The ball is only his while the hand is on it: once pushed it flies to a
        /// spot on the floor that stays where it is while he runs on, and comes up to wherever the hand is by then.
        /// </summary>
        struct Stroke
        {
            /// <summary>-1 on the way down, 1 on the way up, 0 in the hand.</summary>
            public int Way;
            /// <summary>How much of that has passed, and how many seconds are left of it.</summary>
            public float Part, Left;
            /// <summary>Where it meets the floor, and the hand it leaves or comes to, from the body.</summary>
            public Vector3 Floor, Hand;
        }

        /// <summary>
        /// One plain bounce for a given height and rhythm. The floor gives back what a court does and gravity does the
        /// rest, so the hand is on the ball for exactly as long as it takes to stop it and push it down again.
        /// </summary>
        static float Pounding(float t, float high, float period, out Stroke s)
        {
            const float Back = Bm.Match.Ball.Bounce;
            float reach = high * Taken, let = high * Given, low = MathF.Sqrt(2 * G * reach) * 1.01f, top = low + 9, up = low, takes = 0, push = 0, rise = 0, fall = 0, hand = 0;
            for (int i = 0; i < 16; i++)
            {
                up = (low + top) / 2;
                takes = MathF.Sqrt(Math.Max(0, up * up - 2 * G * reach));
                push = MathF.Sqrt(Math.Max(0.01f, up * up / (Back * Back) - 2 * G * let));
                rise = (up - takes) / G;
                fall = (up / Back - push) / G;
                hand = period - rise - fall;
                if (hand > 0 && Math.Max(Carried(0.25f, reach, let, hand, takes, push), Math.Max(Carried(0.38f, reach, let, hand, takes, push), Carried(0.5f, reach, let, hand, takes, push))) > high) top = up; else low = up;
            }
            hand = Math.Max(0.02f, hand);
            float since = t - FloorBeat;
            since = (since - MathF.Floor(since)) * (rise + fall + hand);
            s = default;
            if (since < rise)
            {
                s.Way = 1; s.Part = since / rise; s.Left = rise - since;
                return up * since - G / 2 * since * since;
            }
            since -= rise;
            if (since < hand)
            {
                // Up with the ball, over the top and down.
                float q = since / hand;
                return Carried(q, reach, let, hand, takes, push);
            }
            since -= hand;
            s.Way = -1; s.Part = Math.Min(1, since / fall); s.Left = Math.Max(0, fall - since);
            return Math.Max(0, let - push * since - G / 2 * since * since);
        }
        const float FloorBeat = 0.42f;
        /// <summary>
        /// Good hands meet the ball high and let it go low, shares of the top of the dribble. Measured on skilled players: met at
        /// 40 percent of their height, let go at 32, and on the hand for up to 0.39 s.
        /// </summary>
        const float Taken = 0.8f, Given = 0.65f;

        /// <summary>The ball in the hand: up, over the top and down, at the speeds it came in and goes out with.</summary>
        static float Carried(float q, float from, float to, float seconds, float up, float down)
        {
            float r = 1 - q;
            return from * (1 + 2 * q) * r * r + to * q * q * (3 - 2 * q) + seconds * (up * q * r * r + down * q * q * r);
        }

        /// <summary>Across the floor while no hand is on it.</summary>
        Vector3 Loosed(Performer h, Vector3 inHand, Stroke s, Vector2 pace)
        {
            if (s.Way == 0) { air = 0; return inHand; }
            Vector3 hand = Spot(h, s.Hand.X, 0, s.Hand.Z);
            if (s.Way < 0)
            {
                if (air != -1)
                {
                    // It starts from where it really is, so what was still being made up sideways is made up.
                    bool real = Vector3.Distance(Flat(Ball), Flat(inHand)) < 0.6f;
                    left = real ? Ball : inHand;
                    if (real) { offset = new Vector3(0, offset.Y, 0); closing = new Vector3(0, closing.Y, 0); }
                    leftAt = Math.Min(0.9f, s.Part);
                    float fast = pace.Length();
                    if (fast > 7) pace *= 7 / fast;
                    plant = Spot(h, s.Floor.X, 0, s.Floor.Z) + new Vector3(pace.X, 0, pace.Y) * s.Left;
                }
                air = -1;
                return Vector3.Lerp(Flat(left), Flat(plant), Math.Max(0, (s.Part - leftAt) / (1 - leftAt)));
            }
            if (air == 0 || Vector3.Distance(Flat(plant), Flat(hand)) > 2.5f) plant = inHand;
            air = 1;
            return Vector3.Lerp(Flat(plant), Flat(hand), s.Part);
        }
        static Vector3 Flat(Vector3 v) => new Vector3(v.X, 0, v.Z);
    }
}
