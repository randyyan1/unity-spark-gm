using System;
using System.Collections.Generic;
using System.Numerics;
using System.Text;

namespace Bm.Match
{
    /// <summary>
    /// Someone who is not a player but moves like one: a mascot in his suit, or a dancer. Tools/build_mascots.py and
    /// Tools/build_squad.py make the files. Colours come out in linear light, with the club's own already in place.
    /// </summary>
    public sealed class Costume
    {
        /// <summary>What a surface is made of. Plush.hlsl knows the same numbers.</summary>
        public const int Fur = 0, Cloth = 1, Eye = 2, Smooth = 3, Shoe = 4, Felt = 5, Mouth = 6, Metal = 7, Shorts = 8;

        public readonly string Name;
        public readonly Vector3[] P, N;
        public readonly Vector4[] Colour;       // and how much light gets in
        public readonly Vector2[] Uv;
        public readonly Vector4[] Hold;         // two bones, the first one's share, what it is made of
        public readonly Vector2[] Coat;         // how long the fur is in metres, how freely it swings
        /// <summary>Everything, and only what has fur: the fur is drawn again a few times over, each time further out.</summary>
        public readonly int[] Triangles, Furry;
        /// <summary>The same with a quarter of the triangles: far away, for shadows and for reflections.</summary>
        public readonly int[] Faint, FaintFurry;

        public Costume(byte[] d, Vector3 primary, Vector3 secondary)
        {
            if (d.Length < 16 || Encoding.ASCII.GetString(d, 0, 7) != "BMMASC2") throw new ArgumentException("not a mascot file");
            int o = 8;
            Name = Encoding.UTF8.GetString(d, o + 1, d[o]);
            o += 1 + d[o];
            int n = BitConverter.ToUInt16(d, o), m = (int)BitConverter.ToUInt32(d, o + 2);
            o += 6;
            P = new Vector3[n]; N = new Vector3[n]; Colour = new Vector4[n]; Uv = new Vector2[n]; Hold = new Vector4[n]; Coat = new Vector2[n];
            int normal = o + n * 6, colour = normal + n * 3, fur = colour + n * 3, what = fur + n, loose = what + n, open = loose + n, bones = open + n, share = bones + n * 2, uv = share + n, corners = uv + n * 4;
            int few = corners + m * 2, less = d.Length >= few + 4 ? (int)BitConverter.ToUInt32(d, few) : -1;
            if (less < 0 || d.Length != few + 4 + less * 2) throw new ArgumentException("a mascot file of the wrong length");
            var linear = new float[256];
            for (int i = 0; i < 256; i++) linear[i] = MathF.Pow(i / 255f, 2.2f);
            for (int i = 0; i < n; i++)
            {
                P[i] = new Vector3(BitConverter.ToInt16(d, o + i * 6), BitConverter.ToInt16(d, o + i * 6 + 2), BitConverter.ToInt16(d, o + i * 6 + 4)) / 10000f;
                N[i] = Vector3.Normalize(new Vector3((sbyte)d[normal + i * 3], (sbyte)d[normal + i * 3 + 1], (sbyte)d[normal + i * 3 + 2]) + new Vector3(1e-6f));
                int kind = d[what + i] & 15, ink = d[what + i] >> 4;
                var c = new Vector3(linear[d[colour + i * 3]], linear[d[colour + i * 3 + 1]], linear[d[colour + i * 3 + 2]]);
                // Uniforms keep distances there, not colours: metres from the side seam and inside the hem.
                if (kind == Cloth || kind == Shorts) c = new Vector3(d[colour + i * 3], d[colour + i * 3 + 1], 0) / (255f * 4);
                if (ink == 1) c = primary; else if (ink == 2) c = secondary;
                Colour[i] = new Vector4(c, d[open + i] / 255f);
                Uv[i] = new Vector2(BitConverter.ToUInt16(d, uv + i * 4), BitConverter.ToUInt16(d, uv + i * 4 + 2)) / 32000f;
                Hold[i] = new Vector4(d[bones + i * 2], d[bones + i * 2 + 1], d[share + i] / 255f, kind);
                Coat[i] = new Vector2(d[fur + i] / 255f * 0.06f, d[loose + i] / 255f);
            }
            Triangles = new int[m];
            for (int i = 0; i < m; i++) Triangles[i] = BitConverter.ToUInt16(d, corners + i * 2);
            Faint = new int[less];
            for (int i = 0; i < less; i++) Faint[i] = BitConverter.ToUInt16(d, few + 4 + i * 2);
            Furry = Hairy(Triangles);
            FaintFurry = Hairy(Faint);
        }

        /// <summary>How far out the arms were turned when the suit was made; spread() in Tools/build_mascots.py.</summary>
        public const float Out = 13 * MathF.PI / 180;

        /// <summary>His mitts bend once more, in the middle of the fingers, or he could not hold a thing.</summary>
        public Costume Fingers(Skeleton s, Vector3[] rest)
        {
            for (int k = 0; k < 2; k++)
            {
                int fingers = s.Find(k == 0 ? "FingersL" : "FingersR"), tips = s.Find(k == 0 ? "TipsL" : "TipsR");
                if (tips < 0) continue;
                Vector3 way = Vector3.Normalize(rest[tips] - rest[fingers]), root = rest[s.Find(k == 0 ? "ArmL" : "ArmR")];
                var closed = Quaternion.CreateFromAxisAngle(Vector3.UnitZ, k == 0 ? Out : -Out);
                for (int i = 0; i < P.Length; i++)
                {
                    if ((int)Hold[i].X != fingers) continue;
                    float t = (Vector3.Dot(root + Vector3.Transform(P[i] - root, closed) - rest[tips], way) + 0.012f) / 0.03f;
                    if (t <= 0) continue;
                    t = Math.Min(1, t);
                    Hold[i] = new Vector4(tips, fingers, t * t * (3 - 2 * t), Hold[i].W);
                }
            }
            return this;
        }

        int[] Hairy(int[] from)
        {
            var hairy = new List<int>(from.Length);
            for (int i = 0; i < from.Length; i += 3)
            {
                int a = from[i], b = from[i + 1], c = from[i + 2];
                if (Coat[a].X + Coat[b].X + Coat[c].X < 0.004f) continue;
                hairy.Add(a); hairy.Add(b); hairy.Add(c);
            }
            return hairy.ToArray();
        }
    }
}
