using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// How players greet each other and show off before the tip: handshakes for two, ways to come off the bench, and short
    /// dances. Everything is asked of the body frame by frame, so any two players can do any of them.
    /// </summary>
    public static class Greetings
    {
        public const int Shakes = 6, Entrances = 6, Dances = 6;

        /// <summary>How long each handshake takes, and how far apart the two should stand.</summary>
        public static readonly float[] ShakeLength = { 1.9f, 2.0f, 2.3f, 2.2f, 1.7f, 2.4f };
        public const float Apart = 0.92f;

        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
        /// <summary>1 at the moment, falling to 0 this many seconds either side.</summary>
        static float Near(float t, float moment, float width) => Smooth(1 - MathF.Abs(t - moment) / width);
        static Vector3 Across(Performer p) => new Vector3(p.Forward.Z, 0, -p.Forward.X);

        /// <summary>A hand measured from the chest: right, up and ahead, whichever hand he shoots with.</summary>
        public static void Hand(Performer p, bool right, float x, float y, float z, float w = 1) => p.ReachFrom(right != p.Lefty, new Vector3(p.Lefty ? -x : x, y, z), w);
        public static void Shape(Performer p, bool right, HandShape s) => p.Shape(right != p.Lefty, s);
        public static void Palm(Performer p, bool right, Vector3 way) => p.Face(right != p.Lefty, way);

        /// <summary>
        /// Both hands of one of the two, at a moment of the handshake. Right hands meet in the middle; left hands too when it
        /// takes both. Returns how far he is off the floor.
        /// </summary>
        public static float Shake(int kind, float t, Performer me, Performer him)
        {
            Vector3 mid = (me.Chest + him.Chest) / 2, f = me.Forward, r = Across(me);
            float lift = 0;
            // Contact with the right hand (or the left, or both) at a height above the chest, at one moment.
            void Meet(bool right, float at, float up, float out_, HandShape shape, float width = 0.24f)
            {
                float w = Near(t, at, width);
                if (w <= 0) return;
                // The place both reach for has to be the same for the two of them, so it is measured from the middle.
                Vector3 to = mid + r * (right ? out_ : -out_) + new Vector3(0, up, 0) - f * 0.02f;
                Vector3 back = me.Chest + f * 0.26f + r * (right ? 0.17f : -0.17f) + new Vector3(0, up * 0.5f - 0.06f, 0);
                me.Reach(right != me.Lefty, Vector3.Lerp(back, to, Smooth(w * 1.6f)), Math.Min(1, w * 3));
                Shape(me, right, shape);
                Palm(me, right, f);
            }
            switch (kind)
            {
                case 0:         // high, low, and a bump off the floor
                    Meet(true, 0.35f, 0.42f, 0, HandShape.Flat);
                    Meet(true, 0.80f, -0.38f, 0, HandShape.Flat);
                    lift = Bump(t - 1.10f, me);
                    break;
                case 1:         // clasped, then in for the hug
                    float hold = Smooth((t - 0.2f) / 0.25f) * (1 - Smooth((t - 1.75f) / 0.25f)), pull = Smooth((t - 0.7f) / 0.3f) * (1 - Smooth((t - 1.6f) / 0.3f));
                    me.Reach(!me.Lefty, mid - new Vector3(0, 0.04f, 0) - f * 0.02f, hold);
                    Shape(me, true, HandShape.Mix(HandShape.Flat, HandShape.Fist, 0.6f));
                    Palm(me, true, -r);
                    me.Reach(me.Lefty, him.Chest + f * 0.13f - r * 0.10f + new Vector3(0, 0.07f + 0.05f * MathF.Abs(MathF.Sin(t * 11)), 0), pull);
                    me.Bend = 0.10f * pull;
                    break;
                case 2:         // fists on top, underneath, straight on, and it blows up
                    Meet(true, 0.30f, 0.06f, 0, HandShape.Fist, 0.2f);
                    Meet(true, 0.65f, -0.12f, 0, HandShape.Fist, 0.2f);
                    Meet(true, 1.02f, -0.02f, 0, HandShape.Fist, 0.22f);
                    if (t > 1.15f)
                    {
                        float w = Smooth((t - 1.15f) / 0.2f) * (1 - Smooth((t - 1.95f) / 0.3f)), away = Smooth((t - 1.15f) / 0.6f);
                        Hand(me, true, 0.18f + 0.30f * away, 0.10f + 0.42f * away, 0.30f - 0.06f * away, w);
                        Shape(me, true, HandShape.Flat);
                        me.Bend = -0.10f * w;
                    }
                    break;
                case 3:         // both hands up top, a turn right round, both hands again
                    Meet(true, 0.35f, 0.40f, 0.16f, HandShape.Flat);
                    Meet(false, 0.35f, 0.40f, 0.16f, HandShape.Flat);
                    Meet(true, 1.75f, 0.44f, 0.16f, HandShape.Flat);
                    Meet(false, 1.75f, 0.44f, 0.16f, HandShape.Flat);
                    break;
                case 4:         // three quick ones: right, left, right
                    Meet(true, 0.30f, 0.02f, 0.03f, HandShape.Flat, 0.2f);
                    Meet(false, 0.62f, 0.02f, 0.03f, HandShape.Flat, 0.2f);
                    Meet(true, 0.98f, 0.36f, 0.03f, HandShape.Flat, 0.24f);
                    break;
                default:        // a bow each, then elbows
                    me.Bend = 0.42f * Near(t, 0.55f, 0.5f);
                    if (t < 1.1f) { float w = Near(t, 0.55f, 0.55f); Hand(me, true, 0.02f, -0.14f, 0.27f, w); Hand(me, false, -0.02f, -0.17f, 0.30f, w); }
                    Meet(true, 1.45f, 0.05f, 0, HandShape.Fist);
                    lift = Bump(t - 1.62f, me) * 0.7f;
                    break;
            }
            return lift;
        }

        /// <summary>Up off both feet, shoulder to shoulder.</summary>
        static float Bump(float t, Performer me)
        {
            if (t < 0 || t > 0.72f) return 0;
            float w = Smooth(t / 0.15f) * (1 - Smooth((t - 0.55f) / 0.17f));
            Hand(me, true, 0.30f, 0.34f, 0.10f, w);
            Hand(me, false, -0.30f, 0.20f, 0.06f, w);
            me.Twist = 0.35f * w;
            float k = t / 0.6f;
            return k < 1 ? 4 * 0.30f * k * (1 - k) : 0;
        }

        /// <summary>The turn in the middle of a handshake, in radians added to the way he faces.</summary>
        public static float Turn(int kind, float t) => kind == 3 ? 2 * MathF.PI * Smooth((t - 0.55f) / 0.8f) : 0;

        /// <summary>How fast he comes, and how far he swings from side to side, for each way of coming off the bench.</summary>
        public static readonly (float speed, float weave)[] Entrance = { (4.6f, 0), (3.5f, 0), (4.0f, 0.55f), (1.75f, 0), (3.9f, 0), (4.4f, 0) };

        /// <summary>What his arms do on the way. Returns how far he is off the floor.</summary>
        public static float Enter(int kind, float t, Performer p)
        {
            float w = Smooth((t - 0.15f) / 0.3f);
            switch (kind)
            {
                case 1:         // skipping, knees high, fists to the roof on the beat
                    float beat = MathF.Abs(MathF.Sin(t * 6.2f));
                    Hand(p, true, 0.26f, 0.45f + 0.18f * beat, 0.16f, w * 0.9f);
                    Shape(p, true, HandShape.Fist);
                    return 0.13f * beat;
                case 2:         // weaving with his wings out
                    Hand(p, true, 0.62f, 0.02f + 0.10f * MathF.Sin(t * 3.4f), 0.05f, w * 0.9f);
                    Hand(p, false, -0.62f, 0.02f - 0.10f * MathF.Sin(t * 3.4f), 0.05f, w * 0.9f);
                    p.Tip = 0.16f * MathF.Sin(t * 3.4f) * w;
                    return 0;
                case 3:         // no hurry at all: a slow walk, a hand held to his ear
                    float ear = Smooth((t - 1.2f) / 0.3f) * (1 - Smooth((t - 2.9f) / 0.3f));
                    Hand(p, true, 0.25f, 0.27f, 0.07f, ear);
                    Shape(p, true, HandShape.Flat);
                    p.Tip = 0.06f * ear;
                    return 0;
                case 4:         // calling for noise with both hands
                    float up = 0.5f + 0.5f * MathF.Sin(t * 5.2f);
                    Hand(p, true, 0.46f, -0.05f + 0.34f * up, 0.24f, w * 0.85f);
                    Hand(p, false, -0.46f, -0.05f + 0.34f * up, 0.24f, w * 0.85f);
                    Shape(p, true, HandShape.Flat);
                    Shape(p, false, HandShape.Flat);
                    Palm(p, true, Vector3.UnitY);
                    Palm(p, false, Vector3.UnitY);
                    return 0;
                case 5:         // one finger in the air all the way
                    Hand(p, true, 0.20f, 0.78f, 0.10f, w * Smooth((t - 0.5f) / 0.3f));
                    Shape(p, true, HandShape.Fist);
                    return 0;
                default: return 0;      // flat out
            }
        }

        /// <summary>A few seconds to himself in the light. Returns how far he is off the floor.</summary>
        public static float Dance(int kind, float t, Performer p, float length)
        {
            float w = Smooth(t / 0.25f) * (1 - Smooth((t - length + 0.3f) / 0.3f)), s = MathF.Sin(t * 8.5f), b = MathF.Abs(MathF.Sin(t * 8.5f / 2));
            switch (kind)
            {
                case 0:         // shoulders
                    Hand(p, true, 0.36f, -0.16f + 0.05f * s, 0.26f, w);
                    Hand(p, false, -0.36f, -0.16f - 0.05f * s, 0.26f, w);
                    p.Twist = 0.24f * s * w; p.Crouch = (0.07f + 0.05f * b) * w; p.Bend = 0.10f * w;
                    return 0;
                case 1:         // both arms across the hips and back, hips the other way
                    float swing = MathF.Sin(t * 9.5f), front = MathF.Sin(t * 4.75f) > 0 ? 0.24f : 0.10f;
                    Hand(p, true, 0.24f + 0.26f * swing, -0.44f, front, w);
                    Hand(p, false, -0.24f + 0.26f * swing, -0.44f, front, w);
                    Shape(p, true, HandShape.Fist); Shape(p, false, HandShape.Fist);
                    p.Tip = -0.13f * swing * w; p.Crouch = 0.06f * w;
                    return 0;
                case 2:         // showing the building both arms
                    Hand(p, true, 0.44f, 0.20f + 0.03f * s, 0.06f, w);
                    Hand(p, false, -0.44f, 0.20f + 0.03f * s, 0.06f, w);
                    Shape(p, true, HandShape.Fist); Shape(p, false, HandShape.Fist);
                    p.Bend = -0.08f * w;
                    return 0;
                case 3:         // cold: two fingers tapping the inside of the other arm
                    Hand(p, false, -0.10f, -0.10f, 0.38f, w);
                    Hand(p, true, -0.04f, -0.04f + 0.05f * b, 0.36f, w);
                    Shape(p, false, HandShape.Fist); Shape(p, true, HandShape.Flat);
                    Palm(p, false, Vector3.UnitY);
                    return 0;
                case 4:         // a shout at the roof
                    float roar = Smooth((t - 0.35f) / 0.3f);
                    Hand(p, true, 0.30f + 0.20f * roar, -0.34f - 0.06f * roar, 0.18f - 0.12f * roar, w);
                    Hand(p, false, -0.30f - 0.20f * roar, -0.34f - 0.06f * roar, 0.18f - 0.12f * roar, w);
                    Shape(p, true, HandShape.Fist); Shape(p, false, HandShape.Fist);
                    p.Bend = (0.22f * (1 - roar) - 0.14f * roar) * w; p.Crouch = 0.10f * w;
                    return 0;
                default:        // bouncing on his toes, arms loose
                    Hand(p, true, 0.30f, -0.30f + 0.06f * s, 0.14f, w);
                    Hand(p, false, -0.30f, -0.30f - 0.06f * s, 0.14f, w);
                    return 0.12f * b * w;
            }
        }
    }
}
