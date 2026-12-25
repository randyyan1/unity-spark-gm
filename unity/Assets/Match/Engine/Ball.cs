using System;

namespace Bm.Match
{
    public enum BallState { Held, Pass, Shot, Loose, Dead }

    /// <summary>The ball, always somewhere real: in hands, in flight, or loose.</summary>
    public sealed class Ball
    {
        public BallState State = BallState.Dead;
        public Agent Holder;
        public float X, Y = 4, Z;

        // Flight from one point to another. A flight's end is known when it starts, so it can be replayed exactly.
        public float FromX, FromY, FromZ, ToX, ToY, ToZ, Arc, Time, Length;
        public Agent From, To, Thief;
        public bool Lob;

        public Vec2 Floor => new Vec2(X, Z);

        public void Fly(BallState state, float x, float y, float z, float seconds, float arc)
        {
            State = state;
            Holder = null;
            FromX = X; FromY = Y; FromZ = Z;
            ToX = x; ToY = y; ToZ = z;
            Length = MathF.Max(0.08f, seconds);
            Arc = arc;
            Time = 0;
        }

        /// <summary>Moves the ball along its flight and says when it has arrived.</summary>
        public bool Advance(float dt)
        {
            Time += dt;
            float t = M.Clamp01(Time / Length);
            X = M.Lerp(FromX, ToX, t);
            Z = M.Lerp(FromZ, ToZ, t);
            Y = M.Lerp(FromY, ToY, t) + Arc * 4 * t * (1 - t);
            return Time >= Length;
        }
    }
}
