using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>Where a hand can lie on his own body.</summary>
    public enum Rests { Heart, Back, Front }

    /// <summary>What players do outside play: whole recordings from start to end, two men who meet, and hands laid on the body.</summary>
    public sealed partial class Performer
    {
        // ---- a recording by name -------------------------------------------------

        struct Playing
        {
            public Clip Clip;
            public float Start, Rate;
            public bool Loop, Upper, Mirrored;
            public Performer With;
            public Clip His;
        }
        Playing play;

        /// <summary>
        /// Plays a recording by name. `start` is on the clock of Cue.Now. Asking again for the same one changes nothing, so a scene may
        /// ask every frame. The recording carries the body: Cue.At and Cue.Yaw are where it starts, or where two men meet, and stay
        /// there until it is over (see MotionLibrary.Where). With upperOnly the legs go where the cue goes and only the arms are from
        /// the recording. It blends in, and out again at the end or after Stop.
        /// </summary>
        public void Play(string name, float start, bool mirrored = false, bool loop = false, bool upperOnly = false, float rate = 1)
        {
            var clip = library.Named(mirrored ? name + "~" : name);
            play = new Playing { Clip = clip, Start = start, Rate = rate, Loop = loop, Upper = upperOnly, Mirrored = mirrored };
        }

        /// <summary>
        /// Two men greet: both cues are on the spot where the hands meet and face opposite ways. Their hands find each other at
        /// MotionLibrary.Moment(name) seconds, whatever their heights.
        /// </summary>
        public static void Meet(Performer a, Performer b, string name, float start, bool mirrored = false)
        {
            // Some were recorded with two men, the others are played by both.
            bool two = a.library.Has(name + "A");
            a.Play(two ? name + "A" : name, start, mirrored);
            b.Play(two ? name + "B" : name, start, mirrored);
            a.play.With = b;
            a.play.His = b.play.Clip;
            b.play.With = a;
            b.play.His = a.play.Clip;
        }

        public void Stop() { play = default; }

        /// <summary>Whether a recording asked for with Play or Meet still runs at this moment.</summary>
        public bool Busy(float now) => play.Clip != null && now >= play.Start && (play.Loop || (now - play.Start) * play.Rate * MotionLibrary.Fps < play.Clip.Length - 1);

        // ---- hands that go with the words -----------------------------------------

        static readonly string[] stories = { "TalkStory1", "TalkStory2", "TalkStory3", "TalkStory4", "TalkStory5", "TalkPress1", "TalkPress2" }, hard = { "TalkHard1", "TalkHard3", "TalkHard2" };
        string[] talk;
        Clip words;
        float wordsAt, big = 1;
        int said;
        bool talks;

        /// <summary>
        /// He talks, and his arms and back do what people were recorded doing meanwhile, whatever the legs do. Asked for every frame; force
        /// runs from 0 to 1, and a calm man makes smaller movements. Hands asked to be somewhere, on a board or on a shoulder, still go there.
        /// </summary>
        public void Talk(float force) { talk = force > 0.55f ? hard : stories; big = 0.62f + 0.38f * Math.Min(1, force); talks = true; }
        /// <summary>The same with one recording, to and fro for as long as it is asked for.</summary>
        public void Talk(string clip) { if (talk == null || talk.Length > 1 || talk[0] != clip) talk = new[] { clip }; big = 1; talks = true; }

        Clip Words(float now, out float f, out float rate)
        {
            f = 0;
            rate = 1;
            if (!talks) { words = null; return null; }
            talks = false;
            bool one = talk.Length == 1;
            float at = (now - wordsAt) * MotionLibrary.Fps;
            // Whoever gets loud in the middle of a sentence finishes the movement he is in, but no more than that.
            if (words == null || at < 0 || !one && at >= words.Length - 1 || one ? words == null || words.Name != talk[0] : Array.IndexOf(talk, words.Name.TrimEnd('~')) < 0 && at > 25)
            {
                // Everybody starts somewhere else, and uses the other hand now and then.
                string next = talk[(said++ * 2 + (int)(Scale * 997)) % talk.Length];
                words = library.Named(one || (said + (int)(Scale * 1013)) % 2 == 0 ? next : next + "~");
                wordsAt = now;
                at = 0;
            }
            float last = words.Length - 1, on = one ? at % (2 * last) : at;
            f = on > last ? 2 * last - on : on;
            if (on > last) rate = -1;
            return words;
        }

        Vector2 stray;
        Vector3 stoodAt;
        float strayYaw, stoodYaw;
        Clip carried;
        float carriedAt;

        /// <summary>The frame of the recording to show now, if there is one, with the body taken to where the recording has it.</summary>
        bool Staged(Cue c, float dt, out float f)
        {
            bool on = Busy(c.Now);
            f = on ? (c.Now - play.Start) * play.Rate * MotionLibrary.Fps : 0;
            if (on && play.Loop) f %= play.Clip.Length - 1;
            Clip by = on && !play.Upper ? play.Clip : null;
            if (by != null)
            {
                Vector2 at = MotionLibrary.Along(by, f, out float turn);
                at = MotionLibrary.Turn(at, -Yaw) * Scale;
                World += new Vector3(at.X, 0, at.Y);
                Yaw += turn;
            }
            // Where the body is taken over or handed back it goes on from where it stands.
            if (by != carried || by != null && MathF.Abs(f - carriedAt) > 4)
            {
                var gap = new Vector2(stoodAt.X - World.X, stoodAt.Z - World.Z);
                bool near = started && gap.Length() < 1.5f;
                stray = near ? gap : Vector2.Zero;
                strayYaw = near ? Wrap(stoodYaw - Yaw) : 0;
            }
            carried = by;
            carriedAt = f;
            float keep = MathF.Exp(-dt * 6);
            stray *= keep;
            strayYaw *= keep;
            World += new Vector3(stray.X, 0, stray.Y);
            Yaw += strayYaw;
            stoodAt = World;
            stoodYaw = Yaw;
            return on;
        }

        /// <summary>Brings the hands of two men who meet together. How near they are is read from the recordings, not from the bodies.</summary>
        void Greet(Cue c, float f)
        {
            if (play.With == null) return;
            float yaw = c.Yaw - aside, best = Apart(c.At, yaw, play.Clip.Event), w = 0;
            // The arm is on its way a moment before.
            for (int k = 0; k <= 7; k++) w = Math.Max(w, Smooth(1.1f - (Apart(c.At, yaw, f + k) - best) / 0.45f));
            greeting = true;
            if (w <= 0) return;
            Vector3 mine = PalmIn(play.Clip, f, c.At, yaw, play.Mirrored, out Vector3 wrist), his = play.With.PalmIn(play.His, f, c.At, yaw + MathF.PI, play.Mirrored, out _);
            Reach(play.Mirrored == Lefty, wrist + (his - mine) * 0.5f, w);
        }
        bool greeting;

        float Apart(Vector2 at, float yaw, float f) =>
            Vector3.Distance(PalmIn(play.Clip, f, at, yaw, play.Mirrored, out _), play.With.PalmIn(play.His, f, at, yaw + MathF.PI, play.Mirrored, out _));

        Vector3 PalmIn(Clip clip, float f, Vector2 at, float yaw, bool left, out Vector3 wrist)
        {
            over.Sample(clip, f);
            over.Solve(body, rest);
            int hand = left ? handL : handR;
            Vector2 on = MotionLibrary.Turn(MotionLibrary.Along(clip, f, out float turn), -yaw) * Scale;
            var way = Quaternion.CreateFromAxisAngle(Vector3.UnitY, yaw + turn);
            var foot = new Vector3(at.X + on.X, 0, at.Y + on.Y);
            wrist = foot + Vector3.Transform(over.Pos[hand] * Scale, way);
            return wrist + Vector3.Transform(Vector3.Transform((left ? palmL : palmR).Palm, over.World[hand]) * Scale, way);
        }

        // ---- hands on the body ---------------------------------------------------

        /// <summary>How far his shirt stands out in front and behind, all over the trunk, with the body at rest.</summary>
        sealed class Trunk
        {
            const float Cell = 0.02f, Wide = 0.24f;
            readonly float[,] front, back;
            readonly float[] half;
            readonly float low;
            readonly int rows, columns = (int)(Wide * 2 / Cell) + 1;

            public Trunk(Skeleton body, Vector3[] rest, int build)
            {
                int spine = body.Find("Spine"), chest = body.Find("Chest"), arm = body.Find("ArmR");
                low = rest[spine].Y - 0.12f;
                rows = (int)((rest[arm].Y - low) / Cell) + 1;
                front = new float[rows, columns];
                back = new float[rows, columns];
                half = new float[rows];
                var who = body.People?.At(build);
                var shirt = who == null ? null : body.People.Get("Jersey");
                var points = new List<Vector3>();
                if (shirt != null)
                {
                    var at = body.People.Place(shirt, who);
                    for (int i = 0; i < at.Length; i++) if (shirt.Bones[i * 4] <= chest) points.Add(at[i]);
                }
                float middle = rest[chest].Z;
                for (int r = 0; r < rows; r++)
                {
                    float y = low + r * Cell;
                    half[r] = 0;
                    foreach (var p in points) if (MathF.Abs(p.Y - y) < 0.035f) half[r] = Math.Max(half[r], MathF.Abs(p.X));
                    if (half[r] < 0.1f) half[r] = r > 0 ? half[r - 1] : 0.18f;
                    for (int k = 0; k < columns; k++)
                    {
                        float x = k * Cell - Wide, f = float.MinValue, b = float.MaxValue;
                        foreach (var p in points)
                        {
                            if (MathF.Abs(p.X - x) > 0.03f || MathF.Abs(p.Y - y) > 0.03f) continue;
                            f = Math.Max(f, p.Z);
                            b = Math.Min(b, p.Z);
                        }
                        // Bodies without a shirt in the files are rounded off.
                        float round = MathF.Sqrt(Math.Max(0, 1 - x * x / (half[r] * half[r])));
                        front[r, k] = f > middle ? f : middle + 0.17f * round;
                        back[r, k] = b < middle ? b : middle - 0.10f * round;
                    }
                }
            }

            float At(float[,] of, float x, float y)
            {
                float c = Math.Max(0, Math.Min(columns - 1.001f, (x + Wide) / Cell)), r = Math.Max(0, Math.Min(rows - 1.001f, (y - low) / Cell));
                int i = (int)c, j = (int)r;
                c -= i;
                r -= j;
                return (of[j, i] * (1 - c) + of[j, i + 1] * c) * (1 - r) + (of[j + 1, i] * (1 - c) + of[j + 1, i + 1] * c) * r;
            }

            /// <summary>A place on the shirt, and which way it faces there.</summary>
            public Vector3 Spot(bool behind, float x, float y, out Vector3 way)
            {
                var of = behind ? back : front;
                const float Step = 0.045f;
                float sign = behind ? -1 : 1;
                way = Vector3.Normalize(new Vector3((At(of, x - Step, y) - At(of, x + Step, y)) * sign, (At(of, x, y - Step) - At(of, x, y + Step)) * sign, 2 * Step * sign));
                return new Vector3(x, y, At(of, x, y));
            }

            /// <summary>Takes a point that is inside the trunk, or closer to it than `skin`, out to where it is not.</summary>
            public Vector3 Out(Vector3 p, float skin)
            {
                float r = (p.Y - low) / Cell;
                if (r < 0 || r > rows - 1) return p;
                float f = At(front, 0, p.Y), b = At(back, 0, p.Y), mid = (f + b) / 2, deep = (f - b) / 2 + skin, wide = half[(int)r] + skin;
                float x = p.X / wide, z = (p.Z - mid) / deep, far = MathF.Sqrt(x * x + z * z);
                if (far >= 1) return p;
                // From the very middle it comes out in front.
                if (far < 0.05f) return new Vector3(p.X, p.Y, mid + deep);
                return new Vector3(p.X / far, p.Y, mid + (p.Z - mid) / far);
            }
        }

        Trunk trunkShape;
        Trunk Shirt => trunkShape ??= new Trunk(body, rest, Build);

        /// <summary>A hand that is asked to be somewhere inside his own chest stays in front of it.</summary>
        Vector3 Outside(Vector3 p)
        {
            Vector3 still = rest[chest] + Vector3.Transform(p - Pose.Pos[chest], Quaternion.Conjugate(Pose.World[chest])), free = Shirt.Out(still, 0.03f);
            return free == still ? p : Pose.Pos[chest] + Vector3.Transform(free - rest[chest], Pose.World[chest]);
        }

        struct Laid { public Rests Where; public float Want; public Vector3 Have, Speed, Pole; }
        Laid laidL, laidR;

        /// <summary>
        /// Lays a palm on his own body this frame: on the heart, or both hands folded behind the back or in front. The hand lies on the
        /// shirt of whatever body he has, fingers along it, and goes there and back by itself.
        /// </summary>
        public void Rest(bool shootingHand, Rests where, float weight = 1)
        {
            ref var l = ref (shootingHand != Lefty ? ref laidR : ref laidL);
            if (l.Have.X > 0.05f && l.Where != where) return;       // first let go of where it is
            l.Where = where;
            l.Want = weight;
        }

        /// <summary>Swings an elbow to one side of the line from shoulder to hand.</summary>
        void Point(int arm, Vector3 pole, float weight)
        {
            Vector3 a = Pose.Pos[arm], line = Vector3.Normalize(Pose.Pos[arm + 2] - a), has = Pose.Pos[arm + 1] - a;
            has -= line * Vector3.Dot(has, line);
            pole -= line * Vector3.Dot(pole, line);
            if (has.LengthSquared() < 1e-5f || pole.LengthSquared() < 1e-3f) return;
            Swing(arm, line, MathF.Atan2(Vector3.Dot(Vector3.Cross(has, pole), line), Vector3.Dot(has, pole)) * weight);
        }

        void Touch(int hand, in Hands.Frame f, ref Laid l, ref Grab g, float dt)
        {
            var gap = new Vector3(l.Have.X - l.Want, 0, 0);
            Fade(ref gap, ref l.Speed, 7, dt);
            l.Have.X = Math.Max(0, Math.Min(1, l.Want + gap.X));
            l.Want = 0;
            float w = l.Have.X;
            if (w < 0.003f) { l.Pole = g.Pole; return; }
            bool right = hand == handR, strong = right != Lefty;
            float side = right ? 1 : -1;
            int bone = l.Where == Rests.Heart ? chest : 1;
            Vector3 at, way, along;
            float off;
            bool turnedOut = false;
            if (l.Where == Rests.Heart)
            {
                at = Shirt.Spot(false, -side * 0.045f, rest[chest].Y + (rest[armR].Y - rest[chest].Y) * 0.45f, out way);
                along = new Vector3(-side, 0.42f, 0);
                off = 0.006f;
            }
            else if (l.Where == Rests.Back)
            {
                // The back of the hand on the small of the back, the other one in its palm.
                at = Shirt.Spot(true, side * (strong ? 0.035f : 0.02f), rest[1].Y + (strong ? -0.005f : 0.02f), out way);
                along = new Vector3(-side, -0.35f, 0);
                off = strong ? 0.07f : 0.036f;
                turnedOut = true;
            }
            else
            {
                at = Shirt.Spot(false, side * 0.03f, rest[1].Y - 0.075f, out way);
                along = new Vector3(-side, -0.8f, 0);
                off = strong ? 0.045f : 0.008f;
            }
            // On the way there it goes round the body, not through it.
            float round = 4 * w * (1 - w);
            along = Vector3.Normalize(along - way * Vector3.Dot(along, way));
            var turn = Quaternion.Normalize(Frame(along, turnedOut ? way : -way) * Quaternion.Conjugate(Frame(f.Along, f.Out)));
            Vector3 palm = at + way * (off + 0.07f * round) + new Vector3(side * (turnedOut ? 0.22f : 0.06f) * round, 0, 0), wrist = palm - Vector3.Transform(f.Palm, turn);
            var trunk = Pose.World[bone];
            wrist = Pose.Pos[bone] + Vector3.Transform(wrist - rest[bone], trunk);
            turn = Quaternion.Normalize(trunk * turn);
            if (Quaternion.Dot(turn, Pose.World[hand]) < 0) turn = Quaternion.Negate(turn);
            turn = Quaternion.Normalize(Quaternion.Slerp(Pose.World[hand], turn, w));
            Pose.Reach(body, rest, hand - 2, wrist, w);
            // Out to the side and never behind the back, or the forearm goes through the chest to get there.
            Vector3 out_ = l.Where == Rests.Heart ? new Vector3(side * 0.8f, -0.7f, 0.45f) : l.Where == Rests.Back ? new Vector3(side * 0.75f, 0, -0.7f) : new Vector3(side * 0.8f, -0.2f, -0.3f);
            Point(hand - 2, Vector3.Transform(out_, Pose.World[chest]), w);
            Steer(hand - 2, ref l.Pole, 1, dt);
            Pose.World[hand] = turn;
            Pose.Refresh(body, rest, hand);
            Forearm(hand);
            var s = HandShape.Mix(right ? shapeR : shapeL, HandShape.Flat, w);
            if (right) shapeR = s; else shapeL = s;
            Curl(hand, right ? tipsR : tipsL, f, s);
        }
    }
}
