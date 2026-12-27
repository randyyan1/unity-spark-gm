using System;
using System.Collections.Generic;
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
        static Vector3 Path(Act act, float u, float top, float wide, float ahead, float seconds, out float hold, out float ends, out Stroke s)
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
            s = default;
            if (u < push) return Vector3.Lerp(a, b, Smooth01(u / push));
            if (u < floor)
            {
                float t = (u - push) / (floor - push), takes = (floor - push) * seconds, high = b.Y - BallRadius;
                var p = Vector3.Lerp(b, c, t);
                // Thrown down, and gravity adds its share.
                float pull = Math.Min(high * 0.95f, G / 2 * takes * takes);
                p.Y = BallRadius + high * (1 - t) + pull * t * (1 - t);
                s.Way = -1; s.Part = t; s.Left = (1 - t) * takes; s.Floor = c; s.Hand = b;
                return p;
            }
            if (u < take)
            {
                float t = (u - floor) / (take - floor), takes = (take - floor) * seconds, high = d.Y - BallRadius;
                var p = Vector3.Lerp(c, d, t);
                p.Y = BallRadius + high * t + Math.Min(high * 0.95f, G / 2 * takes * takes) * t * (1 - t);
                s.Way = 1; s.Part = t; s.Left = (1 - t) * takes; s.Floor = c; s.Hand = d;
                return p;
            }
            return Vector3.Lerp(d, new Vector3(ends > 0.5f ? wide : ends < 0 ? -wide : d.X, ends == 0.1f ? d.Y : top * 0.94f, ends == 0.1f ? d.Z : ahead), Smooth01((u - take) / (1 - take)));
        }

        Vector3 Dribble(Performer h, Agent who, Cue c, float dt)
        {
            Habit(who.Style.handle, out float top, out float wide, out float ahead, out float beat);
            if (h != dribbler) { dribbler = h; side = c.Hand; lastSpot = h.World; slack = Vector3.Zero; lastMove = Act.None; dribble = 0.9f; pace = 0; last = -1; air = 0; }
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
            Stroke stroke;
            bool floor = false;
            if (moving)
            {
                // The engine has already named the hand it ends in.
                float from = MatchSim.Switches(c.Act) ? -c.Hand : c.Hand;
                bool fresh = lastMove != c.Act || MathF.Abs(lastMoveAt - c.ActStart) > 0.05f;
                if (fresh) { slack = here - Flip(Path(c.Act, u, top, wide, ahead, c.ActLength, out _, out _, out _), from); lastMove = c.Act; lastMoveAt = c.ActStart; last = 0; }
                at = Flip(Path(c.Act, u, top, wide, ahead, c.ActLength, out hold, out float ends, out stroke), from);
                stroke.Floor = Flip(stroke.Floor, from);
                stroke.Hand = Flip(stroke.Hand, from);
                floor = last < FloorAt(c.Act) && u >= FloorAt(c.Act);
                last = u;
                side = ends > 0.5f ? from : ends < 0 ? (u > FloorAt(c.Act) ? -from : from) : from;
                dribble = 0.9f;
            }
            else
            {
                if (lastMove != Act.None) { slack = here - Pound(h.Scale, 0.9f, top, wide, ahead, side, beat + pace * 0.09f, out _, out _); lastMove = Act.None; }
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
                // It changes hands off the floor, never through the air.
                if (floor) side = c.Hand;
                at = Pound(h.Scale, t, top, wide, ahead, side, beat + pace * 0.09f, out hold, out stroke);
            }
            slack *= MathF.Exp(-dt * 16);
            at += slack;
            Vector3 world = Spot(h, at.X, 0, at.Z);
            Vector3 across = Loosed(h, world, stroke, c.Speed);
            world = new Vector3(across.X, Math.Max(BallRadius, at.Y * h.Scale), across.Z);
            Vector3 fwd = h.Forward, right = new Vector3(fwd.Z, 0, -fwd.X) * (h.Lefty ? -1 : 1), rel = (world - h.World) / h.Scale;
            here = new Vector3(Vector3.Dot(rel, right), world.Y / h.Scale, Vector3.Dot(rel, fwd));
            if (stroke.Way != 0) spin = Vector3.Lerp(spin, Vector3.Cross(Vector3.UnitY, new Vector3(c.Speed.X, 0, c.Speed.Y)) / BallRadius * 0.4f, Math.Min(1, dt * 6));
            else spin *= MathF.Exp(-dt * 14);
            if (floor) Touch(Hit.Floor, new Vector3(c.Speed.X, -5, c.Speed.Y));
            // The hand rides the ball down, lets it go, and waits for it a little lower than it left.
            Vector3 palm = world + new Vector3(0, 0.12f, 0) - fwd * 0.03f;
            if (stroke.Way != 0)
            {
                float down = MathF.Sin(MathF.PI / 2 * (stroke.Way < 0 ? stroke.Part : 1 - stroke.Part));
                palm = Spot(h, stroke.Hand.X, stroke.Hand.Y, stroke.Hand.Z) + new Vector3(0, 0.12f - 0.1f * down, 0) - fwd * 0.03f;
            }
            bouncing = stroke.Way != 0;
            float hands = stroke.Way != 0 ? stroke.Hand.X : here.X;
            bool strong = moving && lastMove == Act.BehindBack ? side > 0 : MathF.Abs(hands) > 0.08f ? hands > 0 : side > 0;
            strongHand = strong;
            h.Reach(strong, palm, 0.8f + 0.2f * hold);
            // The other arm guards it when somebody is close.
            if (guarded > 0) h.Reach(!strong, Spot(h, strong ? -0.34f : 0.34f, 1.12f, 0.42f), 0.6f * guarded);
            return world;
        }
        Vector3 here;
        bool strongHand = true;
        float guarded;

        static Vector3 Flip(Vector3 p, float side) { p.X *= side; return p; }
        public static float FloorAt(Act a) => a == Act.BehindBack ? 0.58f : a == Act.InOut ? 0.66f : a == Act.Hesitation ? 0.75f : a == Act.Spin ? 0.76f : a == Act.Stepback ? 0.45f : 0.5f;

        /// <summary>One plain bounce, by how far through the beat he is.</summary>
        static Vector3 Pound(float scale, float t, float top, float wide, float ahead, float side, float beat, out float hold, out Stroke s)
        {
            float high = top * scale - BallRadius, y = Pounding(t, high, 1 / beat, out s);
            hold = s.Way == 0 ? 1 : Smooth01(1 - 2.5f * (s.Way < 0 ? s.Part : 1 - s.Part));
            s.Floor = new Vector3(wide * side, 0, ahead);
            // While the ball is gone the hand comes back up from where it let go to where it will meet it.
            float back = s.Way < 0 ? s.Part / 2 : s.Way > 0 ? 0.5f + s.Part / 2 : 0;
            s.Hand = new Vector3(wide * side, (high * (Given + (Taken - Given) * back) + BallRadius) / scale, ahead);
            return new Vector3(wide * side, (y + BallRadius) / scale, ahead);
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
                float to = c.Hand * hand, sells = Bump(u, -0.2f, 0.18f, 0.5f), goes = Bump(u, 0.35f, 0.7f, 1.1f), low = Bump(u, -0.2f, 0.45f, 1.1f), made = 1 - p.Recorded;
                sells *= made; goes *= made; low *= made;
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
            if (c.Act == Act.Pass || c.Act == Act.LobPass) Throw(p, ref c, f, i, into, hand);
            else if (c.Act >= Act.JumpShot && c.Act <= Act.Reverse || c.Act == Act.FreeThrow)
            {
                Shoot(p, c, into, hand);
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
        void Throw(Performer p, ref Cue c, Frame f, int i, float into, float hand)
        {
            // He turns to who it is for: some with the feet, some with the shoulders, the rest with the arms.
            float turned = Smooth01((into + 0.32f) / 0.24f) * Smooth01((0.5f - into) / 0.3f), way = c.How == Moves.NoLook || c.How == Moves.BackPass ? 0 : PassWay(p, c, into);
            p.Aside = way * 0.55f * turned;
            float shoulders = Math.Max(-0.55f, Math.Min(0.55f, way * 0.45f));
            if (into < -0.3f || into > 0.42f) return;
            float w = Smooth01((into + 0.3f) / 0.1f) * Smooth01((0.42f - into) / 0.18f), t = Smooth01((into + 0.26f) / 0.26f);
            bool has = f.Holder == i && f.Ball == BallState.Held && into < 0;
            Vector3 a, b, on;      // drawn back, let go, followed through: from the chest, towards the shooting side
            bool two = true;
            p.Twist = shoulders * turned;
            switch (c.Act == Act.LobPass ? Moves.Over : c.How)
            {
                case Moves.Whip:
                    a = new Vector3(0.46f, -0.05f, -0.1f); b = new Vector3(0.3f, 0.08f, 0.64f); on = new Vector3(0.1f, 0, 0.74f); two = false;
                    p.Twist += hand * (-0.45f * (1 - t) + 0.35f * t) * w; p.Bend = 0.08f * w;
                    break;
                case Moves.Bounce:
                    a = new Vector3(0, -0.12f, 0.24f); b = new Vector3(0, -0.36f, 0.58f); on = new Vector3(0, -0.45f, 0.6f);
                    p.Crouch = 0.1f * w; p.Bend = 0.28f * w;
                    break;
                case Moves.BackPass:
                    a = new Vector3(0.46f, -0.3f, 0.02f); b = new Vector3(-0.2f, -0.32f, -0.34f); on = new Vector3(-0.36f, -0.3f, -0.24f); two = false;
                    p.Twist += -hand * 0.4f * w * t; p.Bend = 0.1f * w;
                    break;
                case Moves.Over:
                    a = new Vector3(0, 0.66f, -0.04f); b = new Vector3(0, 0.68f, 0.4f); on = new Vector3(0, 0.5f, 0.56f);
                    p.Bend = (-0.1f + 0.24f * t) * w;
                    break;
                default:
                    a = new Vector3(0, 0, 0.22f); b = new Vector3(0, 0.05f, 0.6f); on = new Vector3(0, 0, 0.64f);
                    break;
            }
            Vector3 at = into < 0 ? Vector3.Lerp(a, b, t) : Vector3.Lerp(b, on, Smooth01(into / 0.14f));
            // What feet and shoulders leave over, in his own left and right.
            float left = Math.Max(-0.9f, Math.Min(0.9f, way * 0.45f)) * hand * t;
            Vector3 Aim(Vector3 v) => Vector3.Transform(v, Quaternion.CreateFromAxisAngle(Vector3.UnitY, left));
            if (two)
            {
                p.ReachFrom(true, Aim(at + new Vector3(0.13f, 0, -0.06f)), w);
                p.ReachFrom(false, Aim(at + new Vector3(-0.13f, 0, -0.06f)), w);
                if (into > 0) { p.Shape(true, HandShape.Ready); p.Shape(false, HandShape.Ready); }
            }
            else p.ReachFrom(true, Aim(at - new Vector3(0, 0.02f, 0.12f)), w);
            if (has) carry = Aim(at);
            oneHand = !two;
            // Eyes the other way.
            if (c.How == Moves.NoLook && c.Act == Act.Pass) p.LookAt = Spot(p, (c.Hand > 0 ? -1 : 1) * 4, 1.7f, 2.5f);
        }

        bool oneHand;
        Tape reel;
        /// <summary>How far to his right the man he is passing to is. The turn is settled once the ball has gone.</summary>
        float PassWay(Performer p, Cue c, float into)
        {
            if (into > 0.05f) return ways.TryGetValue(p, out float kept) ? kept : 0;
            int k = reel.IndexAt(c.ActStart + 0.06f);
            for (int n = 0; n < 3 && k + n < reel.Count; n++)
            {
                var g = reel[k + n];
                if (g.Ball != BallState.Pass || g.Target < 0 || g.Target > 9) continue;
                Vector2 d = Metres(g.Agents[g.Target].X, g.Agents[g.Target].Z) - c.At;
                if (d.LengthSquared() < 0.25f) break;
                float way = Near(0, MathF.Atan2(d.X, d.Y) - c.Yaw);
                // Straight behind him left and right are the same, so he keeps to the side he began on.
                if (into > -0.26f && MathF.Abs(way) > 1.6f && ways.TryGetValue(p, out float began) && began * way < 0) way = -way;
                return Swing(p, into, Math.Max(-2.4f, Math.Min(2.4f, way)));
            }
            return Swing(p, into, 0);
        }
        /// <summary>Once the arms are under way they come round to a new side no faster than arms can.</summary>
        float Swing(Performer p, float into, float way)
        {
            if (into > -0.27f && ways.TryGetValue(p, out float was)) way = was + Math.Max(-9 * step, Math.Min(9 * step, way - was));
            return ways[p] = way;
        }
        readonly Dictionary<Performer, float> ways = new Dictionary<Performer, float>();

        /// <summary>The set point, legs and follow-through of a jumper, and the way a layup gets to the glass.</summary>
        void Shoot(Performer p, Cue c, float into, float hand)
        {
            float rel = c.Act == Act.FreeThrow ? into - 0.6f : into - Math.Max(0.05f, c.ActLength - 0.5f);
            if (rel < -0.75f || rel > 0.6f) return;
            float air = Math.Max(0, 1 - MathF.Pow(rel / 0.3f, 2));
            if (c.Act <= Act.Fade || c.Act == Act.FreeThrow)
            {
                shotAt = Jumper(p, c.Form, rel) ?? shotAt;
                if (c.Act == Act.FreeThrow) p.Lift = p.Kick = 0;
                else if (c.Act != Act.JumpShot) { p.Bend = -0.24f * Bump(rel, -0.4f, 0, 0.5f); p.Kick = Math.Max(p.Kick, 0.32f * Bump(rel, -0.2f, 0.06f, 0.4f)); }
                return;
            }
            float on = Bump(rel, -0.5f, -0.05f, 0.45f), alone = -0.24f;      // alone: when the other hand lets go
            Vector3 start = new Vector3(0.08f, -0.22f, 0.36f), spot, shield = new Vector3(-0.36f, 0.12f, 0.32f), last;
            bool under = false;
            switch (c.Act == Act.Hook ? -1 : c.Act == Act.Reverse ? -2 : c.Act == Act.Floater ? Moves.Floater : c.Act == Act.Euro ? Moves.Euro : c.How)
            {
                case -1:
                    // Side on, the ball swept up over the head at arm's length.
                    p.Twist = -hand * 0.6f * on; p.Tip = -hand * 0.16f * on; p.Lift = 0.12f * air;
                    spot = Along(rel, start, new Vector3(0.42f, 0.05f, 0.16f), new Vector3(0.36f, 0.6f, 0.06f), last = new Vector3(0.2f, 0.98f, 0.04f)); shield = new Vector3(-0.38f, 0.1f, 0.24f);
                    break;
                case -2:
                    // Under the rim and back over the shoulder.
                    p.Twist = hand * 0.5f * on; p.Bend = -0.18f * on; p.Lift = 0.1f * air;
                    spot = Along(rel, start, new Vector3(0.2f, 0.05f, 0.38f), new Vector3(0.24f, 0.55f, 0.26f), last = new Vector3(0.22f, 0.95f, 0)); under = true;
                    break;
                case Moves.Scoop:
                    p.Lift = 0.1f * air; p.Bend = 0.12f * on;
                    spot = Along(rel, start, new Vector3(0.26f, -0.26f, 0.4f), new Vector3(0.24f, 0.05f, 0.58f), last = new Vector3(0.17f, 0.56f, 0.6f)); under = true;
                    break;
                case Moves.Euro:
                    // Shown to one side, swung across, finished on the other.
                    p.Tip = hand * (0.3f * Bump(rel, -0.75f, -0.45f, -0.2f) - 0.3f * Bump(rel, -0.3f, -0.12f, 0.2f)); p.Lift = 0.1f * air; alone = -0.1f;
                    spot = Along(rel, new Vector3(0.38f, -0.1f, 0.32f), new Vector3(0.3f, 0, 0.38f), new Vector3(-0.22f, 0.22f, 0.38f), last = new Vector3(0.02f, 0.88f, 0.4f)); under = true;
                    break;
                case Moves.Floater:
                    p.Lift = 0.14f * air;
                    spot = Along(rel, start, new Vector3(0.13f, 0.12f, 0.34f), new Vector3(0.14f, 0.48f, 0.26f), last = new Vector3(0.12f, 0.92f, 0.36f));
                    break;
                case Moves.Power:
                    // Two feet, two hands, shoulder into the man.
                    p.Crouch = 0.12f * Bump(rel, -0.7f, -0.42f, -0.18f); p.Twist = hand * 0.3f * on; p.Lift = 0.1f * air; alone = 0;
                    spot = Along(rel, start, new Vector3(0.06f, 0.05f, 0.32f), new Vector3(0.07f, 0.5f, 0.28f), last = new Vector3(0.07f, 0.92f, 0.36f));
                    break;
                default:
                    // Off one foot, arm at full stretch, off the fingertips.
                    p.Lift = 0.12f * air;
                    spot = Along(rel, start, new Vector3(0.18f, 0.02f, 0.38f), new Vector3(0.18f, 0.5f, 0.38f), last = new Vector3(0.13f, 0.96f, 0.42f)); under = true;
                    break;
            }
            if (rel < 0.02f) shotAt = spot;
            oneHand = rel > alone;
            float ready = Smooth01((rel + 0.62f) / 0.12f), stays = 1 - Smooth01((rel - 0.2f) / 0.22f), free = Smooth01((rel - alone) / 0.14f);
            Vector3 below = under ? new Vector3(0, -0.13f, -0.08f) : new Vector3(0.02f, -0.1f, -0.12f);
            p.ReachFrom(true, rel < 0 ? spot + Vector3.Lerp(new Vector3(0.12f, -0.02f, -0.05f), below, Smooth01((rel + 0.4f) / 0.2f)) : last + below * (1 - 0.6f * Smooth01(rel / 0.12f)), ready * stays);
            p.ReachFrom(false, Vector3.Lerp(spot + new Vector3(-0.13f, 0, -0.03f), shield, free), ready * stays * (1 - 0.35f * free));
            if (rel > 0 && !under) p.Follow(true, Smooth01(rel / 0.11f) * stays);
        }

        /// <summary>
        /// A jumper by the seconds since the ball left, minus on the way up. Returns where the ball is from his chest, for as
        /// long as he has it.
        /// </summary>
        public static Vector3? Jumper(Performer p, string form, float rel)
        {
            float air = Math.Max(0, 1 - MathF.Pow(rel / 0.3f, 2));
            // Low hand, face, set and release, measured from the chest; every shooter has his own set point.
            Vector3 set = new Vector3(0.1f, 0.47f, 0.2f), let = new Vector3(0.1f, 0.92f, 0.42f);
            float quick = 1;
            switch (form)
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
            float has = Smooth01((rel + 0.62f) / 0.12f);
            // The shooting hand ends up over the front of the rim, wrist broken, and stays there; the other lets go and comes down.
            float held = 1 - Smooth01((rel - 0.34f) / 0.22f), other = 1 - Smooth01((rel - 0.12f) / 0.25f);
            p.ReachFrom(true, rel < 0 ? at + Vector3.Lerp(new Vector3(0.12f, -0.02f, -0.05f), new Vector3(0.02f, -0.15f, -0.1f), raise) : let + Vector3.Lerp(new Vector3(0.02f, -0.15f, -0.1f), new Vector3(0, -0.06f, -0.03f), Smooth01(rel / 0.12f)), has * held);
            p.ReachFrom(false, rel < 0 ? at + new Vector3(-0.13f, 0, -0.03f) - new Vector3(0.02f, 0.1f, 0.05f) * go : Vector3.Lerp(let - new Vector3(0.15f, 0.1f, 0.08f), new Vector3(set.X - 0.2f, set.Y + 0.06f, set.Z + 0.08f), Smooth01(rel / 0.25f)), has * other);
            if (rel > 0) p.Follow(true, Smooth01(rel / 0.11f) * held);     // the wrist goes over as the ball leaves it
            return rel < 0.02f ? at : (Vector3?)null;
        }

        /// <summary>The ball through a finish: gathered, brought up, carried to the rim and let go.</summary>
        static Vector3 Along(float rel, Vector3 gather, Vector3 rise, Vector3 carried, Vector3 let)
        {
            Vector3 at = Vector3.Lerp(gather, rise, Smooth01((rel + 0.5f) / 0.2f));
            at = Vector3.Lerp(at, carried, Smooth01((rel + 0.34f) / 0.2f));
            return Vector3.Lerp(at, let, Smooth01((rel + 0.18f) / 0.18f));
        }

        /// <summary>Where the ball goes before a dunk, from the chest, by the seconds left until it reaches the rim.</summary>
        static Vector3 Windup(int how, float before)
        {
            float t = Math.Max(0, Math.Min(1, 1 - before / 0.55f));
            switch (how)
            {
                case Moves.Hawk: return new Vector3(0.24f, 0.05f + 0.68f * Smooth01(t / 0.6f), 0.36f - 0.6f * Smooth01((t - 0.15f) / 0.6f));
                case Moves.Windmill:
                    // All the way round: down past the hip, back, and over the top.
                    float turn = -0.4f - 5.1f * t;
                    return new Vector3(0.36f, 0.2f + 0.62f * MathF.Sin(turn), 0.62f * MathF.Cos(turn));
                case Moves.Cradle: return new Vector3(0.42f - 0.28f * t, -0.28f + 0.35f * MathF.Sin(t * 9) * (1 - t) + 1f * t * t, 0.42f - 0.18f * MathF.Sin(t * 6));
                case Moves.TwoHand: return new Vector3(0.02f, 0.02f + 0.76f * Smooth01(t), 0.36f - 0.34f * Smooth01((t - 0.45f) / 0.5f));
                default: return new Vector3(0.18f, 0f + 0.86f * Smooth01(t), 0.38f - 0.16f * t);
            }
        }
    }
}
