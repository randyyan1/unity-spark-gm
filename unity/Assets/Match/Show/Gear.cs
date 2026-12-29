using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Sleeves, pads, tights and bands. Tight things are drawn on the skin by the shader and lifted a little off it here;
    /// bands and cuffs of towelling are meshes of their own. Places are measured along the limb: 0 at the shoulder or hip,
    /// 1 at the elbow or knee, 2 at the wrist or ankle.
    /// </summary>
    public static class Gear
    {
        /// <summary>Limbs in the order the shader knows them: left arm, right arm, left leg, right leg.</summary>
        static readonly string[] roots = { "ArmL", "ArmR", "ThighL", "ThighR" };

        /// <summary>Where a piece starts and ends, how far it stands off the skin in metres, and 1 if it is padded.</summary>
        public static Vector4 Reach(string piece) => piece switch
        {
            "full" => new Vector4(0.42f, 1.93f, 0.0014f, 0),
            "half" => new Vector4(0.52f, 1.42f, 0.0016f, 0),
            "forearm" => new Vector4(1.20f, 1.93f, 0.0014f, 0),
            "pad" => new Vector4(0.72f, 1.27f, 0.0022f, 1),
            "sock" => new Vector4(1.42f, 2.30f, 0.0018f, 0),
            "tights" => new Vector4(0.10f, 1.97f, 0.0014f, 0),
            "capri" => new Vector4(0.10f, 1.40f, 0.0014f, 0),
            "calf" => new Vector4(1.20f, 1.90f, 0.0016f, 0),
            "knee" => new Vector4(0.70f, 1.30f, 0.0024f, 0),
            "kneepad" => new Vector4(0.74f, 1.26f, 0.0026f, 1),
            _ => Vector4.Zero
        };

        public static Vector4[] Of(GearSpec g) => g == null ? new Vector4[4] : new[] { Reach(g.armL), Reach(g.armR), Reach(g.legL), Reach(g.legR) };

        public static Vector3 Tint(string tint, Vector3 team) => tint == "white" ? new Vector3(0.60f, 0.60f, 0.59f) : tint == "team" ? team * 0.85f : new Vector3(0.019f, 0.019f, 0.021f);

        /// <summary>Which limb a corner of the skin is on, 1 to 4 or 0 for none, and how far along.</summary>
        public static (int limb, float along) Place(People.Piece p, int i, Vector3 at, Vector3[] joints, int[] root)
        {
            int best = 0;
            float most = 0.3f, far = 0;
            for (int l = 0; l < 4; l++)
            {
                float w = 0;
                int r = root[l];
                // The hands' own extra joints (Motion/Hands.cs) come after all others: two for each hand, then the little fingers.
                int tips = l < 2 ? joints.Length - 6 + l * 2 : -9, little = l < 2 ? joints.Length - 2 + l : -9;
                for (int k = i * 4; k < i * 4 + 4; k++) if (p.Bones[k] >= r && p.Bones[k] <= r + 3 || p.Bones[k] == tips || p.Bones[k] == tips + 1 || p.Bones[k] == little) w += p.Weights[k] / 255f;
                if (w <= most) continue;
                most = w;
                best = l + 1;
                Vector3 a = joints[r], b = joints[r + 1], c = joints[r + 2];
                Vector3 up = b - a, low = c - b;
                float first = Vector3.Dot(at - a, up) / up.LengthSquared(), second = Vector3.Dot(at - b, low) / low.LengthSquared();
                // Each bone has its own measure, and round the joint one runs over into the other.
                float side = Vector3.Dot(at - b, Vector3.Normalize(Vector3.Normalize(up) + Vector3.Normalize(low))) / up.Length();
                float past = Smooth(-0.15f, 0.15f, side);
                far = first + (1 + second - first) * past;
                // A thumb or a curled finger can lie beside the wrist: it is past the end of any sleeve all the same.
                float end = 0;
                for (int k = i * 4; k < i * 4 + 4; k++) if (p.Bones[k] == r + 2 || p.Bones[k] == r + 3 || p.Bones[k] == tips || p.Bones[k] == tips + 1 || p.Bones[k] == little) end += p.Weights[k] / 255f;
                far = Math.Max(far, far + (2.2f - far) * Smooth(0.6f, 0.95f, end));
            }
            return (best, Math.Clamp(far, 0, 2.4f));
        }

        public static int[] Roots(Skeleton skeleton) => Array.ConvertAll(roots, skeleton.Find);

        /// <summary>How far this corner is lifted by what is worn over it.</summary>
        public static float Lift(Vector4 piece, float along, Vector3 n, bool leg)
        {
            if (piece.Y <= 0) return 0;
            float inside = Math.Min(along - piece.X, piece.Y - along);
            if (inside <= -0.02f) return 0;
            float thick = piece.Z * Math.Min(1, (inside + 0.02f) / 0.04f);
            if (piece.W < 0.5f) return thick;
            // The pad itself sits over the point of the elbow, behind, or over the kneecap, in front.
            float over = (leg ? n.Z : -n.Z) * 0.5f + 0.5f, near = (along - 1) / 0.17f;
            return thick + 0.011f * Smooth(0.45f, 0.85f, over) * Smooth(1.15f, 0.45f, MathF.Abs(near));
        }

        static float Smooth(float a, float b, float x) { x = Math.Clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }

        /// <summary>A wristband: towelling pulled over the wrist, turned in at both rims and pinched a little round the bone.</summary>
        /// The piece must be the full skin: the plainer one has too few corners to measure a wrist by.
        public static void Cuff(PersonMesh m, People.Piece p, Vector3[] at, Vector3[] joints, int[] root, int limb, bool near)
        {
            int around = near ? 28 : 12, r0 = root[limb - 1];
            Vector3 elbow = joints[r0 + 1], wrist = joints[r0 + 2], along = Vector3.Normalize(wrist - elbow);
            float length = Vector3.Distance(elbow, wrist);
            Vector3 u = Vector3.Normalize(Vector3.Cross(along, Vector3.UnitZ)), v = Vector3.Cross(along, u);
            const int Rings = 5;
            const float From = 1.70f, To = 1.90f;
            var reach = new float[Rings, around];
            float width = (To - From) * length / (Rings - 1);
            for (int i = 0; i < at.Length; i++)
            {
                float down = Vector3.Dot(at[i] - elbow, along) / length;
                if (down < From - 1.2f || down > To - 0.8f || Vector3.DistanceSquared(at[i], elbow + along * (down * length)) > 0.005f) continue;
                var (on, far) = Place(p, i, at[i], joints, root);
                if (on != limb || far < From - 0.12f || far > To + 0.12f) continue;
                Vector3 q = at[i] - elbow;
                float t = Vector3.Dot(q, along) / width - (From - 1) * length / width;
                q -= along * Vector3.Dot(q, along);
                float a = MathF.Atan2(Vector3.Dot(q, v), Vector3.Dot(q, u)) / (2 * MathF.PI) * around, wide = q.Length();
                for (int r = 0; r < Rings; r++)
                {
                    if (MathF.Abs(t - r) > 1.3f) continue;
                    int spread = near ? 2 : 1;
                    for (int k = (int)MathF.Floor(a) - spread; k <= (int)MathF.Floor(a) + 1 + spread; k++) { int j = ((k % around) + around) % around; reach[r, j] = Math.Max(reach[r, j], wide); }
                }
            }
            Even(reach, Rings, around, 0.027f, 3);
            float[] up = { -0.02f, 0.03f, 0.16f, 0.5f, 0.84f, 0.97f, 1.02f }, proud = { -0.001f, 0.0036f, 0.0056f, 0.0050f, 0.0056f, 0.0036f, -0.001f }, lean = { -1.6f, -0.9f, -0.25f, 0, 0.25f, 0.9f, 1.6f };
            int first = m.P.Count, fore = r0 + 1, hand = r0 + 2;
            for (int s = 0; s < up.Length; s++)
                for (int k = 0; k < around; k++)
                {
                    float a = k * 2 * MathF.PI / around, t = Math.Clamp(up[s], 0, 1) * (Rings - 1);
                    int low = Math.Min(Rings - 2, (int)t);
                    float wide = reach[low, k] + (reach[low + 1, k] - reach[low, k]) * (t - low) + proud[s] + (near ? 0.0004f * MathF.Sin(k * 2.7f + s) : 0.0045f);
                    Vector3 way = u * MathF.Cos(a) + v * MathF.Sin(a);
                    float place = From + (To - From) * up[s];
                    m.P.Add(elbow + along * ((place - 1) * length) + way * wide);
                    m.N.Add(Vector3.Normalize(way + along * lean[s]));
                    m.Uv.Add(Vector2.Zero);
                    m.Bone.Add(new Vector4(fore, hand, 0, 0));
                    m.Weight.Add(new Vector4(0.86f, 0.14f, 0, 0));
                    m.Part.Add(new Vector4(4, 1, 0, 1));
                }
            Weave(m, first, up.Length, around);
        }

        static void Weave(PersonMesh m, int first, int rings, int around)
        {
            for (int s = 0; s + 1 < rings; s++)
                for (int k = 0; k < around; k++)
                {
                    int i = first + s * around + k, j = first + s * around + (k + 1) % around;
                    // Whichever way round the limb is measured, the outside is where the normals point.
                    Vector3 side = Vector3.Cross(m.P[i + around] - m.P[i], m.P[j] - m.P[i]);
                    if (Vector3.Dot(side, m.N[i]) > 0) { m.T.Add(i); m.T.Add(i + around); m.T.Add(j); m.T.Add(j); m.T.Add(i + around); m.T.Add(j + around); }
                    else { m.T.Add(i); m.T.Add(j); m.T.Add(i + around); m.T.Add(j); m.T.Add(j + around); m.T.Add(i + around); }
                }
        }

        /// <summary>Rims, bridge, and temple arms skinned to the head bone, matching src/figure/wardrobe.js.</summary>
        public static void Glasses(PersonMesh m, Vector3[] eyes, Vector3[] skin, int headBone, string style)
        {
            if (eyes == null || eyes.Length == 0) return;
            bool isRound = style == "round";
            float wide = isRound ? 0.0235f : 0.0265f;
            float high = isRound ? 0.022f : 0.0175f;
            float sq = isRound ? 2.3f : 4.5f;
            float thick = isRound ? 0.0016f : 0.0021f;
            Vector3 mid = Vector3.Zero;
            float maxZ = -9f;
            foreach (var v in eyes) { mid += v; if (v.Z > maxZ) maxZ = v.Z; }
            mid /= eyes.Length;
            float eyeX = 0.032f;
            float front = maxZ + 0.0135f;
            float Bow(float x) => -3.5f * x * x;

            float WidthAt(float z)
            {
                float w = 0.068f;
                for (int i = 0; i < skin.Length; i++)
                {
                    float ax = MathF.Abs(skin[i].X);
                    if (ax > w && ax < 0.095f && MathF.Abs(skin[i].Y - mid.Y - 0.012f) < 0.014f && MathF.Abs(skin[i].Z - z) < 0.015f) w = ax;
                }
                return w;
            }

            void Tube(Vector3[] pts, bool closed, float r)
            {
                const int seg = 6;
                int n = pts.Length;
                int rings = closed ? n + 1 : n;
                int first = m.P.Count;
                for (int i = 0; i < rings; i++)
                {
                    int idx = i % n;
                    Vector3 prev = pts[(idx - 1 + n) % n], next = pts[(idx + 1) % n];
                    Vector3 tan = closed ? next - prev : idx == 0 ? next - pts[0] : idx == n - 1 ? pts[n - 1] - prev : next - prev;
                    tan = tan.LengthSquared() > 1e-8f ? Vector3.Normalize(tan) : Vector3.UnitX;
                    Vector3 refUp = MathF.Abs(tan.Y) > 0.85f ? Vector3.UnitZ : Vector3.UnitY;
                    Vector3 u = Vector3.Normalize(Vector3.Cross(tan, refUp));
                    Vector3 v = Vector3.Normalize(Vector3.Cross(tan, u));
                    for (int k = 0; k < seg; k++)
                    {
                        float a = k * 2f * MathF.PI / seg;
                        Vector3 nrm = u * MathF.Cos(a) + v * MathF.Sin(a);
                        m.P.Add(pts[idx] + nrm * r);
                        m.N.Add(nrm);
                        m.Uv.Add(Vector2.Zero);
                        m.Bone.Add(new Vector4(headBone, 0, 0, 0));
                        m.Weight.Add(new Vector4(1, 0, 0, 0));
                        m.Part.Add(new Vector4(8, 0, 0, 1));
                    }
                }
                Weave(m, first, rings, seg);
            }

            for (int side = -1; side <= 1; side += 2)
            {
                const int N = 20;
                var ring = new Vector3[N];
                for (int i = 0; i < N; i++)
                {
                    float a = i * 2f * MathF.PI / N;
                    float ca = MathF.Cos(a), sa = MathF.Sin(a);
                    float px = MathF.Sign(ca) * MathF.Pow(MathF.Abs(ca), 2f / sq);
                    float py = MathF.Sign(sa) * MathF.Pow(MathF.Abs(sa), 2f / sq);
                    float x = side * (eyeX + 0.001f) + px * wide;
                    ring[i] = new Vector3(x, mid.Y - 0.001f + py * high, front + Bow(x));
                }
                Tube(ring, true, thick);
                var hinge = new Vector3(side * (eyeX + wide + 0.001f), mid.Y + high * 0.45f, front + Bow(eyeX + wide));
                Vector3 Arm(float back, float drop) => new Vector3(side * Math.Max(WidthAt(maxZ - back) + 0.0015f, eyeX + wide - 0.002f), mid.Y + high * 0.45f - drop, maxZ - back);
                Tube(new[] { hinge, Arm(0.022f, 0f), Arm(0.050f, 0.002f), Arm(0.082f, 0.005f), Arm(0.100f, 0.016f) }, false, thick * 0.85f);
            }
            float inner = eyeX - wide;
            Tube(new[] { new Vector3(-inner, mid.Y + 0.003f, front), new Vector3(0, mid.Y + 0.007f, front + 0.0025f), new Vector3(inner, mid.Y + 0.003f, front) }, false, thick);
        }

        static void Even(float[,] reach, int rings, int around, float usual, int passes)
        {
            for (int r = 0; r < rings; r++)
            {
                for (int k = 0; k < around * 2; k++) if (reach[r, k % around] == 0) reach[r, k % around] = reach[r, (k + around - 1) % around];
                for (int k = 0; k < around; k++) if (reach[r, k] == 0) reach[r, k] = usual;
                var was = new float[around];
                for (int pass = 0; pass < passes; pass++)
                {
                    for (int k = 0; k < around; k++) was[k] = reach[r, k];
                    for (int k = 0; k < around; k++) reach[r, k] = (was[k] * 2 + was[(k + 1) % around] + was[(k + around - 1) % around]) / 4;
                }
            }
        }

        /// <summary>
        /// A headband that hugs whatever head it is on, a little lower at the back: thick towelling, a slim elastic one, or a cloth
        /// tied behind the head with two ends that swing when he runs.
        /// </summary>
        public static void Band(PersonMesh m, Vector3 head, int bone, Vector3[] skin, string kind, bool near)
        {
            int around = near ? 48 : 24;
            float half = kind == "slim" ? 0.0095f : kind == "tied" ? 0.021f : 0.0235f, thick = kind == "slim" ? 0.0024f : kind == "tied" ? 0.0026f : 0.0046f;
            float midY = head.Y + (kind == "slim" ? 0.120f : 0.1126f), midZ = head.Z + 0.012f;
            float Tilt(float z) => Math.Max(0, 0.05f - z) * (kind == "tied" ? 0.22f : 0.13f);
            const int Rings = 3;
            var reach = new float[Rings, around];
            foreach (var p in skin)
            {
                float x = p.X - head.X, z = p.Z - midZ, y = p.Y + Tilt(z) - midY, far = MathF.Sqrt(x * x + z * z);
                if (MathF.Abs(y) > half + 0.012f || far < 0.055f || far > 0.13f) continue;
                float a = MathF.Atan2(x, z) / (2 * MathF.PI) * around;
                for (int r = 0; r < Rings; r++)
                {
                    if (MathF.Abs(y - (r - 1) * half) > 0.0125f) continue;
                    for (int k = (int)MathF.Floor(a) - 1; k <= (int)MathF.Floor(a) + 2; k++) { int j = ((k % around) + around) % around; reach[r, j] = Math.Max(reach[r, j], far); }
                }
            }
            Even(reach, Rings, around, 0.09f, 3);
            // Elastic pulls straight: no band follows the hollow of a temple all the way in.
            float[] up = { -1.02f, -0.96f, -0.80f, -0.3f, 0.3f, 0.80f, 0.96f, 1.02f }, proud = { -0.4f, 0.55f, 0.95f, 1, 1, 0.95f, 0.55f, -0.4f }, lean = { -2, -1.0f, -0.25f, -0.05f, 0.05f, 0.25f, 1.0f, 2 };
            int first = m.P.Count, part = kind == "terry" ? 4 : 17;
            for (int s = 0; s < up.Length; s++)
                for (int k = 0; k < around; k++)
                {
                    float a = k * 2 * MathF.PI / around, t = Math.Clamp(up[s] + 1, 0, 2);
                    int low = t < 1 ? 0 : 1;
                    float far = reach[low, k] + (reach[low + 1, k] - reach[low, k]) * (t - low) + proud[s] * thick + 0.0012f;
                    var way = new Vector3(MathF.Sin(a), 0, MathF.Cos(a));
                    float y = midY + up[s] * half, z = way.Z * far;
                    Add(m, new Vector3(head.X + way.X * far, y - Tilt(z), midZ + z), way + new Vector3(0, lean[s], 0), bone, new Vector4(part, 0, 0, 1));
                }
            Weave(m, first, up.Length, around);
            if (kind != "tied") return;
            // The knot, and two ends of cloth hanging from it.
            float back = reach[1, around / 2] + thick;
            var knot = new Vector3(head.X, midY - Tilt(-back), midZ - back - 0.004f);
            int kn = m.P.Count;
            const int KR = 5, KA = 8;
            for (int s = 0; s < KR; s++)
                for (int k = 0; k < KA; k++)
                {
                    float f = s / (KR - 1f) * MathF.PI, a = k * 2 * MathF.PI / KA;
                    var way = new Vector3(MathF.Sin(f) * MathF.Cos(a), MathF.Cos(f), MathF.Sin(f) * MathF.Sin(a));
                    Add(m, knot + way * new Vector3(0.013f, 0.015f, 0.010f), way, bone, new Vector4(17, 0, 0, 0.9f));
                }
            Weave(m, kn, KR, KA);
            for (int side = -1; side <= 1; side += 2)
            {
                const int Steps = 9;
                float length = side < 0 ? 0.165f : 0.135f;
                int e = m.P.Count;
                for (int s = 0; s < Steps; s++)
                {
                    float t = s / (Steps - 1f), wide = 0.005f + 0.015f * Smooth(0, 0.35f, t);
                    var middle = knot + new Vector3(side * (0.008f + 0.028f * t), -length * t - 0.004f, -0.010f - 0.024f * MathF.Sin(t * 2.2f));
                    // Swings freely at the tip, held at the knot.
                    float free = 0.75f * t * t;
                    var n = Vector3.Normalize(new Vector3(side * 0.35f, 0.1f, -1));
                    for (int c = -1; c <= 1; c++)
                        Add(m, middle + new Vector3(c * wide * 0.94f, 0, c * side * wide * 0.3f - (c == 0 ? 0.0035f : 0)), n + new Vector3(c * 0.3f, 0, 0), bone, new Vector4(17, free, 0, 1));
                    if (s == 0) continue;
                    for (int c = 0; c < 2; c++)
                    {
                        int i = e + (s - 1) * 3 + c, j = i + 3;
                        m.T.Add(i); m.T.Add(j); m.T.Add(i + 1); m.T.Add(i + 1); m.T.Add(j); m.T.Add(j + 1);
                    }
                }
            }
        }

        static void Add(PersonMesh m, Vector3 p, Vector3 n, int bone, Vector4 part)
        {
            m.P.Add(p);
            m.N.Add(Vector3.Normalize(n));
            m.Uv.Add(Vector2.Zero);
            m.Bone.Add(new Vector4(bone, 0, 0, 0));
            m.Weight.Add(new Vector4(1, 0, 0, 0));
            m.Part.Add(part);
        }
    }
}
