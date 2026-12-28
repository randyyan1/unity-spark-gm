using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Hair with a direction: flat locks combed over the head, and coils. src/figure/strands.js grows the same ones for the
    /// menus, so keep the numbers here and there in step.
    /// </summary>
    public static class Locks
    {
        /// <summary>The number on each corner that tells the shader it is drawing a lock; see Person.hlsl.</summary>
        public const int Part = 18;

        /// <summary>Long and Wide in metres, Lift is how far the locks stand off the head on the crown, Back, Down and Side where they are combed.</summary>
        sealed class Style { public float Area, Long, Wide, Lift, Back, Down, Side, Faded, Stray, Turns, Radius; public bool Rise; }

        static readonly Dictionary<string, Style> styles = new Dictionary<string, Style>
        {
            ["slick"] = new Style { Area = 0.000034f, Long = 0.135f, Wide = 0.0095f, Lift = 0.008f, Back = 1, Down = 0.15f, Side = 0.1f, Faded = 0.05f, Stray = 0.1f },
            ["swept"] = new Style { Area = 0.000034f, Long = 0.115f, Wide = 0.0095f, Lift = 0.017f, Back = 0.5f, Down = 0.05f, Side = 1, Faded = 0.035f, Stray = 0.16f },
            ["quiff"] = new Style { Area = 0.000034f, Long = 0.09f, Wide = 0.0095f, Lift = 0.026f, Back = 1, Down = 0, Side = 0.3f, Faded = 0.014f, Stray = 0.16f, Rise = true },
            ["crop"] = new Style { Area = 0.000036f, Long = 0.042f, Wide = 0.008f, Lift = 0.009f, Back = -0.8f, Down = 0.2f, Side = 0.3f, Faded = 0.016f, Stray = 0.3f },
            ["curls"] = new Style { Area = 0.000042f, Long = 0.034f, Wide = 0.0036f, Lift = 0.03f, Back = 0, Down = 0, Side = 0.2f, Faded = 0.004f, Stray = 0.45f, Turns = 2.6f, Radius = 0.0036f },
        };

        static float Clamp(float v, float a, float b) => Math.Max(a, Math.Min(b, v));

        /// <summary>
        /// Grows them on the scalp. `inside` is metres inside the hairline at each corner, `reach` how far the head goes in a
        /// direction from `middle`, and `band` the height of a headband, or null. From far off there are fewer, wider ones.
        /// </summary>
        public static void Grow(PersonMesh m, string style, People.Piece p, Vector3[] at, Vector3[] n, float[] inside, Func<Vector3, float> reach, Vector3 middle, int bone, int seed, float? band, bool near)
        {
            if (!styles.TryGetValue(style, out var s)) return;
            var luck = new Random(seed);
            float R() => (float)luck.NextDouble();
            int steps = near ? s.Turns > 0 ? 9 : 7 : s.Turns > 0 ? 4 : 3;
            float area = s.Area * (near ? 1.25f : 4.5f), broad = near ? 1.12f : s.Turns > 0 ? 2.6f : 1.9f, parting = R() < 0.5f ? -0.028f : 0.028f, owed = 0.5f;
            var fade = p.Extra[People.Fade];
            for (int t = 0; t < p.Triangles.Length; t += 3)
            {
                int a = p.Triangles[t], b = p.Triangles[t + 1], c = p.Triangles[t + 2];
                Vector3 u = at[b] - at[a], w = at[c] - at[a];
                for (owed += Vector3.Cross(u, w).Length() / 2 / area; owed >= 1; owed--)
                {
                    float q = R(), r = R();
                    if (q + r > 1) { q = 1 - q; r = 1 - r; }
                    float deep = inside[a] * (1 - q - r) + inside[b] * q + inside[c] * r;
                    Vector3 root = at[a] + u * q + w * r, from = root - middle;
                    if (deep < 0.0015f || root.Y < middle.Y - 0.105f || from.Length() < 0.85f * reach(Vector3.Normalize(from))) continue; // the last one is the inside of the mouth
                    if (root.Y < middle.Y - 0.012f && root.Z > middle.Z - 0.016f) continue;     // sideburns are clipped short
                    One(m, s, root, n[a] * (1 - q - r) + n[b] * q + n[c] * r, deep, fade[a] * (1 - q - r) + fade[b] * q + fade[c] * r, reach, middle, bone, parting, band, steps, broad, R);
                }
            }
        }

        static void One(PersonMesh m, Style s, Vector3 root, Vector3 n, float deep, float high, Func<Vector3, float> reach, Vector3 middle, int bone, float parting, float? band, int steps, float broad, Func<float> luck)
        {
            Vector3 own = new Vector3(luck(), luck(), luck()) - new Vector3(0.5f);
            float size = luck(), top = Clamp((high - 0.3f) / 0.5f, 0, 1), edge = Clamp(deep / 0.022f, 0.35f, 1);
            float length = (s.Faded + (s.Long - s.Faded) * top) * (0.8f + 0.4f * size) * (0.5f + 0.5f * edge);
            float lift = (0.0022f + (s.Lift - 0.0022f) * top) * (0.55f + 0.75f * luck()) * edge;
            float side = root.X > parting ? 1 : -1, front = Clamp((root.Z - middle.Z) / 0.08f, 0, 1), number = MathF.Floor(luck() * 64);
            // Combed forward it ends at the hairline. Longer, its tip ran under the skin of the forehead and came out again as dark specks.
            if (s.Back < 0 && front > 0.3f) length = Math.Min(length, Math.Max(0.006f, deep + 0.004f));
            var dir = Vector3.Normalize(n * (0.35f + (s.Rise ? 1.1f * front * top : 0) + (s.Turns > 0 ? 1.6f : 0)) + own * (s.Stray * 2));
            float bend = s.Turns > 0 ? 0.12f : 0.4f;
            bend = 1 - MathF.Pow(1 - bend, 9f / steps);
            Vector3 q = root;
            int first = m.P.Count;
            for (int i = 0; i <= steps; i++)
            {
                float t = i / (float)steps;
                Vector3 up = Vector3.Normalize(q - middle);
                // Combed on top; on the sides hair falls back and down.
                var want = Vector3.Normalize(new Vector3(side * s.Side * top + own.X * s.Stray * 2, -s.Down * top - (1 - top) * 0.75f - t * 0.35f * (1 - top), -s.Back * (top + (1 - top) * 0.5f) - (1 - top) * 0.35f + own.Y * s.Stray * 2));
                if (i > 0) dir = Vector3.Normalize(Vector3.Lerp(dir, want, bend));
                var next = q + dir * (length / steps);
                // Lies on the head at its own height instead of going through it.
                var o = next - middle;
                float d = o.Length(), press = 1;
                if (band.HasValue) { float off = (next.Y - band.Value) / 0.024f; press = 1 - 0.92f * MathF.Exp(-off * off); }
                float least = reach(o / d) + lift * press * Math.Min(1, 0.12f + t * 2.4f) * (s.Rise ? 1 - 0.35f * t : 1 - 0.55f * t * t);
                float most = press < 0.6f ? least + 0.001f : least + 0.012f + (s.Rise ? 0.012f * front : 0) + (s.Turns > 0 ? 0.02f : 0);
                next = middle + o / d * Clamp(d, least, most);
                Vector3 along = Vector3.Normalize(next - q), across = Vector3.Normalize(Vector3.Cross(up, along)), centre = q, way = along, face = up;
                if (s.Turns > 0)
                {
                    // A coil: the lock runs round its own middle line.
                    float a = t * s.Turns * MathF.PI * 2 + size * 6.28f;
                    var other = Vector3.Normalize(Vector3.Cross(along, across));
                    var ring = across * MathF.Cos(a) + other * MathF.Sin(a);
                    centre = q + ring * (s.Radius * Math.Min(1, t * 4) * (0.75f + 0.5f * size));
                    way = Vector3.Normalize(along * 0.55f + other * MathF.Cos(a) - across * MathF.Sin(a));
                    face = Vector3.Normalize(ring * 0.6f + up * 0.4f);
                    across = Vector3.Normalize(Vector3.Cross(face, way));
                }
                float wide = s.Wide * broad * (0.75f + 0.5f * size) * (1 - 0.55f * t * t) / 2;
                for (int e = -1; e <= 1; e += 2)
                {
                    m.P.Add(centre + across * (wide * e));
                    m.N.Add(Vector3.Normalize(face + across * (e * 0.55f)));
                    m.Uv.Add(new Vector2((e + 1) / 2f, t));
                    m.Bone.Add(new Vector4(bone, 0, 0, 0));
                    m.Weight.Add(new Vector4(1, way.X, way.Y, way.Z));  // held by one bone, so the rest carries which way the hairs run
                    m.Part.Add(new Vector4(Part, number, 0, 1));
                }
                if (i < steps)
                {
                    int k = first + i * 2;
                    m.T.Add(k); m.T.Add(k + 1); m.T.Add(k + 2); m.T.Add(k + 1); m.T.Add(k + 3); m.T.Add(k + 2);
                }
                q = next;
                if (s.Turns == 0) dir = along;
            }
        }
    }
}
