using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The club's flag on a pole. The pole is a springy rod: its tip comes after the hands. The flag is a sheet of threads
    /// that has weight, is held along the pole, and is moved by nothing but the air it is pulled through.
    /// </summary>
    public sealed class Banner
    {
        const int Along = 20, Down = 13, Wide = Down + 1, Count = (Along + 1) * Wide;
        /// <summary>Metres: the pole from its butt to its tip, and the flag along and down.</summary>
        public const float Pole = 2.9f, Long = 1.85f, High = 1.2f;
        const float Tick = 1 / 120f, Hem = 0.05f;
        readonly Vector3[] at = new Vector3[Count], was = new Vector3[Count], normal = new Vector3[Count];
        Vector3 foot, up = Vector3.UnitY, lastFoot, lastUp, bend, bendSpeed, tipWas, tipSpeed, load;
        float owed, time;
        bool fresh = true;

        /// <summary>Hung anew the next time it is moved.</summary>
        public void Restart() => fresh = true;

        /// <summary>A place on the pole, so many metres from its butt. The hands hold the lower part, which stays straight.</summary>
        Vector3 On(Vector3 foot, Vector3 up, float s)
        {
            float free = Math.Max(0, s - 0.8f) / (Pole - 0.8f);
            return foot + up * (s - 0.5f * bend.LengthSquared() * free * free / Pole) + bend * (free * free);
        }

        public Vector3 Corner(float along, float down) => at[(int)(along * Along + 0.5f) * Wide + (int)(down * Down + 0.5f)];

        /// <summary>Threads longer than they were woven, as a share: for whoever checks it.</summary>
        public float Stretch
        {
            get
            {
                float worst = 0;
                for (int i = 0; i <= Along; i++)
                    for (int k = 0; k <= Down; k++)
                    {
                        if (i > 0) worst = Math.Max(worst, Vector3.Distance(at[i * Wide + k], at[(i - 1) * Wide + k]) / (Long / Along) - 1);
                        if (k > 0) worst = Math.Max(worst, Vector3.Distance(at[i * Wide + k], at[i * Wide + k - 1]) / (High / Down) - 1);
                    }
                return worst;
            }
        }

        /// <summary>Moves the pole to where the hands have it now. He is in the way of the cloth: a head and a trunk.</summary>
        public void Step(float dt, Vector3 newFoot, Vector3 newUp, Vector3 head, float headSize, Vector3 trunk, float trunkSize)
        {
            if (fresh || Vector3.Distance(foot, newFoot) > 1.5f)
            {
                fresh = false;
                foot = lastFoot = newFoot; up = lastUp = newUp; bend = bendSpeed = tipSpeed = load = Vector3.Zero; tipWas = foot + up * Pole; owed = 0;
                // It hangs down from its upper corner, gathered along the pole, and has a second to settle.
                Vector3 side = Vector3.Normalize(new Vector3(newUp.Z + 0.3f, 0, 1 - newUp.X));
                for (int i = 0; i <= Along; i++)
                    for (int k = 0; k <= Down; k++)
                        at[i * Wide + k] = was[i * Wide + k] = On(foot, up, Pole - Hem - High * k / Down) + side * (Long * 0.55f * i / Along) - Vector3.UnitY * (Long * 0.8f * i / Along);
                for (int i = 0; i < 90; i++) Turn(head, headSize, trunk, trunkSize);
            }
            lastFoot = foot; lastUp = up;
            owed = Math.Min(owed + dt, 0.1f);
            int turns = (int)(owed / Tick);
            for (int i = 1; i <= turns; i++)
            {
                foot = Vector3.Lerp(lastFoot, newFoot, i / (float)turns);
                up = Vector3.Normalize(Vector3.Lerp(lastUp, newUp, i / (float)turns));
                Turn(head, headSize, trunk, trunkSize);
            }
            owed -= turns * Tick;
            Normals();
        }

        void Turn(Vector3 head, float headSize, Vector3 trunk, float trunkSize)
        {
            time += Tick;
            // The rod: what its tip would do if it were stiff pushes it the other way, and the cloth pulls on it.
            Vector3 tip = foot + up * Pole, speed = (tip - tipWas) / Tick, push = (speed - tipSpeed) / Tick;
            tipWas = tip;
            tipSpeed = speed;
            if (push.Length() > 60) push *= 60 / push.Length();
            Vector3 force = -push * 0.7f + load - Vector3.UnitY * 1.5f - bend * 210 - bendSpeed * 5.5f;
            bendSpeed += (force - up * Vector3.Dot(force, up)) * Tick;
            bend += bendSpeed * Tick;
            bend -= up * Vector3.Dot(bend, up);
            if (bend.Length() > 0.6f) bend *= 0.6f / bend.Length();

            Normals();
            for (int n = Wide; n < Count; n++)
            {
                Vector3 p = at[n], v = (p - was[n]) / Tick, air = Air(p) - v, face = normal[n];
                float through = Vector3.Dot(air, face), size = air.Length();
                // Light cloth has to take a lot of air with it, so a push across it counts more than its own weight.
                Vector3 a = face * (through * Math.Min(MathF.Abs(through) * 5.2f + 1.2f, 50)) + (air - face * through) * (0.10f * size) - Vector3.UnitY * 9.81f;
                was[n] = p;
                at[n] = p + v * (Tick * 0.9985f) + a * (Tick * Tick);
            }
            for (int k = 0; k <= Down; k++) at[k] = was[k] = On(foot, up, Pole - Hem - High * k / Down);
            const float L = Long / Along, H = High / Down;
            float slant = MathF.Sqrt(L * L + H * H);
            Vector3 pull = Vector3.Zero;
            for (int pass = 0; pass < 8; pass++)
            {
                for (int i = 0; i <= Along; i++)
                    for (int k = 0; k <= Down; k++)
                    {
                        int n = i * Wide + k;
                        if (i < Along) Join(n, n + Wide, L, 1);
                        if (k < Down && i > 0) Join(n, n + 1, H, 1);
                        if (i < Along && k < Down) { Join(n, n + Wide + 1, slant, 0.12f); Join(n + 1, n + Wide, slant, 0.12f); }
                        // It would rather lie flat than fold sharply.
                        if (i < Along - 1) Join(n, n + 2 * Wide, 2 * L, 0.035f);
                        if (k < Down - 1 && i > 0) Join(n, n + 2, 2 * H, 0.035f);
                    }
                // No thread can be further from the pole than it is long.
                for (int i = 1; i <= Along; i++)
                    for (int k = 0; k <= Down; k++)
                    {
                        Vector3 d = at[i * Wide + k] - at[k];
                        float far = d.Length(), most = L * i * 1.01f;
                        if (far > most) at[i * Wide + k] = at[k] + d * (most / far);
                    }
            }
            for (int k = 0; k <= Down; k++) pull += Vector3.Normalize(at[Wide * 2 + k] - at[k]);
            load = pull * (1.1f / Wide) * Math.Min(12, 4 + tipSpeed.Length());
            for (int n = Wide; n < Count; n++)
            {
                Out(n, head, headSize);
                Out(n, trunk, trunkSize);
                Out(n, trunk + (head - trunk) * 0.5f, trunkSize);
                if (at[n].Y < 0.02f) { at[n].Y = 0.02f; was[n] = Vector3.Lerp(was[n], at[n], 0.4f); }
            }
        }

        /// <summary>The air of a hall is never still. The eddies stay where they are, so a flag that is carried runs through them.</summary>
        Vector3 Air(Vector3 p)
        {
            float Wave(float a, float b, float c) => MathF.Sin(a) * MathF.Cos(b + 1.7f * MathF.Sin(c));
            return new Vector3(
                Wave(p.Z * 2.9f + time * 0.9f, p.Y * 2.1f, p.X * 1.7f + 1) + 0.6f * Wave(p.Z * 6.1f + 2, p.X * 5.3f + time * 1.7f, p.Y * 4),
                0.5f * Wave(p.X * 3.3f, p.Z * 2.7f + time, p.Y * 1.9f + 4),
                Wave(p.X * 3.1f + 5, p.Y * 1.7f + time * 0.8f, p.Z * 2.3f) + 0.6f * Wave(p.X * 6.7f + time * 1.3f, p.Y * 4.9f, p.Z * 5)) * 0.62f;
        }

        void Join(int a, int b, float length, float stiff)
        {
            Vector3 d = at[b] - at[a];
            float now = d.Length();
            if (now < 1e-5f) return;
            d *= (now - length) / now * stiff;
            if (a < Wide) { if (b >= Wide) at[b] -= d; return; }
            at[a] += d * 0.5f;
            at[b] -= d * 0.5f;
        }

        void Out(int n, Vector3 centre, float radius)
        {
            Vector3 d = at[n] - centre;
            float far = d.LengthSquared();
            if (far >= radius * radius || far < 1e-6f) return;
            at[n] = centre + d * (radius / MathF.Sqrt(far));
            was[n] = Vector3.Lerp(was[n], at[n], 0.3f);
        }

        void Normals()
        {
            for (int i = 0; i <= Along; i++)
                for (int k = 0; k <= Down; k++)
                {
                    Vector3 a = at[Math.Min(Along, i + 1) * Wide + k] - at[Math.Max(0, i - 1) * Wide + k], b = at[i * Wide + Math.Max(0, k - 1)] - at[i * Wide + Math.Min(Down, k + 1)];
                    Vector3 c = Vector3.Cross(a, b);
                    float size = c.Length();
                    if (size > 1e-7f) normal[i * Wide + k] = c / size;
                }
        }

        static float Bow(float a, float b, float c, float d, float t) => b + 0.5f * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
        static Vector3 Bow(Vector3 a, Vector3 b, Vector3 c, Vector3 d, float t) => new Vector3(Bow(a.X, b.X, c.X, d.X, t), Bow(a.Y, b.Y, c.Y, d.Y, t), Bow(a.Z, b.Z, c.Z, d.Z, t));

        /// <summary>The pole goes with the things on the floor, the cloth into a shape of its own: across it runs uv.x from the pole, uv.y from the top.</summary>
        public void Draw(Shape things, Shape cloth, Vector3 knob)
        {
            const int Rod = 10;
            for (int i = 0; i < Rod; i++) things.Tube(On(foot, up, Pole * i / Rod), On(foot, up, Pole * (i + 1) / Rod), 0.017f, new Vector3(0.62f), 0.3f, 8);
            Cutscenes.Globe(things, On(foot, up, Pole), 0.036f, knob);
            // Twice as fine as the threads that were worked out, on curves through them.
            const int A = Along * 2, D = Down * 2;
            int first = cloth.P.Count;
            Vector3 Bent(Vector3[] of, int i, int k)
            {
                Vector3 Row(int r)
                {
                    int c = k / 2, w = Math.Max(0, Math.Min(Along, r)) * Wide;
                    return k % 2 == 0 ? of[w + c] : Bow(of[w + Math.Max(0, c - 1)], of[w + c], of[w + c + 1], of[w + Math.Min(Down, c + 2)], 0.5f);
                }
                int j = i / 2;
                return i % 2 == 0 ? Row(j) : Bow(Row(j - 1), Row(j), Row(j + 1), Row(j + 2), 0.5f);
            }
            for (int i = 0; i <= A; i++)
                for (int k = 0; k <= D; k++)
                {
                    cloth.Corner(Bent(at, i, k), Vector3.Normalize(Bent(normal, i, k) + new Vector3(1e-6f, 0, 0)), new Vector2(i / (float)A, k / (float)D), Vector4.One);
                    if (i == A || k == D) continue;
                    int n = first + i * (D + 1) + k;
                    cloth.T.Add(n); cloth.T.Add(n + D + 1); cloth.T.Add(n + D + 2); cloth.T.Add(n); cloth.T.Add(n + D + 2); cloth.T.Add(n + 1);
                }
        }
    }
}
