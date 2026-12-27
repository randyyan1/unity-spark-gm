using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// What a locker room is furnished with, made as surfaces and not as blocks. Every piece takes a place and two directions:
    /// the way it faces and the way to its right. What it is made of goes into the whole part of the first texture number.
    /// </summary>
    static class Fittings
    {
        public const float Paint = 0, Wood = 1, Leather = 2, Carpet = 3, Cloth = 4, Metal = 5, Mark = 6, Mural = 7;
        public static Vector2 Of(float what, float rough) => new Vector2(what + Math.Min(rough, 0.98f), 0);
        public static Vector2 Lamp(float glow) => new Vector2(0.5f, glow);

        static float Ease(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
        static float Mix(float a, float b, float t) => a + (b - a) * t;

        /// <summary>A cushion: flat in the middle, full at the edges, bent round the sitter by curve.</summary>
        static void Cushion(Shape s, Vector3 at, Vector3 x, Vector3 y, Vector3 z, float lx, float ly, float lz, float curve, Vector3 col, float rough, int cuts = 9)
        {
            int first = s.P.Count;
            // A sphere pushed out towards a box. Curve lifts the sides along z.
            static float Push(float v, float k) => MathF.Sign(v) * MathF.Pow(MathF.Abs(v), k);
            s.Skin(cuts * 2, cuts, (u, v) =>
            {
                float a = u * 2 * MathF.PI, b = (v - 0.5f) * MathF.PI, k = 0.42f;
                float px = Push(MathF.Cos(b), 0.5f) * Push(MathF.Cos(a), k), py = Push(MathF.Cos(b), 0.5f) * Push(MathF.Sin(a), k), pz = Push(MathF.Sin(b), 0.62f);
                return at + x * (px * lx) + y * (py * ly) + z * (pz * lz + curve * px * px);
            }, (u, v) => col, Of(Leather, rough), at);
            // The rows run together in the middle of each side, where it is all but flat.
            for (int i = first; i < s.P.Count; i++)
            {
                float v = ((i - first) % (cuts + 1)) / (float)cuts * 2 - 1;
                s.N[i] = Vector3.Normalize(Vector3.Lerp(s.N[i], z * MathF.Sign(v), Ease((MathF.Abs(v) - 0.5f) / 0.4f)));
            }
        }

        /// <summary>A leather swivel chair with a head cushion, as NBA rooms have in front of every locker.</summary>
        public static void Chair(Shape s, Vector3 at, Vector3 f, Vector3 r, Vector3 trim)
        {
            Vector3 up = Vector3.UnitY, hide = new Vector3(0.030f, 0.030f, 0.033f), under = new Vector3(0.012f, 0.012f, 0.014f), steel = new Vector3(0.34f, 0.35f, 0.37f);
            Vector3 lean = Vector3.Normalize(up - f * 0.16f), front = Vector3.Normalize(f + up * 0.16f);
            Cushion(s, at + up * 0.405f + f * 0.02f, r, f, up, 0.275f, 0.27f, 0.065f, 0.018f, hide, 0.46f);
            Cushion(s, at + up * 0.345f, r, f, up, 0.265f, 0.26f, 0.035f, 0.01f, under, 0.6f, 6);
            Vector3 back = at + up * 0.69f - f * 0.285f;
            Cushion(s, back, r, lean, front, 0.265f, 0.265f, 0.05f, 0.075f, hide, 0.46f);
            Cushion(s, back - front * 0.045f, r, lean, front, 0.275f, 0.275f, 0.035f, 0.075f, under, 0.55f, 7);
            // One pipe of the club's colour round the back.
            s.Skin(32, 3, (u, v) =>
            {
                float a = u * 2 * MathF.PI, b = v * 2 * MathF.PI, k = 0.45f;
                float px = MathF.Sign(MathF.Cos(a)) * MathF.Pow(MathF.Abs(MathF.Cos(a)), k), py = MathF.Sign(MathF.Sin(a)) * MathF.Pow(MathF.Abs(MathF.Sin(a)), k);
                Vector3 o = Vector3.Normalize(r * MathF.Cos(a) + lean * MathF.Sin(a));
                return back - front * 0.012f + r * (px * 0.272f) + lean * (py * 0.272f) + front * (0.075f * px * px) + o * (0.006f * MathF.Cos(b)) + front * (0.006f * MathF.Sin(b));
            }, (u, v) => trim, Of(Leather, 0.5f), back);
            Cushion(s, at + up * 1.03f - f * 0.325f, r, lean, front, 0.155f, 0.075f, 0.045f, 0.03f, hide, 0.46f, 7);
            s.Tube(at + up * 0.06f, at + up * 0.33f, 0.034f, steel, Metal + 0.22f, 12);
            // A domed round foot.
            s.Skin(24, 4, (u, v) => { float a = u * 2 * MathF.PI, q = Mix(0.03f, 0.25f, v); return at + (r * MathF.Cos(a) + f * MathF.Sin(a)) * q + up * (0.012f + 0.055f * MathF.Pow(1 - v, 2.2f)); }, (u, v) => steel, Of(Metal, 0.2f), at - up);
        }

        /// <summary>
        /// A wide armchair as film rooms have them: a deep seat, a tall back with a headrest, padded arms, and the club's mark
        /// stitched on both sides of the headrest. Mark takes its place on the logo from the colour.
        /// </summary>
        public static void Armchair(Shape s, Vector3 at, Vector3 f, Vector3 r)
        {
            Vector3 up = Vector3.UnitY, hide = new Vector3(0.022f, 0.021f, 0.022f), under = new Vector3(0.010f, 0.010f, 0.011f);
            Vector3 lean = Vector3.Normalize(up - f * 0.22f), front = Vector3.Normalize(f + up * 0.22f);
            Cushion(s, at + up * 0.375f + f * 0.03f, r, f, up, 0.300f, 0.30f, 0.095f, 0.016f, hide, 0.40f);
            Cushion(s, at + up * 0.18f - f * 0.02f, r, f, up, 0.40f, 0.29f, 0.17f, 0, under, 0.6f, 6);
            Vector3 back = at + up * 0.70f - f * 0.325f, head = at + up * 1.09f - f * 0.405f;
            Cushion(s, back, r, lean, front, 0.300f, 0.300f, 0.075f, 0.05f, hide, 0.40f);
            Cushion(s, back - front * 0.075f, r, lean, front, 0.335f, 0.36f, 0.05f, 0.05f, under, 0.45f, 7);
            Cushion(s, head, r, lean, front, 0.255f, 0.115f, 0.065f, 0.035f, hide, 0.40f, 8);
            for (int e = -1; e <= 1; e += 2)
            {
                Cushion(s, at + r * (e * 0.385f) + up * 0.565f + f * 0.02f, f, r, up, 0.32f, 0.082f, 0.045f, 0, hide, 0.38f, 7);
                Cushion(s, at + r * (e * 0.385f) + up * 0.30f, f, up, r, 0.30f, 0.25f, 0.055f, 0, under, 0.5f, 6);
                float side = -e;            // read the right way round from either side
                Vector3 on = head + front * (e * 0.0675f);
                s.Skin(4, 4, (u, v) => on + r * ((u - 0.5f) * 0.17f) + lean * ((v - 0.5f) * 0.17f), (u, v) => new Vector3(side > 0 ? u : 1 - u, v, 0), Of(Mark, 0.6f), head);
            }
        }

        /// <summary>One basketball shoe, toe along f.</summary>
        public static void Shoe(Shape s, Vector3 at, Vector3 f, Vector3 r, float side, Vector3 main, Vector3 second, Vector3 sole)
        {
            Vector3 up = Vector3.UnitY;
            // From heel to toe: how wide it is, which way it leans, how tall.
            float Wide(float t) => (0.034f + 0.014f * Ease((t - 0.25f) / 0.45f)) * MathF.Pow(Math.Max(0, 1 - MathF.Pow(MathF.Abs(2 * t - 1), 5)), 0.5f);
            float Bend(float t) => side * 0.012f * MathF.Sin(t * MathF.PI);
            float Tall(float t) => Mix(Mix(0.118f, 0.062f, Ease((t - 0.30f) / 0.34f)), 0.034f, Ease((t - 0.6f) / 0.35f)) + 0.012f * (1 - Ease(t / 0.12f));
            s.Skin(12, 8, (t, v) =>
            {
                float a = v * MathF.PI, c = MathF.Cos(a), y = MathF.Pow(MathF.Max(0, MathF.Sin(a)), 0.62f), h = Tall(t) * MathF.Pow(Math.Max(0, 1 - MathF.Pow(MathF.Abs(2 * t - 1), 9)), 0.5f);
                return at + f * (0.30f * (t - 0.5f)) + r * (Bend(t) + Wide(t) * c * (1 - 0.32f * y)) + up * (0.03f + h * y);
            }, (t, v) => t < 0.24f || t > 0.86f ? second : MathF.Abs(v - 0.5f) < 0.17f && t > 0.4f ? main * 0.72f : main, Of(Cloth, 0.7f), at);
            s.Skin(16, 2, (t, v) =>
            {
                float a = t * 2 * MathF.PI, q = 0.5f - 0.5f * MathF.Cos(a), w = Wide(Math.Max(0.004f, Math.Min(0.996f, q))) + 0.006f;
                return at + f * (0.312f * (q - 0.5f)) + r * (Bend(q) + (a < MathF.PI ? w : -w) * (1 - 0.05f * v)) + up * (0.034f * v + (q > 0.8f ? 0.05f * (q - 0.8f) : 0));
            }, (t, v) => v > 0.8f ? sole * 0.8f : sole, Of(Paint, 0.6f), at);
            // The opening, and the tongue standing up out of it.
            s.Skin(8, 1, (u, v) => { float a = u * 2 * MathF.PI; return at - f * 0.085f + f * (0.042f * v * MathF.Cos(a)) + r * (0.021f * v * MathF.Sin(a)) + up * (0.147f - 0.03f * (1 - v)); }, (u, v) => new Vector3(0.015f), Of(Cloth, 0.9f), at);
            s.Skin(3, 2, (u, v) => at - f * (0.035f + 0.012f * v) + r * (0.024f * (2 * u - 1)) + up * (0.105f + 0.062f * v - 0.01f * MathF.Pow(2 * u - 1, 2)), (u, v) => second, Of(Cloth, 0.8f), at - f);
            for (int k = 0; k < 4; k++)
            {
                float t = 0.44f + 0.075f * k;
                Vector3 mid = at + f * (0.30f * (t - 0.5f)) + r * Bend(t) + up * (0.033f + Tall(t));
                s.Tube(mid - r * 0.021f - up * 0.005f, mid + r * 0.021f - up * 0.005f, 0.0035f, sole, Cloth + 0.8f, 3);
            }
        }

        /// <summary>How far a hanging cloth stands off its hook at a place across it (-1 to 1) and up it (0 hem, 1 shoulder).</summary>
        static float Fold(float x, float y, float seed)
        {
            float low = 1 - y * 0.75f, calm = 0.35f + 0.65f * Ease((MathF.Abs(x) - 0.3f) / 0.5f);
            return 0.020f * low * calm * MathF.Sin(x * 8.5f + seed + 0.8f * MathF.Sin(y * 3.1f + seed)) + 0.008f * low * MathF.Sin(x * 19 + seed * 2.3f - y * 2.2f) + 0.030f * MathF.Sqrt(Math.Max(0, 1 - x * x)) - 0.012f * MathF.Exp(-MathF.Pow((y - 0.72f - 0.18f * MathF.Abs(x)) / 0.07f, 2));
        }

        /// <summary>A jersey on its hanger, back to the room. The place is the hook on the rail.</summary>
        public static void Jersey(Shape s, Vector3 hook, Vector3 f, Vector3 r, float seed, Vector3 cloth, Vector3 trim)
        {
            Vector3 up = Vector3.UnitY, top = hook - up * 0.15f;
            const float Tall = 0.78f;
            // Half the width from the hem up; the armhole cuts in, then the strap runs out to the shoulder.
            float Outer(float y) => y < 0.60f ? 0.262f - 0.012f * MathF.Sin(y / 0.6f * MathF.PI) : Mix(0.262f, 0.172f, MathF.Pow(Ease((y - 0.60f) / 0.22f), 0.8f)) + 0.012f * Ease((y - 0.84f) / 0.16f);
            for (int layer = 0; layer < 2; layer++)
            {
                float neck = layer == 0 ? 0.92f : 0.76f, deep = layer == 0 ? 0.03f : -0.02f;
                float Inner(float y) => y < neck ? 0 : 0.098f * MathF.Pow((y - neck) / (1 - neck), 0.45f);
                for (int e = -1; e <= 1; e += 2)
                    s.Skin(layer == 0 ? 11 : 5, layer == 0 ? 26 : 10, (u, v) =>
                    {
                        float o = Outer(v), x = Mix(Inner(v), o, u) * e, slope = 0.16f * Math.Max(0, MathF.Abs(x) - 0.06f) * Ease((v - 0.6f) / 0.4f);
                        return top + r * (x + 0.006f * MathF.Sin(v * 6 + seed)) + up * ((v - 1) * Tall - slope + (v < 0.02f ? 0.008f * MathF.Sin(x * 30 + seed) : 0)) + f * (layer == 0 ? deep + Fold(x / 0.262f, v, seed) : deep);
                    }, (u, v) =>
                    {
                        if (layer == 1) return cloth * 0.45f;
                        float edge = (1 - u) * (Outer(v) - Inner(v));
                        bool rim = v > 0.60f && edge < 0.016f || v > neck && u * (Outer(v) - Inner(v)) < 0.016f || v < 0.03f, panel = v < 0.62f && edge < 0.034f && edge > 0.008f;
                        return rim || panel ? trim : cloth;
                    }, Of(Cloth, 0.85f), hook - f * 3);
            }
            Hanger(s, hook, r, new Vector3(0.10f, 0.055f, 0.028f));
        }

        /// <summary>A warm-up top beside it: a full shoulder and two sleeves that hang.</summary>
        public static void Jacket(Shape s, Vector3 hook, Vector3 f, Vector3 r, float seed, Vector3 cloth, Vector3 trim)
        {
            Vector3 up = Vector3.UnitY, top = hook - up * 0.13f;
            s.Skin(18, 22, (u, v) =>
            {
                float x = 2 * u - 1, w = Mix(0.235f, 0.215f, v) * (1 - 0.72f * MathF.Pow(Math.Max(0, (v - 0.86f) / 0.14f), 1.6f));
                return top + r * (x * w) + up * ((v - 1) * 0.72f) + f * (0.02f + 1.3f * Fold(x, v, seed));
            }, (u, v) => v < 0.045f || v > 0.95f ? trim : MathF.Abs(2 * u - 1) < 0.03f ? trim * 0.6f : cloth, Of(Cloth, 0.8f), hook - f * 3);
            for (int e = -1; e <= 1; e += 2)
                s.Skin(12, 16, (u, v) =>
                {
                    float a = u * 2 * MathF.PI, w = Mix(0.036f, 0.068f, v) * (1 + 0.10f * MathF.Sin(v * 23 + a + seed)), y = -0.78f + 0.72f * v;
                    Vector3 mid = top + r * (e * (0.255f - 0.05f * Ease((v - 0.72f) / 0.28f) + 0.012f * MathF.Sin(v * 4 + seed))) + up * y + f * (0.012f + 0.02f * MathF.Sin(v * 3 + seed));
                    return mid + r * (MathF.Cos(a) * w) + f * (MathF.Sin(a) * w * 0.62f);
                }, (u, v) => v < 0.05f || MathF.Abs(u - (e > 0 ? 0.08f : 0.42f)) < 0.05f ? trim : cloth, Of(Cloth, 0.8f), top + r * (e * 0.25f) - up * 0.4f);
            Hanger(s, hook, r, new Vector3(0.10f, 0.055f, 0.028f));
        }

        static void Hanger(Shape s, Vector3 hook, Vector3 r, Vector3 wood)
        {
            Vector3 up = Vector3.UnitY, mid = hook - up * 0.105f;
            for (int e = -1; e <= 1; e += 2) s.Tube(mid, mid + r * (e * 0.17f) - up * 0.055f, 0.0095f, wood, Wood + 0.4f, 7);
            s.Tube(mid, hook, 0.003f, new Vector3(0.4f), Metal + 0.3f, 5);
        }

        /// <summary>A folded towel, a few of them on top of each other.</summary>
        public static void Towels(Shape s, Vector3 at, Vector3 f, Vector3 r, int many, Vector3 cloth, Vector3 trim)
        {
            for (int k = 0; k < many; k++)
            {
                Vector3 mid = at + Vector3.UnitY * (0.028f + 0.05f * k) + r * (0.004f * (k % 2));
                int n = k;
                s.Skin(12, 5, (u, v) =>
                {
                    float a = u * 2 * MathF.PI, b = 2 * v - 1, w = 1 - 0.04f * MathF.Pow(MathF.Abs(b), 6);
                    float x = MathF.Sign(MathF.Cos(a)) * MathF.Pow(MathF.Abs(MathF.Cos(a)), 0.35f), y = MathF.Sign(MathF.Sin(a)) * MathF.Pow(MathF.Abs(MathF.Sin(a)), 0.7f);
                    return mid + f * (x * 0.10f * w) + Vector3.UnitY * (y * 0.026f * w + 0.002f * MathF.Sin(b * 9 + n)) + r * (b * 0.155f);
                }, (u, v) => MathF.Abs(v - 0.8f) < 0.05f ? trim : cloth, Of(Cloth, 0.95f), mid);
                for (int e = -1; e <= 1; e += 2)
                    s.Skin(6, 2, (u, v) => mid + r * (e * 0.155f) + f * ((2 * u - 1) * 0.096f) + Vector3.UnitY * ((2 * v - 1) * 0.021f), (u, v) => cloth * 0.7f, Of(Cloth, 0.95f), mid);
            }
        }

        /// <summary>A soft travel bag with its straps.</summary>
        public static void Bag(Shape s, Vector3 at, Vector3 f, Vector3 r, Vector3 cloth, Vector3 trim)
        {
            Vector3 up = Vector3.UnitY;
            s.Skin(14, 12, (u, v) =>
            {
                float a = u * 2 * MathF.PI, b = 2 * v - 1, w = MathF.Pow(Math.Max(0, 1 - MathF.Pow(MathF.Abs(b), 7)), 0.4f), c = MathF.Cos(a), q = MathF.Sin(a);
                float y = q < 0 ? -MathF.Pow(-q, 0.4f) : MathF.Pow(q, 0.8f) * (1 - 0.10f * MathF.Exp(-b * b * 12));
                return at + r * (b * 0.27f) + f * (MathF.Sign(c) * MathF.Pow(MathF.Abs(c), 0.7f) * 0.125f * w) + up * (0.13f + y * 0.125f * w + 0.004f * MathF.Sin(b * 21 + a * 2));
            }, (u, v) => MathF.Abs(MathF.Abs(2 * v - 1) - 0.42f) < 0.05f ? trim : cloth, Of(Cloth, 0.75f), at + up * 0.13f);
            for (int e = -1; e <= 1; e += 2)
                s.Skin(12, 2, (u, v) => { float a = u * MathF.PI; return at + r * (0.115f * MathF.Cos(a)) + f * (e * 0.05f + 0.02f * v) + up * (0.24f + 0.07f * MathF.Sin(a) - 0.02f * e); }, (u, v) => trim, Of(Cloth, 0.8f), at);
        }

        public static void Bottle(Shape s, Vector3 at, Vector3 col, Vector3 cap)
        {
            float R(float v) => v < 0.02f ? 0.02f : v < 0.70f ? 0.034f - 0.003f * MathF.Sin(v * 14) : v < 0.82f ? Mix(0.034f, 0.016f, (v - 0.70f) / 0.12f) : 0.016f;
            s.Skin(10, 9, (u, v) => at + new Vector3(MathF.Cos(u * 2 * MathF.PI) * R(v), 0.235f * v, MathF.Sin(u * 2 * MathF.PI) * R(v)), (u, v) => v > 0.84f ? cap : col, Of(Paint, 0.25f), at + Vector3.UnitY * 0.1f);
        }
    }
}
