using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The neck as an athlete has it. The body files tie nearly all of its skin to the head, so it broke like a hinge at the
    /// collar. Here the bend is spread from the collar to the jaw, and the column and the muscles beside it are filled out.
    /// </summary>
    static class Neck
    {
        const float Thicker = 0.13f, Rise = 0.013f, Back = 0.018f;

        static float Ease(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        /// <summary>How high the neck reaches at this depth: low under the chin, up to the skull behind the ears.</summary>
        static float Jaw(Vector3 neck, Vector3 head, float z)
        {
            float tall = head.Y - neck.Y, ahead = z - head.Z - 0.015f;
            return neck.Y + tall * (ahead > 0 ? Math.Max(0.12f, 0.8f - ahead * 5.9f) : 0.8f + Math.Min(0.15f, -ahead * 2));
        }

        /// <summary>Spreads the skin's hold between neck and head.</summary>
        public static void Share(Skeleton s, Vector3[] joints, Vector3[] at, byte[] bones, byte[] weights)
        {
            int neck = s.Find("Neck"), head = s.Find("Head");
            Vector3 n = joints[neck], h = joints[head];
            float floor = n.Y - 0.25f * (h.Y - n.Y);
            for (int i = 0; i < at.Length; i++)
            {
                int a = -1, b = -1, spare = i * 4;
                for (int e = i * 4; e < i * 4 + 4; e++)
                {
                    if (weights[e] > 0 && bones[e] == neck) a = e;
                    if (weights[e] > 0 && bones[e] == head) b = e;
                    if (weights[e] < weights[spare]) spare = e;
                }
                if (b < 0) continue;
                int all = weights[b] + (a < 0 ? 0 : weights[a]);
                int keep = Math.Min(weights[b], (int)MathF.Round(all * Ease((at[i].Y - floor) / (Jaw(n, h, at[i].Z) - floor))));
                if (keep == weights[b]) continue;
                if (a < 0)
                {
                    if (weights[spare] > 8) continue;
                    // The least of four gives up its place.
                    a = spare;
                    all += weights[a];
                    bones[a] = (byte)neck;
                }
                weights[b] = (byte)keep;
                weights[a] = (byte)(all - keep);
            }
        }

        /// <summary>Fills out the column, lifts the muscles that run from it to the shoulders, and sets the head back over them.</summary>
        public static void Build(Vector3[] body, Vector3 n, Vector3 h)
        {
            float tall = h.Y - n.Y;
            for (int i = 0; i < body.Length; i++)
            {
                Vector3 v = body[i];
                float up = (v.Y - n.Y) / tall;
                if (up < -1 || MathF.Abs(v.X) > 0.24f) continue;
                float set = Back * Ease((up + 0.3f) / 1.1f);
                if (v.Y > h.Y + 0.1f) { body[i].Z -= set; continue; }
                float axis = n.Z + (h.Z - n.Z) * up + 0.012f, dz = v.Z - axis, r = MathF.Sqrt(v.X * v.X + dz * dz), jaw = Jaw(n, h, v.Z);
                float column = (1 - Ease((v.Y - jaw + 0.3f * tall) / (0.3f * tall))) * Ease((up + 0.6f) / 0.5f) * (1 - Ease((r - 0.09f) / 0.08f));
                float x = MathF.Abs(v.X), slope = Ease((x - 0.035f) / 0.05f) * (1 - Ease((x - 0.10f) / 0.11f)) * (1 - Ease((v.Z - axis - 0.02f) / 0.05f)) * Ease((up + 0.8f) / 0.5f) * (1 - Ease((up - 0.25f) / 0.4f));
                body[i] = new Vector3(v.X * (1 + Thicker * column), v.Y + Rise * slope, axis - set + dz * (1 + 0.7f * Thicker * column));
            }
        }
    }
}
