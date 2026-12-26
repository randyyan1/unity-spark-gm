using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Plays the tape with bodies: cues every performer for where they are going, and keeps the ball in real hands
    /// between the moments the match engine decides. The renderer only has to draw what is here.
    /// </summary>
    public sealed partial class Stage
    {
        public const float Foot = 0.3048f;
        const float BallRadius = 0.121f;
        readonly MotionLibrary library;
        readonly Skeleton body;
        readonly Dictionary<Agent, Performer> cast = new Dictionary<Agent, Performer>();
        public readonly Performer[] OnFloor = new Performer[10];
        public Vector3 Ball;
        public Quaternion BallTurn = Quaternion.Identity;
        public float Now;
        public bool Bounced;

        int lastHolder = -1;
        Vector3 offset;
        BallState lastState = BallState.Dead;

        public Stage(MotionLibrary library, Skeleton body) { this.library = library; this.body = body; }

        public Performer For(Agent a)
        {
            if (cast.TryGetValue(a, out var p)) return p;
            // Lean builds for guards, heavy ones for strong bigs.
            int build = a.Big && a.Rt.strength > 72 ? 2 : a.Spec.pos == "PG" || a.Spec.pos == "SG" && a.Rt.strength < 72 ? 0 : 1;
            if (body.People != null) build = body.People.Cast(a.Spec.look, a.Spec.heightCm / 100f, a.Spec.number + (a.Spec.id ?? "").Length * 100, 26);
            p = new Performer(library, body, build, a.Spec.heightCm / 100f, a.Spec.look != null && a.Spec.look.lefty);
            cast[a] = p;
            return p;
        }

        static Vector2 Metres(float x, float z) => new Vector2(x * Foot, z * Foot);
        static float YawOf(float heading) => MathF.PI / 2 - heading;
        static float Near(float a, float b) { float d = b - a; while (d > MathF.PI) d -= 2 * MathF.PI; while (d < -MathF.PI) d += 2 * MathF.PI; return a + d; }

        public void Cut() { foreach (var p in cast.Values) p.Restart(); offset = Vector3.Zero; lastHolder = -1; loose = false; nudges.Clear(); dribbler = null; carry = null; }

        readonly Cue[] cues = new Cue[10];
        readonly Vector2[] room = new Vector2[10];
        readonly Dictionary<Agent, Vector2> nudges = new Dictionary<Agent, Vector2>();
        /// <summary>Half the closest two bodies may come, centre to centre, for a man of the base height.</summary>
        const float Personal = 0.235f;

        /// <summary>
        /// The engine treats players as points, so two of them can stand in the same spot and their bodies go through
        /// each other. Each one is moved just far enough apart, the lighter man more, and eased back onto his own
        /// spot once there is room again. Shoves from <see cref="Collide"/> still lean them into each other.
        /// </summary>
        void Separate(Frame f, float dt)
        {
            for (int i = 0; i < 10; i++) room[i] = Vector2.Zero;
            for (int pass = 0; pass < 6; pass++)
                for (int i = 0; i < 10; i++)
                    for (int j = i + 1; j < 10; j++)
                    {
                        Vector2 d = cues[i].At + room[i] - cues[j].At - room[j];
                        float gap = d.Length(), need = Personal * (OnFloor[i].Scale + OnFloor[j].Scale);
                        if (gap >= need) continue;
                        // Exactly on top of each other: part them sideways from the first one's facing.
                        d = gap > 1e-4f ? d / gap : new Vector2(MathF.Cos(cues[i].Yaw), -MathF.Sin(cues[i].Yaw));
                        ref var x = ref f.Agents[i];
                        ref var y = ref f.Agents[j];
                        float ma = 0.6f + x.Who.Rt.strength / 100f + (x.Act == Act.Screen ? 1 : 0), mb = 0.6f + y.Who.Rt.strength / 100f + (y.Act == Act.Screen ? 1 : 0);
                        float into = (need - gap) * (pass == 5 ? 1 : 0.6f);
                        room[i] += d * (into * mb / (ma + mb));
                        room[j] -= d * (into * ma / (ma + mb));
                    }
            for (int i = 0; i < 10; i++)
            {
                var who = f.Agents[i].Who;
                nudges.TryGetValue(who, out var n);
                // Out of the way quickly but at the pace of a step, since two men who run through each other swap sides
                // in an instant; back onto the engine's spot gently.
                bool away = room[i].LengthSquared() >= n.LengthSquared();
                Vector2 by = (room[i] - n) * (1 - MathF.Exp(-Math.Max(dt, 0) * (away ? 22 : 5)));
                float most = 2.6f * Math.Max(dt, 0), step = by.Length();
                n += step > most ? by * (most / step) : by;
                float far = n.Length();
                if (far > 0.45f) n *= 0.45f / far;
                if (far < 1e-4f && room[i] == Vector2.Zero) { nudges.Remove(who); continue; }
                nudges[who] = n;
                ref var c = ref cues[i];
                c.At += n;
                c.Ahead1 += n;
                c.Ahead2 += n;
                c.Ahead3 += n;
            }
        }

        void Where(Tape tape, Agent who, int i, float time, out Vector2 at, out float yaw)
        {
            int k = tape.IndexAt(time);
            var a = tape[k];
            var b = tape[Math.Min(tape.Count - 1, k + 1)];
            ref var fa = ref a.Agents[i];
            ref var fb = ref b.Agents[i];
            if (fa.Who != who) { at = Metres(fb.X, fb.Z); yaw = YawOf(fb.Heading); return; }
            if (fb.Who != who || b == a) { at = Metres(fa.X + fa.VX * (time - a.Time) * 0.5f, fa.Z + fa.VZ * (time - a.Time) * 0.5f); yaw = YawOf(fa.Heading); return; }
            float t = Math.Max(0, Math.Min(1, (time - a.Time) / Math.Max(1e-4f, b.Time - a.Time)));
            // A cubic through both positions and speeds, so paths curve instead of kinking.
            float h = b.Time - a.Time, t2 = t * t, t3 = t2 * t;
            float C(float p, float m, float q, float n) => (2 * t3 - 3 * t2 + 1) * p + (t3 - 2 * t2 + t) * h * m + (-2 * t3 + 3 * t2) * q + (t3 - t2) * h * n;
            at = Metres(C(fa.X, fa.VX, fb.X, fb.VX), C(fa.Z, fa.VZ, fb.Z, fb.VZ));
            float ya = YawOf(fa.Heading);
            // Averaged over the pictures around it, so he does not turn with a jerk at every sample of the tape.
            float Heading(float when)
            {
                int j = tape.IndexAt(when);
                var x = tape[j];
                var y = tape[Math.Min(tape.Count - 1, j + 1)];
                if (x.Agents[i].Who != who || y.Agents[i].Who != who) return ya;
                float from = YawOf(x.Agents[i].Heading), part = Math.Max(0, Math.Min(1, (when - x.Time) / Math.Max(1e-4f, y.Time - x.Time)));
                return Near(ya, from + (Near(from, YawOf(y.Agents[i].Heading)) - from) * part);
            }
            yaw = (Heading(time - 0.1f) + Heading(time - 0.05f) * 2 + Heading(time) * 2 + Heading(time + 0.05f) * 2 + Heading(time + 0.1f)) / 8;
        }

        public void Update(Tape tape, float now, float dt)
        {
            if (tape.Count < 2) return;
            Now = now;
            int at = tape.IndexAt(now);
            var f = tape[at];
            var next = tape[Math.Min(tape.Count - 1, at + 1)];
            float mix = Math.Max(0, Math.Min(1, (now - f.Time) / Math.Max(1e-4f, next.Time - f.Time)));
            Vector3 ballNow = new Vector3(f.BallX, f.BallY, f.BallZ) * Foot;
            Vector3 raw = f.Ball == next.Ball || next.Ball == BallState.Held ? Vector3.Lerp(ballNow, new Vector3(next.BallX, next.BallY, next.BallZ) * Foot, mix) : ballNow;

            carry = null;
            shotAt = null;
            oneHand = false;
            reel = tape;
            for (int i = 0; i < 10; i++)
            {
                var who = f.Agents[i].Who;
                var p = OnFloor[i] = For(who);
                ref var c = ref cues[i];
                c = new Cue { Now = now };
                Where(tape, who, i, now, out c.At, out c.Yaw);
                Where(tape, who, i, now + 0.2f, out c.Ahead1, out c.Yaw1);
                Where(tape, who, i, now + 0.4f, out c.Ahead2, out c.Yaw2);
                Where(tape, who, i, now + 0.6f, out c.Ahead3, out c.Yaw3);
                c.Speed = (c.Ahead1 - c.At) / 0.2f;
                float speed = c.Speed.Length();
                bool carries = f.Holder == i && f.Dribbling;
                // Close to the ball a defender sits down in his stance; away from it he stands up and watches.
                float near = 1 - Math.Max(0, Math.Min(1, (Vector2.Distance(c.At, new Vector2(raw.X, raw.Z)) - 3.2f) / 4.5f));
                c.Low = f.Agents[i].Stance ? near : 0.25f * near;
                c.Tags = carries ? MotionLibrary.Dribble : f.Agents[i].Stance && near > 0.3f ? MotionLibrary.Defend : speed < 1.2f ? MotionLibrary.Idle : MotionLibrary.Run;
                NextAct(tape, at, i, who, now, ref c);
                c.Hand = f.Hand;
                c.Form = who.Style.form;
                p.LookAt = f.Holder == i ? (Vector3?)null : Ball;
                p.Lift = 0;
                Extras(p, c, f, i, speed);
                Body(p, f, i, c);
                Style(p, ref c, f, i, speed);
            }
            Separate(f, dt);
            for (int i = 0; i < 10; i++) OnFloor[i].Update(cues[i], dt);
            Collide(f, dt);
            MoveBall(tape, f, raw, dt);
            Grip(f);
        }

        /// <summary>Looks a little ahead on the tape, so a pass or a jump can wind up before it happens.</summary>
        static void NextAct(Tape tape, int at, int i, Agent who, float now, ref Cue c)
        {
            for (int k = at; k < tape.Count && tape[k].Time < now + 0.55f; k++)
            {
                ref var a = ref tape[k].Agents[i];
                if (a.Who != who) return;
                if (a.Act == Act.None) continue;
                c.Act = a.Act;
                c.How = a.How;
                c.ActStart = tape[k].Time - a.ActTime;
                c.ActLength = a.ActLength;
                if (now < c.ActStart + c.ActLength) return;
            }
        }

        static bool IsDunk(Act a) => a == Act.DunkOne || a == Act.DunkTwo || a == Act.AlleyOop;

        /// <summary>What arms do when bodies are close: a set screen, a seal, a forearm on the man with the ball.</summary>
        void Body(Performer p, Frame f, int i, Cue c)
        {
            float s = p.Scale;
            Vector3 fwd = p.Forward, right = new Vector3(fwd.Z, 0, -fwd.X) * (p.Lefty ? -1 : 1);
            var a = f.Agents[i];
            if (a.Act == Act.Screen)
            {
                Vector3 low = p.Chest + fwd * 0.2f * s - new Vector3(0, 0.42f * s, 0);
                p.Reach(true, low - right * 0.05f, 0.9f);
                p.Reach(false, low + right * 0.05f - new Vector3(0, 0.05f, 0), 0.9f);
                return;
            }
            if (a.Act == Act.BoxOut)
            {
                Vector3 wide = p.Chest - fwd * 0.08f * s - new Vector3(0, 0.15f * s, 0);
                p.Reach(true, wide + right * 0.62f * s, 0.8f);
                p.Reach(false, wide - right * 0.62f * s, 0.8f);
                return;
            }
            if (!a.Stance || a.Act != Act.None || f.Holder < 0 || f.Holder / 5 == i / 5) return;
            var man = OnFloor[f.Holder];
            if (man == null) return;
            Vector3 to = man.World - p.World;
            float gap = MathF.Sqrt(to.X * to.X + to.Z * to.Z);
            if (gap > 1.15f || Vector3.Dot(to, fwd) < 0.4f * gap) return;
            // One forearm on the hip, the other hand low and wide to bother the dribble.
            Vector3 hip = man.World + new Vector3(0, 1.08f * man.Scale, 0) - Vector3.Normalize(new Vector3(to.X, 0, to.Z)) * 0.2f;
            float w = Math.Min(1, (1.15f - gap) / 0.25f);
            p.Reach(false, hip, 0.85f * w);
        }

        /// <summary>Hands and hops the captured clips do not cover: contests, boards, dunks, celebrations.</summary>
        void Extras(Performer p, Cue c, Frame f, int i, float speed)
        {
            float into = c.Now - c.ActStart;
            if (c.Act == Act.None || into < -0.3f || into > c.ActLength) return;
            float w = Math.Max(0, MathF.Sin(Math.Max(0, Math.Min(1, (into + 0.1f) / (c.ActLength + 0.1f))) * MathF.PI));
            Vector3 up = p.World + new Vector3(0, 2.45f * p.Scale * 1.05f, 0) + p.Forward * 0.35f;
            switch (c.Act)
            {
                case Act.Contest:
                    p.Shape(true, HandShape.Ready);
                    p.Lift = 0.16f * w;
                    p.Reach(true, up + new Vector3(0, p.Lift + 0.05f, 0), w);
                    break;
                case Act.Block: case Act.Tip:
                    Vector3 high = up + new Vector3(0, 0.75f * w, 0);
                    // The hand that blocks it finds the ball.
                    if (i == f.Rejector && f.Ball != BallState.Loose && Vector3.Distance(Ball, up) < 1.5f) high = Vector3.Lerp(high, Ball, w);
                    p.Reach(true, high, w);
                    p.Shape(true, HandShape.Ready);
                    break;
                case Act.Rebound:
                    // Once he has it, the hands stay with the ball.
                    if (f.Holder == i && f.Ball == BallState.Held) break;
                    p.Shape(true, HandShape.Ready);
                    p.Shape(false, HandShape.Ready);
                    Vector3 to = Ball.Y > 1.9f && Vector3.Distance(Ball, up) < 1.6f ? Ball : up + new Vector3(0, 0.6f * w, 0);
                    p.Reach(true, to, w);
                    p.Reach(false, to, w * 0.9f);
                    break;
                case Act.DunkOne: case Act.DunkTwo: case Act.AlleyOop:
                    float hit = (c.Act == Act.AlleyOop ? 0.15f : c.ActLength - 0.5f) + 0.14f;
                    float close = MathF.Exp(-MathF.Pow((into - hit) / 0.2f, 2));
                    Vector3 rim = new Vector3(MathF.Sign(p.World.X) * MatchSim.RimX * Foot, 3.05f, 0);
                    p.Lift = Math.Max(0, 3.2f - 2.95f * p.Scale) * MathF.Exp(-MathF.Pow((into - hit) / 0.24f, 2));
                    Vector3 grab = rim + new Vector3(-MathF.Sign(rim.X) * 0.12f, 0.08f, 0);
                    // Met in the air, the hand never gets to the rim.
                    if (i == f.Rejected) grab += new Vector3(-MathF.Sign(rim.X) * 0.5f, -0.12f, 0);
                    if (Vector3.Distance(p.World + new Vector3(0, 2.6f, 0), grab) < 1.9f)
                    {
                        // The hand goes the way this dunker likes, then up and through.
                        float before = hit - into, last = Smooth01((0.17f - before) / 0.13f);
                        bool both = c.Act == Act.DunkTwo;
                        float wind = before > 0 ? Smooth01((0.62f - before) / 0.16f) : 0;
                        Vector3 cock = Windup(both ? Moves.TwoHand : c.How, before);
                        Vector3 behind = new Vector3(both ? 0.13f : 0.02f, both ? -0.02f : -0.08f, -0.1f), other = new Vector3(-0.13f, -0.02f, -0.1f);
                        float go = Math.Max(close, wind);
                        if (last <= 0)
                        {
                            // Hands and ball ride up with the chest until it is time to go at the rim.
                            p.ReachFrom(true, cock + behind, go);
                            if (both) p.ReachFrom(false, cock + other, go);
                            if (f.Holder == i && f.Ball == BallState.Held) shotAt = cock;
                        }
                        else
                        {
                            p.Reach(true, Vector3.Lerp(p.From(cock + behind), grab, last), go);
                            if (both) p.Reach(false, Vector3.Lerp(p.From(cock + other), grab + new Vector3(0, 0, 0.15f), last), go);
                        }
                        if (into > hit) { p.Shape(true, HandShape.Fist); if (both) p.Shape(false, HandShape.Fist); }
                    }
                    break;
                case Act.Celebrate:
                    p.Reach(true, p.World + new Vector3(0, 2.2f * p.Scale + 0.06f * MathF.Sin(into * 16), 0) + p.Forward * 0.25f, w);
                    break;
                case Act.Reach:
                    p.Reach(true, Ball, w * 0.9f);
                    break;
                case Act.Catch:
                    // Both hands go out to meet the pass before it arrives, instead of the ball finding them.
                    if (f.Holder == i && f.Ball == BallState.Held) break;
                    Vector3 meet = p.Chest + p.Forward * (0.45f * p.Scale) - new Vector3(0, 0.1f * p.Scale, 0);
                    float near = Vector3.Distance(Ball, p.Chest);
                    if (near < 1.8f) meet = Vector3.Lerp(meet, Ball, 0.75f * Math.Max(0, Math.Min(1, (1.8f - near) / 0.8f)));
                    p.Shape(true, HandShape.Ready);
                    p.Shape(false, HandShape.Ready);
                    Vector3 across = new Vector3(p.Forward.Z, 0, -p.Forward.X) * 0.13f;
                    p.Reach(!p.Lefty, meet + across, w);
                    p.Reach(p.Lefty, meet - across, w);
                    break;
            }
        }

        // ---- the ball ----------------------------------------------------------

        void MoveBall(Tape tape, Frame f, Vector3 raw, float dt)
        {
            Vector3 want = raw;
            Bounced = false;
            var h = f.Holder >= 0 ? OnFloor[f.Holder] : null;
            bool held = f.Ball == BallState.Held && h != null;
            if (held)
            {
                Agent who = f.Agents[f.Holder].Who;
                Act act = f.Agents[f.Holder].Act;
                bool shooting = act >= Act.JumpShot && act <= Act.FreeThrow;
                if (shooting && shotAt is Vector3 aim) { want = h.From(aim); dribble = 0; }
                else if (shooting)
                {
                    Vector3 r = h.Palm(true), l = h.Palm(false);
                    float together = Math.Max(0, Math.Min(1, 1.6f - Vector3.Distance(r, l) / 0.35f));
                    want = Vector3.Lerp(r + new Vector3(0, 0.1f, 0), (r + l) / 2, together * 0.6f);
                    dribble = 0;
                }
                else if (carry is Vector3 wound) { want = h.From(wound); dribble = 0.9f; }
                else if (f.Dribbling) want = Dribble(h, who, cues[f.Holder], dt);
                else
                {
                    want = h.Chest + h.Forward * (0.42f * h.Scale) - new Vector3(0, 0.22f * h.Scale, 0);
                    dribble = 0;
                }
                if (!shooting && !f.Dribbling && carry == null)
                {
                    // The hands go where the ball really is, which is still on its way in for a moment after a
                    // catch, so the ball does not float into empty hands.
                    Vector3 side = new Vector3(h.Forward.Z, 0, -h.Forward.X) * 0.13f, there = want + (f.Holder == lastHolder ? offset : Vector3.Zero);
                    h.Reach(!h.Lefty, there + side, 0.95f);
                    h.Reach(h.Lefty, there - side, 0.95f);
                }
            }
            else if (f.Phase == Phase.FreeThrows && f.Ball == BallState.Dead || f.Phase == Phase.Dead)
            {
                // Someone is standing over it: let them hold it.
                Performer near = null;
                float best = 1.5f;
                for (int i = 0; i < 10; i++)
                {
                    float d = Vector2.Distance(new Vector2(OnFloor[i].World.X, OnFloor[i].World.Z), new Vector2(raw.X, raw.Z));
                    if (d < best) { best = d; near = OnFloor[i]; }
                }
                if (near != null)
                {
                    bool line = f.Phase == Phase.FreeThrows && AtLine(f, near);
                    want = line ? Vector3.Lerp(near.Palm(true) + new Vector3(0, 0.08f, 0), (near.Palm(true) + near.Palm(false)) / 2, 0.4f) : near.Chest + near.Forward * 0.4f - new Vector3(0, 0.2f, 0);
                    if (!line && Vector3.Distance(Ball, want) < 1.1f)
                    {
                        Vector3 side = new Vector3(near.Forward.Z, 0, -near.Forward.X) * 0.13f;
                        near.Reach(!near.Lefty, want + side, 0.9f);
                        near.Reach(near.Lefty, want - side, 0.9f);
                    }
                }
            }
            int grip = !held ? 0 : f.Agents[f.Holder].Act >= Act.JumpShot && f.Agents[f.Holder].Act <= Act.FreeThrow ? shotAt != null ? 3 : 5 : carry != null ? 4 : f.Dribbling ? 2 : 1;
            if (grip != lastGrip && f.Ball == lastState && f.Holder == lastHolder) offset = Ball - want;
            lastGrip = grip;
            if (f.Ball != lastState || f.Holder != lastHolder)
            {
                // Whatever gap there is between the hand and the engine's ball closes during the flight.
                offset = Ball - want;
                if (offset.Length() > 4) offset = Vector3.Zero;
                bool dropped = f.Ball == BallState.Dead && lastState != BallState.Dead;
                lastState = f.Ball;
                lastHolder = f.Holder;
                loose = dropped && dt > 0.001f;
                if (loose)
                {
                    looseFor = 0;
                    Vector3 rim = new Vector3(MathF.Sign(Ball.X) * MatchSim.RimX * Foot, 3.048f, 0);
                    float wide = Vector2.Distance(new Vector2(Ball.X, Ball.Z), new Vector2(rim.X, rim.Z));
                    if (wide < 0.24f && Ball.Y > 2.7f && Ball.Y < 3.6f)
                    {
                        speed = new Vector3((rim.X - Ball.X) * 2, -4.2f, (rim.Z - Ball.Z) * 2);
                        netted = rim;
                    }
                    else { netted = null; if (speed.Length() > 9) speed *= 9 / speed.Length(); }
                }
            }
            Vector3 was = Ball;
            if (loose && f.Ball == BallState.Dead) Fall(want, dt);
            else
            {
                loose = false;
                offset *= MathF.Exp(-dt * (held ? 13 : 5));
                Ball = want + offset;
                if (dt > 0.001f) speed = (Ball - was) / dt;
            }
            if (Ball.Y < BallRadius) Ball.Y = BallRadius;
            if (f.Ball == BallState.Pass && was.Y > Ball.Y == false && wasFalling && Ball.Y < 0.5f) Bounced = true;
            wasFalling = Ball.Y < was.Y;
            Vector3 v = Ball - was;
            if (dt > 0 && v.LengthSquared() > 1e-6f && v.Length() < 2)
            {
                Vector3 axis = Vector3.Cross(Vector3.UnitY, v);
                if (f.Ball == BallState.Shot) axis = -axis;
                if (axis.LengthSquared() > 1e-8f) BallTurn = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(Vector3.Normalize(axis), v.Length() / 0.25f) * BallTurn);
            }
        }

        /// <summary>Hands on the ball, now that both are where they will be drawn.</summary>
        void Grip(Frame f)
        {
            if (f.Holder < 0 || f.Ball != BallState.Held) return;
            var h = OnFloor[f.Holder];
            Act act = f.Agents[f.Holder].Act;
            bool one = act == Act.DunkOne || oneHand;
            if (f.Dribbling && carry == null) h.Grasp(Ball, BallRadius, strongHand, !strongHand);
            else
            {
                // Up at the face the ball sits on the shooting hand.
                float set = act >= Act.JumpShot && act <= Act.FreeThrow ? Smooth01((Ball.Y - h.Chest.Y - 0.05f) / 0.3f) : 0;
                h.Grasp(Ball, BallRadius, true, !one, set);
            }
        }

        Vector3? shotAt;
        int lastGrip;
        bool loose, wasFalling;
        float looseFor, toss;
        Vector3 speed;
        Vector3? netted;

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
            if (!sent) toss = 0;
            for (float left = Math.Min(dt, 0.1f); left > 1e-5f; left -= 0.008f)
            {
                float h = Math.Min(left, 0.008f);
                if (sent)
                {
                    // Aimed afresh all the way, since whoever is catching it is on the move.
                    float t = Math.Max(0.05f, toss);
                    speed = (want - Ball) / t + new Vector3(0, 9.81f * t / 2, 0);
                    toss -= h;
                }
                speed.Y -= 9.81f * h;
                Ball += speed * h;
                if (netted is Vector3 rim && Ball.Y < rim.Y && Ball.Y > rim.Y - 0.5f)
                {
                    float drag = MathF.Exp(-h * 9);
                    speed.X *= drag; speed.Z *= drag;
                    speed.Y = Math.Max(speed.Y, -3.4f);
                }
                if (Ball.Y < BallRadius && speed.Y < 0)
                {
                    Ball.Y = BallRadius;
                    if (speed.Y < -0.8f) Bounced = true;
                    speed = new Vector3(speed.X * 0.86f, speed.Y < -0.4f ? speed.Y * -0.76f : 0, speed.Z * 0.86f);
                }
            }
        }

        /// <summary>Bodies that meet push each other, by how fast they close and how much each one weighs.</summary>
        void Collide(Frame f, float dt)
        {
            if (dt <= 0.001f) return;
            for (int i = 0; i < 10; i++)
                for (int j = i + 1; j < 10; j++)
                {
                    Performer a = OnFloor[i], b = OnFloor[j];
                    Vector2 d = new Vector2(a.World.X - b.World.X, a.World.Z - b.World.Z);
                    float gap = d.Length();
                    if (gap > 0.95f || gap < 0.01f) continue;
                    d /= gap;
                    ref var x = ref f.Agents[i];
                    ref var y = ref f.Agents[j];
                    float close = -Vector2.Dot(new Vector2(x.VX - y.VX, x.VZ - y.VZ) * Foot, d);
                    float push = (0.95f - gap) * 14 + Math.Max(0, close) * 5;
                    float ma = 0.6f + x.Who.Rt.strength / 100f + (x.Act == Act.Screen ? 1 : 0), mb = 0.6f + y.Who.Rt.strength / 100f + (y.Act == Act.Screen ? 1 : 0);
                    a.Shove(d * (push * dt * mb / (ma + mb) * 2));
                    b.Shove(d * (-push * dt * ma / (ma + mb) * 2));
                }
        }

        static bool AtLine(Frame f, Performer p) => MathF.Abs(MathF.Abs(p.World.X) - 28.2f * Foot) < 0.9f && MathF.Abs(p.World.Z) < 0.9f;

        static float Smooth01(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
    }
}
