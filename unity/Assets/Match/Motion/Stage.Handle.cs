using System;
using System.Numerics;

namespace Bm.Match
{
    // Ball handling, passing and shooting the way each player does it: where the ball goes in every move, and what the
    // hands, shoulders and feet do with it. The match engine says which move and when; captured motion carries the legs.
    public sealed partial class Stage
    {
        float dribble, pace, side = 1, last = -1;
        Vector3 lastSpot, slack;
        Act lastMove;
        float lastMoveAt = -1;
        Performer dribbler;
        /// <summary>Where the ball is while hands wind up a pass, when they do.</summary>
        Vector3? carry;

        /// <summary>A spot near a body: towards his shooting hand, up, and ahead, in metres for a man of the base height.</summary>
        static Vector3 Spot(Performer p, float side, float up, float ahead)
        {
            Vector3 fwd = p.Forward, right = new Vector3(fwd.Z, 0, -fwd.X) * (p.Lefty ? -1 : 1);
            return p.World + (right * side + fwd * ahead + new Vector3(0, up, 0)) * p.Scale;
        }

        static float Bump(float t, float from, float peak, float to) => t <= from || t >= to ? 0 : t < peak ? Smooth01((t - from) / (peak - from)) : Smooth01((to - t) / (to - peak));
        static bool IsMove(Act a) => a >= Act.Crossover && a <= Act.Stepback || a == Act.InOut;

        // ---- the live dribble ----------------------------------------------------

        /// <summary>Height of the bounce, how wide and how far ahead he keeps it, and how quickly he pounds it.</summary>
        static void Habit(string handle, out float top, out float wide, out float ahead, out float beat)
        {
            top = 0.98f; wide = 0.36f; ahead = 0.36f; beat = 1.75f;
            switch (handle)
            {
                case "shifty": top = 0.78f; wide = 0.42f; ahead = 0.34f; beat = 2.25f; break;
                case "strong": top = 0.88f; wide = 0.4f; ahead = 0.18f; beat = 1.8f; break;
                case "rhythm": top = 0.94f; wide = 0.4f; ahead = 0.32f; beat = 1.95f; break;
                case "tall": top = 1.08f; wide = 0.34f; ahead = 0.4f; beat = 1.5f; break;
            }
        }

        /// <summary>
        /// The ball in one move, from a hand to a hand, by way of the floor: u runs from 0 to 1. Gives side (1 for the hand it
        /// starts in), height and distance ahead. `hold` is how much a hand is on it.
        /// </summary>
        static Vector3 Path(Act act, float u, float top, float wide, float ahead, out float hold, out float ends)
        {
            Vector3 a = new Vector3(wide, top, ahead), b, c, d;
            float push, floor, take;    // when it leaves the hand, hits the floor, and meets the next one
            ends = -1;
            switch (act)
            {
                case Act.BetweenLegs:
                    b = new Vector3(wide + 0.04f, 0.62f, 0.1f); c = new Vector3(0, 0, 0); d = new Vector3(-wide, 0.72f, -0.02f);
                    push = 0.24f; floor = 0.5f; take = 0.8f; break;
                case Act.BehindBack:
                    b = new Vector3(wide - 0.02f, 0.78f, -0.26f); c = new Vector3(-0.12f, 0, -0.3f); d = new Vector3(-wide - 0.03f, 0.74f, 0.1f);
                    push = 0.36f; floor = 0.58f; take = 0.86f; break;
                case Act.InOut:
                    // Rolled over the top towards the other side, then snatched back out.
                    b = new Vector3(0.05f, 0.8f, ahead + 0.12f); c = new Vector3(wide + 0.16f, 0, ahead + 0.06f); d = new Vector3(wide + 0.08f, 0.76f, ahead);
                    push = 0.4f; floor = 0.66f; take = 0.9f; ends = 1; break;
                case Act.Hesitation:
                    // Held high as if he is about to shoot, then down hard.
                    b = new Vector3(wide - 0.04f, top + 0.2f, ahead - 0.04f); c = new Vector3(wide + 0.04f, 0, ahead + 0.14f); d = new Vector3(wide, top - 0.12f, ahead + 0.08f);
                    push = 0.56f; floor = 0.75f; take = 0.94f; ends = 1; break;
                case Act.Spin:
                    // Kept tight to the hip through the turn, then out into the other hand.
                    b = new Vector3(0.3f, 0.92f, 0.12f); c = new Vector3(-0.1f, 0, 0.36f); d = new Vector3(-wide, 0.8f, ahead);
                    push = 0.6f; floor = 0.76f; take = 0.93f; break;
                case Act.Stepback:
                    b = new Vector3(wide, 0.6f, ahead); c = new Vector3(0.2f, 0, 0.3f); d = new Vector3(0.05f, 1.12f, 0.3f);
                    push = 0.2f; floor = 0.45f; take = 0.8f; ends = 0.1f; break;
                default:
                    b = new Vector3(wide + 0.12f, 0.58f, ahead + 0.02f); c = new Vector3(0, 0, ahead + 0.12f); d = new Vector3(-wide - 0.06f, 0.62f, ahead);
                    push = 0.26f; floor = 0.5f; take = 0.74f; break;
            }
            hold = u < push ? 1 : u < floor ? 1 - Smooth01((u - push) / ((floor - push) * 0.6f)) : Smooth01((u - floor) / ((take - floor) * 0.8f));
            if (u < push) return Vector3.Lerp(a, b, Smooth01(u / push));
            if (u < floor)
            {
                float t = (u - push) / (floor - push);
                var p = Vector3.Lerp(b, c, t);
                p.Y = b.Y * (1 - MathF.Pow(t, 1.35f));
                return p;
            }
            if (u < take)
            {
                float t = (u - floor) / (take - floor);
                var p = Vector3.Lerp(c, d, t);
                p.Y = d.Y * (1 - MathF.Pow(1 - t, 1.6f));
                return p;
            }
            return Vector3.Lerp(d, new Vector3(ends > 0.5f ? wide : ends < 0 ? -wide : d.X, ends == 0.1f ? d.Y : top * 0.94f, ends == 0.1f ? d.Z : ahead), Smooth01((u - take) / (1 - take)));
        }

        Vector3 Dribble(Performer h, Agent who, Cue c, float dt)
        {
            Habit(who.Style.handle, out float top, out float wide, out float ahead, out float beat);
            if (h != dribbler) { dribbler = h; side = c.Hand; lastSpot = h.World; slack = Vector3.Zero; lastMove = Act.None; dribble = 0.9f; pace = 0; last = -1; }
            Vector3 moved = (h.World - lastSpot) / Math.Max(dt, 1e-3f);
            lastSpot = h.World;
            pace += (Math.Min(8, moved.Length()) - pace) * Math.Min(1, dt * 5);
            // At a run the ball is pushed out in front and higher.
            ahead += pace * 0.055f;
            top += pace * 0.02f;
            float into = c.Now - c.ActStart, u = IsMove(c.Act) ? into / Math.Max(0.1f, c.ActLength) : -1;
            bool moving = u >= 0 && u <= 1;
            Vector3 at;
            float hold;
            bool floor = false;
            if (moving)
            {
                // The engine has already named the hand it ends in.
                float from = MatchSim.Switches(c.Act) ? -c.Hand : c.Hand;
                bool fresh = lastMove != c.Act || MathF.Abs(lastMoveAt - c.ActStart) > 0.05f;
                if (fresh) { slack = here - Flip(Path(c.Act, 0, top, wide, ahead, out _, out _), from); lastMove = c.Act; lastMoveAt = c.ActStart; last = 0; if (last < 0) slack = Vector3.Zero; }
                at = Flip(Path(c.Act, u, top, wide, ahead, out hold, out float ends), from);
                floor = last < FloorAt(c.Act) && u >= FloorAt(c.Act);
                last = u;
                side = ends > 0.5f ? from : ends < 0 ? (u > FloorAt(c.Act) ? -from : from) : from;
                dribble = 0.9f;
            }
            else
            {
                if (lastMove != Act.None) { slack = here - Pound(0.9f, top, wide, ahead, c.Hand, out _); lastMove = Act.None; }
                side = c.Hand;
                float speed = beat + pace * 0.09f, soon = (IsMove(c.Act) || c.Act >= Act.JumpShot && c.Act <= Act.FreeThrow) && into < 0 ? -into : 0;
                if (soon > 0.05f)
                {
                    // Bring the ball up to the hand just as the move starts, by pounding a touch faster or slower.
                    float left = 0.9f - (dribble - MathF.Floor(dribble));
                    if (left < 0) left += 1;
                    float need = left / soon;
                    if (need < speed * 0.55f) need = (left + 1) / soon;
                    speed = Math.Max(speed * 0.55f, Math.Min(speed * 1.8f, need));
                }
                float before = dribble - MathF.Floor(dribble);
                dribble += dt * speed;
                float t = dribble - MathF.Floor(dribble);
                floor = before < 0.42f && t >= 0.42f;
                at = Pound(t, top, wide, ahead, side, out hold);
            }
            slack *= MathF.Exp(-dt * 16);
            at += slack;
            here = at;
            if (floor) Bounced = true;
            Vector3 world = Spot(h, at.X, 0, at.Z);
            world.Y = BallRadius + Math.Max(0, at.Y * h.Scale - BallRadius);
            // The hand rides the top of the ball, from the side it is on, and lets go smoothly as it drops away.
            Vector3 palm = world + new Vector3(0, 0.12f, 0) - h.Forward * 0.03f;
            bool strong = moving && lastMove == Act.BehindBack ? side > 0 : MathF.Abs(at.X) > 0.08f ? at.X > 0 : side > 0;
            strongHand = strong;
            h.Reach(strong, palm, 0.35f + 0.65f * hold);
            // The other arm guards it when somebody is close.
            if (guarded > 0) h.Reach(!strong, Spot(h, strong ? -0.34f : 0.34f, 1.12f, 0.42f), 0.6f * guarded);
            return world;
        }
        Vector3 here;
        bool strongHand = true;
        float guarded;

        static Vector3 Flip(Vector3 p, float side) { p.X *= side; return p; }
        static float FloorAt(Act a) => a == Act.BehindBack ? 0.58f : a == Act.InOut ? 0.66f : a == Act.Hesitation ? 0.75f : a == Act.Spin ? 0.76f : a == Act.Stepback ? 0.45f : 0.5f;

        /// <summary>One plain bounce: falls faster than it rises off the hand, since it is pushed and not dropped.</summary>
        static Vector3 Pound(float t, float top, float wide, float ahead, float side, out float hold)
        {
            float y = t < 0.42f ? 1 - MathF.Pow(t / 0.42f, 1.7f) : t < 0.84f ? 1 - MathF.Pow((0.84f - t) / 0.42f, 1.9f) : 1;
            hold = Smooth01((y - 0.25f) / 0.4f);
            return new Vector3(wide * side, top * y, ahead);
        }

        // ---- the body that goes with it --------------------------------------------

        /// <summary>Feet, hips and shoulders for the move, and the arms of a shot or a pass, each in this player's way.</summary>
        void Style(Performer p, ref Cue c, Frame f, int i, float speed)
        {
            var who = f.Agents[i].Who;
            float into = c.Now - c.ActStart, u = into / Math.Max(0.1f, c.ActLength), hand = p.Lefty ? -1 : 1;
            if (f.Holder == i && f.Dribbling)
            {
                string h = who.Style.handle;
                float still = 1 - Math.Min(1, speed / 6);
                p.Crouch = (h == "shifty" ? 0.13f : h == "strong" ? 0.09f : h == "tall" ? 0.01f : 0.06f) * (0.45f + 0.55f * still);
                p.Bend = h == "shifty" ? 0.24f : h == "strong" ? 0.2f : h == "tall" ? 0.02f : 0.12f;
                if (h == "strong") p.Twist = -0.3f * c.Hand * hand * still;
                // Rhythm: the shoulders sway with the ball even when nothing is on.
                if (h == "rhythm") p.Tip = 0.1f * MathF.Sin(c.Now * 5.2f) * still;
                guarded = Guarded(f, i);
                p.LookAt = Ahead(f, p);
            }
            if (IsMove(c.Act) && u > -0.25f && u < 1.1f && f.Holder == i)
            {
                float to = c.Hand * hand, sells = Bump(u, -0.2f, 0.18f, 0.5f), goes = Bump(u, 0.35f, 0.7f, 1.1f), low = Bump(u, -0.2f, 0.45f, 1.1f);
                switch (c.Act)
                {
                    case Act.Crossover:
                        p.Crouch += 0.1f * low; p.Tip += to * (0.24f * goes - 0.22f * sells); p.Twist += to * (0.3f * goes - 0.25f * sells);
                        break;
                    case Act.BetweenLegs:
                        // The foot on the side the ball is going to steps ahead.
                        p.Crouch += 0.12f * low; p.Stagger = to * low * (1 - Math.Min(1, Math.Max(0, speed - 1.6f) / 2)); p.Twist += to * 0.22f * (goes - sells); p.Bend += 0.08f * low;
                        break;
                    case Act.BehindBack:
                        p.Crouch += 0.05f * low; p.Bend += 0.1f * low; p.Twist += -to * 0.4f * sells + to * 0.25f * goes; p.Tip += to * 0.16f * goes;
                        break;
                    case Act.InOut:
                        p.Crouch += 0.08f * low; p.Tip += to * (0.24f * goes - 0.28f * sells); p.Twist += -to * 0.35f * sells;
                        break;
                    case Act.Hesitation:
                        // Up tall, eyes at the rim, then down and away.
                        float rise = Bump(u, -0.1f, 0.3f, 0.65f), drop = Bump(u, 0.55f, 0.85f, 1.1f);
                        p.Crouch += 0.13f * drop - p.Crouch * rise; p.Bend += 0.22f * drop - (p.Bend + 0.04f) * rise;
                        if (rise > 0.3f) p.LookAt = new Vector3(MathF.Sign(p.World.X) * MatchSim.RimX * Foot, 3.05f, 0);
                        break;
                    case Act.Spin: p.Crouch += 0.08f * low; p.Bend += 0.1f * low; break;
                    case Act.Stepback: p.Crouch += 0.1f * Bump(u, -0.1f, 0.15f, 0.6f); p.Bend -= 0.12f * goes; break;
                }
            }
            if (c.Act == Act.Pass || c.Act == Act.LobPass) Throw(p, c, f, i, into, hand);
            else if (c.Act >= Act.JumpShot && c.Act <= Act.Reverse)
            {
                Shoot(p, c, into, hand);
                // First both hands collect the ball where it is; then the shot takes them up together.
                float collect = Bump(into, -0.12f, 0.03f, 0.24f);
                if (f.Holder == i && collect > 0.05f && c.Act > Act.Fade)
                {
                    Vector3 across = Spot(p, 0.12f, 0, 0) - p.World;
                    p.Reach(true, Ball + across, collect);
                    p.Reach(false, Ball - across, collect);
                }
            }
        }

        /// <summary>How closely the ball is guarded, 0 to 1.</summary>
        float Guarded(Frame f, int i)
        {
            float best = 0;
            for (int d = i < 5 ? 5 : 0, n = 0; n < 5; n++, d++)
            {
                float far = new Vector2(f.Agents[d].X - f.Agents[i].X, f.Agents[d].Z - f.Agents[i].Z).Length();
                best = Math.Max(best, 1 - Math.Max(0, Math.Min(1, (far - 3.2f) / 2)));
            }
            return best;
        }

        /// <summary>A handler keeps his eyes up: past his man, at the rim.</summary>
        static Vector3 Ahead(Frame f, Performer p)
        {
            Vector3 fwd = p.Forward;
            return p.World + fwd * 5 + new Vector3(0, 1.7f, 0);
        }

        /// <summary>Winds the ball up in the hands and follows it out.</summary>
        void Throw(Performer p, Cue c, Frame f, int i, float into, float hand)
        {
            if (into < -0.3f || into > 0.35f) return;
            float w = Smooth01((into + 0.3f) / 0.1f) * Smooth01((0.35f - into) / 0.2f), t = Smooth01((into + 0.26f) / 0.26f);
            bool has = f.Holder == i && f.Ball == BallState.Held && into < 0;
            Vector3 a, b, on;      // drawn back, let go, followed through
            bool two = true;
            switch (c.Act == Act.LobPass ? Moves.Over : c.How)
            {
                case Moves.Whip:
                    a = new Vector3(0.52f, 1.22f, -0.12f); b = new Vector3(0.34f, 1.36f, 0.68f); on = new Vector3(0.1f, 1.3f, 0.8f); two = false;
                    p.Twist = hand * (-0.45f * (1 - t) + 0.35f * t) * w; p.Bend = 0.08f * w;
                    break;
                case Moves.Bounce:
                    a = new Vector3(0, 1.12f, 0.24f); b = new Vector3(0, 0.88f, 0.62f); on = new Vector3(0, 0.78f, 0.66f);
                    p.Crouch = 0.1f * w; p.Bend = 0.28f * w;
                    break;
                case Moves.BackPass:
                    a = new Vector3(0.5f, 1.0f, 0.02f); b = new Vector3(-0.2f, 0.98f, -0.34f); on = new Vector3(-0.4f, 1.02f, -0.24f); two = false;
                    p.Twist = -hand * 0.4f * w * t; p.Bend = 0.1f * w;
                    break;
                case Moves.Over:
                    a = new Vector3(0, 1.98f, -0.06f); b = new Vector3(0, 1.95f, 0.42f); on = new Vector3(0, 1.8f, 0.6f);
                    p.Bend = (-0.1f + 0.24f * t) * w;
                    break;
                default:
                    a = new Vector3(0, 1.3f, 0.22f); b = new Vector3(0, 1.36f, 0.66f); on = new Vector3(0, 1.3f, 0.7f);
                    break;
            }
            Vector3 at = into < 0 ? Vector3.Lerp(a, b, t) : Vector3.Lerp(b, on, Smooth01(into / 0.14f));
            Vector3 ball = Spot(p, at.X, at.Y, at.Z);
            if (two) { p.Reach(true, Spot(p, at.X + 0.12f, at.Y, at.Z), w); p.Reach(false, Spot(p, at.X - 0.12f, at.Y, at.Z), w); }
            else p.Reach(true, ball, w);
            if (has) carry = ball;
            // Eyes the other way.
            if (c.How == Moves.NoLook && c.Act == Act.Pass) p.LookAt = Spot(p, (c.Hand > 0 ? -1 : 1) * 4, 1.7f, 2.5f);
        }

        /// <summary>The set point, legs and follow-through of a jumper, and the way a layup gets to the glass.</summary>
        void Shoot(Performer p, Cue c, float into, float hand)
        {
            float rel = into - Math.Max(0.05f, c.ActLength - 0.5f);
            if (rel < -0.75f || rel > 0.6f) return;
            float air = Math.Max(0, 1 - MathF.Pow(rel / 0.3f, 2));
            if (c.Act == Act.JumpShot || c.Act == Act.StepbackShot || c.Act == Act.Fade)
            {
                // Low hand, face, set and release, measured from the chest; every shooter has his own set point.
                Vector3 set = new Vector3(0.1f, 0.47f, 0.2f), let = new Vector3(0.1f, 0.92f, 0.42f);
                float quick = 1;
                switch (c.Form)
                {
                    case "high":
                        // Set above the forehead and let go at the top.
                        p.Lift = 0.09f * air; set = new Vector3(0.1f, 0.57f, 0.14f); let = new Vector3(0.09f, 1f, 0.36f);
                        break;
                    case "compact":
                        // No dip: from the chest to the target in one motion.
                        p.Lift = 0.02f * air; p.Crouch = 0.05f * Bump(rel, -0.6f, -0.35f, -0.1f); set = new Vector3(0.1f, 0.4f, 0.24f); let = new Vector3(0.1f, 0.86f, 0.46f); quick = 0.75f;
                        break;
                    case "push":
                        // Off the shoulder with both hands behind it, hardly leaving the floor.
                        p.Crouch = 0.12f * Bump(rel, -0.7f, -0.32f, 0); set = new Vector3(0.05f, 0.2f, 0.27f); let = new Vector3(0.04f, 0.74f, 0.56f);
                        break;
                    case "drift":
                        p.Lift = 0.07f * air; p.Kick = 0.5f * Bump(rel, -0.18f, 0.08f, 0.36f); p.Bend = -0.12f * Bump(rel, -0.3f, 0, 0.45f); set = new Vector3(0.13f, 0.5f, 0.17f);
                        break;
                    default:
                        p.Lift = 0.04f * air; p.Kick = 0.12f * Bump(rel, -0.1f, 0.08f, 0.35f);
                        break;
                }
                Vector3 low = new Vector3(0.06f, -0.22f, 0.36f), face = new Vector3(set.X, set.Y * 0.45f, 0.34f);
                float rise = Smooth01((rel + 0.46f * quick) / (0.17f * quick)), raise = Smooth01((rel + 0.33f * quick) / (0.17f * quick)), go = Smooth01((rel + 0.14f) / 0.14f);
                Vector3 at = Vector3.Lerp(Vector3.Lerp(Vector3.Lerp(low, face, rise), set, raise), let, go);
                if (rel < 0.02f) shotAt = at;
                float has = Smooth01((rel + 0.62f) / 0.12f);
                // The shooting hand ends up over the front of the rim, wrist broken, and stays there; the other lets go and comes down.
                float held = 1 - Smooth01((rel - 0.34f) / 0.22f), other = 1 - Smooth01((rel - 0.12f) / 0.25f);
                p.ReachFrom(true, rel < 0 ? at + Vector3.Lerp(new Vector3(0.12f, -0.02f, -0.05f), new Vector3(0.02f, -0.15f, -0.1f), raise) : let + new Vector3(0, -0.06f, -0.03f), has * held);
                p.ReachFrom(false, rel < 0 ? at + new Vector3(-0.13f, 0, -0.03f) - new Vector3(0.02f, 0.1f, 0.05f) * go : new Vector3(set.X - 0.2f, set.Y + 0.06f, set.Z + 0.08f), has * other);
                if (rel > -0.02f) p.Follow(true, held);
                if (c.Act != Act.JumpShot) { p.Bend = -0.24f * Bump(rel, -0.4f, 0, 0.5f); p.Kick = Math.Max(p.Kick, 0.32f * Bump(rel, -0.2f, 0.06f, 0.4f)); }
                return;
            }
            float carryUp = Smooth01((rel + 0.45f) / 0.45f), on = Bump(rel, -0.5f, -0.05f, 0.45f);
            if (c.Act == Act.Hook)
            {
                // Side on, the ball swept up over the head at arm's length.
                p.Twist = -hand * 0.6f * on; p.Tip = -hand * 0.16f * on; p.Lift = 0.12f * air;
                p.Reach(true, Spot(p, 0.5f - 0.22f * carryUp, 1.15f + 1.15f * carryUp + p.Lift, 0.12f), on);
                p.Reach(false, Spot(p, -0.4f, 1.35f, 0.25f), on * 0.7f);
                return;
            }
            switch (c.Act == Act.Floater ? Moves.Floater : c.Act == Act.Euro ? Moves.Euro : c.How)
            {
                case Moves.Roll:
                    // Off one foot, arm at full stretch, off the fingertips.
                    p.Lift = 0.12f * air;
                    p.Reach(true, Spot(p, 0.16f, 1.3f + 1.15f * carryUp + p.Lift, 0.5f), on);
                    p.Reach(false, Spot(p, -0.4f, 1.3f, 0.2f), on * 0.5f);
                    break;
                case Moves.Scoop:
                    p.Lift = 0.1f * air; p.Bend = 0.12f * on;
                    p.Reach(true, Spot(p, 0.24f, 0.85f + 1.05f * carryUp * carryUp + p.Lift, 0.62f), on);
                    break;
                case Moves.Euro:
                    // Shown to one side, swung across, finished on the other.
                    float swung = Smooth01((rel + 0.34f) / 0.22f), away = Bump(rel, -0.75f, -0.36f, -0.02f);
                    p.Tip = hand * (0.3f * Bump(rel, -0.75f, -0.45f, -0.2f) - 0.3f * Bump(rel, -0.3f, -0.12f, 0.2f)); p.Lift = 0.1f * air;
                    p.Reach(true, Spot(p, 0.5f - 0.85f * swung, 1.15f + 0.2f * swung, 0.4f), away); p.Reach(false, Spot(p, 0.36f - 0.85f * swung, 1.1f + 0.2f * swung, 0.4f), away);
                    break;
                case Moves.Floater:
                    p.Lift = 0.14f * air;
                    p.Reach(true, Spot(p, 0.14f, 1.55f + 0.75f * carryUp + p.Lift, 0.34f), on);
                    p.Reach(false, Spot(p, -0.36f, 1.35f, 0.25f), on * 0.6f);
                    break;
                case Moves.Power:
                    // Two feet, two hands, shoulder into the man.
                    p.Crouch = 0.12f * Bump(rel, -0.7f, -0.42f, -0.18f); p.Twist = hand * 0.3f * on; p.Lift = 0.1f * air;
                    p.Reach(true, Spot(p, 0.13f, 1.35f + 1.0f * carryUp + p.Lift, 0.36f), on); p.Reach(false, Spot(p, -0.12f, 1.35f + 0.85f * carryUp + p.Lift, 0.36f), on);
                    break;
                default:
                    if (c.Act == Act.Reverse)
                    {
                        // Under the rim and back over the shoulder.
                        p.Twist = hand * 0.5f * on; p.Bend = -0.18f * on; p.Lift = 0.1f * air;
                        p.Reach(true, Spot(p, 0.3f, 1.25f + 1.1f * carryUp + p.Lift, 0.42f - 0.5f * carryUp), on);
                    }
                    break;
            }
        }

        /// <summary>Where the hand goes before a dunk, by the seconds left until it reaches the rim.</summary>
        static Vector3 Windup(Performer p, int how, float before)
        {
            float t = Math.Max(0, Math.Min(1, 1 - before / 0.55f));
            float up = p.Lift / p.Scale;
            switch (how)
            {
                case Moves.Hawk: return Spot(p, 0.2f, 1.45f + 0.6f * Smooth01(t / 0.6f) + up, 0.35f - 0.62f * Smooth01(t / 0.7f));
                case Moves.Windmill:
                    // All the way round: down past the hip, back, and over the top.
                    float turn = -0.4f - 5.1f * t;
                    return Spot(p, 0.34f, 1.55f + 0.62f * MathF.Sin(turn) + up, 0.62f * MathF.Cos(turn));
                case Moves.Cradle: return Spot(p, 0.42f - 0.3f * t, 1.05f + 0.35f * MathF.Sin(t * 9) * (1 - t) + 0.7f * t * t + up, 0.4f - 0.2f * MathF.Sin(t * 6));
                case Moves.TwoHand: return Spot(p, 0.02f, 1.4f + 0.75f * Smooth01(t) + up, 0.3f - 0.34f * Smooth01(t / 0.8f));
                default: return Spot(p, 0.18f, 1.3f + 0.85f * Smooth01(t) + up, 0.36f - 0.14f * t);
            }
        }
    }
}
