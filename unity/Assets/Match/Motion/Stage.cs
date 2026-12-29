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
        Performer stander;
        bool passed;
        BallState lastState = BallState.Dead;

        public Stage(MotionLibrary library, Skeleton body) { this.library = library; this.body = body; }

        public Performer For(Agent a)
        {
            if (cast.TryGetValue(a, out var p)) return p;
            // Lean builds for guards, heavy ones for strong bigs.
            int build = a.Big && a.Rt.strength > 72 ? 2 : a.Spec.pos == "PG" || a.Spec.pos == "SG" && a.Rt.strength < 72 ? 0 : 1;
            float tall = Performer.VisualHeight(a.Spec.heightCm / 100f);
            if (body.People != null) build = body.People.Cast(a.Spec.look, tall, a.Spec.number + (a.Spec.id ?? "").Length * 100, 26);
            p = new Performer(library, body, build, tall, a.Spec.look != null && a.Spec.look.lefty);
            cast[a] = p;
            return p;
        }

        static Vector2 Metres(float x, float z) => new Vector2(x * Foot, z * Foot);
        static float YawOf(float heading) => MathF.PI / 2 - heading;
        static float Near(float a, float b) { float d = b - a; while (d > MathF.PI) d -= 2 * MathF.PI; while (d < -MathF.PI) d += 2 * MathF.PI; return a + d; }

        public void Cut() { foreach (var p in cast.Values) p.Restart(); offset = Vector3.Zero; lastHolder = -1; loose = false; nudges.Clear(); dribbler = null; carry = null; flight = null; air = 0; }

        float step;
        readonly Cue[] cues = new Cue[10];
        readonly bool[] wasRunning = new bool[10];
        readonly Vector2[] room = new Vector2[10];
        readonly Dictionary<Agent, (Vector3 At, Vector3 Speed)> nudges = new Dictionary<Agent, (Vector3, Vector3)>();
        /// <summary>Half the closest two bodies may come, centre to centre, for a man of the base height (~0.68m full force field).</summary>
        const float Personal = 0.34f;
        /// <summary>Where a man's chest is against the spot he goes by: who leans or backs into somebody takes up room there.</summary>
        readonly Vector2[] leans = new Vector2[10];

        /// <summary>
        /// The engine treats players as points, so two of them can stand in the same spot and their bodies go through
        /// each other. Each one is moved just far enough apart, the lighter man more, and eased back onto his own
        /// spot once there is room again. Shoves from <see cref="Collide"/> still lean them into each other.
        /// </summary>
        void Separate(Frame f, float dt)
        {
            // He sees the other one coming and steps aside in time: what he will need in a moment counts as well as what he needs now.
            // Now has the last word, or two men would step into each other to be out of each other's way later.
            for (int i = 0; i < 10; i++) room[i] = Vector2.Zero;
            Part(f, true);
            Part(f, false);
            for (int i = 0; i < 10; i++)
            {
                var who = f.Agents[i].Who;
                nudges.TryGetValue(who, out var nudge);
                // Out of the way at the pace of a step and back onto the match's spot gently, both without a jolt.
                var want = new Vector3(room[i].X, 0, room[i].Y);
                if (nudge.At == Vector3.Zero && want == Vector3.Zero) continue;
                Vector3 lacks = nudge.At - want;
                Performer.Fade(ref lacks, ref nudge.Speed, room[i].LengthSquared() >= nudge.At.LengthSquared() * 0.9f ? 15 : 4.5f, Math.Max(0, dt));
                nudge.At = want + lacks;
                float far = nudge.At.Length();
                if (far > 0.85f) nudge.At *= 0.85f / far;
                if (far < 1e-4f && want == Vector3.Zero) { nudges.Remove(who); continue; }
                nudges[who] = nudge;
                var n = new Vector2(nudge.At.X, nudge.At.Z);
                ref var c = ref cues[i];
                c.At += n;
                c.Ahead1 += n;
                c.Ahead2 += n;
                c.Ahead3 += n;
            }
        }

        /// <summary>How far each one has to go for all ten to have their room, now or a moment from now.</summary>
        void Part(Frame f, bool soon)
        {
            for (int pass = 0; pass < 8; pass++)
                for (int i = 0; i < 10; i++)
                    for (int j = i + 1; j < 10; j++)
                    {
                        Vector2 d = (soon ? cues[i].Ahead1 - cues[j].Ahead1 : cues[i].At - cues[j].At) + leans[i] - leans[j] + room[i] - room[j];
                        float gap = d.Length(), need = Personal * (OnFloor[i].Scale + OnFloor[j].Scale);
                        if (gap >= need) continue;
                        // Exactly on top of each other: part them sideways from the first one's facing.
                        d = gap > 1e-4f ? d / gap : new Vector2(MathF.Cos(cues[i].Yaw), -MathF.Sin(cues[i].Yaw));
                        ref var x = ref f.Agents[i];
                        ref var y = ref f.Agents[j];
                        float ma = 0.6f + x.Who.Rt.strength / 100f + (x.Act == Act.Screen ? 1 : 0), mb = 0.6f + y.Who.Rt.strength / 100f + (y.Act == Act.Screen ? 1 : 0);
                        float into = (need - gap) * (pass == 7 ? 1 : 0.65f);
                        room[i] += d * (into * mb / (ma + mb));
                        room[j] -= d * (into * ma / (ma + mb));
                    }
        }

        /// <summary>
        /// Where he is, which way he faces, and how fast he moves at any time. Evaluates an overshoot-guarded C1 cubic Hermite
        /// curve through the 10 Hz tape knots so explosive plants and cuts stay crisp without double low-pass smoothing.
        /// </summary>
        void Where(Tape tape, Agent who, int i, float time, out Vector2 at, out float yaw, out Vector2 vel)
        {
            int k = tape.IndexAt(time), last = tape.Count - 1;
            // Somebody else has his place by then, or had it before: he goes by the nearest pictures that are his.
            int home = k;
            if (tape[home].Agents[i].Who != who)
            {
                int now = tape.IndexAt(Now), way = now < k ? -1 : 1;
                while (home != now && tape[home].Agents[i].Who != who) home += way;
                if (tape[home].Agents[i].Who != who && home < last) home++;
            }
            ref var a0 = ref tape[home].Agents[i];
            Vector2 p0 = Metres(a0.X, a0.Z), v0 = Metres(a0.VX, a0.VZ);
            float psi0 = YawOf(a0.Heading);
            if (home != k)
            {
                at = p0;
                yaw = psi0;
                vel = Vector2.Zero;
                return;
            }
            if (home >= last)
            {
                float over = time - tape[last].Time;
                at = p0 + v0 * Math.Max(0, Math.Min(0.08f, over));
                yaw = psi0;
                vel = over <= 0.08f ? v0 : Vector2.Zero;
                return;
            }
            ref var a1 = ref tape[k + 1].Agents[i];
            Vector2 p1 = Metres(a1.X, a1.Z);
            // Never interpolate across a substitution or teleport cut.
            if (a1.Who != who || Vector2.Distance(p0, p1) > 1.4f)
            {
                at = p0;
                yaw = psi0;
                vel = Vector2.Zero;
                return;
            }
            float h = Math.Max(1e-4f, tape[k + 1].Time - tape[k].Time);
            float t = Math.Max(0, Math.Min(1, (time - tape[k].Time) / h));
            float t2 = t * t, t3 = t2 * t;
            Vector2 m0 = v0 * h, m1 = Metres(a1.VX, a1.VZ) * h;
            float span = Vector2.Distance(p0, p1);
            float cap = span < 1e-3f ? 0.015f : 2.5f * span + 0.035f;
            float l0 = m0.Length(), l1 = m1.Length();
            if (l0 > cap) m0 *= cap / l0;
            if (l1 > cap) m1 *= cap / l1;
            at = (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
            vel = ((6 * t2 - 6 * t) * (p0 - p1) + (3 * t2 - 4 * t + 1) * m0 + (3 * t2 - 2 * t) * m1) / h;
            float psi1 = Near(psi0, YawOf(a1.Heading));
            float wCap = 2.5f * MathF.Abs(psi1 - psi0) + 0.06f;
            float w0 = Math.Max(-wCap, Math.Min(wCap, -a0.Turning * h));
            float w1 = Math.Max(-wCap, Math.Min(wCap, -a1.Turning * h));
            yaw = (2 * t3 - 3 * t2 + 1) * psi0 + (t3 - 2 * t2 + t) * w0 + (-2 * t3 + 3 * t2) * psi1 + (t3 - t2) * w1;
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
            var way = Flying(f, next, now);
            Vector3 raw = way != null ? Along(way, now - way.Began) : f.Ball == next.Ball ? Vector3.Lerp(ballNow, new Vector3(next.BallX, next.BallY, next.BallZ) * Foot, mix) : ballNow;

            step = dt;
            carry = null;
            shotAt = null;
            oneHand = false;
            reel = tape;
            Coming(tape, at);
            for (int i = 0; i < 10; i++)
            {
                var who = f.Agents[i].Who;
                var p = OnFloor[i] = For(who);
                ref var c = ref cues[i];
                c = new Cue { Now = now, On = -1 };
                Where(tape, who, i, now, out c.At, out c.Yaw, out c.Speed);
                Where(tape, who, i, now + 0.2f, out c.Ahead1, out c.Yaw1, out _);
                Where(tape, who, i, now + 0.4f, out c.Ahead2, out c.Yaw2, out _);
                Where(tape, who, i, now + 0.6f, out c.Ahead3, out c.Yaw3, out _);
                float speed = c.Speed.Length();
                bool carries = ShouldDribble(f, i, speed);
                // Close to the ball a defender sits down in his stance; away from it he stands up and watches.
                float near = 1 - Math.Max(0, Math.Min(1, (Vector2.Distance(c.At, new Vector2(raw.X, raw.Z)) - 3.2f) / 4.5f));
                // While the ball is live nobody stands about with locked knees.
                c.Low = f.Agents[i].Stance ? near : f.Phase == Phase.Live ? 0.35f + 0.25f * near : 0.1f * near;
                c.Energy = who.Energy;
                p.AtEase = f.Phase == Phase.Dead && f.Holder != i;
                bool running = wasRunning[i] ? speed > 0.95f : speed > 1.35f;
                wasRunning[i] = running;
                int baseTag = !running ? (f.Phase == Phase.Dead && speed > 0.42f ? MotionLibrary.Walk : MotionLibrary.Idle)
                    : f.Phase == Phase.Dead && speed < 1.85f ? MotionLibrary.Walk : MotionLibrary.Run;
                c.Tags = carries ? MotionLibrary.Dribble : f.Agents[i].Stance && near > 0.3f ? MotionLibrary.Defend : baseTag;
                NextAct(tape, at, i, who, now, ref c, out int moveHand);
                Finish(i, who, now, ref c);
                Meet(f, i, ref c);
                // Holding a man off the glass takes a wide, low seat.
                if (f.Agents[i].Act == Act.BoxOut) sealedAt[i] = now;
                if (c.Act == Act.BoxOut && now > c.ActStart - 0.2f && now < c.ActStart + c.ActLength || c.Act == Act.None && f.Holder != i && Sealing(i)) { c.Low = 1; c.Tags = MotionLibrary.Defend; }
                // The ball is on its way to him: knees bent, ready to catch and shoot. He stays low for a moment after.
                if (f.Ball == BallState.Pass && f.Target == i || c.Act == Act.Catch && now < c.ActStart + c.ActLength || f.Holder == i && !carries && f.Phase == Phase.Live) readyAt[i] = now;
                if (Now - readyAt[i] >= 0 && Now - readyAt[i] < 0.3f && speed < 2.5f) { c.Low = Math.Max(c.Low, 0.9f); p.Crouch += 0.05f; p.Bend += 0.08f; }
                // The hand he ends a move in was settled when it began, and may have changed again since.
                c.Hand = IsMove(c.Act) && now >= c.ActStart ? moveHand : f.Hand;
                c.Form = who.Style.form;
                p.LookAt = f.Holder == i ? (Vector3?)null : Watch(p, c, speed);
                lifted[i] = p.Lift;
                p.Lift = 0;
                Extras(p, c, f, i, speed);
                // The act is over before the ball is safe under his chin.
                if (who == boarder && c.Act == Act.None && f.Holder == i && !carries) Board(p, who, c, f, i);
                Body(p, f, i, c);
                Style(p, ref c, f, i, speed);
            }
            Separate(f, dt);
            PairedContact(f);
            for (int i = 0; i < 10; i++)
            {
                var p = OnFloor[i];
                p.Update(cues[i], dt);
                Vector3 chest = p.Chest - p.World;
                Vector2 lean = new Vector2(chest.X, chest.Z);
                float n = lean.Length();
                if (n > 0.45f) lean *= 0.45f / n;
                leans[i] += (lean - leans[i]) * (1 - MathF.Exp(-Math.Max(dt, 0) * 16));
            }
            Collide(f, dt);
            MoveBall(f, next, way, raw, dt);
            Grip(f);
        }

        /// <summary>
        /// Everybody keeps an eye on the ball, but who runs looks where he is going and only turns part of the way to it, and nobody
        /// runs with his head thrown back because the ball is up in the air.
        /// </summary>
        Vector3 Watch(Performer p, Cue c, float speed)
        {
            float runs = Smooth01((speed - 2) / 2.5f);
            if (runs <= 0) return Ball;
            Vector3 to = Ball - p.World, way = new Vector3(c.Speed.X, 0, c.Speed.Y) / speed;
            float far = Math.Max(1, MathF.Sqrt(to.X * to.X + to.Z * to.Z)), eyes = 1.6f * p.Scale, turn = Near(0, MathF.Atan2(to.X, to.Z) - MathF.Atan2(way.X, way.Z));
            turn = Math.Max(-1.1f, Math.Min(1.1f, turn)) * 0.6f;
            var seen = p.World + Vector3.Transform(way, Quaternion.CreateFromAxisAngle(Vector3.UnitY, turn)) * far + new Vector3(0, Math.Min(Ball.Y, eyes + 0.12f * far), 0);
            return Vector3.Lerp(Ball, seen, runs);
        }

        /// <summary>Looks a little ahead on the tape, so a pass or a jump can wind up before it happens.</summary>
        static void NextAct(Tape tape, int at, int i, Agent who, float now, ref Cue c, out int hand)
        {
            hand = tape[at].Hand;
            for (int k = at; k < tape.Count && tape[k].Time < now + 0.55f; k++)
            {
                ref var a = ref tape[k].Agents[i];
                if (a.Who != who) return;
                if (a.Act == Act.None) continue;
                c.Act = a.Act;
                c.How = a.How;
                c.On = a.On;
                c.ActStart = tape[k].Time - a.ActTime;
                c.ActLength = a.ActLength;
                hand = tape[k].Hand;
                // One that began since that frame has already taken its place.
                if (k == at && k + 1 < tape.Count)
                {
                    ref var b = ref tape[k + 1].Agents[i];
                    float start = tape[k + 1].Time - b.ActTime;
                    if (b.Who == who && b.Act != Act.None && start <= now && start > c.ActStart + 0.05f) continue;
                }
                if (now < c.ActStart + c.ActLength) return;
            }
        }

        static bool IsDunk(Act a) => a == Act.DunkOne || a == Act.DunkTwo || a == Act.AlleyOop;

        readonly (Agent who, Act act, int how, int on, float start, float length)[] dunks = new (Agent, Act, int, int, float, float)[10];

        /// <summary>The match lets a dunker go while he still has the rim in his hand: he comes down first, whatever is next.</summary>
        void Finish(int i, Agent who, float now, ref Cue c)
        {
            ref var d = ref dunks[i];
            if (IsDunk(c.Act)) { if (now >= c.ActStart) d = (who, c.Act, c.How, c.On, c.ActStart, c.ActLength); return; }
            float since = now - d.start;
            if (d.who != who || since < d.length - 0.2f || since > d.length + 0.28f || c.Act == Act.Fall && now >= c.ActStart) return;
            c.Act = d.act;
            c.How = d.how;
            c.On = d.on;
            c.ActStart = d.start;
            c.ActLength = d.length;
        }

        readonly (float start, float top)[] meets = new (float, float)[10];

        /// <summary>A man who goes up against a dunk is at his highest just before the ball goes through, and not on his way down by then.</summary>
        void Meet(Frame f, int i, ref Cue c)
        {
            if (c.Act != Act.Block && c.Act != Act.Contest) return;
            ref var m = ref meets[i];
            if (c.On >= 0 && Now >= c.ActStart)
            {
                ref var d = ref f.Agents[c.On];
                if (m.start != c.ActStart && IsDunk(d.Act)) m = (c.ActStart, f.Time - d.ActTime + (d.Act == Act.AlleyOop ? 0.15f : d.ActLength - 0.5f) + 0.14f - 0.05f);
            }
            if (m.start == c.ActStart) c.Meet = m.top;
        }

        /// <summary>Whether that man is going up to dunk.</summary>
        static bool Dunked(Frame f, int man) => man >= 0 && IsDunk(f.Agents[man].Act);

        /// <summary>
        /// Over the man in his way: the free forearm finds his chest on the way up, and the two bodies meet in the air.
        /// </summary>
        void Over(Performer p, Performer man, bool free, float before)
        {
            if (man == null || before > 0.4f || before < -0.1f) return;
            Vector3 between = man.Chest - p.Chest;
            float far = new Vector2(between.X, between.Z).Length(), on = Smooth01((0.4f - before) / 0.15f) * Smooth01((before + 0.1f) / 0.12f) * Smooth01((1.15f - far) / 0.3f);
            if (on < 0.01f) return;
            if (free) p.Reach(false, man.Chest - Vector3.Normalize(between) * (0.16f * man.Scale) + new Vector3(0, 0.08f, 0), 0.85f * on);
            Vector2 push = new Vector2(between.X, between.Z) / Math.Max(0.05f, far);
            man.Shove(push * (on * step * 16));
            p.Shove(push * (-on * step * 4));
            man.Bend -= 0.18f * on;
            p.Twist += (p.Lefty ? -0.18f : 0.18f) * on;
        }

        readonly float[] sealedAt = { -9, -9, -9, -9, -9, -9, -9, -9, -9, -9 };

        readonly float[] readyAt = { -9, -9, -9, -9, -9, -9, -9, -9, -9, -9 };

        /// <summary>The match asks for a box out in short turns: he does not stand up in between.</summary>
        bool Sealing(int i) => Now >= sealedAt[i] && Now - sealedAt[i] < 0.35f;

        /// <summary>What arms do when bodies are close: a set screen, a seal, a forearm on the man with the ball.</summary>
        void Body(Performer p, Frame f, int i, Cue c)
        {
            float s = p.Scale;
            Vector3 fwd = p.Forward, right = new Vector3(fwd.Z, 0, -fwd.X) * (p.Lefty ? -1 : 1);
            var a = f.Agents[i];
            float stands = 1 - Smooth01((c.Speed.Length() - 0.5f) / 1.2f);
            if (a.Act == Act.Screen)
            {
                // Set like a wall: feet wide, knees bent, arms crossed low in front of him.
                p.Wide = 0.9f * stands;
                p.Crouch += 0.07f;
                Vector3 low = p.Chest + fwd * 0.29f * s - new Vector3(0, 0.42f * s, 0);
                p.Reach(true, low - right * 0.05f, 0.9f);
                p.Reach(false, low + right * 0.05f - new Vector3(0, 0.05f, 0), 0.9f);
                return;
            }
            if (a.Act == Act.BoxOut || a.Act == Act.None && f.Holder != i && Sealing(i))
            {
                // Seat back into the man, elbows out to feel where he goes.
                p.Wide = stands;
                p.Crouch += 0.06f;
                p.Bend += 0.2f;
                Vector3 wide = p.Chest - fwd * 0.08f * s - new Vector3(0, 0.15f * s, 0);
                p.Reach(true, wide + right * 0.5f * s, 0.8f);
                p.Reach(false, wide - right * 0.5f * s, 0.8f);
                return;
            }
            if (a.Act == Act.PostBack || f.Holder == i && a.Act == Act.None && Behind(f, i, fwd) > 0)
            {
                // Back to the basket: low and wide, the shoulders into the man behind him.
                float on = a.Act == Act.PostBack ? 1 : Behind(f, i, fwd);
                p.Wide = 0.8f * on * stands;
                p.Crouch += 0.08f * on;
                p.Bend += 0.1f * on;
            }
            if (a.Act == Act.None && f.Holder != i && Against(f, i, out var other, out bool boxed))
            {
                // Held off: a forearm on his back or his chest, weight into it, and a shoulder turned to get by.
                Vector3 there = other.World - p.World;
                there.Y = 0;
                float far = there.Length(), firm = Smooth01((1.0f - far) / 0.3f), side = Vector3.Dot(there, right) >= 0 ? 1 : -1;
                if (firm > 0.02f && far > 0.1f)
                {
                    Vector3 way = there / far, spot = new Vector3(other.World.X, other.Chest.Y - (boxed ? 0.04f : 0.12f) * s, other.World.Z) - way * 0.17f;
                    if (Vector3.Dot(way, fwd) > 0.2f)
                    {
                        p.Bend += 0.14f * firm;
                        p.Crouch += 0.05f * firm;
                        p.Twist += (boxed ? 0.2f : 0.4f) * side * (p.Lefty ? -1 : 1) * firm;
                        p.Reach(side > 0, spot, 0.85f * firm);
                        return;
                    }
                }
            }
            if (!a.Stance || a.Act != Act.None || f.Holder < 0 || f.Holder / 5 == i / 5) return;
            var man = OnFloor[f.Holder];
            if (man == null) return;
            Vector3 to = man.World - p.World;
            float gap = MathF.Sqrt(to.X * to.X + to.Z * to.Z);
            if (gap < 0.05f || Vector3.Dot(to, fwd) < 0.4f * gap) return;
            if (gap > 1.15f)
            {
                // Further off he shows his hands: one low at the dribble, one up in the passing lane, never hanging down.
                float on = Smooth01((4.2f - gap) / 0.8f) * Smooth01((gap - 1.15f) / 0.3f), busy = 0.04f * MathF.Sin(Now * 2.3f + i * 1.7f);
                if (on < 0.02f) return;
                bool low = f.Hand > 0 == p.Lefty;
                p.ReachFrom(low, new Vector3(low ? 0.44f : -0.44f, -0.26f + busy, 0.34f), 0.8f * on);
                p.ReachFrom(!low, new Vector3(low ? -0.46f : 0.46f, 0.02f - busy, 0.30f), 0.8f * on);
                return;
            }
            // One forearm on the hip, the other hand low and wide to bother the dribble.
            Vector3 hip = man.World + new Vector3(0, 1.08f * man.Scale, 0) - Vector3.Normalize(new Vector3(to.X, 0, to.Z)) * 0.2f;
            float w = Math.Min(1, (1.15f - gap) / 0.25f);
            p.Reach(false, hip, 0.85f * w);
        }

        /// <summary>How close a defender stands behind the man with the ball, 0 to 1, when he has turned his back on the basket.</summary>
        float Behind(Frame f, int i, Vector3 fwd)
        {
            var p = OnFloor[i];
            Vector3 rim = new Vector3(MathF.Sign(p.World.X) * MatchSim.RimX * Foot, 0, 0) - p.World;
            if (rim.Length() > 7 || Vector3.Dot(Vector3.Normalize(rim), fwd) > -0.2f) return 0;
            float best = 0;
            for (int d = i < 5 ? 5 : 0, n = 0; n < 5; n++, d++)
            {
                if (OnFloor[d] == null) continue;
                Vector3 to = OnFloor[d].World - p.World;
                float far = to.Length();
                if (far < 1.1f && Vector3.Dot(to, fwd) < 0) best = Math.Max(best, Smooth01((1.1f - far) / 0.4f));
            }
            return best;
        }

        /// <summary>The man of the other side who boxes him out or screens him, if he is up against one.</summary>
        bool Against(Frame f, int i, out Performer man, out bool boxed)
        {
            man = null;
            boxed = false;
            float near = 1;
            for (int d = i < 5 ? 5 : 0, n = 0; n < 5; n++, d++)
            {
                var act = f.Agents[d].Act;
                if (act != Act.BoxOut && act != Act.Screen || OnFloor[d] == null || f.Agents[d].On >= 0 && f.Agents[d].On != i) continue;
                float far = Vector3.Distance(OnFloor[d].World, OnFloor[i].World);
                if (far >= near) continue;
                near = far;
                man = OnFloor[d];
                boxed = act == Act.BoxOut;
            }
            return man != null;
        }

        /// <summary>Hands and hops the captured clips do not cover: contests, boards, dunks, celebrations.</summary>
        void Extras(Performer p, Cue c, Frame f, int i, float speed)
        {
            float into = c.Now - c.ActStart;
            if (c.Act == Act.None || into < -0.3f || into > c.ActLength + (IsDunk(c.Act) ? 0.25f : 0)) return;
            float w = Math.Max(0, MathF.Sin(Math.Max(0, Math.Min(1, (into + 0.1f) / (c.ActLength + 0.1f))) * MathF.PI));
            Vector3 up = p.World + new Vector3(0, 2.45f * p.Scale * 1.05f, 0) + p.Forward * 0.35f;
            switch (c.Act)
            {
                case Act.Contest:
                    if (Dunked(f, c.On)) { p.Leap = 0.42f; w = Math.Max(w, Smooth01(into / 0.25f) * Smooth01((c.ActLength - into) / 0.2f)); }
                    p.Shape(true, HandShape.Ready);
                    p.Lift = Dunked(f, c.On) ? 0 : 0.16f * w;
                    p.Reach(true, up + new Vector3(0, p.Lift + 0.05f, 0), w);
                    break;
                case Act.Block: case Act.Tip:
                    if (Dunked(f, c.On)) p.Leap = 0.55f;
                    Vector3 high = up + new Vector3(0, 0.75f * w, 0);
                    // The hand that blocks it finds the ball.
                    if (i == f.Rejector && f.Ball != BallState.Loose && Vector3.Distance(Ball, up) < 1.5f) high = Vector3.Lerp(high, Ball, w);
                    p.Reach(true, high, w);
                    p.Shape(true, HandShape.Ready);
                    break;
                case Act.Rebound:
                    Board(p, f.Agents[i].Who, c, f, i);
                    break;
                case Act.DunkOne: case Act.DunkTwo: case Act.AlleyOop:
                    float hit = (c.Act == Act.AlleyOop ? 0.15f : c.ActLength - 0.5f) + 0.14f;
                    float close = MathF.Exp(-MathF.Pow((into - hit) / 0.2f, 2));
                    Vector3 rim = new Vector3(MathF.Sign(p.World.X) * MatchSim.RimX * Foot, 3.05f, 0);
                    // Over somebody he goes up higher, and hangs there a moment to let it sink in.
                    bool poster = c.On >= 0 && i != f.Rejected;
                    float needs = Math.Max(0.5f, Math.Min(0.95f, 3.2f - 2.58f * p.Scale + (poster ? 0.06f : 0)));
                    p.Leap = needs;
                    float hangs = poster ? 0.48f : c.Act == Act.DunkTwo ? 0.30f : c.Act == Act.AlleyOop ? 0.24f : 0.14f;
                    float hangEnv = Smooth01((into - hit - 0.01f) / 0.20f) * Smooth01((hit + (poster ? 0.58f : 0.44f) - into) / 0.26f);
                    if (c.Act == Act.AlleyOop)
                        p.Lift = Math.Max(Math.Max(0, 3.2f - 2.95f * p.Scale) * MathF.Exp(-MathF.Pow((into - hit) / 0.24f, 2)), hangs * needs * hangEnv);
                    else
                    {
                        p.Lift = hangs * needs * hangEnv;
                        if (poster) close = Math.Max(close, Smooth01((into - hit + 0.02f) / 0.05f) * Smooth01((hit + 0.45f - into) / 0.15f));
                    }
                    Vector3 grab = rim + new Vector3(-MathF.Sign(rim.X) * 0.12f, 0.08f, 0);
                    float before = hit - into;
                    bool both = c.Act == Act.DunkTwo;
                    float wind = before > 0 ? Smooth01((0.62f - before) / 0.16f) : 0;
                    float dunkHandSign = p.Lefty ? -1f : 1f;
                    // Full-body athletic dunk biomechanics: pre-takeoff gather, style-specific spine arch/twist, apex knee tuck, and rim-hang leg swing.
                    if (i != f.Rejected)
                    {
                        if (both && before > 0.32f && before < 0.72f)
                            p.Crouch += 0.11f * Smooth01((0.72f - before) / 0.18f) * Smooth01((before - 0.32f) / 0.16f);
                        float arch = -0.22f * close;
                        if (c.How == Moves.Hawk && !both)
                        {
                            arch = -0.34f * wind * Smooth01(before / 0.12f) + 0.16f * Smooth01((into - hit + 0.04f) / 0.10f) * close;
                            p.Twist += -dunkHandSign * 0.28f * wind;
                        }
                        else if (c.How == Moves.Windmill && !both)
                        {
                            float wt = Math.Max(0f, Math.Min(1f, 1f - before / 0.55f));
                            p.Twist += dunkHandSign * (-0.36f * MathF.Sin(wt * MathF.PI));
                            p.Tip += dunkHandSign * 0.18f * MathF.Sin(wt * MathF.PI);
                            arch = -0.26f * close;
                        }
                        else if (c.How == Moves.Cradle && !both)
                        {
                            p.Tip += dunkHandSign * 0.20f * wind;
                            p.Twist += -dunkHandSign * 0.24f * wind;
                            arch = -0.24f * close;
                        }
                        p.Bend += arch;
                        p.DunkTuck = (both ? 0.85f : 0.70f) * close;
                        if (c.Act != Act.None) p.Lift = Math.Max(p.Lift, close * Math.Max(0, Math.Min(0.24f, grab.Y - 0.72f * p.Scale - (p.Chest.Y - lifted[i]))));
                    }
                    var hoop = Hoops[rim.X > 0 ? 0 : 1];
                    if (into > hit) grab = hoop.Place(grab);
                    // Met in the air, the hand never gets to the rim.
                    if (i == f.Rejected) grab += new Vector3(-MathF.Sign(rim.X) * 0.5f, -0.12f, 0);
                    if (Vector3.Distance(p.World + new Vector3(0, 2.6f, 0), grab) < 1.9f)
                    {
                        // The hand goes the way this dunker likes, then up and through.
                        float last = Smooth01((0.17f - before) / 0.13f);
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
                        // His weight pulls it down until he lets go, and his legs swing underneath.
                        if (poster) Over(p, OnFloor[c.On], c.Act == Act.DunkOne, before);
                        float hangDur = poster ? 0.45f : both ? 0.34f : 0.24f;
                        if (into > hit && into < hit + hangDur && i != f.Rejected)
                        {
                            hoop.Hang(both ? 1f : 0.8f);
                            p.RimHang = Smooth01((into - hit) / 0.08f) * Smooth01((hit + hangDur - into) / 0.12f);
                        }
                        if (into > hit) { p.Shape(true, HandShape.Fist); if (both) p.Shape(false, HandShape.Fist); }
                    }
                    break;
                case Act.Reach:
                    p.Reach(true, Ball, w * 0.9f);
                    break;
                case Act.Catch:
                    // Both hands go out to meet the pass before it arrives, instead of the ball finding them.
                    if (f.Holder == i && f.Ball == BallState.Held) break;
                    Vector3 meet = p.Chest + p.Forward * (0.45f * p.Scale) - new Vector3(0, 0.1f * p.Scale, 0);
                    float near = Vector3.Distance(Ball, p.Chest);
                    if (near < 1.8f) meet = Vector3.Lerp(meet, Ball, 0.35f * Math.Max(0, Math.Min(1, (1.8f - near) / 0.8f)));
                    p.Shape(true, HandShape.Ready);
                    p.Shape(false, HandShape.Ready);
                    Vector3 across = new Vector3(p.Forward.Z, 0, -p.Forward.X) * 0.13f;
                    p.Reach(!p.Lefty, meet + across, w);
                    p.Reach(p.Lefty, meet - across, w);
                    break;
            }
        }

        // ---- the ball ----------------------------------------------------------

        static bool ShouldDribble(Frame f, int i, float speed)
        {
            if (i < 0 || f.Holder != i || f.Ball != BallState.Held || f.Phase != Phase.Live) return false;
            if (f.Dribbling) return true;
            if (speed <= 0.45f) return false;
            Act act = f.Agents[i].Act;
            bool legalGather = act == Act.Layup || act == Act.Euro || act == Act.Reverse
                || act == Act.Floater || act == Act.DunkOne || act == Act.DunkTwo
                || act == Act.AlleyOop || act == Act.Catch || act == Act.Stepback
                || act == Act.JumpShot || act == Act.StepbackShot || act == Act.Fade
                || act == Act.Hook || act == Act.FreeThrow || act == Act.Pass || act == Act.LobPass;
            return !legalGather;
        }

        void MoveBall(Frame f, Frame next, Ball.Flight way, Vector3 raw, float dt)
        {
            Vector3 want = raw;
            Bounced = false;
            Touched.Clear();
            bounces = false;
            foreach (var hoop in Hoops) hoop.Step(dt);
            var h = f.Holder >= 0 ? OnFloor[f.Holder] : null;
            bool ripped = false, had = bouncing;
            bouncing = false;
            bool held = f.Ball == BallState.Held && h != null && way == null;      // the throw can come between two pictures
            if (held)
            {
                Agent who = f.Agents[f.Holder].Who;
                Act act = f.Agents[f.Holder].Act;
                bool shooting = act >= Act.JumpShot && act <= Act.FreeThrow;
                if (shooting && shotAt is Vector3 aim) { want = h.From(aim); dribble = 0; }
                else if (shooting)
                {
                    want = h.Cradle(BallRadius, Smooth01((h.Palm(true).Y - h.Chest.Y - 0.05f * h.Scale) / (0.35f * h.Scale)));
                    dribble = 0;
                }
                else if (carry is Vector3 wound) { want = h.From(wound); dribble = 0.9f; }
                else if (ShouldDribble(f, f.Holder, cues[f.Holder].Speed.Length()) || had && lastGrip == 2 && f.Holder == lastHolder && f.Ball == lastState)
                {
                    // Nobody picks it up off the floor: the last bounce comes back up into the hands first.
                    bounces = true;
                    want = Dribble(h, who, cues[f.Holder], dt);
                }
                else
                {
                    ripped = Secured(who) != null && Vector3.Distance(h.Palm(true), h.Palm(false)) < 0.6f;
                    want = ripped ? Between(h) : h.Chest + h.Forward * (0.42f * h.Scale) - new Vector3(0, 0.22f * h.Scale, 0);
                    dribble = 0;
                }
                if (!shooting && !bounces && carry == null && Secured(who) == null)
                {
                    // The hands go where the ball really is, which is still on its way in for a moment after a
                    // catch, so the ball does not float into empty hands.
                    Vector3 side = new Vector3(h.Forward.Z, 0, -h.Forward.X) * 0.13f, there = lastGrip == 1 && f.Holder == lastHolder && f.Ball == lastState ? want + offset + closing * 0.03f : Vector3.Distance(Ball, want) < 1 ? Ball : want;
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
                // Picked up or handed on, it goes over to him instead of being there.
                if (near != stander) { stander = near; passed = true; }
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
            // Between whistles it is handed over too: wherever it is wanted next, it travels there.
            if (!held && way == null && lastWant != default && Vector3.Distance(want, lastWant) > 0.3f) passed = true;
            lastWant = !held && way == null ? want : default;
            int grip = !held ? 0 : f.Agents[f.Holder].Act >= Act.JumpShot && f.Agents[f.Holder].Act <= Act.FreeThrow ? shotAt != null ? 3 : 5 : carry != null ? 4 : bounces ? 2 : ripped ? 6 : 1;
            // A hold that changes takes the ball over with the speed it has, so neither it nor the hands on it step.
            bool taken = held && (grip != lastGrip || f.Ball != lastState || f.Holder != lastHolder);
            if (grip != lastGrip && f.Ball == lastState && f.Holder == lastHolder) offset = Ball - want;
            lastGrip = grip;
            if (f.Ball != lastState || f.Holder != lastHolder)
            {
                // Whatever gap there is between the hand and the engine's ball closes during the flight.
                offset = Ball - want;
                if (offset.Length() > 4) offset = Vector3.Zero;
                // A shot that is over is already on its way down.
                bool dropped = f.Ball == BallState.Dead && lastState != BallState.Dead && !loose;
                lastState = f.Ball;
                lastHolder = f.Holder;
                if (dropped && dt > 0.001f)
                {
                    loose = true;
                    looseFor = 0;
                    netted = null;
                    if (speed.Length() > 9) speed *= 9 / speed.Length();
                }
            }
            if (passed && !held && !loose) offset = Ball - want;
            passed = false;
            Vector3 was = Ball;
            if (way != flight && way != null) loose = false;
            if (f.Ball == BallState.Held && way == null) { loose = false; flight = null; }
            if (loose) Fall(want, dt);
            else if (way != null && !held)
            {
                Ball = Fly(way, f, next, dt);
                offset = Vector3.Zero;
                if (dt > 0.001f && !loose) speed = (Ball - was) / dt;
            }
            else
            {
                // Never quicker than somebody could throw it.
                if (held && dt > 0.001f)
                {
                    if (taken)
                    {
                        closing = speed - (h.World - holderWas) / dt * (carrier == h ? 1 : 0);
                        if (closing.Length() > Give) closing *= Give / closing.Length();
                    }
                    Vector3 before = offset, pull = closing + offset * Pull;
                    float fades = MathF.Exp(-Pull * dt);
                    offset = (offset + pull * dt) * fades;
                    closing = (closing - pull * (Pull * dt)) * fades;
                    Vector3 step = offset - before;
                    if (step.Length() > 11 * dt) offset = before + step * (11 * dt / step.Length());
                }
                else if (!held)
                {
                    float gap = offset.Length(), shut = Math.Min(gap * (1 - MathF.Exp(-dt * 5)), 11 * dt);
                    if (gap > 1e-4f) offset *= 1 - shut / gap;
                }
                Ball = want + offset;
                if (dt > 0.001f) speed = (Ball - was) / dt;
            }
            if (Ball.Y < BallRadius) Ball.Y = BallRadius;
            carrier = h;
            if (h != null) holderWas = h.World;
            Turn(held ? h : null, held && bounces, dt);
        }

        /// <summary>Hands on the ball, now that both are where they will be drawn.</summary>
        void Grip(Frame f)
        {
            if (f.Holder < 0 || f.Ball != BallState.Held || flight != null) return;
            var h = OnFloor[f.Holder];
            Act act = f.Agents[f.Holder].Act;
            bool one = act == Act.DunkOne || oneHand;
            if (bounces)
            {
                // Live dribble hand-to-ball IK: track bounce apex & side-pocket cleanly while releasing near the floor.
                float dribW = Smooth01((Ball.Y - 0.50f * h.Scale) / (0.44f * h.Scale));
                if (dribW > 0.05f)
                {
                    Vector3 pocket = Ball + new Vector3(0, BallRadius * 0.88f, 0) - h.Forward * (BallRadius * 0.24f);
                    h.Reach(strongHand, pocket, 0.78f * dribW);
                    h.Shape(strongHand, HandShape.Ready);
                }
                h.Grasp(Ball, BallRadius, strongHand, !strongHand);
            }
            else
            {
                // Up at the face the ball sits on the shooting hand; during gather, wrap both hands cleanly onto the pocket.
                float set = act >= Act.JumpShot && act <= Act.FreeThrow ? Smooth01((Ball.Y - h.Chest.Y - 0.05f) / 0.3f) : 0;
                if (!one && act != Act.None)
                {
                    Vector3 side = new Vector3(h.Forward.Z, 0, -h.Forward.X);
                    float guideSign = h.Lefty ? 1f : -1f;
                    h.Reach(false, Ball + side * (guideSign * BallRadius * 0.92f) - h.Forward * (BallRadius * 0.15f), 0.70f * (1f - 0.35f * set));
                }
                h.Grasp(Ball, BallRadius, true, !one, set);
            }
        }

        /// <summary>How hard a held ball is drawn to where it belongs, and the most speed the arms take over with it.</summary>
        const float Pull = 15, Give = 4;
        Vector3 closing, holderWas;
        Performer carrier;
        Vector3 lastWant;
        /// <summary>He is dribbling it, and the ball is off his hand right now.</summary>
        bool bounces, bouncing;
        /// <summary>How much of each man's height a moment ago was lift.</summary>
        readonly float[] lifted = new float[10];
        Vector3? shotAt;
        int lastGrip;
        bool loose;
        float looseFor, toss;
        Vector3 speed;
        Vector3? netted;

        readonly bool[] touching = new bool[100];

        /// <summary>
        /// Bodies that meet push each other, by how fast they close and how much each one weighs. The moment they run into each
        /// other goes through both of them; after that they lean on each other for as long as they are together.
        /// </summary>
        /// <summary>
        /// Paired two-player NBA-style contact posing applied before Performer.Update so both players react on the same frame:
        /// (1) Screen contact: screener locks wide with chest-guard forearms while the defender dips their lead shoulder and fights over.
        /// (2) Body-up / hip-ride: defender drops low and rides the driver's hip with their near forearm while the handler shields the ball.
        /// </summary>
        void PairedContact(Frame f)
        {
            if (f.Phase != Phase.Live) return;
            for (int i = 0; i < 10; i++)
                for (int j = i + 1; j < 10; j++)
                {
                    if (i / 5 == j / 5) continue; // opposing players only
                    Performer a = OnFloor[i], b = OnFloor[j];
                    Vector2 d2 = cues[j].At - cues[i].At;
                    float gap = d2.Length();
                    if (gap > 1.15f || gap < 0.05f) continue;
                    float engage = Smooth01((1.15f - gap) / 0.55f);
                    ref var ax = ref f.Agents[i];
                    ref var bx = ref f.Agents[j];

                    // 1. Paired Screen Contact (Screener vs Screened Defender)
                    if (ax.Act == Act.Screen || bx.Act == Act.Screen)
                    {
                        bool aScreens = ax.Act == Act.Screen;
                        Performer scr = aScreens ? a : b;
                        Performer def = aScreens ? b : a;
                        Vector2 toDef2 = aScreens ? d2 / gap : -d2 / gap;
                        Vector3 toDef = new Vector3(toDef2.X, 0, toDef2.Y);

                        // Screener braces wide & tight with forearms across midsection
                        scr.Wide = Math.Max(scr.Wide, 0.95f * engage);
                        scr.Crouch += 0.06f * engage;
                        scr.Bend += 0.09f * engage;
                        scr.ReachFrom(true, new Vector3(0.08f, -0.18f, 0.26f), 0.78f * engage);
                        scr.ReachFrom(false, new Vector3(-0.08f, -0.22f, 0.24f), 0.78f * engage);
                        scr.Shape(true, HandShape.Fist);
                        scr.Shape(false, HandShape.Fist);

                        // Screened defender dips inside shoulder and reaches near forearm to fight around screen
                        Vector3 defRight = new Vector3(def.Forward.Z, 0, -def.Forward.X);
                        float side = Vector3.Dot(-toDef, defRight) >= 0 ? 1f : -1f;
                        def.Crouch += 0.08f * engage;
                        def.Bend += 0.11f * engage;
                        def.Tip += -side * 0.14f * engage;
                        def.Twist += side * 0.24f * engage;
                        Vector3 braceSpot = scr.World + new Vector3(0, 1.18f * scr.Scale, 0) + toDef * (0.24f * scr.Scale);
                        def.Reach(side > 0, braceSpot, 0.65f * engage);
                        def.Shape(side > 0, HandShape.Ready);
                        continue;
                    }

                    // 2. Paired Body-Up / Hip-Ride Contact (Ball-Handler vs On-Ball Defender)
                    if (f.Holder == i || f.Holder == j)
                    {
                        bool aHasBall = f.Holder == i;
                        int bhIdx = aHasBall ? i : j;
                        int dfIdx = aHasBall ? j : i;
                        ref var bhA = ref f.Agents[bhIdx];
                        ref var dfA = ref f.Agents[dfIdx];
                        if (!dfA.Stance || bhA.Act != Act.None || dfA.Act != Act.None) continue;
                        Performer bh = aHasBall ? a : b;
                        Performer df = aHasBall ? b : a;
                        Vector2 bhToDf2 = aHasBall ? d2 / gap : -d2 / gap;
                        Vector3 bhToDf = new Vector3(bhToDf2.X, 0, bhToDf2.Y);

                        // Defender widens base, drops hips, leans chest-in, and rides the driver's hip with near forearm
                        Vector3 dfRight = new Vector3(df.Forward.Z, 0, -df.Forward.X);
                        float dfSide = Vector3.Dot(-bhToDf, dfRight) >= 0 ? 1f : -1f;
                        df.Wide = Math.Max(df.Wide, 0.88f * engage);
                        df.Crouch += 0.07f * engage;
                        df.Bend += 0.10f * engage;
                        df.Twist += dfSide * 0.16f * engage;
                        Vector3 hipSpot = bh.World + new Vector3(0, 1.06f * bh.Scale, 0) + bhToDf * (0.22f * bh.Scale);
                        df.Reach(dfSide > 0, hipSpot, 0.58f * engage);
                        df.Shape(dfSide > 0, HandShape.Ready);

                        // Ball-handler dips inside shoulder away from contact and shields/seals with off-arm
                        Vector3 bhRight = new Vector3(bh.Forward.Z, 0, -bh.Forward.X);
                        float bhSide = Vector3.Dot(bhToDf, bhRight) >= 0 ? 1f : -1f;
                        bh.Crouch += 0.06f * engage;
                        bh.Tip += -bhSide * 0.13f * engage;
                        bh.Twist += -bhSide * 0.18f * engage;
                        bool offArmRight = cues[bhIdx].Hand == 0; // if dribbling left (0), off-arm is right; else left
                        Vector3 wardSpot = df.World + new Vector3(0, 1.24f * df.Scale, 0) - bhToDf * (0.24f * df.Scale);
                        bh.Reach(offArmRight, wardSpot, 0.48f * engage);
                        bh.Shape(offArmRight, HandShape.Ready);
                    }
                }
        }

        void Collide(Frame f, float dt)
        {
            if (dt <= 0.001f) return;
            for (int i = 0; i < 10; i++)
                for (int j = i + 1; j < 10; j++)
                {
                    Performer a = OnFloor[i], b = OnFloor[j];
                    Vector2 d = new Vector2(a.World.X - b.World.X, a.World.Z - b.World.Z);
                    float gap = d.Length();
                    float bodies = 0.31f * (a.Scale + b.Scale);
                    bool met = gap < bodies && !touching[i * 10 + j];
                    if (met) touching[i * 10 + j] = true;
                    else if (gap > bodies + 0.12f) touching[i * 10 + j] = false;
                    if (gap > 0.95f || gap < 0.01f) continue;
                    d /= gap;
                    ref var x = ref f.Agents[i];
                    ref var y = ref f.Agents[j];
                    float close = -Vector2.Dot(new Vector2(x.VX - y.VX, x.VZ - y.VZ) * Foot, d);
                    float push = (0.95f - gap) * 14 + Math.Max(0, close) * 5;
                    float ma = 0.6f + x.Who.Rt.strength / 100f + (x.Act == Act.Screen ? 1 : 0), mb = 0.6f + y.Who.Rt.strength / 100f + (y.Act == Act.Screen ? 1 : 0);
                    a.Shove(d * (push * dt * mb / (ma + mb) * 2));
                    b.Shove(d * (-push * dt * ma / (ma + mb) * 2));
                    if (!met || close < 0.8f) continue;
                    float bump = Math.Min(close, 5) * 1.1f / (ma + mb);
                    a.Shove(d * (bump * mb));
                    b.Shove(d * (-bump * ma));
                }
        }

        static bool AtLine(Frame f, Performer p) => MathF.Abs(MathF.Abs(p.World.X) - 28.2f * Foot) < 0.9f && MathF.Abs(p.World.Z) < 0.9f;

        static float Smooth01(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
    }
}
