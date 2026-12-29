using System;
using System.Collections.Generic;
using System.Numerics;
using System.Text;

namespace Bm.Match
{
    /// <summary>A stretch of motion capture on our skeleton, relative to a point on the floor under the hips.</summary>
    public sealed class Clip
    {
        public string Name;
        public int Tags, Event, Length;
        /// <summary>Pictures in one stride of a run that closes into a circle, 0 for anything else.</summary>
        public int Loop;
        /// <summary>How far the hips rise around the event, once somebody has looked; minus before that.</summary>
        public float Top = -1;
        /// <summary>The picture in which he lands from that, and what his knees should still give there; the picture is minus before somebody has looked.</summary>
        public int Down = -1;
        public float Stiff;
        public Vector2[] Root;
        public float[] Yaw;
        public Vector3[] Hips;
        public Quaternion[] Bones;
        public byte[] Contact;
        public float Speed;
    }

    public sealed class Skeleton
    {
        public string[] Names;
        public int[] Parents;
        public string[] Builds;
        public float[] Heights;
        /// <summary>Joint positions with the body at rest, per build.</summary>
        public Vector3[][] Rest;
        /// <summary>Set when people.bytes is there: gives each person their own body, as an extra build.</summary>
        public People People;

        public int Find(string name) => Array.IndexOf(Names, name);
    }

    /// <summary>
    /// The motion library and the search that picks from it. Every frame is described by where the body is about to
    /// go, how it is turned, and what its feet are doing. Each player looks for the frame that best fits their own
    /// next half second, which is how current football and basketball games choose animation.
    /// </summary>
    public sealed class MotionLibrary
    {
        public const int Run = 1, Defend = 2, Dribble = 4, Idle = 8, Action = 16, Walk = 32, Stand = 64;
        public const int Fps = 30, Bones = 23, Features = 24;

        public readonly List<Clip> Clips = new List<Clip>();
        readonly Dictionary<string, int> named = new Dictionary<string, int>();
        float[] features;
        float[] crouched;
        int[] frameClip, frameIndex;
        int[] runIdx, defendIdx, dribbleIdx, idleIdx, walkIdx;
        int count;
        readonly float[] scale = new float[Features];
        static readonly int[] ahead = { 4, 10, 18 };

        public MotionLibrary(byte[] data, Skeleton body)
        {
            int o = 8;
            int bones = BitConverter.ToUInt16(data, o), clips = BitConverter.ToUInt16(data, o + 4);
            o += 6;
            for (int c = 0; c < clips; c++)
            {
                int n = data[o++];
                var clip = new Clip { Name = Encoding.UTF8.GetString(data, o, n) };
                o += n;
                clip.Tags = BitConverter.ToUInt16(data, o);
                int len = clip.Length = BitConverter.ToUInt16(data, o + 2);
                clip.Event = BitConverter.ToInt16(data, o + 4);
                o += 6;
                clip.Root = new Vector2[len];
                clip.Yaw = new float[len];
                clip.Hips = new Vector3[len];
                clip.Bones = new Quaternion[len * bones];
                float F(int k) => BitConverter.ToSingle(data, k);
                for (int i = 0; i < len; i++, o += 24)
                {
                    clip.Root[i] = new Vector2(F(o), F(o + 4));
                    clip.Yaw[i] = F(o + 8);
                    clip.Hips[i] = new Vector3(F(o + 12), F(o + 16), F(o + 20));
                }
                for (int i = 0; i < len * bones; i++, o += 8)
                    clip.Bones[i] = Quaternion.Normalize(new Quaternion(BitConverter.ToInt16(data, o), BitConverter.ToInt16(data, o + 2), BitConverter.ToInt16(data, o + 4), BitConverter.ToInt16(data, o + 6)));
                clip.Contact = new byte[len];
                Array.Copy(data, o, clip.Contact, 0, len);
                o += len;
                Add(clip);
                Add(Mirror(clip, body));
            }
            foreach (var c in Clips) if (c.Name.StartsWith("Loop")) c.Loop = c.Event;
            BuildFeatures(body);
            FindStands(body);
        }

        void Add(Clip c)
        {
            float d = 0;
            for (int i = 1; i < c.Length; i++) d += Vector2.Distance(c.Root[i], c.Root[i - 1]);
            c.Speed = d / Math.Max(1, c.Length - 1) * Fps;
            // Real walking, not a run that starts slowly: anyone strolling is shown with these alone.
            if ((c.Tags & Run) != 0 && (c.Tags & Action) == 0 && c.Speed < 1.6f && Strolls(c)) c.Tags |= Walk;
            named[c.Name] = Clips.Count;
            Clips.Add(c);
        }

        /// <summary>Never faster than a walk and never sideways or backwards: jogging to a stop and side-steps are slow on average too, but no way for a coach to cross a room.</summary>
        static bool Strolls(Clip c)
        {
            const int span = 10;
            for (int f = 0; f + span < c.Length; f += 5)
            {
                Vector2 step = Turn(c.Root[f + span] - c.Root[f], c.Yaw[f + span / 2]);
                float speed = step.Length() * Fps / span;
                if (speed > 2.2f || speed > 0.7f && step.Y < step.Length() * 0.7f) return false;
            }
            return true;
        }

        public Clip Named(string name) => Clips[named[name]];
        public bool Has(string name) => named.ContainsKey(name);

        /// <summary>How long a recording lasts, in seconds at its own pace.</summary>
        public float Seconds(string name) => (Named(name).Length - 1f) / Fps;
        /// <summary>When in a recording the thing it is about happens, such as two hands that meet. Takes the name that Performer.Meet takes, too.</summary>
        public float Moment(string name) => (float)Named(Has(name) ? name : name + "A").Event / Fps;

        /// <summary>Where a recording has the body after so many seconds, for a cue at `at` that faces `yaw`, and which way it faces there.</summary>
        public Vector2 Where(string name, float seconds, Vector2 at, float yaw, float scale, bool mirrored, out float turned)
        {
            Vector2 p = Along(Named(mirrored ? name + "~" : name), seconds * Fps, out float turn);
            turned = yaw + turn;
            return at + Turn(p, -yaw) * scale;
        }

        internal static Vector2 Along(Clip c, float frame, out float yaw)
        {
            float f = Math.Max(0, Math.Min(c.Length - 1, frame));
            int a = (int)f, b = Math.Min(c.Length - 1, a + 1);
            yaw = c.Yaw[a] + (c.Yaw[b] - c.Yaw[a]) * (f - a);
            return Vector2.Lerp(c.Root[a], c.Root[b], f - a);
        }

        /// <summary>
        /// A place to start standing about: the recording whose feet are nearest to where his are now, among those he is
        /// given to. Every seed has its own favourites. At ease he may also fold his arms, put his hands on his hips or wander a little.
        /// </summary>
        public int Stands(int seed, bool atEase, Vector3 left, Vector3 right, int not, out int frame)
        {
            float best = float.MaxValue;
            int at = 0;
            for (int i = 0; i < stands.Count; i++)
            {
                var s = stands[i];
                if (s.AtEase && !atEase) continue;
                float own = ((uint)((seed * 131 + (s.Clip >> 1) * 7919) * 2654435761u) >> 16) / 65535f, here = ((uint)((seed * 17 + i * 104729) * 2654435761u) >> 16) / 65535f;
                float gap = Vector3.DistanceSquared(s.Left, left) + Vector3.DistanceSquared(s.Right, right);
                float cost = gap + own * 0.12f + here * 0.05f + (s.Clip >> 1 == not >> 1 ? 0.2f : 0);
                if (cost < best) { best = cost; at = i; }
            }
            frame = stands[at].Frame;
            return stands[at].Clip;
        }
        struct Place { public int Clip, Frame; public bool AtEase; public Vector3 Left, Right; }
        readonly List<Place> stands = new List<Place>();

        void FindStands(Skeleton body)
        {
            var pose = new Pose(body.Names.Length);
            int l = body.Find("FootL"), r = body.Find("FootR");
            for (int k = 0; k < Clips.Count; k++)
            {
                var c = Clips[k];
                if ((c.Tags & Stand) == 0 || c.Name.StartsWith("Talk")) continue;
                bool ease = c.Name.StartsWith("StandHips") || c.Name.StartsWith("StandFolded") || c.Name.StartsWith("StandWait");
                for (int f = 0; f + 20 < c.Length; f += 8)
                {
                    if (c.Contact[f] != 3) continue;
                    pose.Sample(c, f);
                    pose.Solve(body, body.Rest[1]);
                    stands.Add(new Place { Clip = k, Frame = f, AtEase = ease, Left = pose.Pos[l], Right = pose.Pos[r] });
                }
            }
            if (stands.Count > 0) return;
            for (int k = 0; k < Clips.Count; k++) if ((Clips[k].Tags & Idle) != 0) { stands.Add(new Place { Clip = k }); break; }
        }

        static Clip Mirror(Clip c, Skeleton body)
        {
            var m = new Clip { Name = c.Name + "~", Tags = c.Tags, Event = c.Event, Length = c.Length, Root = new Vector2[c.Length], Yaw = new float[c.Length], Hips = new Vector3[c.Length], Bones = new Quaternion[c.Bones.Length], Contact = new byte[c.Length] };
            int n = Bones;
            var twin = new int[n];
            for (int i = 0; i < n; i++)
            {
                string s = body.Names[i];
                int other = s.EndsWith("L") ? body.Find(s.Substring(0, s.Length - 1) + "R") : s.EndsWith("R") ? body.Find(s.Substring(0, s.Length - 1) + "L") : i;
                twin[i] = other < 0 ? i : other;
            }
            for (int f = 0; f < c.Length; f++)
            {
                m.Root[f] = new Vector2(-c.Root[f].X, c.Root[f].Y);
                m.Yaw[f] = -c.Yaw[f];
                m.Hips[f] = new Vector3(-c.Hips[f].X, c.Hips[f].Y, c.Hips[f].Z);
                for (int b = 0; b < n; b++)
                {
                    var q = c.Bones[f * n + twin[b]];
                    m.Bones[f * n + b] = new Quaternion(q.X, -q.Y, -q.Z, q.W);
                }
                int k = c.Contact[f];
                m.Contact[f] = (byte)((k & 1) << 1 | (k & 2) >> 1);
            }
            return m;
        }

        // ---- features --------------------------------------------------------

        void BuildFeatures(Skeleton body)
        {
            count = 0;
            foreach (var c in Clips) if ((c.Tags & (Action | Stand)) == 0) count += c.Length;
            features = new float[count * Features];
            crouched = new float[count];
            frameClip = new int[count];
            frameIndex = new int[count];
            var pose = new Pose(body.Names.Length);
            int fl = body.Find("FootL"), fr = body.Find("FootR"), at = 0;
            for (int k = 0; k < Clips.Count; k++)
            {
                var c = Clips[k];
                if ((c.Tags & (Action | Stand)) != 0) continue;
                var left = new Vector3[c.Length];
                var right = new Vector3[c.Length];
                for (int f = 0; f < c.Length; f++)
                {
                    pose.Sample(c, f);
                    pose.Solve(body, body.Rest[1]);
                    left[f] = pose.Pos[fl];
                    right[f] = pose.Pos[fr];
                }
                for (int f = 0; f < c.Length; f++, at++)
                {
                    frameClip[at] = k;
                    frameIndex[at] = f;
                    float low = Math.Max(0, 1.15f - c.Hips[f].Y) / 0.1f;
                    crouched[at] = low * low;
                    Describe(c, f, left, right, features, at * Features);
                }
            }
            for (int j = 0; j < Features; j++)
            {
                double sum = 0, sq = 0;
                for (int i = 0; i < count; i++) { double v = features[i * Features + j]; sum += v; sq += v * v; }
                double sd = Math.Sqrt(Math.Max(1e-6, sq / count - sum / count * (sum / count)));
                // The path matters most, then facing, then keeping the feet in step.
                float weight = j < 6 ? 1.25f : j < 12 ? 1f : j < 18 ? 0.75f : 0.6f;
                scale[j] = weight / (float)sd;
            }
            for (int i = 0; i < count; i++) for (int j = 0; j < Features; j++) features[i * Features + j] *= scale[j];
            BuildBuckets();
        }

        void BuildBuckets()
        {
            var run = new List<int>();
            var def = new List<int>();
            var drib = new List<int>();
            var idle = new List<int>();
            var walk = new List<int>();
            for (int i = 0; i < count; i++)
            {
                var c = Clips[frameClip[i]];
                if (frameIndex[i] > c.Length - 6) continue;
                int t = c.Tags;
                if ((t & Dribble) != 0) drib.Add(i);
                if ((t & Defend) != 0 && (t & Dribble) == 0) def.Add(i);
                if ((t & Run) != 0 && (t & Dribble) == 0) run.Add(i);
                if (((t & Idle) != 0 || (t & Walk) != 0) && (t & Dribble) == 0) idle.Add(i);
                if ((t & Walk) != 0 && (t & Dribble) == 0) walk.Add(i);
            }
            runIdx = run.ToArray();
            defendIdx = def.ToArray();
            dribbleIdx = drib.ToArray();
            idleIdx = idle.ToArray();
            walkIdx = walk.ToArray();
        }

        static void Describe(Clip c, int f, Vector3[] left, Vector3[] right, float[] to, int o)
        {
            float yaw = c.Yaw[f];
            int last = c.Length - 1, back = Math.Max(0, last - 2);
            Vector2 drift = last > 0 ? (c.Root[last] - c.Root[back]) / Math.Max(1, last - back) : Vector2.Zero;
            for (int k = 0; k < 3; k++)
            {
                int t = f + ahead[k];
                Vector2 p = c.Root[Math.Min(t, last)] + drift * Math.Max(0, t - last);
                Vector2 d = Turn(p - c.Root[f], yaw);
                float dy = c.Yaw[Math.Min(t, last)] - yaw;
                to[o + k * 2] = d.X;
                to[o + k * 2 + 1] = d.Y;
                to[o + 6 + k * 2] = MathF.Sin(dy);
                to[o + 6 + k * 2 + 1] = MathF.Cos(dy);
            }
            int n = Math.Min(f + 1, last), m = Math.Max(0, n - 1);
            Vector3 lv = (left[n] - left[m]) * Fps, rv = (right[n] - right[m]) * Fps;
            Put(to, o + 12, left[f]);
            Put(to, o + 15, right[f]);
            Put(to, o + 18, lv);
            Put(to, o + 21, rv);
        }

        static void Put(float[] a, int o, Vector3 v) { a[o] = v.X; a[o + 1] = v.Y; a[o + 2] = v.Z; }

        /// <summary>World to local on the floor, for a body turned by yaw (zero faces +Z).</summary>
        public static Vector2 Turn(Vector2 v, float yaw)
        {
            float c = MathF.Cos(yaw), s = MathF.Sin(yaw);
            return new Vector2(v.X * c - v.Y * s, v.X * s + v.Y * c);
        }

        /// <summary>
        /// Finds the best frame for a path and a pose. Carrying on with the current frame gets a head start, so a
        /// body only jumps when somewhere else is clearly better, and right after a jump much better: a man does not change his mind twice in a step. Upright is how much crouching counts against a frame.
        /// </summary>
        public bool Search(float[] query, int tags, int nowClip, int nowFrame, out int clip, out int frame, float upright = 0, float since = 9, float urgent = 0)
        {
            Span<float> q = stackalloc float[Features];
            for (int j = 0; j < Features; j++) q[j] = query[j] * scale[j];
            float best = float.MaxValue, stay = float.MaxValue;
            int at = -1;
            int[] bucket = tags == Dribble ? dribbleIdx
                : tags == Defend ? defendIdx
                : tags == Run ? runIdx
                : tags == Idle ? idleIdx
                : tags == Walk ? walkIdx
                : null;
            int n = bucket != null ? bucket.Length : count;
            for (int k = 0; k < n; k++)
            {
                int i = bucket != null ? bucket[k] : k;
                var c = Clips[frameClip[i]];
                if (bucket == null)
                {
                    // Nobody dribbles without a ball, and nobody out of the game slides about in a defender's stance.
                    bool wrong = (c.Tags & Dribble & ~tags) != 0 || upright > 1 && (c.Tags & Defend & ~tags) != 0;
                    // Somebody who only moves a little may do it with any slow walk.
                    bool near = (c.Tags & tags) != 0, slow = !near && (tags & Idle) != 0 && (c.Tags & Walk) != 0;
                    if (!near && !slow || wrong) { k += c.Length - 1 - frameIndex[i]; continue; }
                    if (frameIndex[i] > c.Length - 6) continue;
                }
                else if (upright > 1 && (c.Tags & Defend & ~tags) != 0) continue;
                bool exact = (c.Tags & tags) == tags;
                bool slowWalk = !exact && (tags & Idle) != 0 && (c.Tags & Walk) != 0;
                float cost = (exact ? 0 : slowWalk ? 0.15f : 0.4f) + upright * crouched[i];
                int o = i * Features;
                for (int j = 0; j < Features && cost < best; j++) { float d = features[o + j] - q[j]; cost += d * d; }
                if (frameClip[i] == nowClip && Math.Abs(frameIndex[i] - nowFrame) <= 2) { stay = Math.Min(stay, cost); }
                if (cost < best) { best = cost; at = i; }
            }
            clip = at < 0 ? nowClip : frameClip[at];
            frame = at < 0 ? nowFrame : frameIndex[at];
            float u = Math.Max(0f, Math.Min(1f, urgent));
            float stayFactor = 0.55f + 0.25f * u;
            float bias = 0.2f * (1f - 0.8f * u) + 2f * MathF.Exp(-since / 0.4f) * (1f - 0.75f * u);
            return at >= 0 && !(clip == nowClip && Math.Abs(frame - nowFrame) <= 4) && best < stay * stayFactor - bias;
        }
    }

    /// <summary>A body's pose: bone rotations against their parents, and where that puts every joint.</summary>
    public sealed class Pose
    {
        public Vector3 Hips;
        public readonly Quaternion[] Local, World;
        public readonly Vector3[] Pos;
        public int Contact;

        public Pose(int bones) { Local = new Quaternion[bones]; World = new Quaternion[bones]; Pos = new Vector3[bones]; }

        public void Sample(Clip c, float frame)
        {
            int n = MotionLibrary.Bones;
            float f = Math.Max(0, Math.Min(c.Length - 1, frame));
            int a = (int)f, b = Math.Min(c.Length - 1, a + 1);
            float t = f - a;
            Hips = Vector3.Lerp(c.Hips[a], c.Hips[b], t);
            for (int i = 0; i < n; i++) Local[i] = t < 0.01f ? c.Bones[a * n + i] : Quaternion.Slerp(c.Bones[a * n + i], c.Bones[b * n + i], t);
            for (int i = n; i < Local.Length; i++) Local[i] = Quaternion.Identity;
            Contact = c.Contact[t < 0.5f ? a : b];
        }

        /// <summary>Works out joint positions, in the body's own space.</summary>
        public void Solve(Skeleton body, Vector3[] rest)
        {
            for (int i = 0; i < Local.Length; i++)
            {
                int p = body.Parents[i];
                if (p < 0) { World[i] = Local[i]; Pos[i] = Hips; continue; }
                World[i] = World[p] * Local[i];
                Pos[i] = Pos[p] + Vector3.Transform(rest[i] - rest[p], World[p]);
            }
        }

        /// <summary>Puts bones from i down back where they belong after bone i has been turned in the world.</summary>
        public void Refresh(Skeleton body, Vector3[] rest, int from)
        {
            int up = body.Parents[from];
            Local[from] = up < 0 ? World[from] : Quaternion.Conjugate(World[up]) * World[from];
            for (int i = from + 1; i < Local.Length; i++)
            {
                int p = body.Parents[i];
                World[i] = World[p] * Local[i];
                Pos[i] = Pos[p] + Vector3.Transform(rest[i] - rest[p], World[p]);
            }
        }

        /// <summary>Bends a two-bone limb so its end reaches a point, as far as the limb allows.</summary>
        public void Reach(Skeleton body, Vector3[] rest, int root, Vector3 target, float weight)
        {
            if (weight <= 0.001f) return;
            int mid = root + 1, end = root + 2;
            Vector3 a = Pos[root], b = Pos[mid], c = Pos[end];
            Vector3 goal = target;
            if (weight < 0.999f && (c - a).LengthSquared() > 1e-4f && (target - a).LengthSquared() > 1e-4f)
            {
                // Part of the way there is part of the way round the shoulder, not straight through it.
                float reach = Vector3.Distance(c, a), far = Math.Min(Vector3.Distance(target, a), Vector3.Distance(a, b) + Vector3.Distance(b, c));
                Vector3 from = (c - a) / reach, to = Vector3.Normalize(target - a), way = Vector3.Transform(from, Quaternion.Slerp(Quaternion.Identity, Between(from, to), weight));
                // From hanging down to straight up, an arm goes by the front.
                float turned = Math.Max(0, Math.Min(1, (-0.2f - Vector3.Dot(from, to)) / 0.6f));
                if (turned > 0) way = Vector3.Normalize(Vector3.Lerp(way, from * ((1 - weight) * (1 - weight)) + Vector3.UnitZ * (2 * weight * (1 - weight)) + to * (weight * weight), turned));
                goal = a + way * (reach + (far - reach) * weight);
                // Close to the shoulder the way there turns round with every centimetre: there he goes straight at it.
                float near = Math.Max(0, Math.Min(1, (0.42f - Vector3.Distance(target, a)) / 0.2f));
                if (near > 0) goal = Vector3.Lerp(goal, Vector3.Lerp(c, target, weight), near * near * (3 - 2 * near));
            }
            float ab = Vector3.Distance(a, b), bc = Vector3.Distance(b, c);
            // Near full stretch it gives a little: the last centimetre would otherwise snap the knee or the elbow straight.
            bool isLeg = rest[end].Y < 0.3f;
            float Give = isLeg ? 0.04f : 0.022f;
            float d = Math.Max(Math.Abs(ab - bc) + 0.02f, Vector3.Distance(a, goal)), full = ab + bc - 0.004f;
            if (d > full - Give) d = full - Give * MathF.Exp((full - Give - d) / Give);
            Vector3 dir = Vector3.Normalize(goal - a);
            // Keep the joint bending the way it already does.
            // The limb swings over to the new line as a whole, or a knee that ended up behind it would bend backwards.
            Vector3 pole = b - a;
            if ((c - a).LengthSquared() > 1e-4f) pole = Vector3.Transform(pole, Between(c - a, dir));
            pole -= dir * Vector3.Dot(pole, dir);
            // A knee that is all but straight tracks over the toes with a slight anatomical outward bias.
            if (isLeg)
            {
                float straight = 1f - Math.Min(1f, pole.Length() / 0.16f);
                Vector3 toeDir = Pos[end + 1] - Pos[end];
                Vector3 toePole = (toeDir.LengthSquared() > 1e-6f ? Vector3.Normalize(toeDir) * 0.08f : Vector3.Zero)
                    + Vector3.Transform(new Vector3(rest[end].X < 0 ? -0.02f : 0.02f, 0, 0.05f), World[0]);
                pole += toePole * (0.35f + 0.65f * straight);
            }
            else
            {
                // Elbows bend backward (-Z) and slightly outward when the hand is low, never forward like a knee.
                float straight = 1f - Math.Min(1f, pole.Length() / 0.14f);
                float side = rest[end].X < 0 ? -1f : 1f;
                float high = Math.Max(0f, Math.Min(1f, (goal.Y - a.Y + 0.25f) / 0.55f));
                Vector3 chestPole = Vector3.Transform(new Vector3(side * 0.42f, -0.35f * high - 0.15f, -0.85f * (1f - high) + 0.25f * high), World[2]);
                chestPole -= dir * Vector3.Dot(chestPole, dir);
                if (chestPole.LengthSquared() > 1e-6f)
                    pole += Vector3.Normalize(chestPole) * (0.04f + 0.12f * straight);
            }
            if (pole.LengthSquared() < 1e-5f)
                pole = isLeg ? Vector3.Transform(new Vector3(0, 0, 1), World[root])
                    : Vector3.Transform(new Vector3(rest[end].X < 0 ? -0.4f : 0.4f, -0.2f, -0.85f), World[2]);
            pole = Vector3.Normalize(pole - dir * Vector3.Dot(pole, dir));
            float x = (ab * ab - bc * bc + d * d) / (2 * d);
            float y = MathF.Sqrt(Math.Max(0, ab * ab - x * x));
            Vector3 elbow = a + dir * x + pole * y;
            World[root] = Quaternion.Normalize(Between(b - a, elbow - a) * World[root]);
            Refresh(body, rest, root);
            World[mid] = Quaternion.Normalize(Between(Pos[end] - Pos[mid], a + dir * d - Pos[mid]) * World[mid]);
            Refresh(body, rest, mid);
        }

        public static Quaternion Between(Vector3 from, Vector3 to)
        {
            from = Vector3.Normalize(from);
            to = Vector3.Normalize(to);
            float d = Vector3.Dot(from, to);
            if (d < -0.9999f) return Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.PI);
            Vector3 c = Vector3.Cross(from, to);
            return Quaternion.Normalize(new Quaternion(c.X, c.Y, c.Z, 1 + d));
        }
    }
}
