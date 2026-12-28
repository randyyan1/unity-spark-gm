using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>A mesh being built. Colour's fourth value is occlusion or transparency; Uv is roughness and glow, or a place in a texture.</summary>
    public sealed class Shape
    {
        public readonly List<Vector3> P = new List<Vector3>(), N = new List<Vector3>();
        public readonly List<Vector2> Uv = new List<Vector2>();
        public readonly List<Vector4> Col = new List<Vector4>();
        public readonly List<int> T = new List<int>();

        public void Clear() { P.Clear(); N.Clear(); Uv.Clear(); Col.Clear(); T.Clear(); }

        /// <summary>sRGB hex to the linear light the shaders work in.</summary>
        public static Vector3 Rgb(string hex)
        {
            int v = Convert.ToInt32(hex.TrimStart('#'), 16);
            float C(int c) { float x = c / 255f; return x <= 0.04045f ? x / 12.92f : MathF.Pow((x + 0.055f) / 1.055f, 2.4f); }
            return new Vector3(C(v >> 16 & 255), C(v >> 8 & 255), C(v & 255));
        }
        public static float Light(Vector3 c) => c.X * 0.2126f + c.Y * 0.7152f + c.Z * 0.0722f;

        internal int Corner(Vector3 p, Vector3 n, Vector2 uv, Vector4 c) { P.Add(p); N.Add(n); Uv.Add(uv); Col.Add(c); return P.Count - 1; }

        public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector4 col, Vector2 uv) => Quad(a, b, c, d, col, col, uv);
        /// <summary>Corners in order round the edge; the first two take one colour and the last two another.</summary>
        public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector4 low, Vector4 high, Vector2 uv)
        {
            Vector3 n = Vector3.Normalize(Vector3.Cross(b - a, c - a));
            int i = Corner(a, n, uv, low);
            Corner(b, n, uv, low); Corner(c, n, uv, high); Corner(d, n, uv, high);
            T.Add(i); T.Add(i + 1); T.Add(i + 2); T.Add(i); T.Add(i + 2); T.Add(i + 3);
        }
        public void Sheet(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector2 ta, Vector2 tb, Vector2 tc, Vector2 td, Vector4 col)
        {
            Vector3 n = Vector3.Normalize(Vector3.Cross(b - a, c - a));
            int i = Corner(a, n, ta, col);
            Corner(b, n, tb, col); Corner(c, n, tc, col); Corner(d, n, td, col);
            T.Add(i); T.Add(i + 1); T.Add(i + 2); T.Add(i); T.Add(i + 2); T.Add(i + 3);
        }

        public void Box(Vector3 at, Vector3 size, Vector3 col, float rough = 0.6f, float glow = 0, float yaw = 0, float ao = 1)
        {
            float s = MathF.Sin(yaw), c = MathF.Cos(yaw);
            Vector3 X = new Vector3(c, 0, -s) * size.X / 2, Y = new Vector3(0, size.Y / 2, 0), Z = new Vector3(s, 0, c) * size.Z / 2;
            var uv = new Vector2(rough, glow);
            var hi = new Vector4(col, ao);
            var lo = new Vector4(col, ao * 0.7f);
            void Face(Vector3 n, Vector3 u, Vector3 v) => Quad(at + n - u - v, at + n + u - v, at + n + u + v, at + n - u + v, v == Y ? lo : hi, hi, uv);
            Face(Z, X, Y); Face(-Z, -X, Y); Face(X, -Z, Y); Face(-X, Z, Y); Face(Y, X, -Z); Face(-Y, X, Z);
        }

        /// <summary>
        /// An upholstered block: a box with its edges and corners rolled over. The three axes are half sizes and need not be
        /// upright; each side is a grid of steps by steps.
        /// </summary>
        public void Pad(Vector3 at, Vector3 x, Vector3 y, Vector3 z, float roll, Vector3 col, float rough = 0.5f, int steps = 4, float ao = 1)
        {
            float lx = x.Length(), ly = y.Length(), lz = z.Length();
            Vector3 X = x / lx, Y = y / ly, Z = z / lz;
            roll = Math.Min(roll, Math.Min(lx, Math.Min(ly, lz)));
            var side = new[] { (Z, X, Y, lz, lx, ly), (-Z, -X, Y, lz, lx, ly), (X, -Z, Y, lx, lz, ly), (-X, Z, Y, lx, lz, ly), (Y, X, -Z, ly, lx, lz), (-Y, X, Z, ly, lx, lz) };
            foreach (var (n, u, v, dn, du, dv) in side)
            {
                int first = P.Count;
                for (int i = 0; i <= steps; i++)
                    for (int j = 0; j <= steps; j++)
                    {
                        // Rows gather at the rolled edges, where the shape is.
                        float a = Edge(i, steps, du, roll), b = Edge(j, steps, dv, roll);
                        Vector3 p = n * dn + u * a + v * b;
                        float px = Clip(Vector3.Dot(p, X), lx - roll), py = Clip(Vector3.Dot(p, Y), ly - roll), pz = Clip(Vector3.Dot(p, Z), lz - roll);
                        Vector3 core = X * px + Y * py + Z * pz, out1 = p - core;
                        Vector3 m = out1.LengthSquared() > 1e-10f ? Vector3.Normalize(out1) : n;
                        Corner(at + core + m * roll, m, new Vector2(rough, 0), new Vector4(col, ao * (0.75f + 0.25f * Math.Clamp(m.Y + 0.6f, 0, 1))));
                        if (i == steps || j == steps) continue;
                        int k = first + i * (steps + 1) + j;
                        T.Add(k); T.Add(k + steps + 1); T.Add(k + steps + 2); T.Add(k); T.Add(k + steps + 2); T.Add(k + 1);
                    }
            }
        }
        static float Clip(float v, float most) => Math.Max(-most, Math.Min(most, v));
        static float Edge(int i, int steps, float half, float roll)
        {
            if (i == 0) return -half;
            if (steps == 2 && i == 1) return 0;
            if (i == steps) return half;
            return steps < 4 ? -(half - roll) + 2 * (half - roll) * (i - 1) / Math.Max(1, steps - 2) : i == 1 ? -half + roll * 0.45f : i == steps - 1 ? half - roll * 0.45f : -(half - roll) + 2 * (half - roll) * (i - 2) / Math.Max(1, steps - 4);
        }

        /// <summary>
        /// A surface drawn by a function of two numbers from 0 to 1, with its normals taken from its own shape. The normals
        /// point away from the given place, whichever way round the function runs.
        /// </summary>
        public void Skin(int across, int along, Func<float, float, Vector3> at, Func<float, float, Vector3> col, Vector2 uv, Vector3 from)
        {
            int first = P.Count;
            float side = 0;
            for (int i = 0; i <= across; i++)
                for (int j = 0; j <= along; j++)
                {
                    float u = i / (float)across, v = j / (float)along, e = 0.004f;
                    Vector3 p = at(u, v), n = Vector3.Cross(at(Math.Min(1, u + e), v) - at(Math.Max(0, u - e), v), at(u, Math.Min(1, v + e)) - at(u, Math.Max(0, v - e)));
                    // Where a row runs together to a point, the row beside it knows which way it faces.
                    if (n.LengthSquared() < 1e-13f)
                    {
                        float w = v < 0.5f ? v + 0.02f : v - 0.02f, q = u < 0.5f ? u + 0.02f : u - 0.02f;
                        n = Vector3.Cross(at(Math.Min(1, q + e), w) - at(Math.Max(0, q - e), w), at(q, Math.Min(1, w + e)) - at(q, Math.Max(0, w - e)));
                    }
                    n = n.LengthSquared() > 1e-16f ? Vector3.Normalize(n) : Vector3.UnitY;
                    side += Vector3.Dot(n, p - from);
                    Corner(p, n, uv, new Vector4(col(u, v), 1));
                    if (i == across || j == along) continue;
                    int k = first + i * (along + 1) + j;
                    T.Add(k); T.Add(k + along + 1); T.Add(k + along + 2); T.Add(k); T.Add(k + along + 2); T.Add(k + 1);
                }
            if (side < 0) for (int i = first; i < P.Count; i++) N[i] = -N[i];
        }

        /// <summary>A box whose sides are cut into squares of about this size, so light can change across them.</summary>
        public void Slab(Vector3 at, Vector3 size, Vector3 col, Vector2 uv, float yaw = 0, float cell = 0.14f)
        {
            float s = MathF.Sin(yaw), c = MathF.Cos(yaw);
            Vector3 X = new Vector3(c, 0, -s) * size.X / 2, Y = new Vector3(0, size.Y / 2, 0), Z = new Vector3(s, 0, c) * size.Z / 2;
            void Face(Vector3 n, Vector3 u, Vector3 v) => Skin(Cuts(u, cell), Cuts(v, cell), (a, b) => at + n + u * (2 * a - 1) + v * (2 * b - 1), (a, b) => col, uv, at);
            Face(Z, X, Y); Face(-Z, X, Y); Face(X, Z, Y); Face(-X, Z, Y); Face(Y, X, Z); Face(-Y, X, Z);
        }
        static int Cuts(Vector3 half, float cell) => Math.Max(1, (int)MathF.Ceiling(half.Length() * 2 / cell - 0.2f));

        public void Tube(Vector3 a, Vector3 b, float radius, Vector3 col, float rough = 0.4f, int sides = 8)
        {
            Vector3 d = Vector3.Normalize(b - a), u = Vector3.Normalize(Vector3.Cross(d, MathF.Abs(d.Y) > 0.9f ? Vector3.UnitX : Vector3.UnitY)), v = Vector3.Cross(d, u);
            int first = P.Count;
            for (int i = 0; i <= sides; i++)
            {
                float t = i * 2 * MathF.PI / sides;
                Vector3 n = u * MathF.Cos(t) + v * MathF.Sin(t);
                Corner(a + n * radius, n, new Vector2(rough, 0), new Vector4(col, 1));
                Corner(b + n * radius, n, new Vector2(rough, 0), new Vector4(col, 1));
                if (i == sides) break;
                int k = first + i * 2;
                T.Add(k); T.Add(k + 1); T.Add(k + 3); T.Add(k); T.Add(k + 3); T.Add(k + 2);
            }
        }

        public void Ring(Vector3 at, float radius, float thick, Vector3 col, int around = 28, int sides = 7)
        {
            int first = P.Count;
            for (int i = 0; i <= around; i++)
                for (int j = 0; j <= sides; j++)
                {
                    float a = i * 2 * MathF.PI / around, b = j * 2 * MathF.PI / sides;
                    Vector3 o = new Vector3(MathF.Cos(a), 0, MathF.Sin(a)), n = o * MathF.Cos(b) + Vector3.UnitY * MathF.Sin(b);
                    Corner(at + o * radius + n * thick, n, new Vector2(0.35f, 0), new Vector4(col, 1));
                    if (i == around || j == sides) continue;
                    int k = first + i * (sides + 1) + j;
                    T.Add(k); T.Add(k + 1); T.Add(k + sides + 2); T.Add(k); T.Add(k + sides + 2); T.Add(k + sides + 1);
                }
        }
    }

    /// <summary>The lettering atlas, for signs, the floor and the backs of jerseys.</summary>
    public sealed class Letters
    {
        struct Glyph { public int X, Y, W, H; public float Left, Down, Advance; }
        readonly Dictionary<char, Glyph> glyphs = new Dictionary<char, Glyph>();
        public readonly int Width, Height, Cap;
        public readonly byte[] Pixels;          // bottom row first

        public Letters(byte[] d)
        {
            Width = BitConverter.ToUInt16(d, 0);
            Height = BitConverter.ToUInt16(d, 2);
            int n = BitConverter.ToUInt16(d, 4), o = 8;
            Cap = BitConverter.ToUInt16(d, 6);
            for (int i = 0; i < n; i++, o += 22)
                glyphs[(char)BitConverter.ToUInt16(d, o)] = new Glyph { X = BitConverter.ToUInt16(d, o + 2), Y = BitConverter.ToUInt16(d, o + 4), W = BitConverter.ToUInt16(d, o + 6), H = BitConverter.ToUInt16(d, o + 8), Left = BitConverter.ToSingle(d, o + 10), Down = BitConverter.ToSingle(d, o + 14), Advance = BitConverter.ToSingle(d, o + 18) };
            Pixels = new byte[Width * Height];
            Array.Copy(d, o, Pixels, 0, Pixels.Length);
        }

        /// <summary>Upper case, with accents taken off, which is how names are set on jerseys and boards here.</summary>
        public static string Plain(string s)
        {
            var b = new System.Text.StringBuilder();
            foreach (char c in (s ?? "").Normalize(System.Text.NormalizationForm.FormD))
                if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.NonSpacingMark) b.Append(char.ToUpperInvariant(c));
            return b.ToString();
        }

        public float Measure(string s)
        {
            float w = 0;
            foreach (char c in s) w += glyphs.TryGetValue(c, out var g) ? g.Advance : 0.4f;
            return w;
        }

        /// <summary>Lays text on a plane. Align 0 starts at the point, 0.5 centres on it.</summary>
        public void Write(Shape into, string text, Vector3 at, Vector3 right, Vector3 up, float capHeight, Vector4 col, float align = 0.5f, float fit = 0)
        {
            text = Plain(text);
            float w = Measure(text) * capHeight;
            if (fit > 0 && w > fit) { capHeight *= fit / w; w = fit; }
            Vector3 pen = at - right * (w * align);
            foreach (char c in text)
            {
                if (!glyphs.TryGetValue(c, out var g)) { pen += right * (0.4f * capHeight); continue; }
                float k = capHeight / Cap;
                Vector3 a = pen + right * (g.Left * capHeight) + up * (g.Down * capHeight), r = right * (g.W * k), u = up * (g.H * k);
                float x0 = g.X / (float)Width, x1 = (g.X + g.W) / (float)Width, y1 = 1 - g.Y / (float)Height, y0 = 1 - (g.Y + g.H) / (float)Height;
                into.Sheet(a, a + r, a + r + u, a + u, new Vector2(x0, y0), new Vector2(x1, y0), new Vector2(x1, y1), new Vector2(x0, y1), col);
                pen += right * (g.Advance * capHeight);
            }
        }

        /// <summary>Paints text into an RGBA picture, bottom row first. Sizes are in pixels.</summary>
        public void Paint(byte[] rgba, int w, int h, string text, float cx, float baseline, float capHeight, float squeeze, Vector3 srgb, float fit, float fatten = 0)
        {
            text = Plain(text);
            float len = Measure(text) * capHeight * squeeze;
            if (fit > 0 && len > fit) { squeeze *= fit / len; len = fit; }
            float pen = cx - len / 2, k = Cap / capHeight;
            foreach (char c in text)
            {
                if (!glyphs.TryGetValue(c, out var g)) { pen += 0.4f * capHeight * squeeze; continue; }
                float x0 = pen + g.Left * capHeight * squeeze, y0 = baseline + g.Down * capHeight;
                int xa = (int)(x0 - fatten - 1), xb = (int)(x0 + g.W / k * squeeze + fatten + 2), ya = (int)(y0 - fatten - 1), yb = (int)(y0 + g.H / k + fatten + 2);
                for (int y = Math.Max(0, ya); y < Math.Min(h, yb); y++)
                    for (int x = Math.Max(0, xa); x < Math.Min(w, xb); x++)
                    {
                        float best = 0;
                        for (int j = fatten > 0 ? 0 : 8; j < 9; j++)
                        {
                            float ox = j == 8 ? 0 : fatten * MathF.Cos(j * MathF.PI / 4), oy = j == 8 ? 0 : fatten * MathF.Sin(j * MathF.PI / 4);
                            best = Math.Max(best, At(g, (x + 0.5f + ox - x0) * k / squeeze, (y + 0.5f + oy - y0) * k));
                        }
                        if (best <= 0) continue;
                        int i = (y * w + x) * 4;
                        float was = rgba[i + 3] / 255f, a = best + was * (1 - best);
                        for (int q = 0; q < 3; q++)
                        {
                            float n = q == 0 ? srgb.X : q == 1 ? srgb.Y : srgb.Z;
                            rgba[i + q] = (byte)Math.Min(255, (n * best + rgba[i + q] / 255f * was * (1 - best)) / a * 255 + 0.5f);
                        }
                        rgba[i + 3] = (byte)(a * 255 + 0.5f);
                    }
                pen += g.Advance * capHeight * squeeze;
            }
        }

        float At(Glyph g, float x, float yUp)
        {
            int xi = (int)MathF.Floor(x), yi = (int)MathF.Floor(yUp);
            if (xi < 0 || yi < 0 || xi >= g.W || yi >= g.H) return 0;
            // The glyph's box is measured from the top of the picture; its pixels are stored from the bottom.
            int row = Height - (g.Y + g.H) + yi;
            return Pixels[row * Width + g.X + xi] / 255f;
        }
    }
}
