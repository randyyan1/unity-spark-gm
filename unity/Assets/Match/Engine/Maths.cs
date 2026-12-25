using System;

namespace Bm.Match
{
    /// <summary>A point on the floor in feet. X runs basket to basket, Z sideline to sideline.</summary>
    [Serializable]
    public struct Vec2
    {
        public float x, z;
        public Vec2(float x, float z) { this.x = x; this.z = z; }
        public float Length => MathF.Sqrt(x * x + z * z);
        public float SqrLength => x * x + z * z;
        public Vec2 Normal { get { float l = Length; return l > 1e-5f ? new Vec2(x / l, z / l) : new Vec2(0, 0); } }
        public Vec2 Side => new Vec2(-z, x);
        public static Vec2 operator +(Vec2 a, Vec2 b) => new Vec2(a.x + b.x, a.z + b.z);
        public static Vec2 operator -(Vec2 a, Vec2 b) => new Vec2(a.x - b.x, a.z - b.z);
        public static Vec2 operator *(Vec2 a, float k) => new Vec2(a.x * k, a.z * k);
        public static float Dot(Vec2 a, Vec2 b) => a.x * b.x + a.z * b.z;
        public static float Distance(Vec2 a, Vec2 b) => (a - b).Length;
        public static Vec2 Lerp(Vec2 a, Vec2 b, float t) => a + (b - a) * t;

        /// <summary>Distance from p to the segment ab, and how far along it the nearest point is (0 to 1).</summary>
        public static float ToSegment(Vec2 p, Vec2 a, Vec2 b, out float along)
        {
            Vec2 ab = b - a;
            float len = ab.SqrLength;
            along = len < 1e-5f ? 0 : M.Clamp01(Dot(p - a, ab) / len);
            return Distance(p, a + ab * along);
        }
    }

    public static class M
    {
        public static float Clamp(float v, float lo, float hi) => v < lo ? lo : v > hi ? hi : v;
        public static float Clamp01(float v) => Clamp(v, 0, 1);
        public static float Lerp(float a, float b, float t) => a + (b - a) * t;
        /// <summary>Rating on the 25 to 99 scale as 0 to 1.</summary>
        public static float R(float rating) => Clamp((rating - 25f) / 74f, 0, 1.1f);
        public static float Logistic(float v) => 1f / (1f + MathF.Exp(-v));
    }

    /// <summary>Small seeded generator, so the same match can be replayed exactly.</summary>
    public sealed class Rng
    {
        uint state;
        public Rng(int seed) { state = (uint)seed * 2654435761u + 1013904223u; }
        public float Next()
        {
            state += 0x6D2B79F5;
            uint t = state;
            t = (t ^ (t >> 15)) * (t | 1);
            t ^= t + (t ^ (t >> 7)) * (t | 61);
            return ((t ^ (t >> 14)) & 0xFFFFFF) / 16777216f;
        }
        public float Range(float lo, float hi) => lo + Next() * (hi - lo);
        public bool Chance(float p) => Next() < p;
        /// <summary>Roughly normal, mean 0 and deviation 1.</summary>
        public float Gauss() => (Next() + Next() + Next() + Next() - 2f) * 1.732f;
    }
}
