using System;
using System.Collections.Generic;

namespace Bm.Match
{
    public enum BallState { Held, Pass, Shot, Loose, Dead }

    /// <summary>The ball, always somewhere real: in hands, in flight, or loose.</summary>
    public sealed class Ball
    {
        /// <summary>Feet per second, every second.</summary>
        public const float Gravity = 32.2f;

        /// <summary>One stretch of free flight: where it ends and how long it takes. Gravity decides the arc.</summary>
        public struct Leg { public float X, Y, Z, Seconds; public Leg(float x, float y, float z, float seconds) { X = x; Y = y; Z = z; Seconds = seconds; } }

        public BallState State = BallState.Dead;
        public Agent Holder;
        public float X, Y = 4, Z;

        // The whole flight is known when it starts, so it can be replayed exactly.
        readonly List<Leg> legs = new List<Leg>();
        float startX, startY, startZ;
        public float ToX, ToY, ToZ, Time, Length;
        public Agent From, To, Thief;
        public bool Lob;

        public Vec2 Floor => new Vec2(X, Z);

        /// <summary>How long a flight takes to rise this far above the straight line between its ends.</summary>
        public static float Hang(float arc) => MathF.Sqrt(8 * MathF.Max(0.02f, arc) / Gravity);

        public void Fly(BallState state, float x, float y, float z, float seconds) => Fly(state, new Leg(x, y, z, seconds));

        /// <summary>Sends the ball along one leg or several, touching the rim or the glass between them.</summary>
        public void Fly(BallState state, params Leg[] path)
        {
            State = state;
            Holder = null;
            startX = X; startY = Y; startZ = Z;
            legs.Clear();
            Length = 0;
            foreach (var leg in path)
            {
                var l = leg;
                l.Seconds = MathF.Max(0.06f, l.Seconds);
                legs.Add(l);
                Length += l.Seconds;
            }
            var end = legs[legs.Count - 1];
            ToX = end.X; ToY = end.Y; ToZ = end.Z;
            Time = 0;
        }

        /// <summary>Moves the ball along its flight and says when it has arrived.</summary>
        public bool Advance(float dt)
        {
            Time += dt;
            At(Time, out X, out Y, out Z);
            return Time >= Length;
        }

        void At(float time, out float x, out float y, out float z)
        {
            float ax = startX, ay = startY, az = startZ;
            for (int i = 0; ; i++)
            {
                var l = legs[i];
                if (time < l.Seconds || i == legs.Count - 1)
                {
                    time = MathF.Min(time, l.Seconds);
                    float t = time / l.Seconds;
                    x = M.Lerp(ax, l.X, t);
                    z = M.Lerp(az, l.Z, t);
                    y = M.Lerp(ay, l.Y, t) + Gravity / 2 * time * (l.Seconds - time);
                    return;
                }
                time -= l.Seconds;
                ax = l.X; ay = l.Y; az = l.Z;
            }
        }
    }
}
