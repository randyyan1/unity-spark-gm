using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    public sealed class Fan { public Vector3 At; public float Yaw, Luck, Size; public int Who; public Vector3 Shirt; }

    /// <summary>
    /// The building, in metres from centre court. Benches and the scorer's table are on the near side (negative Z),
    /// where the main cameras are, so every camera looks across at a full stand.
    /// </summary>
    public sealed class Arena
    {
        public const float HalfX = 14.326f, HalfZ = 7.62f, BoardX = 13.106f, RimX = MatchSim.RimX * Stage.Foot, RimY = 3.048f, RimR = 0.2286f;
        public const float BenchZ = -9.75f, SidelineZ = -8.45f, SeatHeight = 0.46f;
        public const int Seats = 12;
        const float BowlX = 17.2f, BowlFar = 10.9f, BowlNear = -13.4f;

        public readonly Shape Set = new Shape(), Rig = new Shape(), Glass = new Shape(), Court = new Shape(), Paint = new Shape(), Places = new Shape(), Boards = new Shape(), Banners = new Shape();
        /// <summary>The centre-hung video board, as big as a modern NBA one: four faces, LED rings above and below.</summary>
        public const float JumboY = 12.4f, JumboW = 9.0f, JumboD = 6.0f, JumboH = 4.6f;
        public readonly List<Fan> Fans = new List<Fan>();
        readonly Letters letters;
        readonly TeamSpec home, away;
        readonly Vector3 a, b;

        public Arena(MatchSpec spec, Letters letters)
        {
            this.letters = letters;
            home = spec.teams[0];
            away = spec.teams[1];
            a = Shape.Rgb(home.primary);
            b = Shape.Rgb(home.secondary);
            Floor();
            Bowl(new Random(7));
            Roof();
            Hoop(1);
            Hoop(-1);
            Sideline();
            Clutter(new Random(5));
            FloorText();
            BoardText();
        }

        public static Vector2 Seat(int side, int i) => new Vector2((side == 0 ? -1 : 1) * (4.4f + i * 0.78f), BenchZ);

        void Floor()
        {
            Vector3 P(float x, float z) => new Vector3(x, 0, z);
            const float x = BowlX + 0.6f, z0 = BowlNear - 0.4f, z1 = BowlFar + 0.4f;
            Court.Sheet(P(-x, z0), P(-x, z1), P(x, z1), P(x, z0), Tx(-x, z0), Tx(-x, z1), Tx(x, z1), Tx(x, z0), Vector4.One);
        }
        /// <summary>Half extents of the painted picture. Its edge pixels carry on across the apron.</summary>
        public static readonly Vector2 Painted = new Vector2(17.0f, 9.0f);
        static Vector2 Tx(float x, float z) => new Vector2(x / Painted.X * 0.5f + 0.5f, z / Painted.Y * 0.5f + 0.5f);

        /// <summary>Points round a rounded rectangle that grows outwards by d, with the way they face.</summary>
        static void Around(float d, float spacing, List<Vector2> at, List<float> yaw)
        {
            at.Clear();
            yaw.Clear();
            float hx = BowlX + d, hz = (BowlFar - BowlNear) / 2 + d, cz = (BowlFar + BowlNear) / 2, r = 3.2f + d;
            float sx = 2 * (hx - r), sz = 2 * (hz - r), arc = r * MathF.PI / 2, all = 2 * (sx + sz) + 4 * arc;
            int n = (int)(all / spacing);
            for (int i = 0; i < n; i++)
            {
                float s = i * all / n;
                Vector2 p = default;
                float face = 0;
                float[] legs = { sx, arc, sz, arc, sx, arc, sz, arc };
                int k = 0;
                while (k < 7 && s > legs[k]) s -= legs[k++];
                // Going round from the near left: near side, right end, far side, left end.
                float t = k % 2 == 1 ? s / r : 0;
                switch (k)
                {
                    case 0: p = new Vector2(-sx / 2 + s, -hz); face = 0; break;
                    case 1: p = new Vector2(sx / 2 + r * MathF.Sin(t), -sz / 2 - r * MathF.Cos(t)); face = -t; break;
                    case 2: p = new Vector2(hx, -sz / 2 + s); face = -MathF.PI / 2; break;
                    case 3: p = new Vector2(sx / 2 + r * MathF.Cos(t), sz / 2 + r * MathF.Sin(t)); face = -MathF.PI / 2 - t; break;
                    case 4: p = new Vector2(sx / 2 - s, hz); face = MathF.PI; break;
                    case 5: p = new Vector2(-sx / 2 - r * MathF.Sin(t), sz / 2 + r * MathF.Cos(t)); face = MathF.PI - t; break;
                    case 6: p = new Vector2(-hx, sz / 2 - s); face = MathF.PI / 2; break;
                    default: p = new Vector2(-sx / 2 - r * MathF.Cos(t), -sz / 2 - r * MathF.Sin(t)); face = MathF.PI / 2 - t; break;
                }
                at.Add(p + new Vector2(0, cz));
                yaw.Add(face);
            }
        }

        const int Segments = 88;
        void Wall(float d0, float y0, float d1, float y1, Vector4 low, Vector4 high, Vector2 uv, bool board = false)
        {
            List<Vector2> p = new List<Vector2>(), q = new List<Vector2>();
            var skip = new List<float>();
            Loop(d0, p);
            Loop(d1, q);
            float along = 0;
            for (int i = 0; i < Segments; i++)
            {
                int j = (i + 1) % Segments;
                Vector3 A = new Vector3(p[i].X, y0, p[i].Y), B = new Vector3(p[j].X, y0, p[j].Y), C = new Vector3(q[j].X, y1, q[j].Y), D = new Vector3(q[i].X, y1, q[i].Y);
                if (!board) { Set.Quad(B, A, D, C, low, high, uv); continue; }
                float next = along + Vector3.Distance(A, B);
                Set.Sheet(B, A, D, C, new Vector2(next, 2), new Vector2(along, 2), new Vector2(along, 2), new Vector2(next, 2), high);
                along = next;
            }
            void Loop(float d, List<Vector2> into) { Even(d, into); }
        }

        /// <summary>The same number of points at every row, so rows join up.</summary>
        static void Even(float d, List<Vector2> into)
        {
            float hx = BowlX + d, hz = (BowlFar - BowlNear) / 2 + d, cz = (BowlFar + BowlNear) / 2, r = 3.2f + d;
            const int side = 14, turn = Segments / 4 - side;
            for (int q = 0; q < 4; q++)
            {
                for (int i = 0; i < side; i++)
                {
                    float t = i / (float)side * 2 - 1;
                    into.Add(q == 0 ? new Vector2(t * (hx - r), -hz + cz) : q == 1 ? new Vector2(hx, t * (hz - r) + cz) : q == 2 ? new Vector2(-t * (hx - r), hz + cz) : new Vector2(-hx, -t * (hz - r) + cz));
                }
                Vector2 c = q == 0 ? new Vector2(hx - r, -hz + r) : q == 1 ? new Vector2(hx - r, hz - r) : q == 2 ? new Vector2(-hx + r, hz - r) : new Vector2(-hx + r, -hz + r);
                for (int i = 0; i < turn; i++)
                {
                    float t = (q - 1 + i / (float)turn) * MathF.PI / 2;
                    into.Add(new Vector2(c.X + r * MathF.Cos(t), c.Y + r * MathF.Sin(t) + cz));
                }
            }
        }

        void Bowl(Random rng)
        {
            Vector3 concrete = new Vector3(0.045f, 0.047f, 0.055f), seat = a * 0.25f + new Vector3(0.02f);
            // A low wall of advertising boards runs right round the floor.
            Wall(0, 0, 0, 0.95f, default, Vector4.One, default, true);
            Wall(0, 0.95f, 0.12f, 0.95f, new Vector4(0.05f, 0.05f, 0.06f, 1), new Vector4(0.05f, 0.05f, 0.06f, 1), new Vector2(0.5f, 0));
            float d = 0.12f, y = 0.55f;
            Wall(0.12f, 0.95f, 0.12f, y, new Vector4(concrete, 0.4f), new Vector4(concrete, 0.3f), new Vector2(0.9f, 0));
            // The lower bowl: about 24 rows at a gentle rake, the way the 100 level runs in an NBA building, with tunnels
            // the players' families and the courtside crowd come up through.
            Tier(ref d, ref y, 24, 0.84f, 0.40f, concrete, seat, rng, true);
            // The LED ribbon board that runs right round the bowl, then the club seats.
            Wall(d, y, d, y + 0.35f, new Vector4(concrete, 0.5f), new Vector4(concrete, 0.6f), new Vector2(0.9f, 0));
            Wall(d, y + 0.35f, d, y + 1.25f, default, Vector4.One, default, true);
            Wall(d, y + 1.25f, d + 0.3f, y + 1.25f, new Vector4(concrete, 0.5f), new Vector4(concrete, 0.5f), new Vector2(0.9f, 0));
            d += 0.3f;
            y += 1.25f;
            Tier(ref d, ref y, 6, 0.95f, 0.45f, concrete, seat * 0.8f + new Vector3(0.015f, 0.012f, 0.01f), rng);
            // A ring of suites with glass fronts, lit from inside, under the second ribbon board.
            Suites(ref d, ref y, concrete, rng);
            Wall(d, y, d, y + 0.9f, default, Vector4.One, default, true);
            Wall(d, y + 0.9f, d - 0.6f, y + 0.9f, new Vector4(concrete, 0.4f), new Vector4(concrete, 0.4f), new Vector2(0.9f, 0));
            d -= 0.6f;
            y += 0.9f;
            // The upper bowl: steeper, so the last row still looks down on the floor.
            Tier(ref d, ref y, 19, 0.80f, 0.62f, concrete, seat, rng);
            Wall(d, y, d, y + 6, new Vector4(concrete * 0.6f, 0.6f), new Vector4(concrete * 0.3f, 0.3f), new Vector2(0.9f, 0));
            // The roof, far up, with rings of lights that show how far.
            Wall(d, y + 6, d - 22, y + 12, new Vector4(concrete * 0.35f, 0.4f), new Vector4(concrete * 0.2f, 0.3f), new Vector2(0.9f, 0));
            foreach (float ring in new[] { 3f, 12f })
            {
                List<Vector2> at = new List<Vector2>();
                List<float> yaw = new List<float>();
                Around(d - ring, 9, at, yaw);
                for (int i = 0; i < at.Count; i++) Rig.Box(new Vector3(at[i].X, y + 5.4f + ring * 0.27f, at[i].Y), new Vector3(1.9f, 0.16f, 0.5f), new Vector3(0.9f, 0.95f, 1), 0.5f, 0.55f, yaw[i]);
            }
            Courtside(rng);
        }

        void Tier(ref float d, ref float y, int rows, float deep, float rise, Vector3 concrete, Vector3 seat, Random rng, bool tunnels = false)
        {
            List<Vector2> at = new List<Vector2>();
            List<float> yaw = new List<float>();
            for (int r = 0; r < rows; r++)
            {
                Wall(d, y, d + deep, y, new Vector4(concrete, 0.7f), new Vector4(concrete, 0.35f), new Vector2(0.9f, 0));
                Wall(d + deep, y, d + deep, y + rise, new Vector4(seat, 0.3f), new Vector4(seat, 0.9f), new Vector2(0.7f, 0));
                // NBA seats are about half a metre wide.
                Around(d + deep * 0.55f, 0.52f, at, yaw);
                for (int i = 0; i < at.Count; i++)
                {
                    // Aisles climb straight out from the floor every nine metres or so.
                    float along = MathF.Abs(MathF.Abs(yaw[i]) % MathF.PI) < 0.01f || MathF.Abs(MathF.Abs(yaw[i]) - MathF.PI) < 0.01f ? at[i].X : at[i].Y;
                    float cell = along / 7.6f, off = MathF.Abs(cell - MathF.Round(cell));
                    if (off < 0.075f || rng.NextDouble() < 0.03) continue;
                    // A tunnel mouth breaks rows 9 to 14 on every other aisle.
                    if (tunnels && r >= 8 && r <= 13 && off < 0.2f && ((int)MathF.Round(cell) & 1) == 0)
                    {
                        int key = (int)MathF.Round(cell) * 8 + (int)MathF.Round(yaw[i] * 2);
                        if (r == 8 && portals.Add(key)) Mouth(new Vector3(at[i].X, y, at[i].Y), yaw[i], concrete);
                        continue;
                    }
                    if (tunnels) Place(new Vector3(at[i].X, y, at[i].Y), yaw[i], seat * 1.5f + new Vector3(0.006f), r < 10);
                    // A person's feet are on the step, a little in front of the seat.
                    AddFan(new Vector3(at[i].X + ((float)rng.NextDouble() - 0.5f) * 0.05f, y, at[i].Y), yaw[i], rng);
                }
                d += deep;
                y += rise;
            }
        }

        /// <summary>One moulded seat: a back and, near the floor, a pan. Fans sit in front of the back.</summary>
        void Place(Vector3 at, float yaw, Vector3 col, bool pan)
        {
            Vector3 f = new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw)), r = new Vector3(f.Z, 0, -f.X) * 0.225f, up = Vector3.UnitY;
            Vector3 low = at - f * 0.20f + up * 0.42f, high = at - f * 0.29f + up * 0.86f;
            Places.Quad(low - r, low + r, high + r * 0.86f, high - r * 0.86f, new Vector4(col * 0.6f, 0.4f), new Vector4(col, 1), new Vector2(0.42f, 0));
            if (pan) Places.Quad(low - r, low + r, at + f * 0.20f + r + up * 0.45f, at + f * 0.20f - r + up * 0.45f, new Vector4(col, 0.4f), new Vector4(col, 0.8f), new Vector2(0.42f, 0));
        }

        /// <summary>Where a tunnel comes out among the seats: a concrete frame, a lit passage behind it, a rail and a section number.</summary>
        void Mouth(Vector3 at, float yaw, Vector3 concrete)
        {
            Vector3 f = new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw)), r = new Vector3(f.Z, 0, -f.X), up = Vector3.UnitY;
            Vector3 wall = concrete * 1.5f;
            for (int s = -1; s <= 1; s += 2) Set.Box(at + r * (s * 1.12f) + up * 1.2f - f * 0.3f, new Vector3(0.16f, 2.4f, 1.3f), wall, 0.9f, 0, yaw, 0.7f);
            Set.Box(at + up * 2.42f - f * 0.3f, new Vector3(2.4f, 0.22f, 1.3f), wall, 0.9f, 0, yaw, 0.7f);
            // The passage runs back into warm light.
            Vector3 deep = at - f * 0.9f, x = r * 1.04f;
            Set.Quad(deep - x, deep + x, deep + x + up * 2.3f, deep - x + up * 2.3f, new Vector4(0.030f, 0.022f, 0.016f, 1), new Vector4(0.13f, 0.10f, 0.07f, 1), new Vector2(0.9f, 0.25f));
            Set.Box(at + up * 2.24f - f * 0.6f, new Vector3(1.2f, 0.05f, 0.12f), new Vector3(1, 0.86f, 0.66f), 0.5f, 0.3f, yaw);
            Vector3 rail = at + f * 0.38f;
            Set.Tube(rail - x + up * 1.0f, rail + x + up * 1.0f, 0.022f, new Vector3(0.16f), 0.3f, 5);
            for (int i = -2; i <= 2; i++) Set.Tube(rail + r * (i * 0.52f), rail + r * (i * 0.52f) + up * 1.0f, 0.013f, new Vector3(0.12f), 0.3f, 4);
        }

        readonly HashSet<int> portals = new HashSet<int>();

        /// <summary>Glass-fronted suites, lit warm from inside, with a few people standing at the glass.</summary>
        void Suites(ref float d, ref float y, Vector3 concrete, Random rng)
        {
            const float H = 2.8f, Deep = 2.6f;
            Wall(d, y, d + 0.25f, y, new Vector4(concrete, 0.6f), new Vector4(concrete, 0.6f), new Vector2(0.9f, 0));
            Wall(d + 0.25f, y, d + 0.25f, y + 1.0f, new Vector4(concrete * 1.4f, 0.7f), new Vector4(concrete * 1.4f, 0.9f), new Vector2(0.8f, 0));
            // The glass, then a warm back wall that glows through it.
            var p = new List<Vector2>();
            Even(d + 0.3f, p);
            for (int i = 0; i < Segments; i++)
            {
                int j = (i + 1) % Segments;
                Glass.Quad(new Vector3(p[j].X, y + 1.0f, p[j].Y), new Vector3(p[i].X, y + 1.0f, p[i].Y), new Vector3(p[i].X, y + H, p[i].Y), new Vector3(p[j].X, y + H, p[j].Y), new Vector4(0.03f, 0.035f, 0.045f, 0.22f), new Vector2(1, 0));
            }
            Wall(d + Deep, y, d + Deep, y + H, new Vector4(0.20f, 0.13f, 0.075f, 1), new Vector4(0.34f, 0.23f, 0.13f, 1), new Vector2(0.5f, 0.07f));
            Wall(d + 0.3f, y + H, d + Deep, y + H, new Vector4(concrete, 0.5f), new Vector4(concrete, 0.5f), new Vector2(0.9f, 0));
            var at = new List<Vector2>();
            var yaw = new List<float>();
            Around(d + 1.1f, 0.9f, at, yaw);
            for (int i = 0; i < at.Count; i++) if (rng.NextDouble() < 0.4) AddFan(new Vector3(at[i].X, y + 0.35f, at[i].Y), yaw[i], rng);
            y += H;
        }

        void AddFan(Vector3 at, float yaw, Random rng)
        {
            double r = rng.NextDouble();
            // Clothes as they come out of a wardrobe: mostly black, grey, white and washed-out colours.
            string[] plain = { "#d2d0cb", "#c4c6c8", "#1b1c20", "#15161a", "#24262b", "#3a3d44", "#6b6f76", "#8d9096", "#5c2d2c", "#2c3a55", "#22304a", "#a4937a", "#59604f", "#6d5a4a", "#7f8ea0", "#40333f" };
            Vector3 Worn(Vector3 c) => Vector3.Lerp(new Vector3(Shape.Light(c)), c, 0.72f) * 0.85f + new Vector3(0.012f);
            Vector3 shirt = r < 0.30 ? Worn(a) : r < 0.40 ? Worn(b) : r < 0.43 ? Shape.Rgb(away.primary) : Shape.Rgb(plain[rng.Next(plain.Length)]);
            Fans.Add(new Fan { At = at, Yaw = yaw, Luck = (float)rng.NextDouble(), Size = 0.93f + 0.13f * (float)rng.NextDouble(), Who = rng.Next(16), Shirt = shirt * (0.75f + 0.4f * (float)rng.NextDouble()) });
        }

        void Courtside(Random rng)
        {
            Vector3 dark = new Vector3(0.02f);
            void Row(float x, float z, float yaw, float lift = 0)
            {
                Chair(Set, new Vector3(x, lift, z), yaw, dark, 2);
                if (lift > 0) Set.Box(new Vector3(x, lift / 2, z), new Vector3(0.68f, lift, 0.6f), dark * 0.6f, 0.7f, 0, yaw);
                if (rng.NextDouble() < 0.94) AddFan(new Vector3(x + MathF.Sin(yaw) * 0.06f, lift, z + MathF.Cos(yaw) * 0.06f), yaw, rng);
            }
            // Two rows of courtside seats along the far sideline, the second on a low riser, as in every NBA building.
            for (float x = -13.6f; x < 13.7f; x += 0.68f) Row(x, 9.7f, MathF.PI);
            for (float x = -13.26f; x < 13.4f; x += 0.68f) Row(x, 10.4f, MathF.PI, 0.12f);
            for (int s = -1; s <= 1; s += 2) for (float z = -6.6f; z < 6.7f; z += 0.68f) if (MathF.Abs(z) > 1.9f) Row(s * 16.4f, z, -s * MathF.PI / 2);
        }

        /// <summary>Lights, beams and the scoreboard. Apart from the rest so that the overhead camera can look past them.</summary>
        void Roof()
        {
            Vector3 steel = new Vector3(0.02f, 0.021f, 0.025f);
            // Panels hang where the shaders' reflections expect them.
            for (int i = -4; i < 4; i++)
                for (int j = -3; j < 3; j++)
                {
                    float x = (i + 0.5f) * 4.4f, z = (j + 0.5f) * 3.6f;
                    if (MathF.Abs(x) > 16 || MathF.Abs(z) > 10) continue;
                    Rig.Box(new Vector3(x, 17.2f, z), new Vector3(2.5f, 0.35f, 2.0f), steel);
                    Rig.Quad(new Vector3(x - 1.2f, 17, z - 0.95f), new Vector3(x + 1.2f, 17, z - 0.95f), new Vector3(x + 1.2f, 17, z + 0.95f), new Vector3(x - 1.2f, 17, z + 0.95f), new Vector4(1, 0.97f, 0.92f, 1), new Vector2(0.5f, 1));
                }
            for (int i = -3; i <= 3; i++) Rig.Box(new Vector3(i * 7, 18.4f, 0), new Vector3(0.3f, 0.9f, 70), steel);
            for (int j = -3; j <= 3; j++) Rig.Box(new Vector3(0, 18.7f, j * 8), new Vector3(80, 0.6f, 0.3f), steel);
            // The centre-hung video board: four big faces, an LED ring above and below, and a small one underneath.
            Rig.Box(new Vector3(0, JumboY, 0), new Vector3(JumboW + 0.4f, JumboH + 0.4f, JumboD + 0.4f), new Vector3(0.012f), 0.4f);
            float low = JumboY - JumboH / 2 - 0.2f, high = JumboY + JumboH / 2 + 0.2f;
            Rig.Box(new Vector3(0, low - 0.35f, 0), new Vector3(JumboW + 1.4f, 0.7f, JumboD + 1.4f), new Vector3(0.012f), 0.4f);
            Rig.Box(new Vector3(0, high + 0.3f, 0), new Vector3(JumboW + 0.9f, 0.6f, JumboD + 0.9f), new Vector3(0.012f), 0.4f);
            Band(Rig, JumboW / 2 + 0.71f, JumboD / 2 + 0.71f, low - 0.68f, low - 0.02f);
            Band(Rig, JumboW / 2 + 0.46f, JumboD / 2 + 0.46f, high + 0.03f, high + 0.57f);
            Rig.Box(new Vector3(0, low - 1.1f, 0), new Vector3(3.2f, 0.8f, 2.2f), new Vector3(0.012f), 0.4f);
            Band(Rig, 1.61f, 1.11f, low - 1.48f, low - 0.72f);
            for (int s = -1; s <= 1; s += 2) for (int t = -1; t <= 1; t += 2) Rig.Tube(new Vector3(s * JumboW * 0.4f, high + 0.6f, t * JumboD * 0.38f), new Vector3(s * JumboW * 0.4f, 18.5f, t * JumboD * 0.38f), 0.035f, steel);
            Rafters();
        }

        /// <summary>A ring of LED board round a box, chasing in the team's colours.</summary>
        static void Band(Shape into, float hx, float hz, float y0, float y1)
        {
            Vector3[] c = { new Vector3(-hx, 0, -hz), new Vector3(hx, 0, -hz), new Vector3(hx, 0, hz), new Vector3(-hx, 0, hz) };
            float along = 0;
            for (int i = 0; i < 4; i++)
            {
                Vector3 a = c[i], b = c[(i + 1) % 4];
                float next = along + Vector3.Distance(a, b) * 3;
                into.Sheet(new Vector3(b.X, y0, b.Z), new Vector3(a.X, y0, a.Z), new Vector3(a.X, y1, a.Z), new Vector3(b.X, y1, b.Z),
                    new Vector2(next, 2), new Vector2(along, 2), new Vector2(along, 2), new Vector2(next, 2), Vector4.One);
                along = next;
            }
        }

        /// <summary>Banners in the rafters over one end, the way every NBA building hangs its history.</summary>
        void Rafters()
        {
            Vector3 cloth = a * 0.9f + new Vector3(0.01f), trim = b * 0.9f + new Vector3(0.01f);
            Vector4 ink = new Vector4(Shape.Light(b) > 0.3f ? b : new Vector3(0.9f), 1);
            for (int i = 0; i < 6; i++)
            {
                float z = (i - 2.5f) * 2.3f, x = -21.5f, top = 19.2f;
                Rig.Box(new Vector3(x, top - 2.1f, z), new Vector3(0.04f, 4.0f, 1.7f), cloth, 0.8f);
                Rig.Box(new Vector3(x + 0.03f, top - 0.35f, z), new Vector3(0.02f, 0.18f, 1.72f), trim, 0.8f);
                Rig.Box(new Vector3(x + 0.03f, top - 3.95f, z), new Vector3(0.02f, 0.18f, 1.72f), trim, 0.8f);
                Rig.Tube(new Vector3(x, top - 0.05f, z - 0.85f), new Vector3(x, top - 0.05f, z + 0.85f), 0.025f, new Vector3(0.05f));
                if (letters == null) continue;
                Vector3 at = new Vector3(x + 0.05f, top - 1.5f, z), right = new Vector3(0, 0, -1);
                letters.Write(Banners, home.shortName, at, right, Vector3.UnitY, 0.42f, ink, 0.5f, 1.4f);
            }
        }

        /// <summary>Redraws the scoreboard's four faces.</summary>
        public void Score(Shape into, int homeScore, int awayScore, string period, string clock, string shot)
        {
            into.Clear();
            Vector4 white = new Vector4(1, 1, 1, 1), amber = new Vector4(1, 0.62f, 0.12f, 1), dim = new Vector4(0.45f, 0.5f, 0.6f, 1);
            for (int f = 0; f < 4; f++)
            {
                bool wide = f < 2;
                float s = f % 2 == 0 ? -1 : 1, w = wide ? JumboW - 0.2f : JumboD - 0.2f, k = JumboH / 3.3f;
                Vector3 n = wide ? new Vector3(0, 0, s) : new Vector3(s, 0, 0), right = wide ? new Vector3(-s, 0, 0) : new Vector3(0, 0, s), up = Vector3.UnitY;
                Vector3 c = new Vector3(0, JumboY, 0) + n * (wide ? JumboD / 2 + 0.23f : JumboW / 2 + 0.23f);
                void Panel(float x, float y, float pw, float ph, Vector3 col) =>
                    into.Sheet(c + right * (x - pw / 2) + up * (y - ph / 2), c + right * (x + pw / 2) + up * (y - ph / 2), c + right * (x + pw / 2) + up * (y + ph / 2), c + right * (x - pw / 2) + up * (y + ph / 2), -Vector2.One, -Vector2.One, -Vector2.One, -Vector2.One, new Vector4(col, 1));
                Vector3 o = n * 0.02f;
                Panel(0, 0, w, 3.0f * k, new Vector3(0.012f, 0.016f, 0.028f));
                c += o;
                Panel(-w * 0.31f, -0.1f * k, w * 0.34f, 2.6f * k, Shape.Rgb(home.primary) * 0.55f);
                Panel(w * 0.31f, -0.1f * k, w * 0.34f, 2.6f * k, Shape.Rgb(away.primary) * 0.55f);
                c += o;
                letters.Write(into, home.shortName, c + right * (-w * 0.31f) + up * 0.55f * k, right, up, 0.42f * k, white, 0.5f, w * 0.3f);
                letters.Write(into, away.shortName, c + right * (w * 0.31f) + up * 0.55f * k, right, up, 0.42f * k, white, 0.5f, w * 0.3f);
                letters.Write(into, homeScore.ToString(), c + right * (-w * 0.31f) - up * 0.95f * k, right, up, 1.0f * k, white, 0.5f, w * 0.31f);
                letters.Write(into, awayScore.ToString(), c + right * (w * 0.31f) - up * 0.95f * k, right, up, 1.0f * k, white, 0.5f, w * 0.31f);
                letters.Write(into, period, c + up * 0.75f * k, right, up, 0.3f * k, dim, 0.5f, w * 0.25f);
                letters.Write(into, clock, c - up * 0.05f * k, right, up, 0.42f * k, amber, 0.5f, w * 0.27f);
                letters.Write(into, shot, c - up * 0.95f * k, right, up, 0.5f * k, new Vector4(1, 0.2f, 0.12f, 1), 0.5f, w * 0.25f);
            }
            // Shot clocks over the backboards.
            for (int s = -1; s <= 1; s += 2)
            {
                Vector3 at = new Vector3(s * (BoardX + 0.12f), 4.32f, 0), face = new Vector3(-s, 0, 0), right = new Vector3(0, 0, -s);
                letters.Write(into, shot, at + face * 0.14f, right, Vector3.UnitY, 0.22f, new Vector4(1, 0.2f, 0.12f, 1));
            }
        }

        void Hoop(int s)
        {
            Vector3 white = new Vector3(0.85f), steel = new Vector3(0.06f, 0.065f, 0.075f), pad = a * 0.7f + new Vector3(0.01f), orange = new Vector3(0.9f, 0.13f, 0.02f);
            float x = s * BoardX;
            // The stand: a padded base and mast on the apron, two arms reaching over the baseline, braces and a counterweight.
            Vector3 X = Vector3.UnitX, Y = Vector3.UnitY, Z = Vector3.UnitZ;
            Set.Pad(new Vector3(s * 16.35f, 0.44f, 0), X * 0.85f, Y * 0.44f, Z * 0.55f, 0.09f, pad, 0.42f, 6);
            Set.Pad(new Vector3(s * 15.62f, 1.46f, 0), X * 0.17f, Y * 1.02f, Z * 0.24f, 0.08f, pad, 0.42f, 6);
            Set.Box(new Vector3(s * 16.45f, 0.95f, 0), new Vector3(1.1f, 0.16f, 0.8f), steel, 0.35f);
            for (int side = -1; side <= 1; side += 2)
            {
                float z = side * 0.17f;
                Set.Tube(new Vector3(s * 15.85f, 2.05f, z), new Vector3(s * 13.42f, 3.62f, z), 0.062f, steel, 0.32f, 10);
                Set.Tube(new Vector3(s * 16.55f, 1.0f, z), new Vector3(s * 14.55f, 3.02f, z), 0.038f, steel, 0.32f, 8);
                Set.Tube(new Vector3(s * 15.62f, 2.42f, z), new Vector3(s * 13.42f, 3.12f, z), 0.045f, steel, 0.32f, 8);
                // Wheels under the base, and the braces from the arms to the corners of the glass.
                Set.Tube(new Vector3(s * 15.75f, 0.07f, side * 0.44f), new Vector3(s * 15.75f, 0.07f, side * 0.52f), 0.07f, new Vector3(0.012f), 0.6f, 10);
                Set.Tube(new Vector3(s * 13.6f, 3.40f, z), new Vector3(s * 13.15f, 3.86f, side * 0.80f), 0.022f, steel, 0.32f, 6);
                Set.Tube(new Vector3(s * 13.6f, 3.40f, z), new Vector3(s * 13.15f, 2.98f, side * 0.80f), 0.022f, steel, 0.32f, 6);
            }
            for (int k = 0; k < 4; k++) { float q = 0.15f + k * 0.23f; Set.Tube(new Vector3(s * (15.85f - 2.43f * q), 2.05f + 1.57f * q, -0.17f), new Vector3(s * (15.85f - 2.43f * q), 2.05f + 1.57f * q, 0.17f), 0.028f, steel, 0.32f, 6); }
            Set.Box(new Vector3(s * 13.36f, 3.38f, 0), new Vector3(0.10f, 0.62f, 0.52f), steel, 0.35f);
            // The club's name down the padding, facing the court.
            letters.Write(Boards, home.shortName, new Vector3(s * 15.435f, 1.30f, 0), new Vector3(0, 0, -s), Y, 0.17f, Inked(pad), 0.5f, 0.42f);
            // Glass, with a white frame, the shooter's square and a padded lower edge.
            float y0 = 2.9f, y1 = 3.97f, hz = 0.915f, t = 0.05f;
            Glass.Quad(new Vector3(x, y0, -hz), new Vector3(x, y0, hz), new Vector3(x, y1, hz), new Vector3(x, y1, -hz), new Vector4(0.5f, 0.55f, 0.6f, 0.10f), new Vector2(1, 0));
            void Bar(float y, float z, float h, float w) => Set.Box(new Vector3(x - s * 0.012f, y, z), new Vector3(0.022f, h, w), white, 0.5f);
            Bar(y1 - t / 2, 0, t, hz * 2); Bar(y0 + t / 2, 0, t, hz * 2); Bar((y0 + y1) / 2, hz - t / 2, y1 - y0, t); Bar((y0 + y1) / 2, -hz + t / 2, y1 - y0, t);
            float q0 = 3.05f, q1 = 3.51f, qz = 0.305f;
            Bar(q1 - t / 2, 0, t, qz * 2); Bar(q0 + t / 2, 0, t, qz * 2); Bar((q0 + q1) / 2, qz - t / 2, q1 - q0, t); Bar((q0 + q1) / 2, -qz + t / 2, q1 - q0, t);
            Set.Pad(new Vector3(x, y0 - 0.02f, 0), X * 0.045f, Y * 0.055f, Z * (hz + 0.03f), 0.03f, pad, 0.5f);
            Set.Ring(new Vector3(s * RimX, RimY, 0), RimR + 0.01f, 0.011f, orange);
            Set.Box(new Vector3(s * (RimX + 0.305f), RimY - 0.02f, 0), new Vector3(0.15f, 0.05f, 0.14f), orange, 0.4f);
            Set.Pad(new Vector3(x + s * 0.12f, 4.40f, 0), X * 0.09f, Y * 0.24f, Z * 0.36f, 0.03f, new Vector3(0.012f), 0.45f);
            Set.Tube(new Vector3(x + s * 0.12f, 3.9f, 0), new Vector3(x + s * 0.12f, 4.2f, 0), 0.03f, steel, 0.32f, 6);
        }

        void Sideline()
        {
            Vector3 dark = new Vector3(0.018f, 0.019f, 0.022f);
            Set.Box(new Vector3(0, 0.38f, -9.35f), new Vector3(6.4f, 0.72f, 0.7f), dark, 0.5f);
            Set.Box(new Vector3(0, 0.76f, -9.35f), new Vector3(6.6f, 0.04f, 0.8f), new Vector3(0.05f), 0.3f);
            Set.Sheet(new Vector3(-3.2f, 0.06f, -8.99f), new Vector3(3.2f, 0.06f, -8.99f), new Vector3(3.2f, 0.72f, -8.99f), new Vector3(-3.2f, 0.72f, -8.99f), new Vector2(0, 2), new Vector2(6.4f, 2), new Vector2(6.4f, 2), new Vector2(0, 2), Vector4.One);
            for (int i = -2; i <= 2; i++) Set.Box(new Vector3(i * 1.15f, 0.92f, -9.4f), new Vector3(0.42f, 0.28f, 0.03f), new Vector3(0.03f), 0.3f, 0, 0);
            for (int s = 0; s < 2; s++)
                for (int i = 0; i < Seats; i++)
                {
                    var p = Seat(s, i);
                    var team = s == 0 ? home : away;
                    Vector3 col = Shape.Rgb(team.primary) * 0.7f + new Vector3(0.008f), at = new Vector3(p.X, 0, p.Y);
                    Chair(Set, at, 0, col);
                    foreach (bool behind in new[] { false, true })
                    {
                        var b = ChairBack(at, 0, behind);
                        letters.Write(Boards, team.shortName, b.at - b.up * 0.05f, b.right, b.up, 0.10f, Inked(col), 0.5f, 0.34f);
                    }
                }
        }

        /// <summary>Everything a real sideline is littered with, and the people who work there.</summary>
        void Clutter(Random rng)
        {
            Vector3 dark = new Vector3(0.018f), white = new Vector3(0.75f), orange = new Vector3(0.75f, 0.16f, 0.02f);
            float R(float least, float most) => least + (most - least) * (float)rng.NextDouble();
            // Terry cloth folded over the back of a chair: the fold, a fall in front and a longer one behind.
            void Towel(Vector3 chair, Vector3 col, float across, float wide)
            {
                Vector3 lean = Vector3.Normalize(new Vector3(0, 1, -0.17f)), front = Vector3.Normalize(new Vector3(0, 0.17f, 1)), top = chair + new Vector3(across, 0.89f, -0.281f);
                Set.Pad(top + front * 0.044f - lean * 0.10f, Vector3.UnitX * wide, lean * 0.112f, front * 0.009f, 0.009f, col, 0.95f, 2, 0.9f);
                Set.Pad(top - front * 0.044f - lean * 0.14f, Vector3.UnitX * (wide * 0.97f), lean * 0.152f, front * 0.009f, 0.009f, col, 0.95f, 2, 0.8f);
                Set.Pad(top + lean * 0.006f, Vector3.UnitX * wide, lean * 0.012f, front * 0.052f, 0.012f, col, 0.95f, 2);
            }
            void Bottle(Vector3 at, Vector3 col)
            {
                Set.Tube(at, at + new Vector3(0, 0.17f, 0), 0.036f, col, 0.6f, 7);
                Set.Tube(at + new Vector3(0, 0.17f, 0), at + new Vector3(0, 0.22f, 0), 0.016f, white, 0.5f, 6);
            }
            for (int s = 0; s < 2; s++)
            {
                float end = s == 0 ? -1 : 1;
                Vector3 team = Shape.Rgb((s == 0 ? home : away).primary) * 0.9f + new Vector3(0.01f);
                for (int i = 0; i < Seats; i++)
                {
                    var p = Seat(s, i);
                    if (rng.NextDouble() < 0.8) Bottle(new Vector3(p.X + R(0.2f, 0.32f), 0, p.Y + R(0.1f, 0.3f)), rng.NextDouble() < 0.5 ? new Vector3(0.25f, 0.45f, 0.6f) : orange);
                    // A towel over the back of the chair, or dropped on the floor.
                    if (rng.NextDouble() < 0.4) Towel(new Vector3(p.X, 0, p.Y), rng.NextDouble() < 0.6 ? white : team, R(-0.05f, 0.05f), R(0.13f, 0.2f));
                    else if (rng.NextDouble() < 0.2) Set.Pad(new Vector3(p.X + 0.1f, 0.013f, p.Y + 0.42f), new Vector3(0.17f, 0, R(-0.1f, 0.1f)), Vector3.UnitY * 0.013f, new Vector3(R(-0.05f, 0.05f), 0, 0.10f), 0.013f, white, 0.95f, 2);
                }
                // Drinks at the end of the bench, a rack of balls by the tunnel.
                float x = end * 13.75f;
                Set.Box(new Vector3(x, 0.36f, BenchZ - 0.1f), new Vector3(0.75f, 0.72f, 0.5f), dark, 0.4f);
                for (int i = -1; i <= 1; i += 2)
                {
                    Set.Tube(new Vector3(x + i * 0.17f, 0.72f, BenchZ - 0.12f), new Vector3(x + i * 0.17f, 1.12f, BenchZ - 0.12f), 0.14f, orange, 0.4f, 12);
                    Set.Tube(new Vector3(x + i * 0.17f, 1.12f, BenchZ - 0.12f), new Vector3(x + i * 0.17f, 1.17f, BenchZ - 0.12f), 0.145f, white, 0.4f, 12);
                }
                for (int i = 0; i < 6; i++) Set.Tube(new Vector3(x - 0.3f + i * 0.12f, 0.72f, BenchZ + 0.1f), new Vector3(x - 0.3f + i * 0.12f, 0.81f, BenchZ + 0.1f), 0.03f, new Vector3(0.1f, 0.5f, 0.2f), 0.3f, 7);
                // The mark the coach's box starts at.
                Set.Box(new Vector3(end * 5.79f, 0.003f, -HalfZ + 0.45f), new Vector3(0.05f, 0.004f, 0.9f), white, 0.3f);
                // Photographers sit on camping stools either side of each basket, with a long lens on a stick.
                for (int i = 0; i < 6; i++)
                {
                    float z = (i < 3 ? -1 : 1) * (4.9f + (i % 3) * 0.78f), px = end * (HalfX + 1.15f);
                    Fans.Add(new Fan { At = new Vector3(px, 0, z), Yaw = -end * MathF.PI / 2, Luck = 1.6f + 0.1f * i, Size = 0.95f, Who = (i * 3 + s) % 16, Shirt = new Vector3(0.05f, 0.05f, 0.055f) });
                    Vector3 black = new Vector3(0.014f), stool = new Vector3(px + end * 0.05f, 0, z);
                    Set.Box(stool + new Vector3(0, 0.43f, 0), new Vector3(0.34f, 0.025f, 0.36f), new Vector3(0.022f, 0.024f, 0.03f), 0.9f);
                    for (int k = 0; k < 4; k++)
                    {
                        float a1 = k % 2 == 0 ? 0.15f : -0.15f, side = k < 2 ? 0.16f : -0.16f;
                        Set.Tube(stool + new Vector3(a1, 0, side), stool + new Vector3(-a1, 0.42f, side), 0.009f, new Vector3(0.2f), 0.35f, 6);
                    }
                    Vector3 lens = new Vector3(px - end * 0.36f, 0.90f, z), ahead = new Vector3(-end, 0, 0);
                    Vector3 barrel = i % 3 == 0 ? new Vector3(0.55f, 0.54f, 0.5f) : black;
                    Set.Box(lens, new Vector3(0.06f, 0.10f, 0.14f), black, 0.6f);
                    Set.Box(lens + new Vector3(0, 0.065f, 0), new Vector3(0.05f, 0.04f, 0.05f), black, 0.6f);
                    Set.Tube(lens, lens + ahead * 0.12f, 0.036f, black, 0.5f, 12);
                    Set.Tube(lens + ahead * 0.12f, lens + ahead * 0.25f, 0.045f, barrel, 0.55f, 12);
                    Set.Tube(lens + ahead * 0.25f, lens + ahead * 0.34f, 0.056f, black, 0.6f, 12);
                    Set.Tube(new Vector3(lens.X - end * 0.14f, 0, z), lens + ahead * 0.14f, 0.011f, new Vector3(0.05f), 0.4f, 6);
                }
            }
            // The table crew, with papers, cups and a horn.
            for (int i = 0; i < 6; i++)
            {
                float x = -2.75f + i * 1.1f;
                Fans.Add(new Fan { At = new Vector3(x, 0, -10.15f), Yaw = 0, Luck = 1.6f + 0.1f * i, Size = 1, Who = (i * 5 + 2) % 16, Shirt = i % 2 == 0 ? new Vector3(0.05f, 0.055f, 0.07f) : a * 0.8f + new Vector3(0.01f) });
                Set.Box(new Vector3(x + 0.2f, 0.785f, -9.22f), new Vector3(0.21f, 0.006f, 0.29f), white, 0.2f, 0, R(-0.4f, 0.4f));
                if (i % 2 == 0) Bottle(new Vector3(x - 0.22f, 0.78f, -9.2f), new Vector3(0.25f, 0.45f, 0.6f));
            }
        }

        /// <summary>
        /// The folding chair of an NBA bench: a thick upholstered seat and back in the club's colour on a black steel frame.
        /// Up is where the floor is; steps is how round the cushions are.
        /// </summary>
        public static void Chair(Shape into, Vector3 at, float yaw, Vector3 col, int steps = 5)
        {
            Vector3 f = new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw)), r = new Vector3(f.Z, 0, -f.X), up = Vector3.UnitY, steel = new Vector3(0.028f, 0.029f, 0.032f);
            Vector3 lean = Vector3.Normalize(up - f * 0.17f), front = Vector3.Normalize(Vector3.Cross(r, lean));
            into.Pad(at + up * 0.435f + f * 0.01f, r * 0.235f, up * 0.042f, f * 0.225f, 0.036f, col, 0.85f, steps);
            into.Pad(at + up * 0.735f - f * 0.255f, r * 0.235f, lean * 0.155f, front * 0.036f, 0.034f, col, 0.85f, steps);
            for (int s = -1; s <= 1; s += 2)
            {
                Vector3 x = at + r * (s * 0.235f);
                // The back leg runs up to hold the back; the front leg crosses it under the seat.
                into.Tube(x + f * 0.20f, x - f * 0.27f + up * 0.90f, 0.0125f, steel, 0.28f, steps > 3 ? 7 : 4);
                into.Tube(x - f * 0.25f, x + f * 0.19f + up * 0.41f, 0.0125f, steel, 0.28f, steps > 3 ? 7 : 4);
            }
            if (steps <= 3) return;
            into.Tube(at + r * 0.235f + f * 0.155f + up * 0.09f, at - r * 0.235f + f * 0.155f + up * 0.09f, 0.010f, steel, 0.28f, 6);
            into.Tube(at + r * 0.235f - f * 0.20f + up * 0.05f, at - r * 0.235f - f * 0.20f + up * 0.05f, 0.010f, steel, 0.28f, 6);
        }
        /// <summary>Where the front of a chair's back is, for the club's name: middle, right and up as the reader sees them.</summary>
        static (Vector3 at, Vector3 right, Vector3 up) ChairBack(Vector3 at, float yaw, bool behind)
        {
            Vector3 f = new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw)), r = new Vector3(f.Z, 0, -f.X), lean = Vector3.Normalize(Vector3.UnitY - f * 0.17f), front = Vector3.Normalize(Vector3.Cross(r, lean));
            Vector3 mid = at + Vector3.UnitY * 0.735f - f * 0.255f;
            return behind ? (mid - front * 0.039f, r, lean) : (mid + front * 0.039f, -r, lean);
        }

        static Vector4 Inked(Vector3 on) => new Vector4(Shape.Light(on) > 0.25f ? new Vector3(0.02f) : new Vector3(0.82f), 1);

        /// <summary>What the boards round the floor say, and the club's name on its chairs.</summary>
        void BoardText()
        {
            string[] says = { home.name, home.shortName, "D STUDIOS", home.name, "BM BASKETBALL", home.shortName };
            Vector4 white = new Vector4(0.62f, 0.62f, 0.64f, 1);
            int n = 0;
            void Run(Vector3 from, Vector3 to, Vector3 inward, float size)
            {
                Vector3 d = to - from, right = Vector3.Normalize(d);
                float length = d.Length(), at = 1.6f;
                while (at < length)
                {
                    string s = Letters.Plain(says[n % says.Length]);
                    float w = letters.Measure(s) * size;
                    if (at + w > length) break;
                    letters.Write(Boards, s, from + right * (at + w / 2) + inward * 0.012f - Vector3.UnitY * size * 0.5f, right, Vector3.UnitY, size, white, 0.5f, w * 1.2f);
                    at += w + 2.2f;
                    n++;
                }
            }
            const float y = 0.5f, turn = 3.4f;
            Run(new Vector3(-BowlX + turn, y, BowlFar), new Vector3(BowlX - turn, y, BowlFar), -Vector3.UnitZ, 0.42f);
            Run(new Vector3(BowlX, y, BowlFar - turn), new Vector3(BowlX, y, BowlNear + turn), -Vector3.UnitX, 0.42f);
            Run(new Vector3(-BowlX, y, BowlNear + turn), new Vector3(-BowlX, y, BowlFar - turn), Vector3.UnitX, 0.42f);
            // The ribbon board over the lower bowl.
            const float d0 = 0.12f + 24 * 0.84f, high = 0.55f + 24 * 0.40f + 0.8f;
            Run(new Vector3(-BowlX - d0 + turn + d0, high, BowlFar + d0), new Vector3(BowlX + d0 - turn - d0, high, BowlFar + d0), -Vector3.UnitZ, 0.5f);
            Run(new Vector3(BowlX + d0, high, BowlFar - turn), new Vector3(BowlX + d0, high, BowlNear + turn), -Vector3.UnitX, 0.5f);
            Run(new Vector3(-BowlX - d0, high, BowlNear + turn), new Vector3(-BowlX - d0, high, BowlFar - turn), Vector3.UnitX, 0.5f);
            // The table's own board, read from the court.
            letters.Write(Boards, home.name, new Vector3(0, 0.28f, -8.975f), -Vector3.UnitX, Vector3.UnitY, 0.30f, white, 0.5f, 5.6f);
        }

        void FloorText()
        {
            const float y = 0.004f;
            Vector3 ink = Shape.Light(a) > 0.3f ? new Vector3(0.02f) : new Vector3(0.9f);
            letters.Write(Paint, home.shortName, new Vector3(0, y, -0.42f), Vector3.UnitX, Vector3.UnitZ, 0.95f, new Vector4(ink, 1), 0.5f, 2.6f);
            // Read from the near side on both ends of the apron, and along each baseline.
            foreach (int s in new[] { -1, 1 })
            {
                letters.Write(Paint, home.name, new Vector3(s * 15.15f, y, 0), new Vector3(0, 0, s), new Vector3(-s, 0, 0), 0.62f, new Vector4(ink, 0.95f), 0.5f, 9.5f);
            }
        }

        /// <summary>
        /// The dark a body leaves where it stands: a small one tight under each shoe, gone once the shoe is in the air, and a
        /// wide faint one under the whole of him, from all the lamps he hides at once. Drawn as soft spots on the floor.
        /// </summary>
        public static void Shades(Shape into, List<Actor> actors, int footL, int footR)
        {
            void Spot(Vector3 at, float x, float z, float yaw, float dark)
            {
                Vector3 f = new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw)) * z, r = new Vector3(MathF.Cos(yaw), 0, -MathF.Sin(yaw)) * x;
                at.Y = 0.0035f;
                into.Sheet(at - r - f, at + r - f, at + r + f, at - r + f, new Vector2(2, 2), new Vector2(4, 2), new Vector2(4, 4), new Vector2(2, 4), new Vector4(0.012f, 0.008f, 0.006f, dark));
            }
            foreach (var a in actors)
            {
                if (!a.Near) continue;
                Vector3 l = a.Body.Joint(footL), r = a.Body.Joint(footR), mid = a.Body.Chest;
                Vector3 face = a.Body.Forward;
                float yaw = MathF.Atan2(face.X, face.Z), high = Math.Max(0, Math.Min(l.Y, r.Y) - 0.12f);
                foreach (var foot in new[] { l, r })
                {
                    float up = Math.Max(0, foot.Y - 0.10f);
                    if (up < 0.5f) Spot(foot + face * 0.05f, 0.20f + up * 0.35f, 0.29f + up * 0.35f, yaw, 0.85f / (1 + up * up * 60));
                }
                Vector3 under = (l + r) * 0.35f + mid * 0.3f;
                Spot(under, 0.85f + high * 0.4f, 0.75f + high * 0.4f, yaw, 0.42f / (1 + high * 1.6f));
            }
        }

        public Vector3 KeyPaint => a;
        public Vector3 ApronPaint => a * 0.85f;
        public Vector3 LogoPaint => Vector3.Distance(a, b) > 0.2f && Shape.Light(b) < 0.5f ? b : a * 0.6f;
    }
}
