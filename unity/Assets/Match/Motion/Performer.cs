using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>What one player is being asked to do at this instant of the tape. Metres, floor plane is X and Z.</summary>
    public struct Cue
    {
        public Vector2 At, Speed;
        public float Yaw, Now;
        public Vector2 Ahead1, Ahead2, Ahead3;
        public float Yaw1, Yaw2, Yaw3;
        public int Tags;
        public Act Act;
        public float ActStart, ActLength;
    }

    /// <summary>
    /// Turns cues into a moving body: motion matching for the legs and torso, captured clips for shots and jumps
    /// timed to the instant the match says the ball leaves, and reaching arms on top.
    /// </summary>
    public sealed class Performer
    {
        readonly MotionLibrary library;
        readonly Skeleton body;
        readonly Vector3[] rest;
        public readonly Pose Pose;
        public readonly float Scale;
        public readonly int Build;
        public readonly bool Lefty;

        readonly Quaternion[] slip;
        Vector3 hipsSlip;
        readonly Quaternion[] shown;
        Vector3 shownHips;
        readonly Pose over;
        readonly float[] query = new float[MotionLibrary.Features];
        int clip, armR, armL, thighL, thighR, handL, handR, head, chest, footL, footR;
        float frame, searchAt, act, tumble;
        bool started, staged;
        Vector3 lockL, lockR;
        float holdL, holdR;
        Vector3 oldFootL, oldFootR;

        public Vector3 World;
        public float Yaw;
        Vector3 reachL, reachR;
        float wantL, wantR, haveL, haveR;
        public Vector3? LookAt;
        public float Lift;

        public Performer(MotionLibrary library, Skeleton body, int build, float heightMetres, bool lefty)
        {
            this.library = library;
            this.body = body;
            Build = build;
            Lefty = lefty;
            rest = body.Rest[build];
            Scale = heightMetres / body.Heights[build];
            int n = body.Names.Length;
            Pose = new Pose(n);
            over = new Pose(n);
            slip = new Quaternion[n];
            shown = new Quaternion[n];
            for (int i = 0; i < n; i++) slip[i] = shown[i] = Quaternion.Identity;
            armL = body.Find("ArmL"); armR = body.Find("ArmR");
            handL = body.Find("HandL"); handR = body.Find("HandR");
            thighL = body.Find("ThighL"); thighR = body.Find("ThighR");
            footL = body.Find("FootL"); footR = body.Find("FootR");
            head = body.Find("Head"); chest = body.Find("Chest");
        }

        public Vector3 ToWorld(Vector3 p) => World + Vector3.Transform(p * Scale, Quaternion.CreateFromAxisAngle(Vector3.UnitY, Yaw));
        Vector3 ToBody(Vector3 p) => Vector3.Transform(p - World, Quaternion.CreateFromAxisAngle(Vector3.UnitY, -Yaw)) / Scale;
        public Vector3 Joint(int i) => ToWorld(Pose.Pos[i]);
        public Vector3 Right => Joint(Lefty ? handL : handR);
        public Vector3 Left => Joint(Lefty ? handR : handL);
        public Vector3 Forward => new Vector3(MathF.Sin(Yaw), 0, MathF.Cos(Yaw));
        public Vector3 Palm(bool shooting)
        {
            int h = shooting != Lefty ? handR : handL;
            return ToWorld(Pose.Pos[h] + (Pose.Pos[h + 1] - Pose.Pos[h]) * 1.1f);
        }
        public Vector3 Chest => Joint(chest);

        /// <summary>Ask for a hand to be somewhere in the world this frame.</summary>
        public void Reach(bool shootingHand, Vector3 at, float weight)
        {
            if (shootingHand != Lefty) { reachR = at; wantR = weight; } else { reachL = at; wantL = weight; }
        }

        // ---- choosing motion ---------------------------------------------------

        static Clip Pick(MotionLibrary lib, string name, bool mirror) => lib.Named(mirror ? name + "~" : name);

        /// <summary>The captured clip for an action, and the moment in it that must land on the match's own clock.</summary>
        Clip ClipFor(Cue c, out float moment, out float before, out float after, out bool upperOnly)
        {
            float s = c.ActStart, release = c.ActStart + Math.Max(0.05f, c.ActLength - 0.5f);
            upperOnly = false;
            before = 0.5f;
            after = 0.45f;
            moment = release;
            switch (c.Act)
            {
                case Act.JumpShot: case Act.StepbackShot: case Act.Fade: case Act.Hook: before = 0.62f; return Pick(library, "JumpShot", Lefty);
                case Act.FreeThrow: moment = s + 0.6f; before = 0.9f; return Pick(library, "FreeThrow", Lefty);
                case Act.Layup: case Act.Euro: case Act.Reverse: case Act.Floater: before = 0.6f; return Pick(library, "Layup", Lefty);
                case Act.DunkOne: case Act.DunkTwo: moment = release + 0.12f; before = 0.7f; return Pick(library, "Layup", Lefty);
                case Act.AlleyOop: moment = s + 0.2f; return Pick(library, "Layup", Lefty);
                case Act.Block: case Act.Rebound: case Act.Tip: moment = s + c.ActLength * 0.55f; before = 0.35f; after = 0.35f; return Pick(library, "Jump", Lefty);
                case Act.Pass: moment = s; before = 0.28f; after = 0.22f; upperOnly = true; return Pick(library, "ChestPass", Lefty);
                case Act.LobPass: moment = s; before = 0.3f; after = 0.25f; upperOnly = true; return Pick(library, "OverheadPass", Lefty);
                case Act.Spin: moment = s + 0.3f; before = 0.35f; after = 0.45f; return Pick(library, "SpinLeft", Lefty);
                default: moment = s; return null;
            }
        }

        public void Restart() { started = false; }

        public void Update(Cue c, float dt)
        {
            World = new Vector3(c.At.X, 0, c.At.Y);
            Yaw = c.Yaw;
            var special = ClipFor(c, out float moment, out float before, out float after, out bool upper);
            float into = c.Now - moment;
            bool on = special != null && into > -before && into < after;
            float spin = 0;
            if (on && !upper)
            {
                float f = special.Event + into * MotionLibrary.Fps;
                if (!staged) { Blend(); staged = true; }
                Pose.Sample(special, f);
                if (c.Act == Act.Spin)
                {
                    float t = Math.Max(0, Math.Min(1, (into + before) / (before + after)));
                    int a = (int)Math.Max(0, special.Event - before * 30), b = (int)Math.Min(special.Length - 1, special.Event + after * 30), at = (int)Math.Max(a, Math.Min(b, f));
                    spin = special.Yaw[at] - special.Yaw[a] - (special.Yaw[b] - special.Yaw[a]) * t;
                }
                act = 1;
            }
            else
            {
                if (staged) { staged = false; Match(c, true); Blend(); }
                Move(c, dt);
                Pose.Sample(library.Clips[clip], frame);
                act = Math.Max(0, act - dt * 6);
                if (on)
                {
                    over.Sample(special, special.Event + into * MotionLibrary.Fps);
                    float w = Smooth(Math.Min((into + before) / 0.14f, (after - into) / 0.16f));
                    for (int i = 2; i < Pose.Local.Length; i++)
                    {
                        if (i >= thighL && i < thighL + 4 || i >= thighR && i < thighR + 4) continue;
                        Pose.Local[i] = Quaternion.Slerp(Pose.Local[i], over.Local[i], w * (i == 2 ? 0.5f : 1));
                    }
                }
            }
            // Shoes flex far less than bare toes.
            Pose.Local[footL + 1] = Quaternion.Slerp(Quaternion.Identity, Pose.Local[footL + 1], 0.35f);
            Pose.Local[footR + 1] = Quaternion.Slerp(Quaternion.Identity, Pose.Local[footR + 1], 0.35f);
            Settle(dt);
            Yaw += spin;
            Pose.Solve(body, rest);
            Pose.Hips.Y += Lift / Scale;
            Tumble(c, dt);
            Pose.Solve(body, rest);
            Plant(dt);
            Arms(dt);
            Gaze(dt);
        }

        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        void Move(Cue c, float dt)
        {
            var now = library.Clips[clip];
            float speed = c.Speed.Length() / Scale, rate = 1;
            if (speed > 0.8f && now.Speed > 0.8f) rate = Math.Max(0.78f, Math.Min(1.3f, speed / LocalSpeed(now, (int)frame)));
            frame += dt * MotionLibrary.Fps * rate;
            searchAt -= dt;
            bool ended = frame > now.Length - 3;
            if (!started || ended || searchAt <= 0) Match(c, !started || ended);
            started = true;
        }

        static float LocalSpeed(Clip c, int f)
        {
            int a = Math.Max(0, Math.Min(c.Length - 1, f - 2)), b = Math.Max(0, Math.Min(c.Length - 1, f + 2));
            return b > a ? Math.Max(0.5f, Vector2.Distance(c.Root[a], c.Root[b]) / (b - a) * MotionLibrary.Fps) : 1;
        }

        void Match(Cue c, bool must)
        {
            searchAt = 0.13f;
            void Put(int k, Vector2 p, float yaw)
            {
                Vector2 d = MotionLibrary.Turn(p - c.At, c.Yaw) / Scale;
                query[k * 2] = d.X;
                query[k * 2 + 1] = d.Y;
                query[6 + k * 2] = MathF.Sin(yaw - c.Yaw);
                query[6 + k * 2 + 1] = MathF.Cos(yaw - c.Yaw);
            }
            Put(0, c.Ahead1, c.Yaw1);
            Put(1, c.Ahead2, c.Yaw2);
            Put(2, c.Ahead3, c.Yaw3);
            Vector3 l = Pose.Pos[footL], r = Pose.Pos[footR];
            void Foot(int o, Vector3 v) { query[o] = v.X; query[o + 1] = v.Y; query[o + 2] = v.Z; }
            Foot(12, l);
            Foot(15, r);
            Foot(18, oldFootL);
            Foot(21, oldFootR);
            bool jump = library.Search(query, c.Tags, clip, (int)frame, out int k2, out int f2);
            if (!jump && !must) return;
            if (started) Blend();
            clip = k2;
            frame = f2;
        }

        /// <summary>Remembers how far the shown pose is from the one about to start, so the difference can fade out instead of popping.</summary>
        bool blend;
        void Blend() { blend = true; }

        void Settle(float dt)
        {
            if (blend)
            {
                for (int i = 0; i < slip.Length; i++) slip[i] = Quaternion.Normalize(Quaternion.Conjugate(Pose.Local[i]) * shown[i]);
                hipsSlip = shownHips - Pose.Hips;
                blend = false;
            }
            float keep = MathF.Exp(-dt * 11);
            for (int i = 0; i < slip.Length; i++)
            {
                slip[i] = Quaternion.Slerp(Quaternion.Identity, slip[i], keep);
                Pose.Local[i] = Quaternion.Normalize(Pose.Local[i] * slip[i]);
                shown[i] = Pose.Local[i];
            }
            hipsSlip *= keep;
            Pose.Hips += hipsSlip;
            shownHips = Pose.Hips;
        }

        // ---- finishing touches -------------------------------------------------

        void Tumble(Cue c, float dt)
        {
            float into = c.Now - c.ActStart;
            float want = c.Act == Act.Fall && into > 0 && into < c.ActLength ? Smooth(Math.Min(into / 0.35f, (c.ActLength - into) / 0.5f)) : 0;
            float stagger = c.Act == Act.Stumble && into > 0 && into < c.ActLength ? MathF.Sin(into / c.ActLength * MathF.PI) : 0;
            tumble += (want - tumble) * Math.Min(1, dt * 14);
            if (tumble < 0.01f && stagger < 0.01f) return;
            Pose.Local[0] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, -1.25f * tumble - 0.35f * stagger) * Pose.Local[0];
            Pose.Hips.Y -= (Pose.Hips.Y - 0.2f) * tumble + 0.14f * stagger;
            Pose.Hips.Z -= 0.3f * tumble;
        }

        /// <summary>Holds planted feet still on the floor and keeps soles out of it.</summary>
        void Plant(float dt)
        {
            Vector3 l = Pose.Pos[footL], r = Pose.Pos[footR];
            if (dt > 0) { oldFootL = Vector3.Lerp(oldFootL, (l - lastL) / dt, 0.5f); oldFootR = Vector3.Lerp(oldFootR, (r - lastR) / dt, 0.5f); }
            lastL = l;
            lastR = r;
            bool ground = tumble < 0.05f && Lift < 0.02f;
            Hold(footL, ground && (Pose.Contact & 1) != 0, ref lockL, ref holdL, dt);
            Hold(footR, ground && (Pose.Contact & 2) != 0, ref lockR, ref holdR, dt);
            float floor = rest[footL].Y;
            for (int k = 0; k < 2; k++)
            {
                int f = k == 0 ? footL : footR;
                if (tumble < 0.05f && Pose.Pos[f].Y < floor - 0.004f) Pose.Reach(body, rest, f - 2, new Vector3(Pose.Pos[f].X, floor, Pose.Pos[f].Z), 1);
                Flatten(f, k == 0 ? holdL : holdR, floor);
            }
        }
        Vector3 lastL, lastR;

        /// <summary>Sets a planted sole flat, unless the heel is already on its way up.</summary>
        void Flatten(int f, float hold, float floor)
        {
            Vector3 toe = Pose.Pos[f + 1] - Pose.Pos[f], still = rest[f + 1] - rest[f];
            bool toesUp = toe.Y > still.Y;
            float low = 1 - Math.Max(0, Math.Min(1, (Pose.Pos[f].Y - floor - 0.02f) / 0.05f));
            float w = tumble > 0.05f ? 0 : hold * (toesUp ? 1 : low);
            if (w <= 0) return;
            float flat = MathF.Sqrt(toe.X * toe.X + toe.Z * toe.Z), want = MathF.Sqrt(still.X * still.X + still.Z * still.Z);
            if (flat < 1e-4f) return;
            Vector3 to = new Vector3(toe.X * want / flat, still.Y, toe.Z * want / flat);
            Pose.World[f] = Quaternion.Normalize(Quaternion.Slerp(Quaternion.Identity, Bm.Match.Pose.Between(toe, to), w) * Pose.World[f]);
            Pose.Refresh(body, rest, f);
        }

        void Hold(int foot, bool planted, ref Vector3 at, ref float hold, float dt)
        {
            Vector3 now = ToWorld(Pose.Pos[foot]);
            if (planted && hold <= 0) { at = now; hold = 1; }
            float drift = Vector2.Distance(new Vector2(at.X, at.Z), new Vector2(now.X, now.Z));
            bool keep = planted && drift < 0.34f;
            hold = Math.Max(0, Math.Min(1, hold + (keep ? dt * 14 : -dt * 9)));
            if (hold <= 0) return;
            if (!keep) at = Vector3.Lerp(at, now, Math.Min(1, dt * 12));
            at.Y = now.Y;
            var turn = Pose.World[foot];
            Pose.Reach(body, rest, foot - 2, ToBody(at), hold);
            Pose.World[foot] = turn;
            Pose.Refresh(body, rest, foot);
        }

        void Arms(float dt)
        {
            float k = Math.Min(1, dt * 13);
            haveL += (wantL - haveL) * k;
            haveR += (wantR - haveR) * k;
            Pose.Reach(body, rest, armL, ToBody(reachL), haveL);
            Pose.Reach(body, rest, armR, ToBody(reachR), haveR);
            wantL = wantR = 0;
        }

        Quaternion gaze = Quaternion.Identity;
        void Gaze(float dt)
        {
            Quaternion want = Quaternion.Identity;
            if (LookAt is Vector3 p)
            {
                Vector3 to = ToBody(p) - Pose.Pos[head], from = Vector3.Transform(Vector3.UnitZ, Pose.World[head]);
                if (to.LengthSquared() > 0.04f)
                {
                    to = Vector3.Normalize(to);
                    var q = Bm.Match.Pose.Between(from, to);
                    float angle = 2 * MathF.Acos(Math.Min(1, Math.Abs(q.W)));
                    if (angle < 2.3f) want = Quaternion.Slerp(Quaternion.Identity, q, Math.Min(0.75f, 0.9f / Math.Max(0.01f, angle)));
                }
            }
            gaze = Quaternion.Slerp(gaze, want, Math.Min(1, dt * 7));
            Pose.World[head] = Quaternion.Normalize(gaze * Pose.World[head]);
            Pose.Refresh(body, rest, head);
        }
    }
}
