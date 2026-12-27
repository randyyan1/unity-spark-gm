using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// One basket's rim. It shivers when the ball hits it, and gives way at its hinge when a dunker's weight comes on it,
    /// the way a breakaway rim does: 10 to 30 degrees, then back up.
    /// </summary>
    public sealed class Hoop
    {
        const float Tick = 1 / 240f, Most = 0.3f;
        // A rim with a ball against it shakes 15 to 19 times a second and loses 2 to 4 percent of critical damping's worth.
        const float Shake = 2 * MathF.PI * 16, Damp = 0.035f, Back = 2 * MathF.PI * 3.6f;
        /// <summary>Which end of the floor, 1 or -1, and the hinge at the glass.</summary>
        public readonly int End;
        readonly Vector3 hinge;
        float give, giving, shiver, shaking, load, owed;

        public Hoop(int end)
        {
            End = end;
            hinge = new Vector3(end * (MatchSim.RimX * Stage.Foot + 0.38f), 3.048f, 0);
        }

        /// <summary>How far the front is down, in radians.</summary>
        public float Tilt => give + shiver;
        public bool Moving => load > 0 || MathF.Abs(give) + MathF.Abs(giving) * 0.05f > 0.0008f || MathF.Abs(shiver) + MathF.Abs(shaking) * 0.01f > 0.0008f;

        /// <summary>The ball hits it this fast, in metres a second.</summary>
        public void Knock(float speed) => shaking += Math.Min(speed, 9) * 0.16f;

        /// <summary>A share of a man's weight hangs on it for this step.</summary>
        public void Hang(float weight) => load = Math.Max(load, weight);

        public void Step(float dt)
        {
            if (!Moving) { give = giving = shiver = shaking = 0; return; }
            for (owed = Math.Min(owed + dt, 0.1f); owed >= Tick; owed -= Tick)
            {
                float w = load > 0 ? 34 : Back, z = load > 0 ? 0.9f : 0.3f;
                giving += (w * w * (load * Most - give) - 2 * z * w * giving) * Tick;
                give += giving * Tick;
                shaking += (-Shake * Shake * shiver - 2 * Damp * Shake * shaking) * Tick;
                shiver += shaking * Tick;
            }
            load = 0;
        }

        /// <summary>Where a point of the level rim is now.</summary>
        public Vector3 Place(Vector3 p)
        {
            float a = Tilt * End, c = MathF.Cos(a), s = MathF.Sin(a);
            Vector3 d = p - hinge;
            return hinge + new Vector3(d.X * c - d.Y * s, d.X * s + d.Y * c, d.Z);
        }
    }
}
