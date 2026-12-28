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
            float balA = leanAngle * 0.75f;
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
            if (busy <= 0.005f) { if (bent > 0.02f) pole = to / bent; return; }
            if (pole == Vector3.Zero || had.LengthSquared() < 1e-4f || bent < 1e-4f) { if (bent > 0.02f) pole = to / bent; return; }
            had = Vector3.Normalize(had);
            float angle = MathF.Atan2(Vector3.Dot(Vector3.Cross(to, had), line), Vector3.Dot(to, had));
            float stay = MathF.Exp(-dt * (45 - 29 * busy) * Smooth(bent / 0.07f)), turn = angle * stay, most = 16 * dt;
            // Never faster than an elbow can swing.
            if (MathF.Abs(angle - turn) > most) turn = angle - MathF.Sign(angle) * most;
            turn *= Smooth(Math.Min(1f, busy / 0.25f));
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
        int tipsL, tipsR, littleL, littleR;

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
            Vector3 cf = Vector3.Transform(Vector3.UnitZ, Pose.World[chest]);
            Quaternion cy = Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.Atan2(cf.X, cf.Z));
            Vector3 down = Vector3.Transform(Vector3.Normalize(new Vector3(0, -0.3f, 0.95f)), cy);
            Vector3 palm = Vector3.Transform(Vector3.Normalize(new Vector3(0, -0.95f, -0.3f)), cy);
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
            // Expressive continuous micro-articulation on free hands so idle/off-ball hands stay alive while grips stay tight.
            float free = 1f - (hand == handL ? grabL.Have : grabR.Have);
            float phase = (hand == handL ? 0f : 1.9f) + fingerClock * 2.1f + (Build & 7) * 0.7f;
            float wave = MathF.Sin(phase) * 0.72f + MathF.Sin(phase * 0.47f) * 0.28f;
            float pinkyWave = MathF.Sin(phase + 0.65f) * 0.72f + MathF.Sin(phase * 0.47f + 0.4f) * 0.28f;
            float knuckleFlex = wave * 0.13f * free;
            float tipFlex = wave * 0.18f * free;
            float pinkyFlex = pinkyWave * 0.22f * free;
            Vector3 axis = Vector3.Cross(f.Along, f.Out);
            Pose.Local[hand + 1] = Quaternion.CreateFromAxisAngle(axis, s.Knuckles + knuckleFlex);
            Pose.Local[tips] = Quaternion.CreateFromAxisAngle(axis, s.Tips + tipFlex);
            // The little finger always curls a bit more than the rest and lags slightly.
            Pose.Local[tips == tipsL ? littleL : littleR] = Quaternion.CreateFromAxisAngle(axis, s.Tips * 1.25f + pinkyFlex);
            float thumbSwing = s.Thumb + MathF.Sin(phase * 0.8f + 1.1f) * 0.14f * free;
            Vector3 beside = new Vector3(0.86f, 0.26f, 0.44f), to = thumbSwing < 0 ? Vector3.Lerp(beside, new Vector3(0.42f, -0.5f, 0.76f), -thumbSwing) : Vector3.Lerp(beside, new Vector3(0.62f, 0.72f, 0.3f), thumbSwing);
            Pose.Local[tips + 1] = Bm.Match.Pose.Between(f.Thumb, Vector3.Normalize(f.Along * to.X + f.Across * to.Y + f.Out * to.Z));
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
            GraspCore(ball, radius, strong, weak, set, 1f, lastDt);
            Unwring(armL);
            Unwring(armR);
        }

        void GraspCore(Vector3 ball, float radius, bool strong, bool weak, float set, float maxWeight, float dt)
        {
            float stepDt = dt > 1e-4f ? dt : lastDt;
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
                w = g.Grip = Math.Min(Math.Min(w, maxWeight), g.Grip + stepDt * 11f);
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
                if (g.Holds && stepDt > 0.001f)
                {
                    Vector3 lacks = Turned(Quaternion.Conjugate(turn) * g.Held);
                    Fade(ref lacks, ref g.HeldSpeed, 34, stepDt);
                    turn = Quaternion.Normalize(turn * Turning(lacks));
                }
                Vector3 wrist = centre + u * (r + 0.004f) - Vector3.Transform(f.Palm, turn);
                Pose.Reach(body, rest, hand - 2, Unfolded(hand - 2, wrist), w);
                Elbow(hand - 2, w);
                Steer(hand - 2, ref g.Pole, 1, stepDt);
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

        /// <summary>Takes an arm that hangs too close out to the side of a jacket. One that reaches for something only moves its elbow.</summary>
        void Clear(int arm, float busy)
        {
            const float Least = 0.24f;
            float side = arm == armL ? -1 : 1;
            Quaternion trunk = Pose.World[chest];
            Vector3 way = Vector3.Transform(Vector3.Normalize(Pose.Pos[arm + 1] - Pose.Pos[arm]), Quaternion.Conjugate(trunk));
            float lacks = Least - way.X * side;
            // An arm that is up or crosses in front is out of the way already.
            lacks = Math.Max(0, Math.Min(0.5f, lacks)) * Smooth((-way.Y - 0.35f) / 0.4f);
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
