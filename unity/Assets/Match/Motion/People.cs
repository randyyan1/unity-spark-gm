using System;
using System.Collections.Generic;
using System.Numerics;
using System.Text;

namespace Bm.Match
{
    /// <summary>One person's own body: their points, joints and height. Everything they wear is placed on it.</summary>
    public sealed class Person
    {
        public LookSpec Look;
        public Vector3[] Body, Joints;
        public float HeadSize = 1;
        public int Build;
        public string Wear;         // in a coach's clothes: suit, shirt or zip
    }

    public enum Detail { Full, Light, Faint }

    /// <summary>
    /// Everything Tools/build_people.py wrote: one body whose points can be moved by shapes for build, ancestry, age and
    /// the face, and the skin, hair and clothes tied to it. The menus use the same body, so a player looks the same in both.
    /// </summary>
    public sealed class People
    {
        sealed class Nudge { public float Step; public ushort[] At; public short[] By; }

        public sealed class Piece
        {
            public string Name;
            public int Count;
            public Vector2[] Uv;
            public byte[] Bones, Weights;
            public int[] Triangles;
            internal readonly int[][] Lighter = new int[3][];
            /// <summary>The triangles for this much detail: as made, for the wide view, or for shadows and reflections.</summary>
            public int[] At(Detail d) => Lighter[(int)d] ?? (d == Detail.Faint ? Lighter[(int)Detail.Light] : null) ?? Triangles;
            public ushort[] Ref;
            public float[] Mix;
            public Vector3[] Off;
            /// <summary>For skin: metres inside the hair, how much it recedes, crown, clipper fade, metres inside the beard, goatee and moustache, open sky.</summary>
            public float[][] Extra;
            public int[] Same;              // corners in one place share a normal across texture seams
        }

        public const int Hair = 0, Recede = 1, Crown = 2, Fade = 3, Beard = 4, Goatee = 5, Stache = 6, Sky = 7;

        readonly Vector3[] rest;
        readonly ushort[][] joints;
        readonly Dictionary<string, Nudge> shapes = new Dictionary<string, Nudge>();
        readonly Dictionary<string, Piece> pieces = new Dictionary<string, Piece>();
        readonly Skeleton skeleton;
        readonly int fixedBuilds, headBone;
        readonly List<Person> cast = new List<Person>();

        public People(byte[] d, Skeleton skeleton)
        {
            this.skeleton = skeleton;
            fixedBuilds = skeleton.Rest.Length;
            headBone = skeleton.Find("Head");
            int nv = BitConverter.ToUInt16(d, 8), nb = BitConverter.ToUInt16(d, 10), ns = BitConverter.ToUInt16(d, 12), np = BitConverter.ToUInt16(d, 14), o = 16;
            string Text() { int n = d[o++]; string s = Encoding.UTF8.GetString(d, o, n); o += n; return s; }
            float F() { o += 4; return BitConverter.ToSingle(d, o - 4); }
            Vector3[] Points(int n) { var v = new Vector3[n]; for (int i = 0; i < n; i++) v[i] = new Vector3(F(), F(), F()); return v; }
            ushort[] Shorts(int n) { var v = new ushort[n]; Buffer.BlockCopy(d, o, v, 0, n * 2); o += n * 2; return v; }
            short[] Signed(int n) { var v = new short[n]; Buffer.BlockCopy(d, o, v, 0, n * 2); o += n * 2; return v; }
            byte[] Bytes(int n) { var v = new byte[n]; Buffer.BlockCopy(d, o, v, 0, n); o += n; return v; }
            rest = Points(nv);
            joints = new ushort[nb][];
            for (int i = 0; i < nb; i++) joints[i] = Shorts(d[o++]);
            var plain = Joints(rest);
            for (int i = 0; i < ns; i++)
            {
                string name = Text();
                var s = shapes[name] = new Nudge { Step = F() };
                int n = BitConverter.ToUInt16(d, o);
                o += 2;
                s.At = Shorts(n);
                s.By = Signed(n * 3);
            }
            for (int i = 0; i < np; i++)
            {
                var p = new Piece { Name = Text(), Count = BitConverter.ToUInt16(d, o) };
                int n = p.Count, t = BitConverter.ToInt32(d, o + 2);
                o += 6;
                p.Uv = new Vector2[n];
                for (int k = 0; k < n; k++) p.Uv[k] = new Vector2(F(), F());
                p.Bones = Bytes(n * 4);
                p.Weights = Bytes(n * 4);
                p.Triangles = Array.ConvertAll(Shorts(t), x => (int)x);
                p.Ref = Shorts(n * 4);
                p.Mix = new float[n * 4];
                for (int k = 0; k < n * 4; k++) p.Mix[k] = F();
                p.Off = Points(n);
                p.Extra = new float[d[o++]][];
                for (int e = 0; e < p.Extra.Length; e++)
                {
                    float step = F();
                    p.Extra[e] = Array.ConvertAll(Signed(n), x => x * step);
                }
                var seen = new Dictionary<(int, int, int), int>();
                p.Same = new int[n];
                var at = Place(p, rest, null);
                Hands.Share(skeleton, plain, at, p.Bones, p.Weights);
                Neck.Share(skeleton, plain, at, p.Bones, p.Weights);
                for (int k = 0; k < n; k++)
                {
                    var key = ((int)MathF.Round(at[k].X * 2e5f), (int)MathF.Round(at[k].Y * 2e5f), (int)MathF.Round(at[k].Z * 2e5f));
                    if (!seen.TryGetValue(key, out int first)) seen[key] = first = k;
                    p.Same[k] = first;
                }
                pieces[p.Name] = p;
            }
        }

        /// <summary>Takes in the shorter lists of triangles that Tools/lighten_people.py wrote.</summary>
        public void Lighten(byte[] d)
        {
            int o = 4;
            for (int i = BitConverter.ToInt32(d, 0); i > 0; i--)
            {
                string[] name = Encoding.UTF8.GetString(d, o + 1, d[o]).Split(':');
                o += 1 + d[o];
                var t = new ushort[BitConverter.ToInt32(d, o)];
                Buffer.BlockCopy(d, o + 4, t, 0, t.Length * 2);
                o += 4 + t.Length * 2;
                Get(name[0]).Lighter[int.Parse(name[1])] = Array.ConvertAll(t, x => (int)x);
            }
        }

        public Piece Get(string name) => pieces.TryGetValue(name, out var p) ? p : null;

        /// <summary>The person standing on this build of the skeleton, or null for the plain builds.</summary>
        public Person At(int build) => build >= fixedBuilds && build - fixedBuilds < cast.Count ? cast[build - fixedBuilds] : null;

        /// <summary>Forgets everyone, for a new match.</summary>
        public void Reset()
        {
            cast.Clear();
            Array.Resize(ref skeleton.Rest, fixedBuilds);
            Array.Resize(ref skeleton.Heights, fixedBuilds);
        }

        /// <summary>Shapes a body for this look, or an invented one, and gives it its own build on the skeleton. Returns that build.</summary>
        public int Cast(LookSpec look, float heightMetres, int seed, float age)
        {
            if (look == null || look.shapes == null || look.shapes.Length == 0) look = Anyone(seed, age);
            var p = new Person { Look = look, Body = (Vector3[])rest.Clone(), Build = fixedBuilds + cast.Count, HeadSize = MathF.Pow(2f / heightMetres, 0.55f) };
            for (int i = 0; i < look.shapes.Length && i < look.amounts.Length; i++) Add(p.Body, look.shapes[i], look.amounts[i]);
            RoundCrown(p.Body);
            Joint(p);
            // Allometric girth compensation: human height scales ~1.0 while torso/limb girth scales ~height^0.68.
            // Because Performer applies uniform Scale later, pre-compensating X/Z in rest pose prevents tall centers from looking inflated and guards from looking shrunken.
            float clampedH = Math.Max(1.75f, Math.Min(2.30f, heightMetres));
            float girthScale = MathF.Pow(2.00f / clampedH, 0.32f);
            if (MathF.Abs(girthScale - 1f) > 0.005f)
            {
                Vector3 hipC = p.Joints[0];
                float neckY = p.Joints[skeleton.Find("Neck")].Y;
                for (int i = 0; i < p.Body.Length; i++)
                {
                    // Keep the head/neck at natural proportions (handled by HeadSize) and smoothly taper above the collar.
                    float tBody = 1f - Math.Max(0f, Math.Min(1f, (p.Body[i].Y - (neckY - 0.04f)) / 0.08f));
                    float g = 1f + (girthScale - 1f) * tBody;
                    p.Body[i].X = hipC.X + (p.Body[i].X - hipC.X) * g;
                    p.Body[i].Z = hipC.Z + (p.Body[i].Z - hipC.Z) * g;
                }
                Joint(p);
            }
            Neck.Build(p.Body, p.Joints[skeleton.Find("Neck")], p.Joints[headBone]);
            // Back on the floor, hips over the origin.
            float floor = float.MaxValue, top = 0;
            foreach (var v in Place(Get("Shoes"), p.Body, null)) floor = Math.Min(floor, v.Y);
            var shift = new Vector3(0, -floor, -p.Joints[0].Z);
            for (int i = 0; i < p.Body.Length; i++) p.Body[i] += shift;
            Joint(p);
            foreach (var v in Place(Get("Scalp"), p.Body, null)) top = Math.Max(top, v.Y);
            cast.Add(p);
            Array.Resize(ref skeleton.Rest, p.Build + 1);
            Array.Resize(ref skeleton.Heights, p.Build + 1);
            skeleton.Rest[p.Build] = p.Joints;
            skeleton.Heights[p.Build] = top;
            return p.Build;
        }

        void Add(Vector3[] body, string shape, float amount)
        {
            if (!shapes.TryGetValue(shape, out var s)) return;
            float f = s.Step * amount;
            for (int i = 0, j = 0; i < s.At.Length; i++, j += 3) body[s.At[i]] += new Vector3(s.By[j], s.By[j + 1], s.By[j + 2]) * f;
        }

        int[] skull;
        int crownAt, chinAt, eyeAt;
        float eyeLine;
        const float ToCrown = 0.127f, ToChin = 0.129f;   // from the eye line of the rest body, in metres
        const int Slices = 12;

        /// <summary>Several shapes together can leave a skull tall and narrow at the top, like an egg. No real one is, so it is
        /// filled out again, the same way as roundCrown() in src/figure/figureData.js.</summary>
        void RoundCrown(Vector3[] body)
        {
            if (skull == null)
            {
                float low = float.MaxValue, high = float.MinValue, deep = 0;
                var eyes = Place(Get("Eyes"), rest, null);
                foreach (var v in eyes) { low = Math.Min(low, v.Y); high = Math.Max(high, v.Y); deep += v.Z / eyes.Length; }
                eyeLine = (low + high) / 2;
                var list = new List<int>();
                for (int i = 0; i < rest.Length; i++)
                {
                    var v = rest[i];
                    if (v.Y > eyeLine && MathF.Abs(v.X) < 0.12f) list.Add(i);
                    if (MathF.Abs(v.X) < 0.004f && v.Z > deep - 0.035f && MathF.Abs(v.Y - eyeLine + ToChin) < MathF.Abs(rest[chinAt].Y - eyeLine + ToChin)) chinAt = i;
                }
                int Near(float y) { int best = list[0]; foreach (int i in list) if (MathF.Abs(rest[i].Y - y) + MathF.Abs(rest[i].X) < MathF.Abs(rest[best].Y - y) + MathF.Abs(rest[best].X)) best = i; return best; }
                crownAt = Near(eyeLine + ToCrown);
                eyeAt = Near(eyeLine + 0.001f);
                skull = list.ToArray();
            }
            float eye = body[eyeAt].Y, rise = (body[crownAt].Y - eye) / ToCrown, squash = Math.Min(1, 1.04f * (eye - body[chinAt].Y) / ToChin / rise);
            float[] was = new float[Slices + 1], now = new float[Slices + 1], fill = new float[Slices + 1];
            foreach (int i in skull)
            {
                int k = Math.Min(Slices, (int)MathF.Round((rest[i].Y - eyeLine) / ToCrown * Slices));
                was[k] = Math.Max(was[k], MathF.Abs(rest[i].X));
                now[k] = Math.Max(now[k], MathF.Abs(body[i].X));
            }
            float whole = now[3] / Math.Max(1e-4f, was[3]);
            for (int k = 0; k <= Slices; k++) fill[k] = k < 3 || now[k] <= 0 ? 1 : Math.Min(1.3f, Math.Max(1, was[k] * whole / now[k]));
            foreach (int i in skull)
            {
                float t = Math.Max(0, Math.Min(Slices - 0.001f, (rest[i].Y - eyeLine) / ToCrown * Slices));
                int k = (int)t;
                body[i].X *= fill[k] + (fill[k + 1] - fill[k]) * (t - k);
                body[i].Y = eye + (body[i].Y - eye) * (1 + (squash - 1) * Math.Min(1, t / 3));
            }
        }

        void Joint(Person p) => p.Joints = Joints(p.Body);

        Vector3[] Joints(Vector3[] body)
        {
            var at = new Vector3[joints.Length];
            for (int i = 0; i < joints.Length; i++)
            {
                foreach (ushort v in joints[i]) at[i] += body[v];
                at[i] /= joints[i].Length;
            }
            return Hands.Joints(skeleton, at);
        }

        static Vector3[] Place(Piece p, Vector3[] body, Person who)
        {
            var v = new Vector3[p.Count];
            for (int i = 0, k = 0; i < p.Count; i++)
            {
                var at = p.Off[i];
                for (int e = 0; e < 4; e++, k++) if (p.Mix[k] != 0) at += body[p.Ref[k]] * p.Mix[k];
                v[i] = at;
            }
            return v;
        }

        /// <summary>Where a piece sits on this person. Very tall men do not have very big heads, so the head keeps its own size.</summary>
        public Vector3[] Place(Piece p, Person who)
        {
            var v = Place(p, who.Body, who);
            Vector3 head = who.Joints[headBone];
            for (int i = 0; i < v.Length; i++)
            {
                float w = 0;
                for (int k = i * 4; k < i * 4 + 4; k++) if (p.Bones[k] == headBone) w += p.Weights[k] / 255f;
                if (w > 0) v[i] += (v[i] - head) * ((who.HeadSize - 1) * w);
            }
            return v;
        }

        public static Vector3[] Normals(Piece p, Vector3[] at)
        {
            var sum = new Vector3[at.Length];
            for (int i = 0; i < p.Triangles.Length; i += 3)
            {
                int a = p.Triangles[i], b = p.Triangles[i + 1], c = p.Triangles[i + 2];
                var n = Vector3.Cross(at[b] - at[a], at[c] - at[a]);
                sum[p.Same[a]] += n;
                sum[p.Same[b]] += n;
                sum[p.Same[c]] += n;
            }
            var to = new Vector3[at.Length];
            for (int i = 0; i < to.Length; i++) { var n = sum[p.Same[i]]; float l = n.Length(); to[i] = l > 0 ? n / l : Vector3.UnitY; }
            return to;
        }

        /// <summary>
        /// Brings muscles out: each normal leans further away from the soft shape round it, and the grooves between muscles get
        /// darker. Athletes are lean, and the body underneath is smooth. Amount runs from 0, as it is, to about 1.5.
        /// </summary>
        public static void Define(Piece p, Vector3[] at, Vector3[] n, float[] groove, Func<int, float> amount)
        {
            const int Rounds = 14;
            int count = at.Length;
            var deg = new int[count];
            int[] t = p.Triangles, same = p.Same;
            for (int i = 0; i < t.Length; i++) deg[same[t[i]]] += 2;
            Vector3[] soft = new Vector3[count], round = new Vector3[count], sumN = new Vector3[count], sumP = new Vector3[count];
            for (int i = 0; i < count; i++) { soft[i] = n[same[i]]; round[i] = at[same[i]]; }
            for (int k = 0; k < Rounds; k++)
            {
                Array.Clear(sumN, 0, count);
                Array.Clear(sumP, 0, count);
                for (int i = 0; i < t.Length; i += 3)
                {
                    int a = same[t[i]], b = same[t[i + 1]], c = same[t[i + 2]];
                    Vector3 all = soft[a] + soft[b] + soft[c], mid = round[a] + round[b] + round[c];
                    sumN[a] += all - soft[a]; sumN[b] += all - soft[b]; sumN[c] += all - soft[c];
                    sumP[a] += mid - round[a]; sumP[b] += mid - round[b]; sumP[c] += mid - round[c];
                }
                for (int i = 0; i < count; i++)
                {
                    if (deg[i] == 0) continue;
                    soft[i] = Vector3.Normalize(soft[i] + sumN[i] / deg[i]);
                    round[i] = (round[i] + sumP[i] / deg[i]) * 0.5f;
                }
            }
            for (int i = 0; i < count; i++)
            {
                float k = amount(i);
                if (k <= 0) continue;
                int s = same[i];
                // Limbs shrink as they are smoothed, so only what lies deeper than that is a groove.
                float deep = Vector3.Dot(round[s] - at[s], n[i]);
                groove[i] = 1 - Math.Clamp((deep + 0.0006f) / 0.0035f, 0, 1) * 0.55f * Math.Min(1, k);
                n[i] = Vector3.Normalize(n[i] + (n[i] - soft[s]) * k);
            }
        }

        // ---- people the front office does not know: referees, assistants ---------------------------

        /// <summary>An invented face of about this age, always the same for the same seed.</summary>
        public LookSpec Anyone(int seed, float age, bool shaved = false)
        {
            var luck = new Random(seed * 7919 + 13);
            float R() => (float)luck.NextDouble();
            float african = R() < 0.5f ? 0.85f : 0.05f, old = Math.Max(0, Math.Min(1, (age - 26) / 30)), size = R();
            bool tight = african > 0.5f;
            string[] dark = { "#684434", "#8a5d47", "#4b3127" }, pale = { "#dca986", "#e8bd9e", "#c58e6b" }, black = { "#14100e", "#1d1512" }, fair = { "#2a1b12", "#4a2f1b", "#6b4a2c" };
            float bald = R() * R() * 1.3f * old;
            var look = new LookSpec
            {
                skin = (tight ? dark : pale)[luck.Next(3)], hair = tight ? black[luck.Next(2)] : fair[luck.Next(3)], tight = tight, old = old, lines = old,
                hairline = Math.Min(1, bald), grey = Math.Max(0, Math.Min(1, (age - 38) / 25 + R() * 0.4f - 0.2f)), iris = tight || R() < 0.4f ? "brown" : R() < 0.5f ? "blue" : "grey",
                hairstyle = bald > 0.6f ? "bald" : tight ? (R() < 0.6f ? "fade" : "buzz") : (R() < 0.5f ? "crop" : "slick"), brows = luck.Next(6)
            };
            if (!shaved && R() < 0.5f) { look.beardStyle = R() < 0.5f ? "stubble" : R() < 0.5f ? "goatee" : "short"; look.beard = look.beardStyle != "stubble"; look.beardAmount = 0.9f; look.beardGrey = Math.Min(1, look.grey * 1.4f); }
            var names = new List<string> { "ancestry:african", "ancestry:caucasian", "old:african", "old:caucasian", "build:wing", "build:guard", "build:heavy", "build:plain" };
            var amounts = new List<float> { african, 1 - african, african * old, (1 - african) * old, 0.4f, 0.6f * (1 - size), 0.6f * size, 0.38f };
            foreach (string s in shapes.Keys)
            {
                if (s.IndexOf(':') >= 0 || !s.EndsWith("+") || s.StartsWith("smile") || s.StartsWith("focus")) continue;
                float v = (R() + R() + R()) / 1.5f - 1;
                names.Add(v < 0 ? s.Substring(0, s.Length - 1) + "-" : s);
                amounts.Add(Math.Abs(v) * (s.StartsWith("frame") ? 0.4f : 1.1f));
            }
            look.shapes = names.ToArray();
            look.amounts = amounts.ToArray();
            return look;
        }
    }
}
