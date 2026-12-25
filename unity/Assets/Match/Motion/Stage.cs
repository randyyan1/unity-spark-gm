using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Plays the tape with bodies: cues every performer for where they are going, and keeps the ball in real hands
    /// between the moments the match engine decides. The renderer only has to draw what is here.
    /// </summary>
    public sealed class Stage
    {
        public const float Foot = 0.3048f;
        const float BallRadius = 0.121f;
        readonly MotionLibrary library;
        readonly Skeleton body;
        readonly Dictionary<Agent, Performer> cast = new Dictionary<Agent, Performer>();
        public readonly Performer[] OnFloor = new Performer[10];
        public Vector3 Ball;
        public Quaternion BallTurn = Quaternion.Identity;
        public float Now, NetSwish;
        public bool Bounced;

        float dribble;
        int lastHolder = -1;
        Vector3 offset;
        BallState lastState = BallState.Dead;

        public Stage(MotionLibrary library, Skeleton body) { this.library = library; this.body = body; }

        public Performer For(Agent a)
        {
            if (cast.TryGetValue(a, out var p)) return p;
            // Lean builds for guards, heavy ones for strong bigs.
            int build = a.Big && a.Rt.strength > 72 ? 2 : a.Spec.pos == "PG" || a.Spec.pos == "SG" && a.Rt.strength < 72 ? 0 : 1;
            p = new Performer(library, body, build, a.Spec.heightCm / 100f, a.Spec.look != null && a.Spec.look.lefty);
            cast[a] = p;
            return p;
        }

        static Vector2 Metres(float x, float z) => new Vector2(x * Foot, z * Foot);
        static float YawOf(float heading) => MathF.PI / 2 - heading;
        static float Near(float a, float b) { float d = b - a; while (d > MathF.PI) d -= 2 * MathF.PI; while (d < -MathF.PI) d += 2 * MathF.PI; return a + d; }

        public void Cut() { foreach (var p in cast.Values) p.Restart(); offset = Vector3.Zero; lastHolder = -1; }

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
            yaw = ya + (Near(ya, YawOf(fb.Heading)) - ya) * t;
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

            for (int i = 0; i < 10; i++)
            {
                var who = f.Agents[i].Who;
                var p = OnFloor[i] = For(who);
                var c = new Cue { Now = now };
                Where(tape, who, i, now, out c.At, out c.Yaw);
                Where(tape, who, i, now + 0.2f, out c.Ahead1, out c.Yaw1);
                Where(tape, who, i, now + 0.4f, out c.Ahead2, out c.Yaw2);
                Where(tape, who, i, now + 0.6f, out c.Ahead3, out c.Yaw3);
                c.Speed = (c.Ahead1 - c.At) / 0.2f;
                float speed = c.Speed.Length();
                bool carries = f.Holder == i && f.Dribbling;
                c.Tags = carries ? MotionLibrary.Dribble : f.Agents[i].Stance ? MotionLibrary.Defend : speed < 1.2f ? MotionLibrary.Idle : MotionLibrary.Run;
                NextAct(tape, at, i, who, now, ref c);
                p.LookAt = f.Holder == i ? (Vector3?)null : Ball;
                p.Lift = 0;
                Extras(p, c, f, i, speed);
                p.Update(c, dt);
            }
            MoveBall(tape, f, raw, dt);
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
                c.ActStart = tape[k].Time - a.ActTime;
                c.ActLength = a.ActLength;
                if (now < c.ActStart + c.ActLength) return;
            }
        }

        static bool IsDunk(Act a) => a == Act.DunkOne || a == Act.DunkTwo || a == Act.AlleyOop;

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
                    p.Lift = 0.16f * w;
                    p.Reach(true, up + new Vector3(0, p.Lift + 0.05f, 0), w);
                    break;
                case Act.Block: case Act.Tip:
                    p.Reach(true, up + new Vector3(0, 0.75f * w, 0), w);
                    break;
                case Act.Rebound:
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
                    if (Vector3.Distance(p.World + new Vector3(0, 2.6f, 0), grab) < 1.9f)
                    {
                        p.Reach(true, grab, close);
                        if (c.Act == Act.DunkTwo) p.Reach(false, grab + new Vector3(0, 0, 0.15f), close);
                    }
                    break;
                case Act.Celebrate:
                    p.Reach(true, p.World + new Vector3(0, 2.2f * p.Scale + 0.06f * MathF.Sin(into * 16), 0) + p.Forward * 0.25f, w);
                    break;
                case Act.Reach:
                    p.Reach(true, Ball, w * 0.9f);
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
                if (shooting)
                {
                    Vector3 r = h.Palm(true), l = h.Palm(false);
                    float together = Math.Max(0, Math.Min(1, 1.6f - Vector3.Distance(r, l) / 0.35f));
                    want = Vector3.Lerp(r + new Vector3(0, 0.1f, 0), (r + l) / 2, together * 0.6f);
                    dribble = 0;
                }
                else if (f.Dribbling) want = Dribble(h, dt);
                else
                {
                    want = h.Chest + h.Forward * (0.42f * h.Scale) - new Vector3(0, 0.22f * h.Scale, 0);
                    dribble = 0;
                }
                if (!shooting && !f.Dribbling)
                {
                    Vector3 side = new Vector3(h.Forward.Z, 0, -h.Forward.X) * 0.13f;
                    h.Reach(!h.Lefty, want + side, 0.95f);
                    h.Reach(h.Lefty, want - side, 0.95f);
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
                    if (!line)
                    {
                        Vector3 side = new Vector3(near.Forward.Z, 0, -near.Forward.X) * 0.13f;
                        near.Reach(!near.Lefty, want + side, 0.9f);
                        near.Reach(near.Lefty, want - side, 0.9f);
                    }
                }
            }
            if (f.Ball != lastState || f.Holder != lastHolder)
            {
                // Whatever gap there is between the hand and the engine's ball closes during the flight.
                offset = Ball - want;
                if (offset.Length() > 3) offset = Vector3.Zero;
                lastState = f.Ball;
                lastHolder = f.Holder;
            }
            offset *= MathF.Exp(-dt * (held ? 13 : 5));
            Vector3 was = Ball;
            Ball = want + offset;
            if (Ball.Y < BallRadius) Ball.Y = BallRadius;
            Vector3 v = Ball - was;
            if (dt > 0 && v.LengthSquared() > 1e-6f && v.Length() < 2)
            {
                Vector3 axis = Vector3.Cross(Vector3.UnitY, v);
                if (f.Ball == BallState.Shot) axis = -axis;
                if (axis.LengthSquared() > 1e-8f) BallTurn = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(Vector3.Normalize(axis), v.Length() / 0.25f) * BallTurn);
            }
        }

        static bool AtLine(Frame f, Performer p) => MathF.Abs(MathF.Abs(p.World.X) - 28.2f * Foot) < 0.9f && MathF.Abs(p.World.Z) < 0.9f;

        /// <summary>One bounce every six tenths or so, quicker on the run, with the hand riding the top half.</summary>
        Vector3 Dribble(Performer h, float dt)
        {
            float before = dribble;
            float speed = Vector3.Distance(h.World, lastSpot) / Math.Max(dt, 1e-3f);
            lastSpot = h.World;
            pace += (Math.Min(8, speed) - pace) * Math.Min(1, dt * 5);
            dribble += dt * (1.75f + pace * 0.09f);
            float t = dribble - MathF.Floor(dribble);
            float top = 0.98f * h.Scale + pace * 0.02f;
            // Falls faster than it rises off the hand: a pushed ball, not a dropped one.
            float y = t < 0.42f ? 1 - MathF.Pow(t / 0.42f, 1.7f) : t < 0.84f ? 1 - MathF.Pow((0.84f - t) / 0.42f, 1.9f) : 1;
            if (before - MathF.Floor(before) < 0.42f && t >= 0.42f) Bounced = true;
            Vector3 side = new Vector3(h.Forward.Z, 0, -h.Forward.X) * (h.Lefty ? -1 : 1);
            Vector3 at = h.World + h.Forward * (0.38f + pace * 0.055f) + side * (0.36f * h.Scale);
            at.Y = BallRadius + (top - BallRadius) * y;
            h.Reach(true, at + new Vector3(0, 0.13f, 0) - h.Forward * 0.03f, y > 0.45f ? 1 : 0.55f);
            return at;
        }
        Vector3 lastSpot;
        float pace;
    }
}
