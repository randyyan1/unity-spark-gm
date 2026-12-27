using System;

namespace Bm.Match
{
    public enum BallState { Held, Pass, Shot, Loose, Dead }

    /// <summary>What the ball meets at the end of a stretch of flight.</summary>
    public enum Hit { Nothing, Rim, Glass, Floor, Net }

    /// <summary>The ball, always somewhere real: in hands, in flight, or loose.</summary>
    public sealed class Ball
    {
        /// <summary>Feet per second, every second.</summary>
        public const float Gravity = 32.2f;

        /// <summary>
        /// The share of its speed a ball keeps off the floor. The rules decide it: dropped from 1.8 m it has to come back up
        /// between 1.035 and 1.085 m.
        /// </summary>
        public const float Bounce = 0.77f;

        /// <summary>
        /// What the air takes, per foot flown: half of air density times the ball's cross-section times a drag coefficient of
        /// 0.54, over its mass. A long shot comes down slower and steeper than it went up.
        /// </summary>
        const float Air = 0.0073f;

        /// <summary>One stretch of free flight: where it ends, what it meets there, and how long it takes. Gravity and the air decide the arc.</summary>
        public struct Leg
        {
            public float X, Y, Z, Seconds;
            public Hit On;
            public Leg(float x, float y, float z, float seconds, Hit on = Hit.Nothing) { X = x; Y = y; Z = z; Seconds = seconds; On = on; }
        }

        /// <summary>A whole flight, known when it starts, so it can be shown at any moment and replayed exactly. It never changes.</summary>
        public sealed class Flight
        {
            public readonly BallState Kind;
            public readonly float X, Y, Z, Length;
            /// <summary>Match time it began.</summary>
            public float Began;
            public readonly Leg[] Legs;
            readonly float[] slowing;

            public Flight(BallState kind, float x, float y, float z, Leg[] legs)
            {
                Kind = kind; X = x; Y = y; Z = z; Legs = legs;
                slowing = new float[legs.Length];
                for (int i = 0; i < legs.Length; i++)
                {
                    float t = legs[i].Seconds, dx = legs[i].X - x, dy = legs[i].Y - y, dz = legs[i].Z - z, fall = Gravity * t / 4;
                    slowing[i] = Air * MathF.Sqrt((dx * dx + dy * dy + dz * dz) / (t * t) + fall * fall);
                    Length += t;
                    x = legs[i].X; y = legs[i].Y; z = legs[i].Z;
                }
            }

            /// <summary>Which leg it is on after this long, and how far into it.</summary>
            public int LegAt(float time, out float into)
            {
                int i = 0;
                into = MathF.Max(0, time);
                while (i < Legs.Length - 1 && into >= Legs[i].Seconds) into -= Legs[i++].Seconds;
                return i;
            }

            public void At(float time, out float x, out float y, out float z)
            {
                int i = LegAt(time, out float s);
                var l = Legs[i];
                float ax = i == 0 ? X : Legs[i - 1].X, ay = i == 0 ? Y : Legs[i - 1].Y, az = i == 0 ? Z : Legs[i - 1].Z;
                s = MathF.Min(s, l.Seconds);
                float k = slowing[i], t = l.Seconds;
                // Too short to feel the air, and the sums below would divide by nothing.
                if (k * t < 0.004f)
                {
                    x = M.Lerp(ax, l.X, s / t);
                    z = M.Lerp(az, l.Z, s / t);
                    y = M.Lerp(ay, l.Y, s / t) + Gravity / 2 * s * (t - s);
                    return;
                }
                double gone = (1 - Math.Exp(-k * (double)s)) / (1 - Math.Exp(-k * (double)t));
                x = M.Lerp(ax, l.X, (float)gone);
                z = M.Lerp(az, l.Z, (float)gone);
                y = (float)(ay + (l.Y - ay + Gravity / k * (double)t) * gone - Gravity / k * (double)s);
            }
        }

        public BallState State = BallState.Dead;
        public Agent Holder;
        public float X, Y = 4, Z;

        /// <summary>The flight it is on, or was on last.</summary>
        public Flight Path;
        public float ToX, ToY, ToZ, Time, Length;
        public Agent From, To, Thief;
        public bool Lob;

        public Vec2 Floor => new Vec2(X, Z);

        /// <summary>How long a flight takes to rise this far above the straight line between its ends.</summary>
        public static float Hang(float arc) => MathF.Sqrt(8 * MathF.Max(0.02f, arc) / Gravity);

        public void Fly(BallState state, float x, float y, float z, float seconds) => Fly(state, new Leg(x, y, z, seconds));

        /// <summary>
        /// Sends the ball along one leg or several, touching the rim, the glass or the floor between them. When it comes
        /// straight off the end of the flight before, `late` is how long ago that ended.
        /// </summary>
        public void Fly(BallState state, params Leg[] path) => Fly(state, 0, path);

        public void Fly(BallState state, float late, params Leg[] path)
        {
            State = state;
            Holder = null;
            for (int i = 0; i < path.Length; i++) path[i].Seconds = MathF.Max(0.06f, path[i].Seconds);
            Path = new Flight(state, X, Y, Z, path);
            Length = Path.Length;
            var end = path[path.Length - 1];
            ToX = end.X; ToY = end.Y; ToZ = end.Z;
            Time = late;
        }

        /// <summary>How long ago the flight ended.</summary>
        public float Late => MathF.Max(0, Time - Length);

        /// <summary>Moves the ball along its flight and says when it has arrived.</summary>
        public bool Advance(float dt)
        {
            Time += dt;
            Path.At(Time, out X, out Y, out Z);
            return Time >= Length;
        }
    }
}
