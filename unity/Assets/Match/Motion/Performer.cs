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
        /// <summary>Which way a pass or a finish is done, the hand the ball is in, and the shape of his jumper.</summary>
        public int How, Hand;
        /// <summary>Whom he does it to: his place on the tape, one of ten. Filled in by NextAct along with the act.</summary>
        public int On;
        /// <summary>When a man who goes up against a dunk has to be at his highest; 0 for anything else.</summary>
        public float Meet;
        public string Form;
        /// <summary>How low he has to be, 0 at ease to 1 in a full stance.</summary>
        public float Low;
        /// <summary>Somebody who walks about beside the game instead of playing in it.</summary>
        public bool Calm;
        /// <summary>Stamina 0..100 from the match engine (0 = unset, treated as rested).</summary>
        public float Energy;
    }

    /// <summary>
    /// Turns cues into a moving body: motion matching for the legs and torso, captured clips for shots and jumps
    /// timed to the instant the match says the ball leaves, and reaching arms on top.
    /// </summary>
    public sealed partial class Performer
    {
        readonly MotionLibrary library;
        readonly Skeleton body;
        readonly Vector3[] rest;
        public readonly Pose Pose;
        public readonly float Scale;
        public readonly int Build;
        public readonly bool Lefty;

        readonly Vector3[] slip, slipSpeed;
        Vector3 hipsSlip, hipsSlipSpeed;
        readonly Quaternion[] shown, shownBefore;
        Vector3 shownHips, shownHipsBefore;
        readonly Pose over, old;
        readonly float[] query = new float[MotionLibrary.Features];
        int clip, armR, armL, clavicleL, clavicleR, thighL, thighR, handL, handR, head, neck, chest, footL, footR;
        float frame, searchAt, act, tumble;
        bool started, staged;
        Step stepL, stepR;
        Vector3 oldFootL, oldFootR;

        public Vector3 World;
        public float Yaw;
        Vector3 reachL, reachR;
        float wantL, wantR;
        Grab grabL = new Grab { Turned = Quaternion.Identity }, grabR = new Grab { Turned = Quaternion.Identity };
        public Vector3? LookAt;
        public float Lift;
        /// <summary>How far loose cloth trails the body, in metres across the world.</summary>
        public Vector3 Sway { get; private set; }

        /// <summary>Amplifies stature spread around 2.00 m so guard-vs-center height differences read clearly from broadcast distance while staying anatomically natural.</summary>
        public static float VisualHeight(float heightMetres) => MathF.Max(1.76f, MathF.Min(2.30f, 2.00f + (heightMetres - 2.00f) * 1.15f));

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
            old = new Pose(n);
            topped = new Quaternion[n];
            laidBy = new Quaternion[n];
            slip = new Vector3[n];
            slipSpeed = new Vector3[n];
            shown = new Quaternion[n];
            shownBefore = new Quaternion[n];
            for (int i = 0; i < n; i++) shown[i] = shownBefore[i] = Quaternion.Identity;
            armL = body.Find("ArmL"); armR = body.Find("ArmR");
            clavicleL = body.Find("ClavicleL"); clavicleR = body.Find("ClavicleR");
            handL = body.Find("HandL"); handR = body.Find("HandR");
            thighL = body.Find("ThighL"); thighR = body.Find("ThighR");
            footL = body.Find("FootL"); footR = body.Find("FootR");
            tipsL = body.Find("TipsL"); tipsR = body.Find("TipsR"); littleL = body.Find("LittleL"); littleR = body.Find("LittleR"); indexL = body.Find("IndexL"); indexR = body.Find("IndexR"); ringL = body.Find("RingL"); ringR = body.Find("RingR"); thumbTipL = body.Find("ThumbTipL"); thumbTipR = body.Find("ThumbTipR");
            palmL = new Hands.Frame(rest, handL); palmR = new Hands.Frame(rest, handR);
            head = body.Find("Head"); neck = body.Find("Neck"); chest = body.Find("Chest");
        }

        public Vector3 ToWorld(Vector3 p) => World + Vector3.Transform(p * Scale, Quaternion.CreateFromAxisAngle(Vector3.UnitY, Yaw));
        Vector3 ToBody(Vector3 p) => Vector3.Transform(p - World, Quaternion.CreateFromAxisAngle(Vector3.UnitY, -Yaw)) / Scale;
        /// <summary>Three rows of a rest-to-world matrix for every bone, as the skinning shader wants them.</summary>
        public void Rows(Vector4[] into)
        {
            var turn = Quaternion.CreateFromAxisAngle(Vector3.UnitY, Yaw);
            for (int i = 0; i < Pose.World.Length; i++)
            {
                var q = Pose.World[i];
                Vector3 off = Pose.Pos[i] - Vector3.Transform(rest[i], q);
                if (Suit > 0) Padded(i, ref q, ref off);
                q = turn * q;
                Vector3 x = Vector3.Transform(Vector3.UnitX, q) * Scale, y = Vector3.Transform(Vector3.UnitY, q) * Scale, z = Vector3.Transform(Vector3.UnitZ, q) * Scale;
                Vector3 at = ToWorld(off);
                into[i * 3] = new Vector4(x.X, y.X, z.X, at.X);
                into[i * 3 + 1] = new Vector4(x.Y, y.Y, z.Y, at.Y);
                into[i * 3 + 2] = new Vector4(x.Z, y.Z, z.Z, at.Z);
            }
        }

        /// <summary>How far out, in radians, the arms of a padded suit were made. A suit is wider than the man in it.</summary>
        public float Suit;

        /// <summary>
        /// The arms of a suit hang further out than his own, turned at the shoulder all in one piece, so every joint bends where it
        /// should. As a hand takes hold of something they close in, until the mitt is where his hand is.
        /// </summary>
        void Padded(int bone, ref Quaternion q, ref Vector3 off)
        {
            int arm = -1;
            for (int b = bone; b >= 0 && arm < 0; b = body.Parents[b]) if (b == armL || b == armR) arm = b;
            if (arm < 0) return;
            bool right = arm == armR;
            float way = right ? 1 : -1, now = Suit * (1 - (right ? grabR.Have : grabL.Have));
            Quaternion made = Quaternion.CreateFromAxisAngle(Vector3.UnitZ, -Suit * way), mine = Pose.World[arm];
            Quaternion out1 = mine * Quaternion.CreateFromAxisAngle(Vector3.UnitZ, now * way) * Quaternion.Conjugate(mine);
            Vector3 root = rest[arm], at = Pose.Pos[arm];
            off = at + Vector3.Transform(off + Vector3.Transform(root - Vector3.Transform(root, made), q) - at, out1);
            q = Quaternion.Normalize(out1 * q * made);
        }

        public Vector3 Joint(int i) => ToWorld(Pose.Pos[i]);
        public Vector3 Right => Joint(Lefty ? handL : handR);
        public Vector3 Left => Joint(Lefty ? handR : handL);
        public Vector3 Forward => new Vector3(MathF.Sin(Yaw), 0, MathF.Cos(Yaw));
        public Vector3 Palm(bool shooting)
        {
            int h = shooting != Lefty ? handR : handL;
            return ToWorld(Pose.Pos[h] + Vector3.Transform((h == handR ? palmR : palmL).Palm, Pose.World[h]));
        }
        /// <summary>A place in his hand, in metres from the wrist: along it, towards the thumb, and out of the palm.</summary>
        public Vector3 InHand(bool shooting, Vector3 v)
        {
            int h = shooting != Lefty ? handR : handL;
            return ToWorld(Pose.Pos[h] + Vector3.Transform((h == handR ? palmR : palmL).Offset(v), Pose.World[h]));
        }
        /// <summary>
        /// Where a ball is that lies in the hands the way they are now: between two hands that are as far apart as a ball is wide, and on
        /// the shooting hand once the other one lets go. `set` is how far it is up on that hand, 0 to 1.
        /// </summary>
        public Vector3 Cradle(float radius, float set)
        {
            Vector3 on = Palm(true), off = Palm(false), across = off - on, up = Vector3.Normalize(Forward * 0.55f + new Vector3(0, 0.85f, 0));
            float apart = across.Length(), both = (1 - Smooth((apart - 0.30f * Scale) / 0.14f)) * (1 - 0.75f * set);
            Vector3 beside = apart > 1e-3f ? across / apart * Math.Min(apart, radius) : Forward * radius;
            return Vector3.Lerp(on + Vector3.Lerp(beside, up * radius, set), (on + off) / 2, both);
        }
        /// <summary>The joints of his build at rest.</summary>
        public Vector3[] AtRest => rest;
        public Vector3 Chest => Joint(chest);
        public Vector3 Foot(bool right) => Joint(right ? footR : footL);

        /// <summary>Ask for a hand to be somewhere in the world this frame.</summary>
        public void Reach(bool shootingHand, Vector3 at, float weight)
        {
            if (shootingHand != Lefty) { reachR = at; wantR = weight; fromR = null; } else { reachL = at; wantL = weight; fromL = null; }
        }

        Vector3? fromL, fromR;
        /// <summary>
        /// A place measured from his chest, wherever that is by the time it is drawn: towards his shooting side, up, and
        /// ahead. In a jump the hands rise with the body this way instead of a frame behind it.
        /// </summary>
        public Vector3 From(Vector3 v) => Chest + Vector3.Transform(new Vector3(Lefty ? -v.X : v.X, v.Y, v.Z) * Scale, Quaternion.CreateFromAxisAngle(Vector3.UnitY, Yaw));
        public void ReachFrom(bool shootingHand, Vector3 v, float weight)
        {
            if (shootingHand != Lefty) { fromR = v; wantR = weight; } else { fromL = v; wantL = weight; }
        }

        // ---- choosing motion ---------------------------------------------------

        public void Restart()
        {
            Array.Clear(slip, 0, slip.Length);
            Array.Clear(slipSpeed, 0, slipSpeed.Length);
            hipsSlip = hipsSlipSpeed = Vector3.Zero;
            stepL.Live = stepR.Live = false;
            grabL = grabR = new Grab { Turned = Quaternion.Identity };
            stood = overlaid = aside = 0; kept = default; Leap = leapt = 0; begun = -99;
            play = default; carried = null; stray = Vector2.Zero; strayYaw = 0; laidL = laidR = default;
            shielding = started = settled = staged = settledIn = false; wander = wanderSpeed = wandered = Vector3.Zero; sat = slow = 0; blend = false; Sway = swaySpeed = Vector3.Zero; knock = knockSpeed = shoved = weight = weightSpeed = leanDir = Vector2.Zero; brakeDrop = leanAngle = cutUrgency = 0; hasYaw = false; lastYaw = pelvisYaw = pelvisYawVel = thoraxYaw = thoraxYawVel = turnLead = stepSink = stepSinkVel = plantDrop = obliquity = obliquityVel = strideYaw = 0; fresh = true; steadied = 0; landed = landSpeed = lastLift = liftFall = 0; exertion = 0; dunkTuck = rimHang = hangSwing = hangSwingVel = 0;
        }

        float landed, landSpeed, lastLift, liftFall;

        /// <summary>
        /// Coming down from a hop or a dunk, the knees give and the hips sink, then come back up, instead of the
        /// body stopping dead on the floor. The planted feet hold, so the legs bend to take it.
        /// </summary>
        void Land(float dt)
        {
            if (dt <= 0.0005f) return;
            float falling = (lastLift - Lift) / dt;
            if (falling > 0) liftFall = Math.Max(liftFall, falling);
            if (lastLift > 0.03f && Lift <= 0.02f) landSpeed -= Math.Min(1.4f, 0.35f + liftFall * 0.45f);
            if (Lift > lastLift || Lift < 0.005f) liftFall = Lift < 0.005f ? 0 : liftFall;
            lastLift = Lift;
            for (float left = Math.Min(dt, 0.1f); left > 0; left -= 0.01f)
            {
                float h = Math.Min(left, 0.01f);
                landSpeed += (-landed * 150 - landSpeed * 15) * h;
                landed += landSpeed * h;
            }
            landed = Math.Max(-0.12f, Math.Min(0.02f, landed));
            Pose.Hips.Y += landed / Scale;
        }

        /// <summary>How high the floor is under someone who sits: the rows of a cinema rise.</summary>
        public float Ground;
        /// <summary>
        /// Seated on something: hips on the seat, feet flat in front, upper body still breathing with a captured
        /// idle. Lean is how far they fold towards their knees. With the name of a recording of somebody on a chair
        /// (Tools/room_motion.py) the back, head and arms are his, to and fro through it, and lean only adds to that.
        /// </summary>
        public void Sit(Vector2 at, float yaw, float seat, float lean, float now, float dt, float handsOnKnees = 1, string way = null, float energy = 100)
        {
            // Down onto it from standing right in front of the chair, never teleported into the air from across the room.
            bool fromStanding = started && Vector2.Distance(at, new Vector2(World.X, World.Z)) < 0.75f && Lift < 0.04f;
            if (!fromStanding && sat <= 0) Restart();
            if (way != sitting && sat > 0 && !started) { Blend(5, 5); }
            sitting = way;
            World = new Vector3(at.X, Ground, at.Y);
            Yaw = yaw;
            var idle = Idle();
            float f = now * 12 % (idle.Length - 2);
            if (way != null)
            {
                idle = library.Named(way);
                // No two men are at the same point of it.
                float last = idle.Length - 1, on = (now * 0.8f * MotionLibrary.Fps + (at.X * 37 + at.Y * 91 + 900)) % (2 * last);
                f = on > last ? 2 * last - on : on;
                handsOnKnees = 0;
            }
            Pose.Sample(idle, f);
            if (way != null)
            {
                Pose.Local[0] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, lean * 0.5f) * Pose.Local[0];
                Pose.Local[1] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, lean * 0.25f) * Pose.Local[1];
                Pose.Local[chest] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, lean * 0.25f) * Pose.Local[chest];
            }
            else
            {
                // A back bends all along its length, a little at the hips and most in the middle, and the neck comes back up.
                float fold = Math.Min(0.46f, 0.08f + 0.48f * lean);
                Pose.Local[0] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, fold * 0.36f);
                for (int i = 1; i < head; i++) Pose.Local[i] = Quaternion.Slerp(Quaternion.Identity, Pose.Local[i], 0.35f);
                Pose.Local[1] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, fold * 0.36f) * Pose.Local[1];
                Pose.Local[chest] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, fold * 0.28f) * Pose.Local[chest];
                Pose.Local[head] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, -fold * 0.9f);
            }
            if (sat <= 0 && fromStanding) { Blend(); slow = 1; }
            sat = fromStanding || sat > 0 ? Math.Min(1, sat + dt / 0.8f) : 1;
            float s = Smooth(sat);
            Pose.Hips = new Vector3(0, rest[0].Y + (seat / Scale + 0.12f - rest[0].Y) * s, 0.28f * (1 - s));
            Shown(idle, f, 0);
            Settle(dt);
            Pose.Solve(body, rest);
            Breathe(energy, 0, dt, true);
            float sway = MathF.Sin(now * 0.7f + at.X * 9) * 0.02f, wide = 0.21f + 0.04f * MathF.Abs(MathF.Sin(at.X * 13));
            for (int k = 0; k < 2; k++)
            {
                int foot = k == 0 ? footL : footR;
                float side = k == 0 ? -1 : 1;
                // Knees ahead of the hips, shins close to upright; feet stay planted on the floor as he sits down.
                float footZ = 0.30f + (0.17f + 0.06f * MathF.Sin(at.X * 7 + side)) * s;
                Pose.World[foot - 2] = Quaternion.CreateFromYawPitchRoll(side * 0.16f, -0.25f - 1.17f * s, 0);
                Pose.World[foot - 1] = Quaternion.CreateFromYawPitchRoll(side * 0.12f, 0.12f, 0);
                Pose.Refresh(body, rest, foot - 2);
                Pose.World[foot - 1] = Quaternion.CreateFromYawPitchRoll(side * 0.12f, 0.12f, 0);
                Pose.Refresh(body, rest, foot - 1);
                Pose.Reach(body, rest, foot - 2, new Vector3(side * wide, rest[foot].Y, footZ), 1);
                Pose.World[foot] = Pose.World[foot + 1] = Quaternion.CreateFromYawPitchRoll(side * 0.2f, 0, 0);
                Pose.Refresh(body, rest, foot);
            }
            // The man in the recording had thinner legs, and no shorts on: hands that would lie inside a thigh lie on it.
            if (way != null)
                for (int k = 0; k < 2; k++)
                {
                    if ((k == 0 ? wantL : wantR) > 0) continue;
                    Vector3 lies = Pose.Pos[k == 0 ? handL : handR], hip = Pose.Pos[k == 0 ? thighL : thighR], knee = Pose.Pos[k == 0 ? thighL + 1 : thighR + 1];
                    float along = Math.Max(0, (lies.Z - hip.Z) / Math.Max(0.1f, knee.Z - hip.Z));
                    float top = hip.Y + (knee.Y - hip.Y) * Math.Min(1, along) + 0.135f - 0.5f * Math.Max(0, along - 1.3f);
                    if (along > 0 && lies.Y < top && MathF.Abs(lies.X) < 0.34f) Reach((k == 0) == Lefty, ToWorld(new Vector3(lies.X, top, lies.Z)), 1);
                }
            if (handsOnKnees > 0 && wantL <= 0 && wantR <= 0)
            {
                Reach(Lefty, ToWorld(Pose.Pos[thighL + 1] + new Vector3(0.05f + sway, 0.11f, -0.02f)), handsOnKnees);
                Reach(!Lefty, ToWorld(Pose.Pos[thighR + 1] + new Vector3(-0.05f + sway, 0.11f, -0.02f)), handsOnKnees);
            }
            Raise(dt);
            Arms(dt);
            // Seated thigh-clearance pass: keep hands & elbows cleanly above/outside both thighs so limbs never merge when seated.
            for (int k = 0; k < 2; k++)
            {
                int hand = k == 0 ? handL : handR;
                int elbow = hand - 1;
                int arm = hand - 2;
                int thigh = k == 0 ? thighL : thighR;
                Vector3 hip = Pose.Pos[thigh], knee = Pose.Pos[thigh + 1];
                Vector3 seg = knee - hip;
                float segLenSq = Math.Max(1e-4f, seg.LengthSquared());
                Vector3 hPos = Pose.Pos[hand];
                float tH = Math.Max(0f, Math.Min(1.05f, Vector3.Dot(hPos - hip, seg) / segLenSq));
                Vector3 closestH = hip + seg * tH;
                Vector3 diffH = hPos - closestH;
                float minClearH = 0.145f;
                if (diffH.Length() < minClearH)
                {
                    Vector3 push = diffH.Y < 0.05f ? Vector3.Normalize(new Vector3(diffH.X * 0.4f + (k == 0 ? -0.15f : 0.15f), 1f, diffH.Z * 0.2f)) : Vector3.Normalize(diffH);
                    Pose.Reach(body, rest, arm, closestH + push * minClearH, 1f);
                }
                Vector3 ePos = Pose.Pos[elbow];
                float tE = Math.Max(0f, Math.Min(1.0f, Vector3.Dot(ePos - hip, seg) / segLenSq));
                Vector3 closestE = hip + seg * tE;
                Vector3 diffE = ePos - closestE;
                if (diffE.Length() < 0.135f)
                {
                    Vector3 outDir = new Vector3(k == 0 ? -0.75f : 0.75f, 0.65f, 0f);
                    Pose.Reach(body, rest, arm, Pose.Pos[hand] + outDir * (0.135f - diffE.Length()), 0.85f);
                }
            }
            if (handsOnKnees > 0 && s > 0.9f)
                for (int k = 0; k < 2; k++)
                {
                    // Palms down over the knee, fingers hanging.
                    int hand = k == 0 ? handL : handR;
                    float side = k == 0 ? -1 : 1;
                    Vector3 hang = Vector3.Normalize(new Vector3(-side * 0.25f, -0.75f, 0.6f)), flat = rest[hand + 1] - rest[hand];
                    Pose.World[hand] = Bm.Match.Pose.Between(flat, hang);
                    Pose.Refresh(body, rest, hand);
                }
            float seatHandMix = 0.5f + 0.5f * MathF.Sin(fingerClock * 1.15f + (Build & 7) * 0.9f);
            Fingers(HandShape.Mix(HandShape.Loose, HandShape.OpenTalk, seatHandMix), dt);
            Leave(handL, ref grabL, dt);
            Leave(handR, ref grabR, dt);
            ShieldBody();
            Unwring(armL);
            Unwring(armR);
            Gaze(dt);
            // Remembered as it looks, so getting up starts from here.
            for (int i = 0; i < shown.Length; i++) { int up = body.Parents[i]; shown[i] = shownBefore[i] = up < 0 ? Pose.World[i] : Quaternion.Conjugate(Pose.World[up]) * Pose.World[i]; }
            shownHips = shownHipsBefore = Pose.Hips;
            stood = 0;
            started = false;
            Lift = 0;
        }
        float sat, slow, spun;
        string sitting;
        /// <summary>He wears a jacket: his arms hang a little further from him, or the sleeves sink into it.</summary>
        public bool Jacket;
        public bool Sitting => sat > 0 && !started;
        static float Near0(float a) => a - MathF.Round(a / (MathF.PI * 2)) * MathF.PI * 2;

        Clip idleClip;
        Clip Idle()
        {
            if (idleClip != null) return idleClip;
            foreach (var c in library.Clips) if ((c.Tags & MotionLibrary.Idle) != 0 && c.Speed < 0.35f) return idleClip = c;
            return idleClip = library.Clips[0];
        }

        public void Update(Cue c, float dt)
        {
            Remember(handL, ref grabL);
            Remember(handR, ref grabR);
            if (started && Vector2.Distance(c.At, new Vector2(World.X, World.Z)) > MathF.Max(2.2f, c.Speed.Length() * MathF.Max(dt, 0.05f) * 2.5f)) Restart();
            World = new Vector3(c.At.X, 0, c.At.Y);
            aside += Math.Max(-8 * dt, Math.Min(8 * dt, (Aside - aside) * (1 - MathF.Exp(-dt * 14))));
            Aside = 0;
            atEase = AtEase;
            AtEase = false;
            Yaw = c.Yaw += aside;
            bool show = Staged(c, dt, out float showFrame);
            if (sat > 0) { sat = 0; slow = 1; Blend(); }
            slow = Math.Max(0, slow - dt / 1.1f);
            var special = Acting(ref c, out float into, out float before, out float after, out bool upper);
            bool on = special != null;
            float at30 = special == null ? 0 : special.Event + into * MotionLibrary.Fps, most = on ? Smooth(Math.Min((into + before) / 0.14f, (after - into) / 0.16f)) : 0;
            if (show) { special = play.Clip; on = true; upper = play.Upper; at30 = showFrame; rate = play.Rate; most = 1; }
            var says = Words(c.Now, out float word, out float pace);
            if (on) layQuick = 9;
            else if (says != null) { special = says; on = upper = true; at30 = word; rate = pace; most = big; layQuick = 3.2f; }
            float spin = 0;
            bool laid = false;
            if (on && !upper)
            {
                float f = show ? showFrame : special.Event + into * MotionLibrary.Fps * rate;
                // Also when one act runs into the next, or its moment turns out to be another.
                if (!staged || special != source || MathF.Abs(f - sourceFrame - dt * MotionLibrary.Fps * rate) > 1.5f) { Blend(); staged = true; }
                Pose.Sample(special, f);
                if (!show) Rise(special, leapt > 0 ? leapt : hop, f);
                Shown(special, f, rate);
                if (show) Greet(c, f);
                else if (c.Act == Act.Spin)
                {
                    float t = Math.Max(0, Math.Min(1, (into + before) / (before + after)));
                    int a = (int)Math.Max(0, special.Event - before * 30), b = (int)Math.Min(special.Length - 1, special.Event + after * 30), at = (int)Math.Max(a, Math.Min(b, f));
                    // The match keeps his heading, so he goes all the way round: what the recording is short of a full turn comes evenly.
                    float all = special.Yaw[b] - special.Yaw[a];
                    spin = special.Yaw[at] - special.Yaw[a] + (MathF.Sign(all) * MathF.PI * 2 - all) * t;
                }
                act = 1;
            }
            else
            {
                if (staged)
                {
                    // Arms that are still up come down in their own time.
                    bool up = Math.Max(Pose.Pos[handL].Y, Pose.Pos[handR].Y) > Pose.Pos[chest].Y + 0.25f;
                    staged = false;
                    Match(c, true);
                    Blend(up ? 7 : 11, 14);
                }
                Move(c, dt);
                Pose.Sample(library.Clips[clip], frame);
                Shown(library.Clips[clip], frame, 1);
                act = Math.Max(0, act - dt * 6);
                laid = on;
            }
            Wander(dt);
            Recorded = on && (c.Act == Act.Crossover || c.Act == Act.BetweenLegs || c.Act == Act.BehindBack) ? upper ? most * 0.6f : most : 0;
            if (blend && staged && overlaid > 0.05f) { Array.Copy(topped, shown, shown.Length); odd = true; }
            Quaternion curlL = Pose.Local[footL + 1], curlR = Pose.Local[footR + 1];
            Settle(dt);
            Toes(curlL, curlR, dt);
            if (staged) overlaid = 0; else Lay(laid ? special : null, at30, laid ? most : 0, dt, rate);
            // Out of a turn he comes the short way back to where he is going, and never all at once.
            if (spin == 0) spun = Near0(spun);
            spun += Math.Max(-16 * dt, Math.Min(16 * dt, spin - spun));
            Yaw += spun;
            Pose.Solve(body, rest);
            PrepareBalance(c, dt);
            Posture(c, on && !upper, dt);
            Breathe(c.Energy, c.Speed.Length(), dt, false);
            Pose.Hips.Y += Lift / Scale;
            Land(dt);
            Weigh(c, dt);
            Carve(dt);
            DunkBody(c, dt);
            ClampSpine();
            Tumble(c, dt);
            Pose.Solve(body, rest);
            Cascade(c, dt);
            Split();
            Stance(c, dt);
            Plant(dt, c.Speed.Length());
            Straighten(c, dt);
            Raise(dt);
            Arms(dt);
            HandShape baseHand;
            float moveSpeed = c.Speed.Length();
            if ((c.Tags & MotionLibrary.Defend) != 0) baseHand = HandShape.Ready;
            else if (says != null) baseHand = HandShape.Mix(HandShape.OpenTalk, HandShape.Point, 0.5f + 0.5f * MathF.Sin(fingerClock * 1.9f + (Build & 7)));
            else if (c.Act == Act.Celebrate) baseHand = HandShape.Mix(HandShape.Wave, HandShape.Fist, 0.5f + 0.5f * MathF.Sin(fingerClock * 3.1f + (Build & 7)));
            else if (moveSpeed > 2.2f) baseHand = HandShape.Mix(HandShape.Loose, HandShape.Running, 0.35f + 0.65f * (0.5f + 0.5f * MathF.Sin(fingerClock * (2.6f + moveSpeed * 0.35f) + (Build & 7))));
            else baseHand = HandShape.Mix(HandShape.Loose, new HandShape(0.48f, 0.62f, 0.05f), 0.45f + 0.25f * MathF.Sin(fingerClock * 1.1f + (Build & 7)));
            Fingers(baseHand, dt);
            Leave(handL, ref grabL, dt);
            Leave(handR, ref grabR, dt);
            Touch(handL, palmL, ref laidL, ref grabL, dt);
            Touch(handR, palmR, ref laidR, ref grabR, dt);
            // Resolve self-collision BEFORE Steady(dt) so limb clearances glide smoothly through the anti-pop spring.
            ShieldEased(dt);
            // Hands that meet somebody else's are timed by the recording.
            if (show) steadied = 0; else Steady(dt);
            Unwring(armL);
            Unwring(armR);
            Gaze(dt);
            Trail(dt);
        }

        Quaternion toesL = Quaternion.Identity, toesR = Quaternion.Identity;
        /// <summary>Shoes flex far less than bare toes, and the recordings shake there: the toes follow at their own pace, whatever clip plays.</summary>
        void Toes(Quaternion left, Quaternion right, float dt)
        {
            float give = 1 - MathF.Exp(-dt * 14);
            Pose.Local[footL + 1] = toesL = Quaternion.Slerp(toesL, Quaternion.Slerp(Quaternion.Identity, left, 0.35f), give);
            Pose.Local[footR + 1] = toesR = Quaternion.Slerp(toesR, Quaternion.Slerp(Quaternion.Identity, right, 0.35f), give);
        }

        // ---- physics ------------------------------------------------------------

        Vector2 weight, weightSpeed, leanDir, knock, knockSpeed;
        float brakeDrop, leanAngle, cutUrgency;
        Vector3 swaySpeed, lastHips, hipSpeed;
        bool fresh = true;

        static void Fade2(ref Vector2 x, ref Vector2 v, float quick, float dt)
        {
            Vector2 y = v + x * quick;
            float e = MathF.Exp(-quick * dt);
            x = (x + y * dt) * e;
            v = (v - y * (quick * dt)) * e;
        }

        /// <summary>A shove from another body, in metres per second across the floor.</summary>
        public void Shove(Vector2 push) { shoved += push; }
        Vector2 shoved;

        /// <summary>
        /// Computes anticipatory ground-reaction-force acceleration (including explicit curve centripetal v^2/R),
        /// braking hip drop, and the ankle-pivoted inverted-pendulum CoM lean angle before Posture runs.
        /// </summary>
        void PrepareBalance(Cue c, float dt)
        {
            Vector2 aRaw = Vector2.Zero;
            Vector2 v0 = c.Speed;
            float speed0 = v0.Length();
            if (c.Ahead1 != c.At || c.Ahead2 != c.At || v0 != Vector2.Zero)
            {
                Vector2 v1 = (c.Ahead1 - c.At) / 0.2f;
                Vector2 v2 = (c.Ahead2 - c.Ahead1) / 0.2f;
                // v1 is average velocity over [0, 0.2s] (centered at t+0.1s), so proper dt from v0 is 0.10s.
                Vector2 aNear = (v1 - v0) / 0.10f;
                Vector2 aAhead = (v2 - v1) / 0.20f;
                aRaw = 0.35f * aNear + 0.65f * aAhead;
                float speed1 = v1.Length(), speed2 = v2.Length();
                if (speed1 > 0.8f && speed2 > 0.5f)
                {
                    Vector2 tHat = v1 / speed1, nHat = new Vector2(-tHat.Y, tHat.X);
                    float dPhi = Wrap(MathF.Atan2(v2.Y, v2.X) - MathF.Atan2(v1.Y, v1.X));
                    float ac = Math.Max(-8f, Math.Min(8f, speed1 * (dPhi / 0.2f)));
                    float aPar = Vector2.Dot(aRaw, tHat), aPerp = Vector2.Dot(aRaw, nHat);
                    if (ac * aPerp >= 0 && MathF.Abs(ac) > MathF.Abs(aPerp)) aPerp = ac;
                    aRaw = tHat * aPar + nHat * aPerp;
                }
            }
            float grounded = (1f - 0.75f * act) * (1f - Smooth(Lift / 0.08f)) * (tumble > 0.05f ? 0f : 1f) * (c.Calm ? 0.45f : 1f);
            float aBrake = 0, aCut = 0;
            if (speed0 > 0.8f)
            {
                Vector2 u0 = v0 / speed0;
                float along = Vector2.Dot(aRaw, u0);
                aBrake = Math.Max(0f, -along);
                aCut = (aRaw - u0 * along).Length();
            }
            float wantDrop = grounded * Math.Min(0.10f * Scale, (Math.Max(0f, aBrake - 1.0f) * 0.015f + Math.Max(0f, aCut - 1.4f) * 0.008f) * Scale);
            brakeDrop += (wantDrop - brakeDrop) * (1f - MathF.Exp(-dt * (wantDrop > brakeDrop ? 18f : 7f)));
            Vector2 targetA = aRaw * grounded;
            float tMag = targetA.Length();
            if (tMag > 16f) targetA *= 16f / tMag;
            Vector2 gap = weight - targetA;
            Fade2(ref gap, ref weightSpeed, 11f, dt);
            weight = targetA + gap;
            float aMag = weight.Length();
            leanAngle = Math.Min(0.22f, MathF.Atan2(aMag, 9.81f) * 0.85f);
            leanDir = aMag > 1e-4f ? MotionLibrary.Turn(weight / aMag, Yaw) : Vector2.Zero;
            float wantUrgent = grounded * Math.Max(0f, Math.Min(1f, Math.Max((aCut - 3.2f) / 4.2f, (aBrake - 2.8f) / 4.0f)));
            cutUrgency += (wantUrgent - cutUrgency) * (1f - MathF.Exp(-dt * (wantUrgent > cutUrgency ? 24f : 9f)));
        }

        /// <summary>
        /// Leans into every start, stop and cut as far as the turn needs to stay on its feet, and gives at the
        /// waist when somebody runs into them.
        /// </summary>
        void Weigh(Cue c, float dt)
        {
            // A body has mass: even a hard bump takes a few pictures to throw it.
            float hit = shoved.Length(), most = 24 * dt;
            Vector2 felt = hit > most ? shoved * (most / hit) : shoved;
            knockSpeed += felt;
            shoved = (shoved - felt) * MathF.Exp(-dt * 12);
            for (float left = Math.Min(dt, 0.1f); left > 0; left -= 0.01f)
            {
                float hStep = Math.Min(left, 0.01f);
                knockSpeed += (knock * -90 - knockSpeed * 11) * hStep;
                knock += knockSpeed * hStep;
            }
            float n = knock.Length();
            if (n > 0.45f) knock *= 0.45f / n;
            Vector2 k = MotionLibrary.Turn(knock, Yaw);
            Quaternion Tip(Vector2 d, float share)
            {
                float a = d.Length() * share;
                return a < 1e-4f ? Quaternion.Identity : Quaternion.CreateFromAxisAngle(Vector3.Normalize(new Vector3(d.Y, 0, -d.X)), a);
            }
            // The feet stay where they are, so the whole CoM leans from the ankles/pelvis and the legs follow.
            float ankleY = rest[footL].Y;
            float h = Math.Max(0.2f, Pose.Hips.Y - ankleY);
            float sinL = MathF.Sin(leanAngle), cosL = MathF.Cos(leanAngle);
            Pose.Hips += new Vector3(leanDir.X * sinL * h * 0.42f + k.X * 0.14f, 0, leanDir.Y * sinL * h * 0.42f + k.Y * 0.14f);
            Pose.Hips.Y -= h * (1f - cosL) * 0.85f + brakeDrop / Scale + 0.08f * knock.Length();
            Vector2 lVec = leanDir * leanAngle;
            Pose.Local[0] = Tip(lVec, 0.36f) * Pose.Local[0];
            Pose.Local[1] = Tip(lVec, 0.16f) * Tip(k, 0.8f) * Pose.Local[1];
            Pose.Local[2] = Tip(lVec, 0.10f) * Tip(k, 0.7f) * Pose.Local[2];
        }

        /// <summary>Loose cloth lags whatever the hips do and swings back past them.</summary>
        void Trail(float dt)
        {
            Vector3 hips = Joint(0);
            if (fresh || dt <= 0.001f) { lastHips = hips; hipSpeed = Vector3.Zero; if (fresh) { fresh = false; return; } if (dt <= 0.001f) return; }
            Vector3 v = (hips - lastHips) / dt;
            lastHips = hips;
            if (v.Length() > 14) v = Vector3.Zero;
            hipSpeed += (v - hipSpeed) * Math.Min(1, dt * 20);
            Vector3 want = new Vector3(hipSpeed.X * -0.016f, hipSpeed.Y * -0.035f, hipSpeed.Z * -0.016f);
            for (float left = Math.Min(dt, 0.1f); left > 0; left -= 0.01f)
            {
                float h = Math.Min(left, 0.01f);
                swaySpeed += ((want - Sway) * 160 - swaySpeed * 9) * h;
                Sway += swaySpeed * h;
            }
            float n = Sway.Length();
            if (n > 0.12f) Sway *= 0.12f / n;
        }

        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        void Move(Cue c, float dt)
        {
            var now = library.Clips[clip];
            float speed = c.Speed.Length() / Scale, rate = 1;
            if (speed > 0.8f && now.Speed > 0.8f) rate = Math.Max(0.55f, Math.Min(1.55f, speed / LocalSpeed(now, (int)frame)));
            if (settledIn && started)
            {
                // Along the recording of somebody who stands about and back again.
                // The recording runs at its own pace and slows down before it turns round.
                float ends = Math.Min(frame, now.Length - 1 - frame), pace = Math.Max(0.08f, Math.Min(1, ends / 10));
                if (ends < 0.5f && (idleWay > 0) == (frame > now.Length / 2)) { idleWay = -idleWay; turnedRound = true; }
                frame = Math.Max(0, Math.Min(now.Length - 1, frame + dt * MotionLibrary.Fps * pace * idleWay));
                rate = 0;
            }
            else frame += dt * MotionLibrary.Fps * rate;
            // A run that was closed into a circle goes on for as long as he runs.
            while (now.Loop > 0 && !settledIn && frame >= now.Loop * 2) frame -= now.Loop;
            searchAt -= dt;
            since += dt;
            bool ended = !settledIn && frame > now.Length - 3;
            bool urgentCut = !settledIn && cutUrgency > 0.35f && since > 0.055f;
            if (!started || ended || searchAt <= 0 || urgentCut) Match(c, !started || ended);
            started = true;
        }

        static float LocalSpeed(Clip c, int f)
        {
            int a = Math.Max(0, Math.Min(c.Length - 1, f - 2)), b = Math.Max(0, Math.Min(c.Length - 1, f + 2));
            return b > a ? Math.Max(0.5f, Vector2.Distance(c.Root[a], c.Root[b]) / (b - a) * MotionLibrary.Fps) : 1;
        }

        float easy;
        /// <summary>
        /// Standing still is never quite still: the weight goes slowly from one leg to the other and the shoulders with it.
        /// Everybody puts their feet down their own way, one a little ahead, turned out more or less.
        /// </summary>
        void Stance(Cue c, float dt)
        {
            easy += ((settledIn && act < 0.05f && tumble < 0.05f ? 1 : 0) - easy) * (1 - MathF.Exp(-dt * 3.5f));
            // Who was recorded standing shifts by himself. Some recordings are of a man who stands like a statue.
            statue += ((settledIn && library.Clips[clip].Speed < 0.03f ? 1 : 0) - statue) * (1 - MathF.Exp(-dt * 3.5f));
            float easy_ = easy; easy *= statue;
            if (easy < 0.02f) { easy = easy_; return; }
            float own = Scale * 997 + rest[footL].X * 731, a = MathF.Sin(own), b = MathF.Sin(own * 1.7f + 2);
            float over = MathF.Sin(c.Now * (0.42f + 0.1f * b) + own);
            over = MathF.Sign(over) * MathF.Pow(MathF.Abs(over), 0.5f);
            Vector3 l = Pose.Pos[footL], r = Pose.Pos[footR];
            l += new Vector3(-0.015f - 0.02f * a, 0, 0.055f * b - 0.035f) * easy;
            r += new Vector3(0.015f + 0.02f * a, 0, -0.055f * b - 0.035f) * easy;
            Pose.Hips += new Vector3(0.030f * over, tall - 0.004f * MathF.Abs(over), 0) * easy;
            Pose.World[0] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(Vector3.UnitZ, 0.045f * over * easy) * Pose.World[0]);
            Pose.Local[0] = Pose.World[0];
            Pose.Local[1] = Quaternion.Normalize(Quaternion.CreateFromYawPitchRoll(0.05f * a * easy, 0, -0.075f * over * easy) * Pose.Local[1]);
            Quaternion turnL = Pose.World[footL], turnR = Pose.World[footR];
            Pose.Solve(body, rest);
            for (int e = 0; e < 2; e++)
            {
                int foot = e == 0 ? footL : footR;
                Pose.Reach(body, rest, foot - 2, e == 0 ? l : r, 1);
                Pose.World[foot] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(Vector3.UnitY, (e == 0 ? -1 : 1) * (0.10f + 0.10f * a) * easy) * (e == 0 ? turnL : turnR));
                Pose.Refresh(body, rest, foot);
            }
            easy = easy_;
        }
        float statue;

        /// <summary>Somebody who stands about takes a small step now and then, and turns a little: the body goes along with that, and comes back when he walks off.</summary>
        void Wander(float dt)
        {
            Vector3 to = Vector3.Zero;
            if (settledIn && !staged && carried == null)
            {
                wandered *= MathF.Exp(-dt * 0.3f);
                Vector2 at = MotionLibrary.Along(library.Clips[clip], frame, out float turn) - MotionLibrary.Along(library.Clips[clip], idleFrom, out float from);
                turn -= from;
                at = MotionLibrary.Turn(at, from - wandered.Y);
                to = new Vector3(at.X * Scale, turn, at.Y * Scale) + wandered;
            }
            else wandered = Vector3.Zero;
            Vector3 gap = wander - to;
            Fade(ref gap, ref wanderSpeed, 5, dt);
            wander = to + gap;
            Vector2 go = MotionLibrary.Turn(new Vector2(wander.X, wander.Z), -Yaw);
            World += new Vector3(go.X, 0, go.Y);
            Yaw += wander.Y;
        }
        Vector3 wander, wanderSpeed, wandered;

        /// <summary>On a stretch of quiet standing, and not on whatever step he happened to stop in.</summary>
        bool settledIn, turnedRound;
        float idleFrom, since;
        int idleWay = 1, changes;
        /// <summary>Nothing is going on: he may put his hands on his hips or fold his arms. Asked for every frame.</summary>
        public bool AtEase;
        bool atEase, free;
        void Match(Cue c, bool must)
        {
            searchAt = 0.13f;
            if ((c.Tags & MotionLibrary.Idle) != 0 && c.Speed.Length() < (settledIn ? 0.55f : 0.35f) && Vector2.Distance(c.Ahead3, c.At) < (settledIn ? 0.4f : 0.25f) && MathF.Abs(Wrap(c.Yaw3 - c.Yaw)) < (settledIn ? 0.6f : 0.3f))
            {
                // Standing around: everybody has his own ways of it, and after a while another one.
                bool other = settledIn && (turnedRound && c.Calm || free && !atEase);
                turnedRound = false;
                if (!must && started && settledIn && !other) return;
                if (started) Blend(5, 9);
                // What he wandered off so far stays.
                wandered = settledIn ? wander : Vector3.Zero;
                int seed = rest.Length * 7 + (int)(Scale * 9973) + (int)(rest[footL].X * 73100) + changes++ * 31;
                free = atEase;
                clip = library.Stands(seed, atEase, Pose.Pos[footL], Pose.Pos[footR], other ? clip : -9, out int start);
                settledIn = true;
                frame = idleFrom = start;
                idleWay = 1;
                since = 0;
                return;
            }
            bool left = settledIn;
            settledIn = false;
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
            bool jump = library.Search(query, c.Tags, clip, (int)frame, out int k2, out int f2, c.Calm ? 1.2f : (c.Tags & (MotionLibrary.Defend | MotionLibrary.Dribble)) == 0 ? 0.35f : 0, since, cutUrgency);
            if (!jump && !must) return;
            if (started) { if (left) Blend(6.5f, 10.5f); else Blend(9f + 2.5f * cutUrgency, 12.5f + 5.5f * cutUrgency); }
            clip = k2;
            frame = f2;
            since = 0;
        }

        /// <summary>
        /// Starts the next motion from the pose and the speed the body has now. What it still differs from the new motion fades
        /// out like a spring at rest, so a limb never stops dead or turns round between two pictures.
        /// </summary>
        bool blend, odd;

        float overlaid, overlayFrame, layQuick = 9;
        Clip overlay;
        readonly Quaternion[] topped, laidBy;
        /// <summary>The arms and shoulders of a pass over whatever the legs do. One pass that runs into the next lets go of the first one first.</summary>
        void Lay(Clip c, float f, float want, float dt, float rate)
        {
            bool same = c != null && (overlaid < 0.02f || c == overlay && MathF.Abs(f - overlayFrame - dt * MotionLibrary.Fps * rate) < 1.5f);
            if (same) { overlay = c; overlayFrame = f; } else { want = 0; overlayFrame += dt * MotionLibrary.Fps * rate; }
            bool began = overlaid < 0.02f;
            overlaid += Math.Max(-layQuick * dt, Math.Min(layQuick * dt, want - overlaid));
            if (overlaid <= 0.001f || overlay == null) return;
            over.Sample(overlay, overlayFrame);
            for (int i = 2; i < Pose.Local.Length; i++)
            {
                if (i >= thighL && i < thighL + 4 || i >= thighR && i < thighR + 4) continue;
                Quaternion by = Quaternion.Conjugate(Pose.Local[i]) * over.Local[i];
                // Half a turn apart there are two ways there. It stays on the one it took, or an arm that swings below would jump from one to the other.
                if (began ? by.W < 0 : Quaternion.Dot(by, laidBy[i]) < 0) by = Quaternion.Negate(by);
                laidBy[i] = by;
                var axis = new Vector3(by.X, by.Y, by.Z);
                float n = axis.Length();
                if (n > 1e-5f) Pose.Local[i] = Quaternion.Normalize(Pose.Local[i] * Quaternion.CreateFromAxisAngle(axis / n, 2 * MathF.Atan2(n, by.W) * overlaid * (i == 2 ? 0.5f : 1)));
            }
            Array.Copy(Pose.Local, topped, topped.Length);
        }

        /// <summary>How quickly the arms and the back, and the hips and legs, inertialize into the new motion.</summary>
        void Blend(float arms = 12f, float legs = 13.5f) { blend = true; quickArms = arms; quickLegs = legs; }
        float quickArms = 12f, quickLegs = 13.5f;

        Clip source;
        float sourceFrame, sourceRate, lastDt, stood;
        void Shown(Clip c, float f, float r) { source = c; sourceFrame = f; sourceRate = r; }

        static Vector3 Turned(Quaternion q)
        {
            if (q.W < 0) q = Quaternion.Negate(q);
            var v = new Vector3(q.X, q.Y, q.Z);
            float n = v.Length();
            return n < 1e-6f ? v * 2 : v * (2 * MathF.Atan2(n, q.W) / n);
        }

        static Quaternion Turning(Vector3 v)
        {
            float n = v.Length();
            return n < 1e-6f ? Quaternion.Identity : Quaternion.CreateFromAxisAngle(v / n, n);
        }

        /// <summary>One step of a spring that comes to rest without swinging past, exact for any length of step.</summary>
        internal static void Fade(ref Vector3 x, ref Vector3 v, float quick, float dt)
        {
            Vector3 y = v + x * quick;
            float e = MathF.Exp(-quick * dt);
            x = (x + y * dt) * e;
            v = (v - y * (quick * dt)) * e;
        }

        static Vector3 Most(Vector3 v, float most) { float n = v.Length(); return n > most ? v * (most / n) : v; }

        void Settle(float dt)
        {
            if (blend)
            {
                // The new motion is joined from the place and with the speed he has, so a change of recording does not show.
                bool moving = !odd && stood > 0 && lastDt > 0.002f && dt > 0.002f && source != null;
                float back = dt * MotionLibrary.Fps * sourceRate;
                if (moving) old.Sample(source, sourceFrame - back);
                // Both are compared at the moment of the last picture, where the new motion was then: against where it is now, the gap would
                // be wrong by one picture of movement and every change of recording would show as a twitch.
                var then = moving ? old : Pose;
                for (int i = 0; i < slip.Length; i++)
                {
                    Quaternion gap = Quaternion.Conjugate(then.Local[i]) * shown[i];
                    slip[i] = Most(Turned(gap), 2.2f);
                    if (moving)
                    {
                        Vector3 had = Turned(Quaternion.Conjugate(shownBefore[i]) * shown[i]) / stood;
                        Vector3 goes = Turned(Quaternion.Conjugate(old.Local[i]) * Pose.Local[i]) / dt;
                        slipSpeed[i] = Most(had - Vector3.Transform(goes, Quaternion.Conjugate(Quaternion.Normalize(gap))), 8.5f);
                    }
                    else slipSpeed[i] = Vector3.Zero;
                }
                hipsSlip = Most(shownHips - then.Hips, 0.35f);
                hipsSlipSpeed = moving ? Most((shownHips - shownHipsBefore) / stood - (Pose.Hips - old.Hips) / dt, 2f) : Vector3.Zero;
                blend = odd = false;
            }
            float armRate = slow > 0 ? 7f : quickArms;
            float legRate = slow > 0 ? 8f : quickLegs;
            for (int i = 0; i < slip.Length; i++)
            {
                bool leg = i == 0 || i >= thighL && i < thighL + 4 || i >= thighR && i < thighR + 4;
                Fade(ref slip[i], ref slipSpeed[i], leg ? legRate : armRate, dt);
                Pose.Local[i] = Quaternion.Normalize(Pose.Local[i] * Turning(slip[i]));
                shownBefore[i] = shown[i];
                shown[i] = Pose.Local[i];
            }
            Fade(ref hipsSlip, ref hipsSlipSpeed, legRate, dt);
            Pose.Hips += hipsSlip;
            shownHipsBefore = shownHips;
            shownHips = Pose.Hips;
            stood = lastDt;
            lastDt = dt;
        }

        // ---- personal style ------------------------------------------------------

        /// <summary>
        /// What a move asks of the body, on top of the captured motion: how low he gets (metres), how far he bends forward,
        /// tips towards his right and turns his shoulders (radians), and how far one foot goes ahead of the other (1 a full
        /// step, minus for the left foot). Asked for afresh every frame; it eases in and out by itself.
        /// </summary>
        public float Crouch, Bend, Tip, Twist, Stagger, Kick;
        /// <summary>Mid-air knee tuck for dunks (0..1) and rim-hang pendulum weight (0..1). Reset every frame.</summary>
        public float DunkTuck, RimHang;
        /// <summary>Feet further apart than he would have them, 0 to 1: to hold his ground against somebody.</summary>
        public float Wide;
        /// <summary>How far he turns away from his heading, radians: towards the man he passes to.</summary>
        public float Aside;
        float aside;
        float crouch, bend, tip, twist, split, splitWay = 1, kick, wide;

        void Carve(float dt)
        {
            float k = 1 - MathF.Exp(-dt * 16);
            crouch += (Crouch - crouch) * k;
            bend += (Bend - bend) * k;
            tip += (Tip - tip) * k;
            twist += (Twist - twist) * k;
            split += (MathF.Abs(Stagger) - split) * k;
            kick += (Kick - kick) * k;
            wide += (Wide - wide) * (1 - MathF.Exp(-dt * 9));
            if (Stagger != 0 && split < 0.3f) splitWay = MathF.Sign(Stagger);
            Crouch = Bend = Tip = Twist = Stagger = Kick = Wide = 0;
            Pose.Hips.Y -= crouch;
            Pose.Hips.X += tip * 0.18f;
            Quaternion Turned(float share) => Quaternion.CreateFromAxisAngle(Vector3.UnitY, twist * share) * Quaternion.CreateFromAxisAngle(Vector3.UnitZ, -tip * share) * Quaternion.CreateFromAxisAngle(Vector3.UnitX, bend * share);
            Pose.Local[1] = Turned(0.55f) * Pose.Local[1];
            Pose.Local[2] = Turned(0.45f) * Pose.Local[2];
            if (kick > 0.01f)
            {
                // Legs drift forward together, one a little behind the other.
                Pose.Local[thighL] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, -kick * (Lefty ? 0.6f : 1)) * Pose.Local[thighL];
                Pose.Local[thighR] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, -kick * (Lefty ? 1 : 0.6f)) * Pose.Local[thighR];
            }
        }

        float breathPhase, exertion;
        /// <summary>
        /// Procedural exertion-coupled breathing: drives an asymmetric inhale/exhale cycle through the spine,
        /// ribcage (chest), and clavicles while counter-rotating the shoulders so hands stay steady on the ball.
        /// </summary>
        void Breathe(float energy, float speed, float dt, bool seated)
        {
            if (dt <= 1e-4f || tumble > 0.1f) return;
            float fatigue = energy > 0.01f ? Math.Max(0f, Math.Min(1f, (100f - energy) / 65f)) : 0f;
            float effort = Math.Max(fatigue, Math.Min(1f, speed / 7.5f) * 0.7f);
            if (seated) effort *= 0.65f;
            exertion += (effort - exertion) * (1f - MathF.Exp(-dt * (effort > exertion ? 2.2f : 0.55f)));
            // Resting ~14 breaths/min (0.24 Hz), heavy exertion ~45 breaths/min (0.75 Hz).
            float hz = 0.24f + 0.51f * exertion;
            breathPhase = (breathPhase + dt * hz) % 1f;
            float seed = ((Build & 15) * 0.173f + Scale * 3.17f) % 1f;
            float ph = (breathPhase + seed) % 1f;
            // Asymmetric cycle: sharper inhale (0..0.40), softer exhale (0.40..1.00).
            float wave = ph < 0.40f
                ? 0.5f - 0.5f * MathF.Cos(ph / 0.40f * MathF.PI)
                : 0.5f + 0.5f * MathF.Cos((ph - 0.40f) / 0.60f * MathF.PI);
            float breath = (wave - 0.5f) * 2f; // -1..+1
            float amp = (seated ? 0.85f : 1f) * (0.45f + 0.85f * exertion) * (1f - 0.5f * act);
            float chestPitch = -0.016f * amp * breath;
            float spinePitch = -0.010f * amp * breath;
            float clavLift = 0.022f * amp * (wave - 0.35f);
            // Fatigued dead-ball slump: slight forward lean when exhausted and at ease.
            float slump = !seated && atEase && exertion > 0.55f && !staged ? (exertion - 0.55f) * 0.22f : 0f;
            Vector3 rightAxis = Vector3.Transform(Vector3.UnitX, Pose.World[chest]);
            Unbend(1, rightAxis, spinePitch + slump * 0.55f);
            Unbend(chest, rightAxis, chestPitch + slump * 0.45f);
            if (clavicleL >= 0 && clavicleR >= 0)
            {
                Vector3 fwdAxis = Vector3.Transform(Vector3.UnitZ, Pose.World[chest]);
                Unbend(clavicleL, fwdAxis, -clavLift);
                Unbend(clavicleR, fwdAxis, clavLift);
                // Counter-rotate upper arms so hands holding the ball or resting on knees do not bob.
                Unbend(armL, fwdAxis, clavLift * 0.85f);
                Unbend(armR, fwdAxis, -clavLift * 0.85f);
            }
            Unbend(armL, rightAxis, -(spinePitch + chestPitch) * 0.8f);
            Unbend(armR, rightAxis, -(spinePitch + chestPitch) * 0.8f);
        }

        float dunkTuck, rimHang, hangSwing, hangSwingVel;
        /// <summary>
        /// Athletic mid-air dunk tuck and damped rim-hang pendulum swing for the legs when holding the breakaway rim.
        /// </summary>
        void DunkBody(Cue c, float dt)
        {
            float k = 1f - MathF.Exp(-dt * 14f);
            dunkTuck += (DunkTuck - dunkTuck) * k;
            rimHang += (RimHang - rimHang) * k;
            DunkTuck = RimHang = 0;
            if (rimHang > 0.05f)
            {
                // Seed forward pendulum velocity from horizontal takeoff speed on initial rim grab.
                if (MathF.Abs(hangSwing) < 0.01f && MathF.Abs(hangSwingVel) < 0.05f)
                    hangSwingVel = Math.Min(4.5f, 1.4f + c.Speed.Length() * 0.45f);
                for (float left = Math.Min(dt, 0.1f); left > 0; left -= 0.01f)
                {
                    float h = Math.Min(left, 0.01f);
                    hangSwingVel += (-hangSwing * 28f - hangSwingVel * 4.2f) * h;
                    hangSwing += hangSwingVel * h;
                }
                hangSwing = Math.Max(-0.55f, Math.Min(0.65f, hangSwing));
            }
            else
            {
                hangSwing *= MathF.Exp(-dt * 10f);
                hangSwingVel *= MathF.Exp(-dt * 10f);
            }
            if (dunkTuck > 0.01f || MathF.Abs(hangSwing) > 0.01f)
            {
                float thighFlex = -0.38f * dunkTuck - 0.55f * hangSwing * rimHang;
                float shinFlex = 0.62f * dunkTuck + 0.25f * MathF.Max(0f, -hangSwing) * rimHang;
                Pose.Local[thighL] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, thighFlex * (Lefty ? 0.85f : 1.05f)) * Pose.Local[thighL];
                Pose.Local[thighR] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, thighFlex * (Lefty ? 1.05f : 0.85f)) * Pose.Local[thighR];
                Pose.Local[thighL + 1] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, shinFlex) * Pose.Local[thighL + 1];
                Pose.Local[thighR + 1] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, shinFlex) * Pose.Local[thighR + 1];
            }
        }

        /// <summary>Soft anatomical limit on cumulative lumbar/thoracic bend so stacked procedural leans never over-arch the spine.</summary>
        void ClampSpine()
        {
            if (tumble > 0.05f) return;
            for (int b = 1; b <= 2; b++)
            {
                Quaternion q = Pose.Local[b];
                if (q.W < 0) q = Quaternion.Negate(q);
                float ang = 2f * MathF.Acos(Math.Min(1f, q.W));
                float maxAng = b == 1 ? 0.58f : 0.62f;
                if (ang > maxAng)
                {
                    float keep = Soft(ang, maxAng);
                    Pose.Local[b] = Quaternion.Slerp(Quaternion.Identity, q, keep / ang);
                }
            }
        }

        /// <summary>
        /// Scapulohumeral rhythm: elevates and slightly protracts the clavicle before 2-bone arm IK when reaching overhead
        /// or across the chest (shots, rebounds, blocks, dunks), eliminating pinched shoulder sockets.
        /// </summary>
        void LiftClavicle(int arm, Vector3 targetBody, float weight)
        {
            int clav = arm == armL ? clavicleL : clavicleR;
            if (clav < 0 || weight < 0.04f) return;
            Vector3 shoulder = Pose.Pos[arm];
            Vector3 to = targetBody - shoulder;
            float dist = to.Length();
            if (dist < 0.05f) return;
            Vector3 dirLocal = Vector3.Transform(to / dist, Quaternion.Conjugate(Pose.World[chest]));
            float side = arm == armL ? -1f : 1f;
            // Elevation ramps in above ~25 degrees of arm abduction/flexion.
            float high = Smooth((dirLocal.Y - 0.15f) / 0.85f);
            float forward = Math.Max(-0.5f, Math.Min(1f, dirLocal.Z)) * 0.10f;
            float lift = high * 0.24f * weight;
            if (lift < 0.003f && MathF.Abs(forward) < 0.005f) return;
            Quaternion qLift = Quaternion.CreateFromAxisAngle(Vector3.Transform(Vector3.UnitZ, Pose.World[chest]), side * lift);
            Quaternion qPro = Quaternion.CreateFromAxisAngle(Vector3.Transform(Vector3.UnitY, Pose.World[chest]), -side * forward * weight);
            Pose.World[clav] = Quaternion.Normalize(qPro * qLift * Pose.World[clav]);
            Pose.Refresh(body, rest, clav);
        }

        /// <summary>One foot ahead of the other with room between them, for a ball that goes through the legs.</summary>
        void Split()
        {
            if (wide > 0.02f)
                for (int foot = footL; ; foot = footR)
                {
                    Quaternion had = Pose.World[foot];
                    Vector3 at = Pose.Pos[foot];
                    float most = 0.34f, side = foot == footL ? -1 : 1, x = side * at.X;
                    Pose.Reach(body, rest, foot - 2, new Vector3(side * (x + Math.Max(0, most - x) * wide), at.Y, at.Z), 1);
                    Pose.World[foot] = had;
                    Pose.Refresh(body, rest, foot);
                    if (foot == footR) break;
                }
            if (split < 0.02f) return;
            for (int k = 0; k < 2; k++)
            {
                int foot = k == 0 ? footL : footR;
                float side = k == 0 ? -1 : 1;
                Vector3 to = new Vector3(side * 0.2f, rest[foot].Y, 0.3f * side * splitWay);
                Quaternion was = Pose.World[foot];
                Pose.Reach(body, rest, foot - 2, Vector3.Lerp(Pose.Pos[foot], to, split), 1);
                Pose.World[foot] = was;
                Pose.Refresh(body, rest, foot);
            }
        }

        // ---- finishing touches -------------------------------------------------

        void Tumble(Cue c, float dt)
        {
            float into = c.Now - c.ActStart;
            float want = c.Act == Act.Fall && !library.Has("FallBack") && into > 0 && into < c.ActLength ? Smooth(Math.Min(into / 0.35f, (c.ActLength - into) / 0.5f)) : 0;
            float stagger = c.Act == Act.Stumble && !library.Has("StumbleBack") && into > 0 && into < c.ActLength ? MathF.Sin(into / c.ActLength * MathF.PI) : 0;
            tumble += (want - tumble) * Math.Min(1, dt * 14);
            if (tumble < 0.01f && stagger < 0.01f) return;
            Pose.Local[0] = Quaternion.CreateFromAxisAngle(Vector3.UnitX, -1.25f * tumble - 0.35f * stagger) * Pose.Local[0];
            Pose.Hips.Y -= (Pose.Hips.Y - 0.2f) * tumble + 0.14f * stagger;
            Pose.Hips.Z -= 0.3f * tumble;
        }

        bool hasYaw;
        float lastYaw, pelvisYaw, pelvisYawVel, thoraxYaw, thoraxYawVel, turnLead;
        float stepSink, stepSinkVel, plantDrop, obliquity, obliquityVel, strideYaw;

        /// <summary>
        /// Cascades turning through the body instead of spinning as one rigid block: pelvis lags toward the
        /// stance foot while spine/thorax counter-rotate and anticipate the upcoming heading.
        /// </summary>
        void Cascade(Cue c, float dt)
        {
            float dYaw = hasYaw && dt > 1e-4f ? Wrap(Yaw - lastYaw) / dt : 0f;
            lastYaw = Yaw;
            hasYaw = true;
            dYaw = Math.Max(-8f, Math.Min(8f, dYaw));
            float free = (1f - 0.8f * act) * (tumble > 0.05f ? 0f : 1f) * (1f - sat);
            float wL = Smooth(stepL.Flat), wR = Smooth(stepR.Flat), wSum = wL + wR;
            float footPull = wSum > 0.05f ? (wL * stepL.Turn + wR * stepR.Turn) / Math.Max(1f, wSum) * 0.28f : 0f;
            float wantPelvis = Math.Max(-0.20f, Math.Min(0.20f, (-dYaw * 0.028f + footPull) * free));
            var pGap = new Vector3(pelvisYaw - wantPelvis, 0, 0);
            var pVel = new Vector3(pelvisYawVel, 0, 0);
            Fade(ref pGap, ref pVel, 11f, dt);
            pelvisYaw = Math.Max(-0.20f, Math.Min(0.20f, wantPelvis + pGap.X));
            pelvisYawVel = pVel.X;
            float wantThorax = Math.Max(-0.18f, Math.Min(0.18f, Wrap(c.Yaw1 - c.Yaw) * 0.35f * free));
            var tGap = new Vector3(thoraxYaw - wantThorax, 0, 0);
            var tVel = new Vector3(thoraxYawVel, 0, 0);
            Fade(ref tGap, ref tVel, 13f, dt);
            thoraxYaw = wantThorax + tGap.X;
            thoraxYawVel = tVel.X;
            turnLead = Wrap(c.Yaw2 - c.Yaw) * free;
            if (MathF.Abs(pelvisYaw) > 1e-4f) Unbend(0, Vector3.UnitY, pelvisYaw);
            float counter = -pelvisYaw + thoraxYaw;
            if (MathF.Abs(counter) > 1e-4f)
            {
                Unbend(1, Vector3.UnitY, counter * 0.45f);
                Unbend(chest, Vector3.UnitY, counter * 0.55f);
            }
        }

        /// <summary>Holds planted feet still on the floor, tilts/drops the pelvis to meet them naturally, and keeps soles out of the floor.</summary>
        void Plant(float dt, float cSpeed)
        {
            Vector3 l = Pose.Pos[footL], r = Pose.Pos[footR];
            if (dt > 0) { oldFootL = Vector3.Lerp(oldFootL, (l - lastL) / dt, 0.5f); oldFootR = Vector3.Lerp(oldFootR, (r - lastR) / dt, 0.5f); }
            lastL = l;
            lastR = r;
            bool ground = tumble < 0.05f && Lift < 0.02f && split < 0.25f;
            float floor = rest[footL].Y;
            // Soles are set level first, so that what is held on the floor is the sole as it is seen.
            Flatten(footL, Smooth(stepL.Flat), floor);
            Flatten(footR, Smooth(stepR.Flat), floor);
            PlanStep(footL, ground && (Pose.Contact & 1) != 0, ref stepL, stepR.Away, dt, out Vector3 targetL, out Quaternion turnL, out bool landL);
            PlanStep(footR, ground && (Pose.Contact & 2) != 0, ref stepR, stepL.Away, dt, out Vector3 targetR, out Quaternion turnR, out bool landR);
            // Step weight-acceptance spring-damper absorbs footstrike impact through the knees and hips.
            if (landL || landR)
            {
                float impact = Math.Min(0.45f, cSpeed * 0.04f + leanAngle * 0.35f) * (1f - sat);
                stepSinkVel -= impact * 0.30f;
                if (landL) obliquityVel -= impact * 0.32f;
                if (landR) obliquityVel += impact * 0.32f;
            }
            for (float left = Math.Min(dt, 0.1f); left > 0; left -= 0.01f)
            {
                float h = Math.Min(left, 0.01f);
                stepSinkVel += (-stepSink * 180f - stepSinkVel * 24f) * h;
                stepSink += stepSinkVel * h;
            }
            stepSink = Math.Max(-0.04f, Math.Min(0.008f, stepSink));
            Pose.Hips.Y += stepSink / Scale;
            if (ground)
            {
                Vector3 bL = ToBody(targetL), bR = ToBody(targetR);
                float lenL = (rest[footL - 1] - rest[footL - 2]).Length() + (rest[footL] - rest[footL - 1]).Length();
                float lenR = (rest[footR - 1] - rest[footR - 2]).Length() + (rest[footR] - rest[footR - 1]).Length();
                Vector3 hipL = Pose.Pos[thighL] + new Vector3(0, stepSink / Scale, 0);
                Vector3 hipR = Pose.Pos[thighR] + new Vector3(0, stepSink / Scale, 0);
                float reachL = lenL * 0.985f, reachR = lenR * 0.985f;
                float flatL = (hipL.X - bL.X) * (hipL.X - bL.X) + (hipL.Z - bL.Z) * (hipL.Z - bL.Z);
                float flatR = (hipR.X - bR.X) * (hipR.X - bR.X) + (hipR.Z - bR.Z) * (hipR.Z - bR.Z);
                float wL = Smooth(stepL.Flat), wR = Smooth(stepR.Flat);
                float dropL = Math.Max(0f, hipL.Y - (bL.Y + MathF.Sqrt(Math.Max(0f, reachL * reachL - flatL)))) * wL;
                float dropR = Math.Max(0f, hipR.Y - (bR.Y + MathF.Sqrt(Math.Max(0f, reachR * reachR - flatR)))) * wR;
                float needDrop = Math.Min(0.11f, Math.Max(dropL, dropR));
                plantDrop += (needDrop - plantDrop) * (1f - MathF.Exp(-dt * (needDrop > plantDrop ? 20f : 8f)));
                Pose.Hips.Y -= plantDrop;
                // Frontal hip obliquity and transverse stride swing so legs do not reach from a rigid horizontal bar.
                float distL = Vector3.Distance(hipL, bL), distR = Vector3.Distance(hipR, bR);
                float wantObl = (bR.Y - bL.Y) * 0.25f + (distL - distR) * 0.18f + (wL - wR) * 0.015f;
                wantObl = Math.Max(-0.055f, Math.Min(0.055f, wantObl));
                for (float left = Math.Min(dt, 0.1f); left > 0; left -= 0.01f)
                {
                    float h = Math.Min(left, 0.01f);
                    // Critically damped (c = 2 * sqrt(k) = 25.3 for k=160) so hips never oscillate or bob.
                    obliquityVel += ((wantObl - obliquity) * 160f - obliquityVel * 25.3f) * h;
                    obliquity += obliquityVel * h;
                }
                obliquity = Math.Max(-0.06f, Math.Min(0.06f, obliquity));
                float wantStride = Math.Max(-0.07f, Math.Min(0.07f, (bL.Z - bR.Z) * 0.12f)) * (1f - 0.7f * act);
                strideYaw += (wantStride - strideYaw) * (1f - MathF.Exp(-dt * 12f));
            }
            else
            {
                plantDrop *= MathF.Exp(-dt * 8f);
                obliquity *= MathF.Exp(-dt * 8f);
                obliquityVel *= MathF.Exp(-dt * 8f);
                strideYaw *= MathF.Exp(-dt * 8f);
            }
            Pose.Pos[0] = Pose.Hips;
            Pose.Refresh(body, rest, 0);
            if (MathF.Abs(obliquity) > 1e-4f || MathF.Abs(strideYaw) > 1e-4f)
            {
                Unbend(0, Vector3.UnitZ, obliquity);
                Unbend(0, Vector3.UnitY, strideYaw);
                Unbend(1, Vector3.UnitZ, -0.55f * obliquity);
                Unbend(chest, Vector3.UnitZ, -0.45f * obliquity);
                Unbend(1, Vector3.UnitY, -0.55f * strideYaw);
                Unbend(chest, Vector3.UnitY, -0.45f * strideYaw);
            }
            // Anti-levitation floor clamp: when grounded with no jump/lift, pull floating hips down so the lowest foot touches the court.
            if (ground && act < 0.08f && Lift < 0.01f)
            {
                float minFootY = Math.Min(Pose.Pos[footL].Y, Pose.Pos[footR].Y);
                if (minFootY > floor + 0.012f)
                {
                    float dropFloat = Math.Min(0.32f, minFootY - floor);
                    Pose.Hips.Y -= dropFloat;
                    Pose.Pos[0] = Pose.Hips;
                    Pose.Refresh(body, rest, 0);
                }
            }
            SolveLeg(footL, targetL, turnL);
            SolveLeg(footR, targetR, turnR);
            for (int k = 0; k < 2; k++)
            {
                int f = k == 0 ? footL : footR;
                if (tumble >= 0.05f || Pose.Pos[f].Y >= floor) continue;
                var level = Pose.World[f];
                Pose.Reach(body, rest, f - 2, new Vector3(Pose.Pos[f].X, floor, Pose.Pos[f].Z), 1);
                Pose.World[f] = level;
                Pose.Refresh(body, rest, f);
            }
        }
        Vector3 lastL, lastR;

        float tall;
        /// <summary>
        /// Somebody who just stands has all but straight legs. How much taller he can still get is measured where the feet
        /// ended up, and he grows into it slowly over the next frames.
        /// </summary>
        void Straighten(Cue c, float dt)
        {
            float room = -tall;
            if (easy > 0.2f && c.Low < 0.1f && (c.Tags & MotionLibrary.Idle) != 0)
            {
                room = 1;
                for (int foot = footL; ; foot = footR)
                {
                    Vector3 hip = Pose.Pos[foot - 2], at = Pose.Pos[foot];
                    float leg = ((rest[foot - 1] - rest[foot - 2]).Length() + (rest[foot] - rest[foot - 1]).Length()) * 0.995f;
                    float flat = (hip.X - at.X) * (hip.X - at.X) + (hip.Z - at.Z) * (hip.Z - at.Z);
                    room = Math.Min(room, MathF.Sqrt(Math.Max(0, leg * leg - flat)) - (hip.Y - at.Y));
                    if (foot == footR) break;
                }
                room -= crouch;
            }
            tall = Math.Max(0, Math.Min(0.08f, tall + room * (1 - MathF.Exp(-dt * 3))));
        }

        /// <summary>Sets a planted sole flat, from heel to toe and from side to side, unless the heel is already on its way up.</summary>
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
            // Nor does it stand on its outer or inner edge.
            Vector3 up = Vector3.Transform(Vector3.UnitY, Pose.World[f]), way = Vector3.Normalize(to);
            float edge = MathF.Atan2(Vector3.Dot(up, Vector3.Cross(Vector3.UnitY, way)), up.Y);
            Pose.World[f] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(way, edge * w) * Pose.World[f]);
            Pose.Refresh(body, rest, f);
        }

        /// <summary>A foot on the floor or on its way: where it stands, and how far it still is from where it should be.</summary>
        struct Step
        {
            public bool Live, Down, Away;
            public Vector3 Spot, Off, OffSpeed, Shown, Speed, Was;
            public float Flat, Arc, Clear, Face, Turn, Strike, PushOff;
        }

        float Heads(int foot) { Vector3 toe = Vector3.Transform(rest[foot + 1] - rest[foot], Pose.World[foot]); return MathF.Atan2(toe.X, toe.Z); }

        void PlanStep(int foot, bool planted, ref Step s, bool otherAway, float dt, out Vector3 target, out Quaternion turn, out bool landing)
        {
            // What stays put is the ball of the foot: the heel comes down after it and goes up before it.
            Vector3 toe = Vector3.Transform(rest[foot + 1] - rest[foot], Pose.World[foot]), now = ToWorld(Pose.Pos[foot] + new Vector3(toe.X, 0, toe.Z));
            if (!s.Live) s = new Step { Live = true, Down = planted, Spot = now, Shown = now, Was = now, Flat = planted ? 1 : 0, Face = Yaw + Heads(foot) };
            Vector3 speed = dt > 1e-4f ? (now - s.Was) / dt : Vector3.Zero;
            s.Was = now;
            float drift = Vector2.Distance(new Vector2(s.Spot.X, s.Spot.Z), new Vector2(now.X, now.Z)), left = new Vector2(s.Off.X, s.Off.Z).Length();
            bool down = s.Down;
            // Stride-aware release measured at the ankle so ball-of-foot length does not trigger false stance breaks.
            Vector3 hipWorld = ToWorld(Pose.Pos[foot - 2]);
            Vector3 ankleSpot = ToWorld(ToBody(s.Spot) - new Vector3(toe.X, 0, toe.Z));
            Vector3 rel = ToBody(ankleSpot) - Pose.Pos[foot - 2];
            float legLen = ((rest[foot - 1] - rest[foot - 2]).Length() + (rest[foot] - rest[foot - 1]).Length()) * Scale;
            bool crossed = foot == footL ? rel.X > 0.10f : rel.X < -0.10f;
            float maxDrift = settledIn && easy > 0.35f && !otherAway ? 0.045f : (crossed ? 0.16f : 0.22f) * Math.Max(0.95f, Scale);
            bool stretched = Vector3.Distance(hipWorld, ankleSpot) > legLen * (otherAway ? 1.05f : 1.02f);
            // Whoever has stopped brings the feet back under the hips, one and then the other, and does not stay in half a stride.
            if (down && (!planted || drift > maxDrift || stretched)) { down = false; s.Away = planted; }
            else if (!down && planted && (!s.Away || left < 0.025f)) { down = true; s.Away = false; }
            if (!planted) s.Away = false;
            const float Quick = 48;
            landing = down && !s.Down;
            if (down != s.Down)
            {
                // Lock planted foot tightly in world XZ with minimal runout (<=2.5cm) to prevent foot skating on cuts & pivots.
                if (down) s.Spot = s.Shown + Most(new Vector3(s.Speed.X, 0, s.Speed.Z) / Quick, 0.025f);
                // At few pictures a second the body has gone on since the last one, and the foot lands under it, not where it was.
                if (down && dt > 1 / 30f) s.Spot += new Vector3(speed.X, 0, speed.Z) * (dt - 1 / 30f);
                Vector3 to = down ? s.Spot : now - speed * dt;
                s.Off = s.Shown - to;
                s.OffSpeed = s.Speed - (down ? Vector3.Zero : Most(speed, 9));
                s.Off.Y = s.OffSpeed.Y = 0;
                s.Down = down;
            }
            Fade(ref s.Off, ref s.OffSpeed, down ? Quick : 20, dt);
            // A foot that has to catch up with the body steps there, lifted in a small arc, instead of sliding across the floor.
            s.Arc += ((s.Away ? Math.Min(0.09f, left * 0.45f) : 0) - s.Arc) * (1 - MathF.Exp(-dt * 16));
            s.Flat += ((down ? 1 : 0) - s.Flat) * (1 - MathF.Exp(-dt * 20));
            Vector3 at = (down ? s.Spot : now) + s.Off;
            // Down, it also keeps pointing where it was put down while the body turns over it, as far as a hip allows.
            float faces = Yaw + Heads(foot);
            if (down)
            {
                if (landing) s.Face = faces + s.Turn;
                s.Turn = Math.Max(-0.72f, Math.Min(0.72f, Wrap(s.Face - faces)));
                s.Face = faces + s.Turn;
            }
            else s.Turn *= MathF.Exp(-dt * 14);
            if (MathF.Abs(s.Turn) > 1e-4f) toe = Vector3.Transform(toe, Quaternion.CreateFromAxisAngle(Vector3.UnitY, s.Turn));
            // On its way it goes over the floor with heel and toe, not through the finish: the faster, the clearer, unless the stride lifts it anyway.
            float slides = dt > 1e-4f ? new Vector2(at.X - s.Shown.X, at.Z - s.Shown.Z).Length() / dt : 0;
            float high = now.Y - Lift - rest[foot].Y * Scale, low = Math.Min(high, high + (rest[foot].Y + toe.Y - rest[foot + 1].Y) * Scale);
            float clear = down || tumble > 0.05f ? 0 : Math.Max(0, Math.Min(0.035f, (slides - 0.2f) * 0.04f) - low);
            s.Clear += (Math.Min(0.08f, clear) - s.Clear) * (1 - MathF.Exp(-dt * 30));
            at.Y = now.Y + s.Arc + s.Clear;
            if (dt > 1e-4f) s.Speed = Most((at - s.Shown) / dt, 12);
            s.Shown = at;
            // Heel-strike dorsiflexion on touchdown and toe-off heel lift as the stance foot trails behind the hips.
            if (landing) s.Strike = Math.Min(1f, 0.3f + speed.Length() * 0.12f);
            else s.Strike *= MathF.Exp(-dt * 24f);
            float wantPush = down && !settledIn && rel.Z < -0.08f
                ? Smooth((drift - maxDrift * 0.45f) / Math.Max(0.04f, maxDrift * 0.55f)) * Smooth((-rel.Z - 0.08f) / 0.14f)
                : 0f;
            s.PushOff += (wantPush - s.PushOff) * (1f - MathF.Exp(-dt * 22f));
            float rollPitch = -0.14f * s.Strike + 0.24f * s.PushOff;
            // From here on it is the ankle. A leg that is too short for the stride lets the heel come up over the ball of the foot.
            turn = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(Vector3.UnitY, s.Turn) * Pose.World[foot]);
            if (MathF.Abs(rollPitch) > 0.003f && tumble < 0.05f)
            {
                Vector3 footRight = Vector3.Transform(Vector3.UnitX, turn);
                turn = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(footRight, rollPitch) * turn);
            }
            target = ToWorld(ToBody(at) - new Vector3(toe.X, 0, toe.Z) + new Vector3(0, 0.032f * s.PushOff, 0));
        }

        void SolveLeg(int foot, Vector3 at, Quaternion turn)
        {
            // Heel to the seat is as far as a leg folds.
            Vector3 hip = ToWorld(Pose.Pos[foot - 2]), below = at - hip;
            float near = 0.34f * Scale, far = below.Length();
            if (far < near) at -= new Vector3(0, near - far, 0);
            Pose.World[foot] = turn;
            Pose.Refresh(body, rest, foot);
            Pose.Reach(body, rest, foot - 2, ToBody(at), 1);
            Pose.World[foot] = turn;
            Pose.Refresh(body, rest, foot);
            float pushOff = foot == footL ? stepL.PushOff : stepR.PushOff;
            if (pushOff > 0.02f && tumble < 0.05f)
            {
                Pose.Local[foot + 1] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(Vector3.UnitX, -0.22f * pushOff) * Pose.Local[foot + 1]);
                Pose.Refresh(body, rest, foot + 1);
            }
        }

        /// <summary>A hand on its way to something: how much it is reaching, and how far it still is from what it reaches for.</summary>
        struct Grab
        {
            public float Have, HaveSpeed, Grip;
            public Vector3 At, Speed, Goal, GoalSpeed, Off, OffSpeed, Free, Stays, Pole;
            public Quaternion FreeTurn, Turned;
            public bool Fresh, Gripped, Holds;
            public Vector3 HeldSpeed;
            public Quaternion Held;
        }

        void Arms(float dt)
        {
            Arm(armL, fromL is Vector3 l ? From(l) : reachL, wantL, ref grabL, dt);
            Arm(armR, fromR is Vector3 r ? From(r) : reachR, wantR, ref grabR, dt);
            wantL = wantR = 0;
            greeting = false;
        }

        /// <summary>
        /// Takes a hand to where it is asked to be. It stays with whatever it follows, but when that suddenly is somewhere else
        /// the hand travels there from the place and the speed it has.
        /// </summary>
        void Arm(int arm, Vector3 target, float want, ref Grab g, float dt)
        {
            const float Quick = 24, Hardest = 150;
            Vector3 goal = want > 0 ? Outside(ToBody(target)) : g.Goal;       // nothing asked for: let go from where it is
            if (want > 0 && g.Have < 0.02f) { g.At = g.Goal = goal; g.Speed = g.GoalSpeed = g.Off = g.OffSpeed = Vector3.Zero; g.Fresh = true; }
            float had = g.Have, hadSpeed = g.HaveSpeed;
            var gap = new Vector3(g.Have - want, 0, 0);
            var close = new Vector3(g.HaveSpeed, 0, 0);
            Fade(ref gap, ref close, Quick, dt);
            g.Have = Math.Max(0, Math.Min(1, want + gap.X));
            g.HaveSpeed = close.X;
            // Two hands that meet are timed by the recording.
            if (greeting && arm == (play.Mirrored ? armL : armR))
            {
                var late = new Vector3(had - want, 0, 0);
                var closing = new Vector3(hadSpeed, 0, 0);
                Fade(ref late, ref closing, 45, dt);
                g.Have = Math.Max(0, Math.Min(1, want + late.X));
                g.HaveSpeed = closing.X;
                g.At = g.Goal = goal;
                g.Speed = g.GoalSpeed = g.Off = g.OffSpeed = Vector3.Zero;
                g.Fresh = true;
                Pose.Reach(body, rest, arm, g.At, g.Have);
                Elbow(arm, g.Have);
                return;
            }
            if (dt > 1e-4f)
            {
                Vector3 v = (goal - g.Goal) / dt;
                if (g.Fresh && v.Length() < 13) { g.OffSpeed = Most(g.Speed - v, 9); g.GoalSpeed = v; g.Fresh = false; }
                else if (g.Fresh || (v - g.GoalSpeed).Length() > Hardest * dt) { g.Off = g.At - goal + g.Speed * (dt * 0.8f); g.OffSpeed = Vector3.Zero; g.Fresh = true; }
                else g.GoalSpeed = v;
                Fade(ref g.Off, ref g.OffSpeed, 20, dt);
                g.Speed = Most((goal + g.Off - g.At) / dt, 12);
                g.At = goal + g.Off;
            }
            g.Goal = goal;
            Vector3 reachAt = Unfolded(arm, g.At);
            LiftClavicle(arm, reachAt, g.Have);
            Pose.Reach(body, rest, arm, reachAt, g.Have);
            Elbow(arm, g.Have);
        }

        /// <summary>A hand on its way past its own shoulder goes round the front of it: an arm folds no further than this.</summary>
        Vector3 Unfolded(int arm, Vector3 at)
        {
            const float Closest = 0.27f, Begins = 0.36f;
            Vector3 v = at - Pose.Pos[arm];
            float n = v.Length();
            if (n >= Begins) return at;
            float near = 1 - n / Begins;
            v += Vector3.Transform(new Vector3(arm == armL ? -0.06f : 0.06f, 0, 0.3f), Pose.World[chest]) * near;
            return Pose.Pos[arm] + Vector3.Normalize(v) * (Closest + (Begins - Closest) * n / Begins);
        }

        float gazeTurn, gazeTip, gazeOn;
        /// <summary>
        /// Eyes on something: the neck takes part of the turn and the head the rest. The turn is measured from the shoulders,
        /// so a step or a sway never throws it about, and it moves no faster than a person can. What is behind is let go of, gently.
        /// </summary>
        void Gaze(float dt)
        {
            const float Side = Turns, Ease = 5.5f, Fastest = 4.2f;
            float wantTurn = 0, wantTip = 0, wantOn = 0;
            Vector3 fwd = Vector3.Transform(Vector3.UnitZ, Pose.World[chest]);
            float shoulders = MathF.Atan2(fwd.X, fwd.Z);
            if (LookAt is Vector3 p)
            {
                Vector3 to = ToBody(p) - Pose.Pos[head];
                float flat = MathF.Sqrt(to.X * to.X + to.Z * to.Z);
                if (to.LengthSquared() > 0.04f)
                {
                    float turn = Wrap(MathF.Atan2(to.X, to.Z) - shoulders), far = MathF.Abs(turn);
                    wantOn = 1 - Math.Max(0, Math.Min(1, (far - 1.6f) / 0.8f));
                    wantTurn = Math.Max(-Side, Math.Min(Side, turn));
                    // Straight behind, left and right are the same: stay on the side the head is already on.
                    if (far > 1.9f && MathF.Abs(gazeTurn) > 0.1f) wantTurn = MathF.Sign(gazeTurn) * Side;
                    wantTip = Math.Max(-0.45f, Math.Min(sat > 0 ? 1.0f : 0.55f, -MathF.Atan2(to.Y, Math.Max(flat, 0.2f))));
                }
            }
            else if (MathF.Abs(turnLead) > 0.03f)
            {
                wantTurn = Math.Max(-0.55f, Math.Min(0.55f, turnLead * 0.65f));
                wantOn = Smooth((MathF.Abs(turnLead) - 0.03f) / 0.15f) * 0.8f;
            }
            float Toward(float at, float want) => at + Math.Max(-Fastest * dt, Math.Min(Fastest * dt, (want - at) * (1 - MathF.Exp(-dt * Ease))));
            gazeOn = Toward(gazeOn, wantOn);
            gazeTurn = Toward(gazeTurn, wantTurn);
            gazeTip = Toward(gazeTip, wantTip);
            Nape(dt);
            if (gazeOn < 0.005f) { Carry(); return; }
            // Where the head should face, against where the captured motion already has it.
            Vector3 nose = Vector3.Transform(Vector3.UnitZ, Pose.World[head]);
            float has = Wrap(MathF.Atan2(nose.X, nose.Z) - shoulders), tips = -MathF.Atan2(nose.Y, MathF.Sqrt(nose.X * nose.X + nose.Z * nose.Z));
            float yaw = (gazeTurn - Math.Max(-1.2f, Math.Min(1.2f, has))) * gazeOn, tip = (gazeTip - tips) * gazeOn * 0.85f;
            float face = shoulders + has + yaw;
            Vector3 side = new Vector3(MathF.Cos(face), 0, -MathF.Sin(face));
            Pose.World[head] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(side, tip) * Quaternion.CreateFromAxisAngle(Vector3.UnitY, yaw) * Pose.World[head]);
            Carry();
        }

        Quaternion crown = Quaternion.Identity;
        bool settled;

        /// <summary>The head as the capture had it, without the shakes, and a cocked head comes nearly level.</summary>
        void Nape(float dt)
        {
            if (act < 0.5f && tumble < 0.05f)
            {
                Vector3 ear = Vector3.Transform(Vector3.UnitX, Pose.World[head]), nose = Vector3.Transform(Vector3.UnitZ, Pose.World[head]);
                float cocked = -0.8f * MathF.Asin(Math.Max(-1, Math.Min(1, ear.Y)));
                Pose.World[head] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(nose, cocked) * Pose.World[head]);
            }
            Quaternion trunk = Pose.World[chest];
            crown = Quaternion.Slerp(crown, Quaternion.Conjugate(trunk) * Pose.World[head], settled ? 1 - MathF.Exp(-dt * 12) : 1);
            settled = true;
            Pose.World[head] = Quaternion.Normalize(trunk * crown);
        }

        // How far a head goes from the shoulders before the back has to help, in radians: up, down, to a side, and tilted.
        const float Up = 0.42f, Down = 0.52f, Turns = 0.87f, Tilts = 0.22f;
        float raise, missing;

        /// <summary>
        /// Puts the neck between the shoulders and the head. The recorded motion has a joint of its own there, made for another
        /// skeleton, that folds back while the head folds forward; it is not used. The neck takes half of whatever the head
        /// does, as seven real bones share it, and the head goes no further than a neck allows.
        /// </summary>
        void Carry()
        {
            Quaternion trunk = Pose.World[chest], skull = Quaternion.Conjugate(trunk) * Pose.World[head];
            Vector3 nose = Vector3.Transform(Vector3.UnitZ, skull), ear = Vector3.Transform(Vector3.UnitX, skull);
            float yaw = MathF.Atan2(nose.X, nose.Z), pitch = -MathF.Asin(Math.Max(-1, Math.Min(1, nose.Y)));
            Vector3 level = new Vector3(MathF.Cos(yaw), 0, -MathF.Sin(yaw)), crownward = Vector3.Cross(nose, level);
            float roll = MathF.Atan2(Vector3.Dot(ear, crownward), Vector3.Dot(ear, level));
            missing = -pitch - Up;
            float limit = tumble > 0.05f ? 1.4f : 1;
            yaw = Math.Max(-Turns * limit, Math.Min(Turns * limit, yaw));
            pitch = Math.Max(-Up * limit, Math.Min(Down * limit, pitch));
            roll = Math.Max(-Tilts * limit, Math.Min(Tilts * limit, roll));
            Quaternion Part(float share) => Quaternion.CreateFromAxisAngle(Vector3.UnitY, yaw * share) * Quaternion.CreateFromAxisAngle(Vector3.UnitX, pitch * share) * Quaternion.CreateFromAxisAngle(Vector3.UnitZ, roll * share);
            Pose.World[neck] = Quaternion.Normalize(trunk * Part(0.5f));
            Pose.Refresh(body, rest, neck);
            Pose.World[head] = Quaternion.Normalize(trunk * Part(1));
            Pose.Refresh(body, rest, head);
        }

        /// <summary>Whoever looks up from a crouch lifts the chest: what the neck cannot do comes out of the back. The arms hang as they did.</summary>
        void Raise(float dt)
        {
            float want = tumble > 0.05f ? 0 : Math.Max(0, Math.Min(0.6f, raise + missing));
            raise += (want - raise) * (1 - MathF.Exp(-dt * 6));
            missing = 0;
            if (raise < 0.005f) return;
            Vector3 side = Vector3.Transform(-Vector3.UnitX, Pose.World[chest]);
            Unbend(1, side, raise * 0.5f);
            Unbend(chest, side, raise * 0.5f);
            Unbend(armL, side, -raise * 0.75f);
            Unbend(armR, side, -raise * 0.75f);
        }
        static float Wrap(float a) { a %= 2 * MathF.PI; return a > MathF.PI ? a - 2 * MathF.PI : a < -MathF.PI ? a + 2 * MathF.PI : a; }
    }
}
