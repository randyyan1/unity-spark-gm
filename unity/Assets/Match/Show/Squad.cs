using System;
using System.Collections.Generic;
using System.Numerics;
using System.Text;

namespace Bm.Match
{
    /// <summary>
    /// The home side's dancers: eight women with a body and a face each, on the match's own bones. Tools/build_squad.py makes
    /// the file; the uniform is dyed by Squad.hlsl.
    /// </summary>
    public sealed class Squad
    {
        /// <summary>What a surface is made of. Squad.hlsl knows the same numbers.</summary>
        public const int Skin = 0, Eye = 1, Top = 2, Skirt = 3, Shoe = 4, Pom = 5, Hair = 6, Brow = 7, Lash = 8, Shorts = 9;

        public sealed class Woman
        {
            public float Height, Shade;
            public string SkinTex, HairMesh, EyeTex;
            public Vector3 HairTint;
        }
        sealed class Part { public string Name; public int What; public Vector2[] Uv; public byte[] Bones, Weights, Loose; public byte[][] Extra; public int[] T; public Vector3[][] P; }

        public readonly Woman[] Women;
        /// <summary>Their bones, one build each. The same names and order as the players', so they move to the same recordings.</summary>
        public readonly Skeleton Skeleton = new Skeleton();
        readonly List<Part> parts = new List<Part>();

        public Squad(byte[] d, Skeleton players)
        {
            if (d.Length < 14 || Encoding.ASCII.GetString(d, 0, 7) != "BMSQAD1") throw new ArgumentException("not a squad file");
            int women = BitConverter.ToUInt16(d, 8), bones = BitConverter.ToUInt16(d, 10), many = BitConverter.ToUInt16(d, 12), o = 14;
            string Text() { int n = d[o++]; string s = Encoding.UTF8.GetString(d, o, n); o += n; return s; }
            byte[] Bytes(int n) { var b = new byte[n]; Array.Copy(d, o, b, 0, n); o += n; return b; }
            float Number() { o += 4; return BitConverter.ToSingle(d, o - 4); }
            Women = new Woman[women];
            Skeleton.Names = new string[bones];
            Skeleton.Parents = new int[bones];
            Array.Copy(players.Names, Skeleton.Names, bones);
            Array.Copy(players.Parents, Skeleton.Parents, bones);
            Skeleton.Builds = new string[women];
            Skeleton.Heights = new float[women];
            Skeleton.Rest = new Vector3[women][];
            for (int k = 0; k < women; k++)
            {
                var w = Women[k] = new Woman { Height = Number() };
                Skeleton.Builds[k] = "dancer" + k;
                Skeleton.Heights[k] = Number();
                w.Shade = Number();
                w.SkinTex = "squad_" + Text();
                w.HairMesh = Text();
                w.HairTint = Shape.Rgb($"#{d[o]:x2}{d[o + 1]:x2}{d[o + 2]:x2}");
                o += 3;
                w.EyeTex = "people_eye_" + Text();
                Skeleton.Rest[k] = new Vector3[bones];
                for (int i = 0; i < bones; i++) Skeleton.Rest[k][i] = new Vector3(Number(), Number(), Number());
            }
            Hands.Grow(Skeleton);
            for (int p = 0; p < many; p++)
            {
                var part = new Part { Name = Text(), What = d[o++] };
                int n = BitConverter.ToUInt16(d, o), t = (int)BitConverter.ToUInt32(d, o + 2);
                o += 6;
                part.Uv = new Vector2[n];
                for (int i = 0; i < n; i++) part.Uv[i] = new Vector2(Number(), Number());
                part.Bones = Bytes(n * 4);
                part.Weights = Bytes(n * 4);
                part.Loose = Bytes(n);
                part.Extra = new byte[women][];
                for (int k = 0; k < women; k++) part.Extra[k] = Bytes(n);
                part.T = new int[t];
                for (int i = 0; i < t; i++, o += 2) part.T[i] = BitConverter.ToUInt16(d, o);
                part.P = new Vector3[women][];
                for (int k = 0; k < women; k++)
                {
                    part.P[k] = new Vector3[n];
                    for (int i = 0; i < n; i++, o += 6) part.P[k][i] = new Vector3(BitConverter.ToInt16(d, o), BitConverter.ToInt16(d, o + 2), BitConverter.ToInt16(d, o + 4)) / 10000f;
                }
                parts.Add(part);
            }
            if (o != d.Length) throw new ArgumentException("a squad file of the wrong length");
        }

        /// <summary>Most parts come again with fewer corners, with "Light" after their name, and once more with "Faint".</summary>
        bool Fits(Part p, Detail how)
        {
            string name = p.Name.Replace("Light", "").Replace("Faint", "");
            bool Has(string tag) => parts.Exists(q => q.Name == name + tag);
            return p.Name == name + (how == Detail.Faint && Has("Faint") ? "Faint" : how != Detail.Full && Has("Light") ? "Light" : "");
        }

        /// <summary>One of them, dressed. Light has a third of the triangles, Faint a seventh.</summary>
        public PersonMesh Dress(int who, Detail how)
        {
            var m = new PersonMesh();
            foreach (var p in parts)
            {
                if (p.What == Hair || p.What == Brow || p.What == Lash || !Fits(p, how)) continue;
                Add(m, p, who, i => new Vector4(p.What, p.Loose[i] / 255f, p.Extra[who][i] / 255f, 1));
            }
            return m;
        }

        /// <summary>Her hair, brows and lashes, for the shader that draws the players' hair (part 9 there).</summary>
        public PersonMesh HairOf(int who, Detail how)
        {
            var m = new PersonMesh();
            foreach (var p in parts)
            {
                if (!Fits(p, how) || (p.What == Hair ? !p.Name.StartsWith("Hair_" + Women[who].HairMesh) : how != Detail.Full || p.What != Brow && p.What != Lash)) continue;
                float kind = p.What == Hair ? 0 : p.What == Brow ? -0.3f : -1;
                Add(m, p, who, i => new Vector4(9, kind, p.What == Hair ? 1 - p.Loose[i] / 255f : 1, 1));
            }
            return m;
        }

        void Add(PersonMesh m, Part p, int who, Func<int, Vector4> kind)
        {
            int first = m.P.Count;
            var at = p.P[who];
            // Corners in the same place, on either side of a seam in the picture, share one normal.
            var sums = new Dictionary<(int, int, int), Vector3>();
            (int, int, int) Key(Vector3 v) => ((int)MathF.Round(v.X * 10000), (int)MathF.Round(v.Y * 10000), (int)MathF.Round(v.Z * 10000));
            for (int i = 0; i < p.T.Length; i += 3)
            {
                Vector3 a = at[p.T[i]], b = at[p.T[i + 1]], c = at[p.T[i + 2]], n = Vector3.Cross(b - a, c - a);
                foreach (var v in new[] { a, b, c }) { var k = Key(v); sums.TryGetValue(k, out var s); sums[k] = s + n; }
                m.T.Add(first + p.T[i]); m.T.Add(first + p.T[i + 1]); m.T.Add(first + p.T[i + 2]);
            }
            for (int i = 0; i < at.Length; i++)
            {
                sums.TryGetValue(Key(at[i]), out var n);
                m.P.Add(at[i]);
                // MakeHuman's faces wind the other way once left and right are swapped.
                m.N.Add(n.LengthSquared() > 1e-16f ? Vector3.Normalize(-n) : Vector3.UnitY);
                m.Uv.Add(p.Uv[i]);
                m.Bone.Add(new Vector4(p.Bones[i * 4], p.Bones[i * 4 + 1], p.Bones[i * 4 + 2], p.Bones[i * 4 + 3]));
                m.Weight.Add(new Vector4(p.Weights[i * 4], p.Weights[i * 4 + 1], p.Weights[i * 4 + 2], p.Weights[i * 4 + 3]) / 255f);
                m.Part.Add(kind(i));
            }
        }
    }
}
