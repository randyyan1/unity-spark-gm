using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>A real net: knots joined by cords, hung from the rim, pushed about by the ball.</summary>
    public sealed class Net
    {
        const int Cords = 12, Rows = 7;
        const float Drop = 0.43f, Ball = 0.121f, Tick = 1 / 120f;
        readonly Vector3[] at = new Vector3[Cords * (Rows + 1)], was = new Vector3[Cords * (Rows + 1)];
        readonly float[] down = new float[Rows], round = new float[Rows + 1];
        readonly Vector3 centre;
        readonly Vector3[] level = new Vector3[Cords];
        readonly Hoop hoop;
        float owed, busy = 1;
        /// <summary>False once it hangs still, so nobody needs to redraw it.</summary>
        public bool Moving => busy > 0;

        public Net(Hoop hoop)
        {
            this.hoop = hoop;
            centre = new Vector3(hoop.End * Arena.RimX, Arena.RimY - 0.01f, 0);
            for (int r = 0; r <= Rows; r++)
                for (int i = 0; i < Cords; i++)
                {
                    float t = r / (float)Rows, a = (i + r * 0.5f) * 2 * MathF.PI / Cords, wide = (Arena.RimR + 0.005f) * (1 - 0.44f * MathF.Sqrt(t));
                    at[r * Cords + i] = was[r * Cords + i] = centre + new Vector3(MathF.Cos(a) * wide, -t * Drop, MathF.Sin(a) * wide);
                }
            for (int i = 0; i < Cords; i++) level[i] = at[i];
            for (int r = 0; r <= Rows; r++)
            {
                round[r] = Vector3.Distance(at[r * Cords], at[r * Cords + 1]);
                if (r < Rows) down[r] = Vector3.Distance(at[r * Cords], at[(r + 1) * Cords]);
            }
        }

        public void Step(float dt, Vector3 ball)
        {
            Vector3 gap = ball - centre;
            if (MathF.Abs(gap.X) < 0.5f && MathF.Abs(gap.Z) < 0.5f && gap.Y < 0.2f && gap.Y > -0.75f || hoop.Moving) busy = 1.6f;
            if (busy <= 0) return;
            busy -= dt;
            for (int i = 0; i < Cords; i++) at[i] = was[i] = hoop.Place(level[i]);
            owed = Math.Min(owed + dt, 0.05f);
            for (; owed >= Tick; owed -= Tick)
            {
                for (int k = Cords; k < at.Length; k++)
                {
                    Vector3 p = at[k];
                    at[k] = p + (p - was[k]) * 0.982f + new Vector3(0, -9.81f * Tick * Tick, 0);
                    was[k] = p;
                }
                for (int pass = 0; pass < 4; pass++)
                {
                    for (int r = 0; r < Rows; r++)
                        for (int i = 0; i < Cords; i++)
                        {
                            int a = r * Cords + i, b = (r + 1) * Cords;
                            Pull(a, b + i, down[r], 1);
                            Pull(a, b + (i + Cords - 1) % Cords, down[r], 1);
                            // The weave keeps some shape of its own across the way.
                            Pull(b + i, b + (i + 1) % Cords, round[r + 1], 0.12f);
                        }
                    for (int k = Cords; k < at.Length; k++)
                    {
                        Vector3 d = at[k] - ball;
                        float n = d.Length();
                        if (n < Ball + 0.006f && n > 1e-4f) at[k] = ball + d * ((Ball + 0.006f) / n);
                    }
                }
            }
        }

        void Pull(int a, int b, float length, float stiff)
        {
            Vector3 d = at[b] - at[a];
            float n = d.Length();
            if (n < 1e-5f) return;
            Vector3 fix = d * ((n - length) / n * stiff);
            if (a < Cords) at[b] -= fix;
            else { at[a] += fix * 0.5f; at[b] -= fix * 0.5f; }
        }

        /// <summary>The iron it hangs from, down to the plate on the glass.</summary>
        public void DrawRim(Shape into)
        {
            Vector3 orange = new Vector3(0.9f, 0.13f, 0.02f);
            int first = into.P.Count;
            into.Ring(new Vector3(centre.X, Arena.RimY, 0), Arena.RimR + 0.01f, 0.011f, orange);
            into.Box(new Vector3(centre.X + hoop.End * 0.305f, Arena.RimY - 0.02f, 0), new Vector3(0.15f, 0.05f, 0.14f), orange, 0.4f);
            for (int i = first; i < into.P.Count; i++) into.P[i] = hoop.Place(into.P[i]);
        }

        public void Draw(Shape into)
        {
            var col = new Vector4(0.8f, 0.8f, 0.8f, 0.95f);
            for (int r = 0; r < Rows; r++)
                for (int i = 0; i < Cords; i++)
                    for (int k = 0; k < 2; k++)
                    {
                        Vector3 p = at[r * Cords + i], q = at[(r + 1) * Cords + (k == 0 ? i : (i + Cords - 1) % Cords)];
                        Vector3 away = new Vector3(p.X - centre.X, 0, p.Z - centre.Z) + new Vector3(1e-4f, 0, 0);
                        Vector3 side = Vector3.Normalize(Vector3.Cross(q - p, away)) * 0.0045f, across = Vector3.Normalize(away) * 0.0045f;
                        into.Quad(p - side, p + side, q + side, q - side, col, Vector2.Zero);
                        into.Quad(p - across, p + across, q + across, q - across, col, Vector2.Zero);
                    }
        }
    }
}
