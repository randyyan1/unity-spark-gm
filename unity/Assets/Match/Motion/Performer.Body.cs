using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>What makes a captured pose look like a person at ease in his own body: posture, wrists and hands.</summary>
    public sealed partial class Performer
    {
        // ---- posture -----------------------------------------------------------

        float straight = 1, mayLean = 0.1f, sink = 0.03f, raised, risen;

        /// <summary>
        /// The capture was made by people playing in a small room, so they stoop and shuffle even when they only stand or
        /// jog. This brings the chest back over the hips and lets the legs straighten, as far as what he is doing allows,
        /// with the feet left exactly where they are.
        /// </summary>
        void Posture(Cue c, bool special, float dt)
        {
            float speed = c.Speed.Length(), k = 1 - MathF.Exp(-dt * 7), lean, drop;
            if ((c.Tags & MotionLibrary.Dribble) != 0) { lean = 0.2f + Math.Min(0.1f, speed * 0.015f); drop = 0.1f; }
            else if ((c.Tags & MotionLibrary.Defend) != 0) { lean = 0.14f + 0.2f * c.Low; drop = 0.05f + 0.13f * c.Low; }
            else if ((c.Tags & MotionLibrary.Idle) != 0) { lean = 0.05f + 0.1f * c.Low; drop = 0.012f + 0.07f * c.Low; }
            else if ((c.Tags & MotionLibrary.Walk) != 0) { lean = 0.06f; drop = 0.012f + 0.01f * speed; }
            else { lean = 0.07f + Math.Min(0.17f, speed * 0.024f); drop = 0.035f + Math.Min(0.035f, speed * 0.006f) + 0.03f * c.Low; }
            if (!started) k = 1;
            straight += ((special || tumble > 0.05f ? 0 : 1) - straight) * k;
            mayLean += (lean - mayLean) * k;
            sink += (drop - sink) * k;
            // Slowly, so the rise and fall of every stride stays.
            // A defender near the ball also sits down into his stance when the recording stands taller than that.
            float deepest = (c.Tags & MotionLibrary.Defend) != 0 ? -0.16f * c.Low : 0f;
            float higher = Math.Max(deepest, Math.Min(0.17f, rest[0].Y - sink - Pose.Hips.Y));
            if (higher > 0f) higher *= 1f - Smooth(brakeDrop / (0.06f * Scale));
            raised = started ? raised + (higher - raised) * (1 - MathF.Exp(-dt * 4)) : higher;
            if (straight < 0.01f) return;

            Vector3 l = Pose.Pos[footL], r = Pose.Pos[footR];
            Quaternion turnL = Pose.World[footL], turnR = Pose.World[footR];
            float balA = leanAngle * 0.35f;
            Vector3 balanceUp = Vector3.Normalize(new Vector3(leanDir.X * MathF.Sin(balA), MathF.Cos(balA), leanDir.Y * MathF.Sin(balA)));
            Vector3 up = Vector3.Transform(Vector3.UnitY, Pose.World[chest]), side = Vector3.Cross(up, balanceUp);
            float n = side.Length(), over = MathF.Atan2(n, Vector3.Dot(up, balanceUp)) - mayLean;
            if (over > 0 && n > 1e-3f)
            {
                side /= n;
                over *= 0.9f * straight;
                Unbend(0, side, over * 0.45f);
                Unbend(1, side, over * 0.3f);
                Unbend(2, side, over * 0.25f);
                // Arms hang from the shoulders, so they stay down instead of coming up with the chest.
                Unbend(armL, side, -over * 0.75f);
                Unbend(armR, side, -over * 0.75f);
            }
            float lift = raised * straight;
            for (int e = 0; e < 2; e++)
            {
                if ((Pose.Contact & (1 << e)) == 0) continue;
                int foot = e == 0 ? footL : footR;
                Vector3 hip = Pose.Pos[foot - 2], at = e == 0 ? l : r;
                float leg = ((rest[foot - 1] - rest[foot - 2]).Length() + (rest[foot] - rest[foot - 1]).Length()) * 0.992f;
                float flat = (hip.X - at.X) * (hip.X - at.X) + (hip.Z - at.Z) * (hip.Z - at.Z);
                lift = Math.Min(lift, at.Y + MathF.Sqrt(Math.Max(0, leg * leg - flat)) - hip.Y);
            }
            // A foot that comes down or leaves changes how far that is; the hips take a few pictures to follow.
            if (raised >= 0) lift = Math.Max(0, lift);
            risen = started ? risen + (lift - risen) * (1 - MathF.Exp(-dt * 13)) : lift;
            Pose.Hips.Y += risen;
            Pose.Solve(body, rest);
            for (int e = 0; e < 2; e++)
            {
                int foot = e == 0 ? footL : footR;
                Pose.Reach(body, rest, foot - 2, e == 0 ? l : r, 1);
                Pose.World[foot] = e == 0 ? turnL : turnR;
                Pose.Refresh(body, rest, foot);
            }
        }

        void Unbend(int bone, Vector3 axis, float angle)
        {
            Pose.World[bone] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(axis, angle) * Pose.World[bone]);
            Pose.Refresh(body, rest, bone);
        }

        /// <summary>
        /// Swings the elbow of a reaching arm to where elbows go: down and a little out and back with the hand low, and under
        /// the hand and ahead when it is up. Shoulder and hand stay where they are.
        /// </summary>
        void Elbow(int arm, float weight)
        {
            ref float side = ref sides[arm == armL ? 0 : 1];
            if (weight < 0.02f) { side = 0; return; }
            Vector3 a = Pose.Pos[arm], b = Pose.Pos[arm + 1], c = Pose.Pos[arm + 2], line = c - a;
            if (line.LengthSquared() < 1e-4f) return;
            line = Vector3.Normalize(line);
            float high = Smooth((c.Y - a.Y + 0.25f) / 0.5f);
            var trunk = Pose.World[chest];
            Vector3 out_ = new Vector3(arm == armL ? -1 : 1, 0, 0), pole = Vector3.Transform(Vector3.Lerp(out_ * 0.45f + new Vector3(0, -1, -0.45f), out_ * 0.4f + new Vector3(0, -0.7f, 0.5f), high), trunk);
            // A hand that crosses to the other side brings its elbow round in front of the body, not through it.
            Vector3 reach = Vector3.Transform(c - Pose.Pos[chest], Quaternion.Conjugate(trunk));
            float across = Smooth(((arm == armL ? reach.X : -reach.X) + 0.03f) / 0.12f) * (1 - high);
            pole = Vector3.Lerp(pole, Vector3.Transform(out_ * 0.9f + new Vector3(0, -0.55f, 0.55f), trunk), across);
            Vector3 has = b - a - line * Vector3.Dot(b - a, line), want = pole - line * Vector3.Dot(pole, line);
            if (has.LengthSquared() < 1e-5f || want.LengthSquared() < 1e-3f) return;
            float angle = MathF.Atan2(Vector3.Dot(Vector3.Cross(has, want), line), Vector3.Dot(has, want));
            // Half a turn off, both ways round are as good: it stays with the one it took.
            if (MathF.Abs(side) > 1.5f && angle * side < 0 && MathF.Abs(angle) > 1.8f) angle += MathF.Sign(side) * 2 * MathF.PI;
            side = angle;
            // Only as far as it is wrong: an elbow anywhere near is left as it was captured.
            float off = Math.Max(0, MathF.Abs(angle) - 0.35f) * MathF.Sign(angle);
            // On an arm that is nearly straight there is no telling which way the elbow points.
            off *= Smooth(has.Length() / 0.08f);
            if (off != 0) Swing(arm, line, off * weight);
        }

        readonly float[] sides = new float[2];

        /// <summary>Turns the elbow about the line from shoulder to hand, which both stay where they are.</summary>
        void Swing(int arm, Vector3 line, float angle)
        {
            var turn = Quaternion.CreateFromAxisAngle(line, angle);
            Quaternion hand = Pose.World[arm + 2], fore = Pose.World[arm + 1];
            Pose.World[arm] = Quaternion.Normalize(turn * Pose.World[arm]);
            Pose.Refresh(body, rest, arm);
            Pose.World[arm + 1] = Quaternion.Normalize(turn * fore);
            Pose.Refresh(body, rest, arm + 1);
            Pose.World[arm + 2] = hand;
            Pose.Refresh(body, rest, arm + 2);
        }

        /// <summary>An elbow follows from where it was: on a stretched arm it would otherwise flip from one side to the other.</summary>
        void Steer(int arm, ref Vector3 pole, float busy, float dt)
        {
            Vector3 a = Pose.Pos[arm], line = Pose.Pos[arm + 2] - a, to = Pose.Pos[arm + 1] - a;
            if (line.LengthSquared() < 1e-4f) return;
            line = Vector3.Normalize(line);
            to -= line * Vector3.Dot(to, line);
            Vector3 had = pole - line * Vector3.Dot(pole, line);
            float bent = to.Length();
            if (pole == Vector3.Zero || had.LengthSquared() < 1e-4f || bent < 1e-4f) { if (bent > 0.02f) pole = to / bent; return; }
            had = Vector3.Normalize(had);
            float angle = MathF.Atan2(Vector3.Dot(Vector3.Cross(to, had), line), Vector3.Dot(to, had));
            float stay = MathF.Exp(-dt * (45 - 29 * busy) * Smooth(bent / 0.07f)), turn = angle * stay, most = 16 * dt;
            // Never faster than an elbow can swing.
            if (MathF.Abs(angle - turn) > most) turn = angle - MathF.Sign(angle) * most;
            Swing(arm, line, turn);
            pole = Vector3.Transform(to / bent, Quaternion.CreateFromAxisAngle(line, turn));
        }

        /// <summary>One bone of an arm, or a foot, as it was asked for in the last two pictures, and what it still lacks of it.</summary>
        struct Asked { public Quaternion Now, Before; public Vector3 Gap, Closing; public bool Jumped; }
        readonly Asked[] asked = new Asked[8];
        int steadied;

        /// <summary>
        /// The last word on the arms and the feet. Whatever asked for it, an arm cannot be somewhere else from one picture to the next: where it
        /// would jump off the way it was moving, it carries on and joins the new way within a tenth of a second or two.
        /// </summary>
        void Steady(float dt)
        {
            if (dt < 0.002f) return;
            if (steadied < 3) steadied++;
            float pace = lastStep > 0 ? dt / lastStep : 1;
            for (int k = 0; k < 8; k++)
            {
                int bone = k == 6 ? footL : k == 7 ? footR : (k < 3 ? armL : armR) + k % 3;
                ref var s = ref asked[k];
                Quaternion now = Pose.Local[bone];
                if (steadied < 3) { s.Before = steadied == 1 ? now : s.Now; s.Now = now; s.Gap = s.Closing = Vector3.Zero; s.Jumped = false; continue; }
                Vector3 was = Turned(Quaternion.Conjugate(s.Before) * s.Now) * pace, turns = Turned(Quaternion.Conjugate(s.Now) * now);
                Vector3 jump = turns - was;
                float most = Math.Max(0.16f, Math.Min(0.32f, 16 * dt));
                // A hand on the ball goes with the ball.
                ref var g = ref (k < 3 ? ref grabL : ref grabR);
                // Right after a jump there is no telling how fast the arm is meant to go: that shows in the next picture.
                if (s.Jumped) { was = turns.Length() < 0.3f ? turns : Vector3.Zero; jump = turns - was; }
                s.Jumped = false;
                if (jump.Length() > most && (k == 6 ? !stepL.Down : k == 7 ? !stepR.Down : g.Grip < 0.01f && g.Stays.LengthSquared() < 0.0004f))
                {
                    // Seen from the new way, he still is where the old one would have taken him.
                    Quaternion had = Quaternion.Normalize(s.Now * Turning(Most(was, 0.35f)) * Turning(s.Gap));
                    s.Gap = Turned(Quaternion.Conjugate(now) * had);
                    s.Closing = Vector3.Zero;
                    s.Jumped = true;
                }
                Fade(ref s.Gap, ref s.Closing, 22, dt);
                s.Before = s.Now;
                s.Now = now;
                if (s.Gap.LengthSquared() > 1e-8f) Pose.Local[bone] = Quaternion.Normalize(now * Turning(s.Gap));
            }
            lastStep = dt;
            Pose.World[armL] = Quaternion.Normalize(Pose.World[body.Parents[armL]] * Pose.Local[armL]);
            Pose.Refresh(body, rest, armL);
            Pose.World[armR] = Quaternion.Normalize(Pose.World[body.Parents[armR]] * Pose.Local[armR]);
            Pose.Refresh(body, rest, armR);
            for (int foot = footL; ; foot = footR)
            {
                Pose.World[foot] = Quaternion.Normalize(Pose.World[foot - 1] * Pose.Local[foot]);
                Pose.Refresh(body, rest, foot);
                if (foot == footR) break;
            }
        }
        float lastStep;

        // ---- hands -------------------------------------------------------------

        HandShape shapeL = HandShape.Loose, shapeR = HandShape.Loose, askL, askR;
        bool askedL, askedR;
        Hands.Frame palmL, palmR;
        int tipsL, tipsR, littleL, littleR, indexL, indexR, ringL, ringR, thumbTipL, thumbTipR;

        /// <summary>Ask for a hand to be held in some way this frame. Without asking, it hangs loose.</summary>
        public void Shape(bool shootingHand, HandShape s)
        {
            if (shootingHand != Lefty) { askR = s; askedR = true; } else { askL = s; askedL = true; }
        }

        Vector3? faceL, faceR;
        /// <summary>Which way a palm looks this frame, in the world. The forearm turns with it, as far as one can.</summary>
        public void Face(bool shootingHand, Vector3 way) { if (shootingHand != Lefty) faceR = way; else faceL = way; }

        void Roll(int hand, in Hands.Frame f, Vector3 way, float weight)
        {
            Vector3 along = Vector3.Normalize(Pose.Pos[hand] - Pose.Pos[hand - 1]), now = Vector3.Transform(f.Out, Pose.World[hand]);
            now -= along * Vector3.Dot(now, along);
            way -= along * Vector3.Dot(way, along);
            if (now.LengthSquared() < 1e-3f || way.LengthSquared() < 0.02f) return;
            float turn = MathF.Atan2(Vector3.Dot(Vector3.Cross(now, way), along), Vector3.Dot(now, way));
            Pose.World[hand] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(along, turn * weight) * Pose.World[hand]);
            Pose.Refresh(body, rest, hand);
            Forearm(hand);
        }

        float followL, followR;
        /// <summary>The wrist broken over after a shot, fingers pointing down at the rim.</summary>
        public void Follow(bool shootingHand, float weight)
        {
            if (shootingHand != Lefty) followR = weight; else followL = weight;
            Shape(shootingHand, HandShape.Mix(HandShape.Loose, HandShape.Follow, weight));
        }

        void Break(int hand, in Hands.Frame f, float weight)
        {
            Vector3 down = Vector3.Normalize(new Vector3(0, -0.3f, 0.95f)), palm = Vector3.Normalize(new Vector3(0, -0.95f, -0.3f));
            var turn = Quaternion.Normalize(Frame(down, palm) * Quaternion.Conjugate(Frame(f.Along, f.Out)));
            if (Quaternion.Dot(turn, Pose.World[hand]) < 0) turn = Quaternion.Negate(turn);
            Pose.World[hand] = Quaternion.Normalize(Quaternion.Slerp(Pose.World[hand], turn, weight));
            Pose.Refresh(body, rest, hand);
            Forearm(hand);
        }

        float fingerClock;

        void Fingers(HandShape usual, float dt)
        {
            fingerClock += dt;
            float k = 1 - MathF.Exp(-dt * 14);
            shapeL = HandShape.Mix(shapeL, askedL ? askL : usual, k);
            shapeR = HandShape.Mix(shapeR, askedR ? askR : usual, k);
            askedL = askedR = false;
            for (int e = 0; e < 2; e++)
            {
                int hand = e == 0 ? handL : handR;
                Wrist(hand);
                var way = e == 0 ? faceL : faceR;
                if (way is Vector3 to) Roll(hand, e == 0 ? palmL : palmR, Vector3.Transform(to, Quaternion.CreateFromAxisAngle(Vector3.UnitY, -Yaw)), 0.95f * (e == 0 ? grabL.Have : grabR.Have));
                float follow = e == 0 ? followL : followR;
                if (follow > 0.01f) Break(hand, e == 0 ? palmL : palmR, follow);
                Curl(hand, e == 0 ? tipsL : tipsR, e == 0 ? palmL : palmR, e == 0 ? shapeL : shapeR);
            }
            followL = followR = 0;
            faceL = faceR = null;
        }

        void Curl(int hand, int tips, in Hands.Frame f, HandShape s)
        {
            bool isLeft = hand == handL;
            float grip = isLeft ? grabL.Have : grabR.Have;
            // Suppress idle micro-motion when gripping the ball so fingers stay planted on the leather instead of twitching.
            float free = MathF.Max(0.03f, 1f - grip * 0.96f);
            float seed = (isLeft ? 0f : 2.31f) + (Build & 15) * 0.83f;
            float t = fingerClock;
            // Aperiodic golden-ratio harmonics + quiet dwell envelope for organic human finger micro-motion.
            float dwell = 0.55f + 0.45f * MathF.Sin(t * 0.41f + seed * 0.5f);
            float Wave(float lag) => (MathF.Sin(t * 1.45f + seed + lag) * 0.52f + MathF.Sin(t * 0.896f + seed * 1.3f + lag * 0.7f) * 0.33f + MathF.Sin(t * 0.537f + seed * 0.7f + lag * 1.1f) * 0.15f) * dwell;

            float wKnuckle = Wave(0f) * 0.11f * free;
            float wIdx = Wave(0.00f) * 0.16f * free;
            float wMid = Wave(0.24f) * 0.18f * free;
            float wRng = Wave(0.51f) * 0.21f * free;
            float wPnk = Wave(0.82f) * 0.25f * free;

            Vector3 curlAxis = Vector3.Cross(f.Along, f.Out);
            Vector3 splayAxis = f.Out;
            // Natural finger splay when opening the hand or cupping the basketball.
            float spread = MathF.Max(0f, s.Thumb * 0.11f) * (1f - MathF.Min(1f, s.Knuckles * 0.85f));
            bool pointing = s.Knuckles > 0.75f && s.Tips > 0.95f && s.Thumb > -0.55f;

            Pose.Local[hand + 1] = Quaternion.CreateFromAxisAngle(curlAxis, MathF.Max(0f, s.Knuckles + wKnuckle));
            // Anatomical cascade: Index is straightest, Middle baseline, Ring +12%, Little +26% with natural lateral splay.
            int idxB = isLeft ? indexL : indexR;
            int rngB = isLeft ? ringL : ringR;
            int pnkB = isLeft ? littleL : littleR;
            int thTipB = isLeft ? thumbTipL : thumbTipR;

            float idxCurl = pointing ? 0.10f + wIdx * 0.3f : MathF.Max(0.02f, s.Tips * 0.86f + wIdx);
            float midCurl = MathF.Max(0.02f, s.Tips * 1.00f + wMid);
            float rngCurl = MathF.Max(0.02f, s.Tips * 1.13f + wRng);
            float pnkCurl = MathF.Max(0.02f, s.Tips * 1.28f + wPnk);

            if (idxB >= 0) Pose.Local[idxB] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(splayAxis, spread * 1.15f) * Quaternion.CreateFromAxisAngle(curlAxis, idxCurl));
            Pose.Local[tips] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(splayAxis, spread * 0.20f) * Quaternion.CreateFromAxisAngle(curlAxis, midCurl));
            if (rngB >= 0) Pose.Local[rngB] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(splayAxis, -spread * 0.45f) * Quaternion.CreateFromAxisAngle(curlAxis, rngCurl));
            if (pnkB >= 0) Pose.Local[pnkB] = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(splayAxis, -spread * 1.10f) * Quaternion.CreateFromAxisAngle(curlAxis, pnkCurl));

            float thumbSwing = Math.Max(-1f, Math.Min(1f, s.Thumb + Wave(1.15f) * 0.14f * free));
            Vector3 beside = new Vector3(0.86f, 0.26f, 0.44f);
            Vector3 to = thumbSwing < 0
                ? Vector3.Lerp(beside, new Vector3(0.42f, -0.5f, 0.76f), -thumbSwing)
                : Vector3.Lerp(beside, new Vector3(0.62f, 0.72f, 0.3f), thumbSwing);
            Pose.Local[tips + 1] = Bm.Match.Pose.Between(f.Thumb, Vector3.Normalize(f.Along * to.X + f.Across * to.Y + f.Out * to.Z));
            // Distal thumb IP joint flexes naturally when gripping, making a fist, or holding a ball.
            if (thTipB >= 0)
            {
                float thumbIpBend = MathF.Max(0.04f, (thumbSwing < 0 ? 0.52f * -thumbSwing : 0.24f * thumbSwing) + s.Knuckles * 0.22f + Wave(1.45f) * 0.08f * free);
                Vector3 thumbAxis = Vector3.Normalize(Vector3.Cross(f.Thumb, f.Out));
                Pose.Local[thTipB] = Quaternion.CreateFromAxisAngle(thumbAxis, thumbIpBend);
            }
            Pose.Refresh(body, rest, hand);
        }

        /// <summary>
        /// A wrist only bends so far, and a hand is turned by the whole forearm. Captured hands have too few markers to know
        /// that, so what is past a natural bend is taken out and half of the turn is given to the forearm.
        /// </summary>
        void Wrist(int hand)
        {
            int fore = hand - 1;
            Vector3 along = Vector3.Normalize(rest[hand] - rest[fore]);
            Quaternion q = Pose.Local[hand];
            if (q.W < 0) q = Quaternion.Negate(q);
            float d = q.X * along.X + q.Y * along.Y + q.Z * along.Z, turn = Wrap(2 * MathF.Atan2(d, q.W));
            Quaternion twist = Quaternion.CreateFromAxisAngle(along, turn), swing = Quaternion.Normalize(q * Quaternion.Conjugate(twist));
            float bend = 2 * MathF.Acos(Math.Min(1, MathF.Abs(swing.W)));
            const float Most = 0.6f;
            if (bend > Most) swing = Quaternion.Slerp(Quaternion.Identity, swing.W < 0 ? Quaternion.Negate(swing) : swing, Most / bend);
            turn = Math.Max(-1.5f, Math.Min(1.5f, turn));
            Pose.World[hand] = Quaternion.Normalize(Pose.World[fore] * swing * Quaternion.CreateFromAxisAngle(along, turn));
            Forearm(hand);
        }

        /// <summary>A hand that lets go of the ball leaves from where the ball was, and is back in the motion a moment later.</summary>
        void Leave(int hand, ref Grab g, float dt)
        {
            g.Free = Pose.Pos[hand];
            g.FreeTurn = Pose.World[hand];
            if (!g.Gripped) g.Grip = 0;
            g.Gripped = false;
            float keep = MathF.Exp(-dt * 13);
            g.Stays *= keep;
            g.Turned = Quaternion.Slerp(Quaternion.Identity, g.Turned, keep);
            if (g.Stays.LengthSquared() > 1e-6f)
            {
                Pose.Reach(body, rest, hand - 2, Unfolded(hand - 2, g.Free + g.Stays), 1);
                Pose.World[hand] = Quaternion.Normalize(g.Turned * g.FreeTurn);
                Pose.Refresh(body, rest, hand);
            }
            Steer(hand - 2, ref g.Pole, Math.Min(1, g.Have + g.Grip + g.Stays.Length() * 10), dt);
        }

        /// <summary>Remembers how the hands ended up in this picture, before the ball asks them to come to it in the next.</summary>
        void Remember(int hand, ref Grab g)
        {
            g.Holds = settled;
            g.Held = Pose.World[hand];
        }

        /// <summary>
        /// Puts his palms on the ball: turned to face its middle, touching its skin, fingers spread round it. A hand that is
        /// too far away to be on it is left alone, so it opens and leaves as the ball goes.
        /// </summary>
        public void Grasp(Vector3 ball, float radius, bool strong, bool weak, float set = 0)
        {
            for (int e = 0; e < 2; e++)
            {
                bool right = e == 1, shooting = right != Lefty;
                if (shooting ? !strong : !weak) continue;
                int hand = right ? handR : handL;
                var f = right ? palmR : palmL;
                Vector3 centre = ToBody(ball), palm = Pose.Pos[hand] + Vector3.Transform(f.Palm, Pose.World[hand]), away = palm - centre;
                float r = radius / Scale, gap = away.Length() - r, w = Smooth(1 - (gap - 0.05f) / 0.16f);
                ref var g = ref (right ? ref grabR : ref grabL);
                // It closes on the ball over a few pictures.
                w = g.Grip = Math.Min(w, g.Grip + lastDt * 9);
                w = Smooth(w);
                // Nor before the body has stood anywhere, when all the joints are still in one place.
                if (w <= 0.01f || away.LengthSquared() < 1e-6f || Vector3.DistanceSquared(Pose.Pos[hand], Pose.Pos[hand - 1]) < 1e-6f) continue;
                // The palm may stay on the side it is on; if it faces elsewhere, go by where the wrist is.
                Vector3 u = Vector3.Normalize(Vector3.Normalize(away) + Vector3.Normalize(Pose.Pos[hand] - centre) * 0.6f);
                // Two hands share a ball: one on each side of it. To shoot, the strong one goes behind and under it.
                if (strong && weak)
                {
                    Vector3 out_ = Vector3.Transform(right ? Vector3.UnitX : -Vector3.UnitX, Pose.World[chest]), back = Vector3.Transform(-Vector3.UnitZ, Pose.World[chest]);
                    Vector3 want = out_ + back * 0.35f;
                    if (shooting) want = Vector3.Lerp(want, out_ * 0.25f + back * 0.8f - Vector3.UnitY * 0.6f, set);
                    u = Vector3.Normalize(u * 0.6f + Vector3.Normalize(want) * 1.1f);
                }
                Vector3 fore = Vector3.Normalize(Pose.Pos[hand] - Pose.Pos[hand - 1]), dir = fore * 0.6f + Vector3.Transform(f.Along, Pose.World[hand]);
                dir -= u * Vector3.Dot(dir, u);
                if (dir.LengthSquared() < 0.01f) continue;
                dir = Vector3.Normalize(dir);
                var turn = Quaternion.Normalize(Frame(dir, -u) * Quaternion.Conjugate(Frame(f.Along, f.Out)));
                turn = Quaternion.Normalize(Quaternion.Slerp(Pose.World[hand], turn, w));
                // The palm rolls over the ball; it does not flip.
                if (g.Holds && lastDt > 0.001f)
                {
                    Vector3 lacks = Turned(Quaternion.Conjugate(turn) * g.Held);
                    Fade(ref lacks, ref g.HeldSpeed, 34, lastDt);
                    turn = Quaternion.Normalize(turn * Turning(lacks));
                }
                Vector3 wrist = centre + u * (r + 0.004f) - Vector3.Transform(f.Palm, turn);
                Pose.Reach(body, rest, hand - 2, Unfolded(hand - 2, wrist), w);
                Elbow(hand - 2, w);
                Steer(hand - 2, ref g.Pole, 1, lastDt);
                Pose.World[hand] = turn;
                Pose.Refresh(body, rest, hand);
                Forearm(hand);
                g.Gripped = true;
                g.Stays = Pose.Pos[hand] - g.Free;
                g.Turned = Quaternion.Normalize(turn * Quaternion.Conjugate(g.FreeTurn));
                var s = HandShape.Mix(right ? shapeR : shapeL, HandShape.Ball, w);
                if (right) shapeR = s; else shapeL = s;
                Curl(hand, right ? tipsR : tipsL, f, s);
            }
            if (sat > 0) ShieldBody(true);
        }

        /// <summary>Gives the forearm half of the hand's turn about its length, and leaves the hand as it is.</summary>
        void Forearm(int hand)
        {
            int fore = hand - 1;
            Vector3 along = Vector3.Normalize(rest[hand] - rest[fore]);
            Quaternion q = Quaternion.Conjugate(Pose.World[fore]) * Pose.World[hand], keep = Pose.World[hand];
            if (q.W < 0) q = Quaternion.Negate(q);
            float turn = Wrap(2 * MathF.Atan2(q.X * along.X + q.Y * along.Y + q.Z * along.Z, q.W));
            // Turned right over, either way round is as good: there it takes none of it, or it would flip from one to the other.
            float share = 0.5f * Smooth((MathF.PI - MathF.Abs(turn)) / 0.9f);
            Pose.World[fore] = Quaternion.Normalize(Pose.World[fore] * Quaternion.CreateFromAxisAngle(along, turn * share));
            Pose.Refresh(body, rest, fore);
            Pose.World[hand] = keep;
            Pose.Refresh(body, rest, hand);
        }

        /// <summary>Takes an arm that hangs too close out to the side of the trunk or a jacket so sleeves and skin never fuse into the torso.</summary>
        void Clear(int arm, float busy)
        {
            float least = Jacket ? 0.25f : 0.16f;
            float side = arm == armL ? -1 : 1;
            Quaternion trunk = Pose.World[chest];
            Vector3 way = Vector3.Transform(Vector3.Normalize(Pose.Pos[arm + 1] - Pose.Pos[arm]), Quaternion.Conjugate(trunk));
            float lacks = least - way.X * side;
            // An arm that is up or crosses in front is out of the way already.
            lacks = Math.Max(0, Math.Min(0.5f, lacks)) * Smooth((-way.Y - 0.30f) / 0.4f) * Smooth((0.28f - MathF.Abs(way.Z)) / 0.22f);
            if (lacks < 0.002f) return;
            Vector3 hand = Pose.Pos[arm + 2];
            Quaternion fore = Pose.World[arm + 1], holds = Pose.World[arm + 2], turn = Quaternion.CreateFromAxisAngle(Vector3.Transform(Vector3.UnitZ, trunk), side * lacks);
            Pose.World[arm] = Quaternion.Normalize(turn * Pose.World[arm]);
            Pose.Refresh(body, rest, arm);
            Pose.World[arm + 1] = Quaternion.Normalize(Quaternion.Slerp(Quaternion.Identity, turn, 0.4f) * fore);
            Pose.Refresh(body, rest, arm + 1);
            Pose.World[arm + 2] = holds;
            Pose.Refresh(body, rest, arm + 2);
            if (busy > 0.01f) Pose.Reach(body, rest, arm, hand, busy);
        }

        static Vector3 ClosestOnSegment(Vector3 p, Vector3 a, Vector3 b)
        {
            Vector3 ab = b - a;
            float len2 = ab.LengthSquared();
            if (len2 < 1e-6f) return a;
            float t = Math.Max(0f, Math.Min(1f, Vector3.Dot(p - a, ab) / len2));
            return a + ab * t;
        }

        static void ClosestBetweenSegments(Vector3 p1, Vector3 q1, Vector3 p2, Vector3 q2, out Vector3 c1, out Vector3 c2)
        {
            Vector3 d1 = q1 - p1, d2 = q2 - p2, r = p1 - p2;
            float a = d1.LengthSquared(), e = d2.LengthSquared(), f = Vector3.Dot(d2, r);
            float s, t;
            if (a <= 1e-6f && e <= 1e-6f) { c1 = p1; c2 = p2; return; }
            if (a <= 1e-6f) { s = 0f; t = Math.Max(0f, Math.Min(1f, f / e)); }
            else
            {
                float c = Vector3.Dot(d1, r);
                if (e <= 1e-6f) { t = 0f; s = Math.Max(0f, Math.Min(1f, -c / a)); }
                else
                {
                    float b = Vector3.Dot(d1, d2), denom = a * e - b * b;
                    s = denom > 1e-6f ? Math.Max(0f, Math.Min(1f, (b * f - c * e) / denom)) : 0f;
                    t = (b * s + f) / e;
                    if (t < 0f) { t = 0f; s = Math.Max(0f, Math.Min(1f, -c / a)); }
                    else if (t > 1f) { t = 1f; s = Math.Max(0f, Math.Min(1f, (b - c) / a)); }
                }
            }
            c1 = p1 + d1 * s;
            c2 = p2 + d2 * t;
        }

        static Vector3 RepelFromCapsule(Vector3 p, Vector3 a, Vector3 b, float radius, Vector3 fallback)
        {
            Vector3 q = ClosestOnSegment(p, a, b), d = p - q;
            float dist = d.Length();
            if (dist >= radius) return p;
            Vector3 dir = dist > 1e-4f ? d / dist : Vector3.Normalize(fallback);
            float pen = radius - dist;
            // Smooth C1 ramp near the outer boundary so limbs glide round the forcefield without snapping on contact.
            float soft = radius * 0.25f;
            float move = pen < soft ? pen * pen / (2f * soft) + pen * 0.5f : pen;
            return p + dir * move;
        }

        Vector3 OutsideTrunk(Vector3 p, float skin)
        {
            Vector3 still = rest[chest] + Vector3.Transform(p - Pose.Pos[chest], Quaternion.Conjugate(Pose.World[chest]));
            Vector3 free = Shirt.Out(still, skin);
            p = free == still ? p : Pose.Pos[chest] + Vector3.Transform(free - rest[chest], Pose.World[chest]);
            // Pelvis / shorts capsule so hands and forearms never sink into the hips or waist.
            Vector3 pelA = Pose.Pos[0] - Vector3.Transform(new Vector3(0, 0.06f, 0), Pose.World[0]);
            Vector3 pelB = Pose.Pos[1] + Vector3.Transform(new Vector3(0, 0.04f, 0), Pose.World[1]);
            return RepelFromCapsule(p, pelA, pelB, 0.155f + skin, Vector3.Transform(Vector3.UnitZ, Pose.World[0]));
        }

        static Vector3 SafeSeatedWrist(Vector3 shoulder, Vector3 target)
        {
            Vector3 v = target - shoulder;
            float n = v.Length();
            if (n >= 0.16f) return target;
            Vector3 dir = n > 1e-4f ? v / n : Vector3.UnitY;
            return shoulder + dir * 0.16f;
        }

        readonly Quaternion[] unshielded = new Quaternion[6];
        readonly Vector3[] shield = new Vector3[6];
        bool shielding;

        /// <summary>
        /// The forcefield decides anew every picture which way is out, so its answer can turn round from one to the next. What it asks of
        /// each arm bone is followed within a few pictures instead of at once: the arm clears the body and never twitches on the way.
        /// </summary>
        void ShieldEased(float dt)
        {
            for (int k = 0; k < 6; k++) unshielded[k] = Pose.Local[(k < 3 ? armL : armR) + k % 3];
            ShieldBody();
            float follow = shielding ? 1 - MathF.Exp(-dt * 16) : 1;
            shielding = true;
            for (int k = 0; k < 6; k++)
            {
                int bone = (k < 3 ? armL : armR) + k % 3;
                shield[k] += (Turned(Quaternion.Conjugate(unshielded[k]) * Pose.Local[bone]) - shield[k]) * follow;
                Pose.Local[bone] = Quaternion.Normalize(unshielded[k] * Turning(shield[k]));
            }
            for (int arm = armL; ; arm = armR)
            {
                Pose.World[arm] = Quaternion.Normalize(Pose.World[body.Parents[arm]] * Pose.Local[arm]);
                Pose.Refresh(body, rest, arm);
                if (arm == armR) break;
            }
        }

        /// <summary>
        /// Self-collision forcefield: keeps hands, wrists, forearms, elbows and upper arms from perforating the body's own
        /// thighs, knees, shins, torso, head, or opposite arm when sitting, standing, walking or gesturing.
        /// </summary>
        void ShieldBody(bool includeGripped = false)
        {
            if (tumble > 0.15f) return;
            bool seated = sat > 0;
            Clear(armL, Math.Max(grabL.Have, grabL.Grip));
            Clear(armR, Math.Max(grabR.Have, grabR.Grip));

            float jacket = Jacket ? 0.022f : 0f;
            float thighR_rad = (seated ? 0.132f : 0.112f) + jacket * 0.5f;
            float shinR_rad = (seated ? 0.092f : 0.082f) + jacket * 0.3f;
            float headR_rad = 0.110f;
            float foreR = 0.048f + jacket * 0.5f;
            float handR_rad = 0.042f;
            float elbowR = 0.054f + jacket * 0.5f;

            Vector3 chestUp = Vector3.Transform(Vector3.UnitY, Pose.World[chest]);
            Vector3 chestFwd = Vector3.Transform(Vector3.UnitZ, Pose.World[chest]);
            Vector3 headA = Pose.Pos[neck], headB = Pose.Pos[head] + Vector3.Transform(new Vector3(0, 0.08f, 0.02f), Pose.World[head]);

            for (int sideIdx = 0; sideIdx < 2; sideIdx++)
            {
                int arm = sideIdx == 0 ? armL : armR;
                int fore = arm + 1, hand = arm + 2;
                float side = sideIdx == 0 ? -1f : 1f;
                ref var g = ref (sideIdx == 0 ? ref grabL : ref grabR);
                ref var laid = ref (sideIdx == 0 ? ref laidL : ref laidR);
                if (!includeGripped && (g.Gripped || Recorded > 0.35f)) continue;

                Vector3 shoulder = Pose.Pos[arm], elbow = Pose.Pos[fore], wrist = Pose.Pos[hand];
                Quaternion handRot = Pose.World[hand];
                float upperLen = Vector3.Distance(shoulder, elbow), lowerLen = Vector3.Distance(elbow, wrist);
                if (upperLen < 1e-4f || lowerLen < 1e-4f) continue;

                Vector3 escapeOut = Vector3.Normalize(Vector3.Transform(new Vector3(side * 0.75f, 0.45f, 0.5f), Pose.World[chest]));
                Vector3 newWrist = wrist;

                // 1. Push wrist and palm out of torso, pelvis, head, thighs, and shins (two passes so neither thigh pushes into the other).
                for (int pass = 0; pass < 2; pass++)
                {
                    if (laid.Have.X < 0.25f)
                        newWrist = OutsideTrunk(newWrist, handR_rad * 0.7f + jacket);
                    newWrist = RepelFromCapsule(newWrist, headA, headB, headR_rad + handR_rad * 0.45f, escapeOut);

                    for (int leg = 0; leg < 2; leg++)
                    {
                        int thigh = leg == 0 ? thighL : thighR;
                        int shin = thigh + 1, foot = thigh + 2;
                        Vector3 hipP = Pose.Pos[thigh], kneeP = Pose.Pos[shin], ankleP = Pose.Pos[foot];
                        Vector3 legUp = seated ? Vector3.Normalize(new Vector3(leg == 0 ? -0.25f : 0.25f, 1.0f, 0.2f)) : escapeOut;

                        // Wrist vs thigh & knee & shin
                        Vector3 qThigh = ClosestOnSegment(newWrist, hipP, kneeP);
                        Vector3 dT = newWrist - qThigh;
                        float distT = dT.Length(), needT = thighR_rad + handR_rad * 0.65f;
                        if (distT < needT)
                        {
                            Vector3 dir = distT > 1e-4f ? dT / distT : legUp;
                            if (seated && dir.Y < 0.25f) dir = Vector3.Normalize(new Vector3(dir.X * 0.55f, Math.Max(0.6f, MathF.Abs(dir.Y)), Math.Max(0f, dir.Z)));
                            newWrist = qThigh + dir * needT;
                        }

                        Vector3 qShin = ClosestOnSegment(newWrist, kneeP, ankleP);
                        Vector3 dS = newWrist - qShin;
                        float distS = dS.Length(), needS = shinR_rad + handR_rad * 0.55f;
                        if (distS < needS)
                        {
                            Vector3 dir = distS > 1e-4f ? dS / distS : legUp;
                            newWrist = qShin + dir * needS;
                        }

                        // Forearm mid-segment vs thigh/knee capsule (stops forearm slicing through knee while wrist is past it)
                        ClosestBetweenSegments(elbow, newWrist, hipP, kneeP, out Vector3 cFore, out Vector3 cLeg);
                        Vector3 dFL = cFore - cLeg;
                        float distFL = dFL.Length(), needFL = thighR_rad + foreR * 0.85f;
                        if (distFL < needFL)
                        {
                            Vector3 dir = distFL > 1e-4f ? dFL / distFL : legUp;
                            if (seated && dir.Y < 0.25f) dir = Vector3.Normalize(new Vector3(dir.X * 0.6f + side * 0.3f, 0.7f, Math.Max(0.1f, dir.Z)));
                            newWrist += dir * ((needFL - distFL) * 0.9f);
                        }
                    }
                }

                float shiftSq = Vector3.DistanceSquared(newWrist, wrist);
                if (shiftSq > 1e-7f)
                {
                    Vector3 target = seated ? SafeSeatedWrist(shoulder, newWrist) : Unfolded(arm, newWrist);
                    // Gradual reach weight while standing/running prevents sudden arm pops; seated keeps full clearance.
                    float wReach = seated ? 1f : Math.Min(0.92f, 0.38f + MathF.Sqrt(shiftSq) * 14f);
                    Pose.Reach(body, rest, arm, target, wReach);
                    Elbow(arm, wReach);
                    Pose.World[hand] = handRot;
                    Pose.Refresh(body, rest, hand);
                    elbow = Pose.Pos[fore];
                    wrist = Pose.Pos[hand];
                }

                // 2. Elbow & forearm swivel forcefield: swing elbow about shoulder->wrist axis to clear thighs, knees, shins, and trunk.
                Vector3 axis = wrist - shoulder;
                float axisLen = axis.Length();
                if (axisLen > 0.08f)
                {
                    axis /= axisLen;
                    Vector3 radial = elbow - shoulder - axis * Vector3.Dot(elbow - shoulder, axis);
                    float rLen = radial.Length();
                    float bendWeight = Smooth((rLen - 0.025f) / 0.055f);
                    if (bendWeight > 0.01f)
                    {
                        Vector3 push = Vector3.Zero;

                        // Elbow vs torso / ribs
                        Vector3 elbowOut = OutsideTrunk(elbow, elbowR + jacket * 0.6f);
                        push += (elbowOut - elbow);

                        // Forearm midpoint vs torso
                        if (laid.Have.X < 0.25f)
                        {
                            Vector3 midFore = (elbow + wrist) * 0.5f;
                            Vector3 midOut = OutsideTrunk(midFore, foreR * 0.8f + jacket * 0.4f);
                            push += (midOut - midFore) * 0.8f;
                        }

                        // Elbow & upper/lower arm segments vs both thighs and shins
                        for (int leg = 0; leg < 2; leg++)
                        {
                            int thigh = leg == 0 ? thighL : thighR;
                            Vector3 hipP = Pose.Pos[thigh], kneeP = Pose.Pos[thigh + 1], ankleP = Pose.Pos[thigh + 2];

                            ClosestBetweenSegments(shoulder, elbow, hipP, kneeP, out Vector3 cU, out Vector3 cLT);
                            float needU = thighR_rad + elbowR;
                            Vector3 dU = cU - cLT;
                            if (dU.Length() < needU)
                            {
                                Vector3 dir = dU.Length() > 1e-4f ? dU / dU.Length() : escapeOut;
                                if (seated && dir.Y < 0.25f) dir = Vector3.Normalize(new Vector3(dir.X + side * 0.45f, 0.7f, dir.Z));
                                push += dir * (needU - dU.Length());
                            }

                            ClosestBetweenSegments(elbow, wrist, hipP, kneeP, out Vector3 cF, out Vector3 cLF);
                            float needF = thighR_rad + foreR;
                            Vector3 dF = cF - cLF;
                            if (dF.Length() < needF)
                            {
                                Vector3 dir = dF.Length() > 1e-4f ? dF / dF.Length() : escapeOut;
                                if (seated && dir.Y < 0.25f) dir = Vector3.Normalize(new Vector3(dir.X + side * 0.45f, 0.7f, dir.Z));
                                push += dir * (needF - dF.Length());
                            }

                            ClosestBetweenSegments(elbow, wrist, kneeP, ankleP, out Vector3 cFS, out Vector3 cLS);
                            float needFS = shinR_rad + foreR;
                            Vector3 dFS = cFS - cLS;
                            if (dFS.Length() < needFS)
                            {
                                Vector3 dir = dFS.Length() > 1e-4f ? dFS / dFS.Length() : escapeOut;
                                push += dir * (needFS - dFS.Length());
                            }
                        }

                        if (push.LengthSquared() > 1e-6f)
                        {
                            Vector3 wantRadial = radial + push * bendWeight - axis * Vector3.Dot(push * bendWeight, axis);
                            if (wantRadial.LengthSquared() > 1e-5f)
                            {
                                float angle = MathF.Atan2(Vector3.Dot(Vector3.Cross(radial, wantRadial), axis), Vector3.Dot(radial, wantRadial));
                                angle = Math.Max(-0.55f, Math.Min(0.55f, angle)) * bendWeight;
                                if (MathF.Abs(angle) > 0.003f)
                                {
                                    Swing(arm, axis, angle);
                                    elbow = Pose.Pos[fore];
                                    wrist = Pose.Pos[hand];
                                }
                            }
                        }
                    }
                }

                // Prevent backward-bent / forward-bulging elbows on idle, walking, or hanging arms.
                GuardElbow(arm);
            }

            // 3. Arm-vs-arm self-clearance when hands aren't intentionally clasping/clapping.
            if (!grabL.Gripped && !grabR.Gripped && !greeting)
            {
                ClosestBetweenSegments(Pose.Pos[armL + 1], Pose.Pos[handL], Pose.Pos[armR + 1], Pose.Pos[handR], out Vector3 cL, out Vector3 cR);
                Vector3 dArms = cL - cR;
                float armDist = dArms.Length(), minArm = foreR * 1.6f;
                float wristDist = Vector3.Distance(Pose.Pos[handL], Pose.Pos[handR]);
                float claspFade = Smooth((wristDist - 0.13f) / 0.08f);
                if (armDist < minArm && claspFade > 0.01f)
                {
                    Vector3 sep = armDist > 1e-4f ? dArms / armDist : Vector3.Transform(-Vector3.UnitX, Pose.World[chest]);
                    float half = (minArm - armDist) * 0.5f * claspFade;
                    Quaternion hL = Pose.World[handL], hR = Pose.World[handR];
                    Vector3 tL = Pose.Pos[handL] + sep * half, tR = Pose.Pos[handR] - sep * half;
                    Pose.Reach(body, rest, armL, seated ? SafeSeatedWrist(Pose.Pos[armL], tL) : Unfolded(armL, tL), 1f);
                    Pose.World[handL] = hL; Pose.Refresh(body, rest, handL);
                    Pose.Reach(body, rest, armR, seated ? SafeSeatedWrist(Pose.Pos[armR], tR) : Unfolded(armR, tR), 1f);
                    Pose.World[handR] = hR; Pose.Refresh(body, rest, handR);
                }
            }

            // Final guarantee when seated (after arm-vs-arm): lift wrists, forearms, and elbows cleanly above both thighs.
            if (seated)
            {
                for (int sideIdx = 0; sideIdx < 2; sideIdx++)
                {
                    int arm = sideIdx == 0 ? armL : armR;
                    int fore = arm + 1, hand = arm + 2;
                    float side = sideIdx == 0 ? -1f : 1f;
                    ref var g = ref (sideIdx == 0 ? ref grabL : ref grabR);
                    if (!includeGripped && (g.Gripped || Recorded > 0.35f)) continue;

                    Vector3 shoulder = Pose.Pos[arm], elbow = Pose.Pos[fore], wrist = Pose.Pos[hand];
                    Quaternion handRot = Pose.World[hand];
                    Vector3 escapeOut = Vector3.Normalize(new Vector3(side * 0.35f, 1.0f, 0.15f));
                    for (int pass = 0; pass < 2; pass++)
                    {
                        for (int leg = 0; leg < 2; leg++)
                        {
                            int thigh = leg == 0 ? thighL : thighR;
                            Vector3 hipP = Pose.Pos[thigh], kneeP = Pose.Pos[thigh + 1];
                            float needW = thighR_rad + handR_rad * 0.55f;
                            Vector3 qW = ClosestOnSegment(wrist, hipP, kneeP);
                            Vector3 dW = wrist - qW;
                            float distW = dW.Length();
                            if (distW < needW)
                            {
                                Vector3 dir = distW > 1e-4f ? dW / distW : escapeOut;
                                dir = Vector3.Normalize(new Vector3(dir.X, Math.Max(0.75f, dir.Y), dir.Z));
                                Vector3 lifted = qW + dir * (needW + 0.008f);
                                Pose.Reach(body, rest, arm, SafeSeatedWrist(shoulder, lifted), 1f);
                                Pose.World[hand] = handRot;
                                Pose.Refresh(body, rest, hand);
                                elbow = Pose.Pos[fore];
                                wrist = Pose.Pos[hand];
                            }

                            ClosestBetweenSegments(elbow, wrist, hipP, kneeP, out Vector3 cF2, out Vector3 cL2);
                            float needF = thighR_rad + foreR * 0.90f;
                            Vector3 dF2 = cF2 - cL2;
                            float distF2 = dF2.Length();
                            if (distF2 < needF)
                            {
                                Vector3 dir = distF2 > 1e-4f ? dF2 / distF2 : escapeOut;
                                dir = Vector3.Normalize(new Vector3(dir.X * 0.5f + side * 0.25f, Math.Max(0.75f, dir.Y), Math.Max(0f, dir.Z)));
                                Vector3 lifted = wrist + dir * (needF - distF2 + 0.01f);
                                Pose.Reach(body, rest, arm, SafeSeatedWrist(shoulder, lifted), 1f);
                                Pose.World[hand] = handRot;
                                Pose.Refresh(body, rest, hand);
                                elbow = Pose.Pos[fore];
                                wrist = Pose.Pos[hand];
                            }

                            Vector3 qE = ClosestOnSegment(elbow, hipP, kneeP);
                            float needE = thighR_rad + elbowR * 0.85f;
                            Vector3 dE = elbow - qE;
                            float distE = dE.Length();
                            if (distE < needE)
                            {
                                void SwivelOut()
                                {
                                    Vector3 axis2 = wrist - shoulder;
                                    float len2 = axis2.Length();
                                    if (len2 <= 0.08f) return;
                                    axis2 /= len2;
                                    Vector3 rad2 = elbow - shoulder - axis2 * Vector3.Dot(elbow - shoulder, axis2);
                                    if (rad2.LengthSquared() <= 1e-4f) return;
                                    Vector3 goalDir = new Vector3(side * 0.95f, 0.85f, 0.05f);
                                    Vector3 want2 = goalDir - axis2 * Vector3.Dot(goalDir, axis2);
                                    if (want2.LengthSquared() <= 1e-5f) return;
                                    float angFull = MathF.Atan2(Vector3.Dot(Vector3.Cross(rad2, want2), axis2), Vector3.Dot(rad2, want2));
                                    angFull = Math.Max(-1.85f, Math.Min(1.85f, angFull));
                                    float chosen = angFull;
                                    for (int k = 1; k <= 6; k++)
                                    {
                                        float testAngle = angFull * (k / 6f);
                                        Vector3 testElbow = shoulder + Vector3.Transform(elbow - shoulder, Quaternion.CreateFromAxisAngle(axis2, testAngle));
                                        if (Vector3.Distance(testElbow, ClosestOnSegment(testElbow, hipP, kneeP)) >= needE)
                                        {
                                            chosen = testAngle;
                                            break;
                                        }
                                    }
                                    Swing(arm, axis2, chosen);
                                    elbow = Pose.Pos[fore];
                                    wrist = Pose.Pos[hand];
                                }

                                SwivelOut();
                                qE = ClosestOnSegment(elbow, hipP, kneeP);
                                distE = Vector3.Distance(elbow, qE);
                                if (distE < needE)
                                {
                                    Vector3 lifted = wrist + Vector3.Normalize(new Vector3(side * 0.7f, 0.85f, 0.15f)) * (needE - distE + 0.02f);
                                    Pose.Reach(body, rest, arm, SafeSeatedWrist(shoulder, lifted), 1f);
                                    Pose.World[hand] = handRot;
                                    Pose.Refresh(body, rest, hand);
                                    elbow = Pose.Pos[fore];
                                    wrist = Pose.Pos[hand];
                                    if (Vector3.Distance(elbow, ClosestOnSegment(elbow, hipP, kneeP)) < needE)
                                    {
                                        SwivelOut();
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 4. Keep knees/shins from passing through each other when standing or walking.
            if (!Sitting && act < 0.35f)
            {
                ClosestBetweenSegments(Pose.Pos[thighL], Pose.Pos[footL], Pose.Pos[thighR], Pose.Pos[footR], out Vector3 legCL, out Vector3 legCR);
                float legDist = Vector3.Distance(legCL, legCR);
                const float MinLeg = 0.145f;
                if (legDist < MinLeg)
                {
                    Vector3 lat = Vector3.Transform(Vector3.UnitX, Pose.World[0]);
                    float pushK = (MinLeg - legDist) * 0.5f * Smooth((MinLeg - legDist) / 0.04f);
                    for (int leg = 0; leg < 2; leg++)
                    {
                        int thigh = leg == 0 ? thighL : thighR, shin = thigh + 1, foot = thigh + 2;
                        Vector3 axisL = Pose.Pos[foot] - Pose.Pos[thigh];
                        if (axisL.LengthSquared() < 0.04f) continue;
                        axisL = Vector3.Normalize(axisL);
                        Vector3 rad = Pose.Pos[shin] - Pose.Pos[thigh];
                        rad -= axisL * Vector3.Dot(rad, axisL);
                        float radLen = rad.Length();
                        if (radLen < 0.025f) continue;
                        Vector3 want = rad + lat * (leg == 0 ? -pushK : pushK);
                        want -= axisL * Vector3.Dot(want, axisL);
                        if (want.LengthSquared() < 1e-5f) continue;
                        float ang = MathF.Atan2(Vector3.Dot(Vector3.Cross(rad, want), axisL), Vector3.Dot(rad, want));
                        ang = Math.Max(-0.35f, Math.Min(0.35f, ang)) * Smooth((radLen - 0.025f) / 0.05f);
                        var turn = Quaternion.CreateFromAxisAngle(axisL, ang);
                        Quaternion footRot = Pose.World[foot], shinRot = Pose.World[shin];
                        Pose.World[thigh] = Quaternion.Normalize(turn * Pose.World[thigh]);
                        Pose.Refresh(body, rest, thigh);
                        Pose.World[shin] = Quaternion.Normalize(turn * shinRot);
                        Pose.Refresh(body, rest, shin);
                        Pose.World[foot] = footRot;
                        Pose.Refresh(body, rest, foot);
                    }
                }
            }
        }

        readonly float[] rolled = new float[4];

        /// <summary>
        /// How far a bone is turned about its own length against the one it hangs from. Half a turn is the same either way round, so past
        /// a right angle it stays on the side it was on.
        /// </summary>
        float Roll(int bone, Vector3 along, ref float had)
        {
            Quaternion q = Quaternion.Conjugate(Pose.World[body.Parents[bone]]) * Pose.World[bone];
            float turn = Wrap(2 * MathF.Atan2(q.X * along.X + q.Y * along.Y + q.Z * along.Z, q.W));
            if (MathF.Abs(turn) > 1.6f && turn * had < 0 && MathF.Abs(had) > 1) turn += MathF.Sign(had) * 2 * MathF.PI;
            return had = turn;
        }

        /// <summary>
        /// No sleeve or skin is wrung out like a towel: an upper arm turns so far in the shoulder and a hand so far against the upper arm. What
        /// is asked for beyond that is not done, and the rest is shared out along the forearm. Joints stay where they are.
        /// </summary>
        /// <summary>
        /// Keeps hanging and relaxed arms anatomically aligned: elbows point slightly back and out (never forward
        /// toward the stomach like a hyperextended hinge), with a subtle natural bend when hanging straight down.
        /// </summary>
        void GuardElbow(int arm)
        {
            int fore = arm + 1, hand = arm + 2;
            Vector3 a = Pose.Pos[arm], b = Pose.Pos[fore], c = Pose.Pos[hand];
            Vector3 line = c - a;
            float len = line.Length();
            if (len < 0.12f) return;
            Quaternion invChest = Quaternion.Conjugate(Pose.World[chest]);
            Vector3 cLocal = Vector3.Transform(c - a, invChest);
            // Only intervene when the arm is below shoulder level (hanging, walking, standing, or low gestures).
            if (cLocal.Y > 0.08f) return;
            Vector3 dir = line / len;
            Vector3 radial = b - a - dir * Vector3.Dot(b - a, dir);
            Vector3 radLocal = Vector3.Transform(radial, invChest);
            float side = arm == armL ? -1f : 1f;
            float ab = Vector3.Distance(a, b), bc = Vector3.Distance(b, c);
            // If the elbow is poking forward (+Z) or nearly locked straight while hanging down, re-solve with a gentle natural bend.
            // Arms folded or reaching across the chest have their elbows in front for a reason: turned back, they would go through the ribs.
            float hangs = Smooth((cLocal.X * side + 0.14f) / 0.12f) * Smooth((0.08f - cLocal.Y) / 0.15f);
            float hyper = Smooth(radLocal.Z / 0.02f) * hangs;
            bool stiff = cLocal.Y < -0.25f && len > (ab + bc) * 0.965f;
            if (hyper < 0.01f && !stiff) return;
            float turns = stiff ? Math.Max(hyper, hangs) : hyper;
            Quaternion handRot = Pose.World[hand];
            if (stiff)
            {
                Vector3 softGoal = a + dir * ((ab + bc) * 0.96f);
                Pose.Reach(body, rest, arm, softGoal, 1f);
            }
            // Force elbow pole strictly to anatomical back-and-out (-Z, side * +X) when below shoulder height.
            a = Pose.Pos[arm]; b = Pose.Pos[fore]; c = Pose.Pos[hand];
            line = c - a;
            if (line.LengthSquared() > 1e-4f)
            {
                dir = Vector3.Normalize(line);
                Vector3 has = b - a - dir * Vector3.Dot(b - a, dir);
                Vector3 want = Vector3.Transform(new Vector3(side * 0.42f, -0.18f, -0.88f), Pose.World[chest]);
                want -= dir * Vector3.Dot(want, dir);
                if (has.LengthSquared() > 1e-6f && want.LengthSquared() > 1e-5f)
                {
                    float ang = MathF.Atan2(Vector3.Dot(Vector3.Cross(has, want), dir), Vector3.Dot(has, want));
                    Swing(arm, dir, ang * turns);
                }
            }
            Pose.World[hand] = handRot;
            Pose.Refresh(body, rest, hand);
        }

        void Unwring(int arm)
        {
            const float Shoulder = 1.15f, Whole = 1.75f, Fore = 0.95f;
            int fore = arm + 1, hand = arm + 2, k = arm == armL ? 0 : 2;
            Vector3 upper = Vector3.Normalize(rest[fore] - rest[arm]), lower = Vector3.Normalize(rest[hand] - rest[fore]);
            float roll = Roll(arm, upper, ref rolled[k]), over = roll - Soft(roll, Shoulder);
            if (MathF.Abs(over) > 0.001f)
            {
                Quaternion keeps = Pose.World[fore], holds = Pose.World[hand];
                Pose.World[arm] = Quaternion.Normalize(Pose.World[arm] * Quaternion.CreateFromAxisAngle(upper, -over));
                Pose.Refresh(body, rest, arm);
                Pose.World[fore] = keeps;
                Pose.Refresh(body, rest, fore);
                Pose.World[hand] = holds;
                Pose.Refresh(body, rest, hand);
            }
            float none = 0, elbow = Roll(fore, lower, ref none), all = elbow + Roll(hand, lower, ref none);
            if (MathF.Abs(all) > 1.6f && all * rolled[k + 1] < 0 && MathF.Abs(rolled[k + 1]) > 1) all += MathF.Sign(rolled[k + 1]) * 2 * MathF.PI;
            rolled[k + 1] = all;
            float may = Soft(all, Whole), mine = Math.Max(-Fore, Math.Min(Fore, may * 0.55f));
            Quaternion turned = Quaternion.Normalize(Pose.World[hand] * Quaternion.CreateFromAxisAngle(lower, may - all));
            Pose.World[fore] = Quaternion.Normalize(Pose.World[fore] * Quaternion.CreateFromAxisAngle(lower, mine - elbow));
            Pose.Refresh(body, rest, fore);
            Pose.World[hand] = turned;
            Pose.Refresh(body, rest, hand);
        }

        /// <summary>The same up to three quarters of the limit, and from there ever slower towards it.</summary>
        static float Soft(float v, float limit)
        {
            float free = limit * 0.75f, n = MathF.Abs(v);
            return n <= free ? v : MathF.Sign(v) * (free + (limit - free) * (1 - MathF.Exp(-(n - free) / (limit - free))));
        }

        /// <summary>The turn that takes X to one direction and Z to another at right angles to it.</summary>
        static Quaternion Frame(Vector3 x, Vector3 z)
        {
            Vector3 y = Vector3.Cross(z, x);
            return Quaternion.CreateFromRotationMatrix(new Matrix4x4(x.X, x.Y, x.Z, 0, y.X, y.Y, y.Z, 0, z.X, z.Y, z.Z, 0, 0, 0, 0, 1));
        }
    }
}
