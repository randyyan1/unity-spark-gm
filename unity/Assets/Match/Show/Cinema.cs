using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The club's film room, after the ones at the big college programmes: three curved, rising rows of wide leather armchairs
    /// with the club's mark on them, red-brown wood all round, the club's name in raised letters over the screen, a board to
    /// write on, and the full arena across the back wall. The lights are on: the people in the room matter as much as the
    /// film. It stands round the same origin as the court, and only one of the two is ever drawn. The light is worked out
    /// here, corner by corner.
    /// </summary>
    public sealed class Cinema
    {
        public const int Rows = 3, Across = 5;
        public const float Wide = 4.8f, High = 2.7f, Chair = 0.46f;
        const float Side = 4.7f, Front = -5.62f, Back = 4.35f, Top = 4.4f, Rise = 0.32f, Deep = 1.45f, First = -0.55f, Apart = 1.08f;
        /// <summary>The rows are parts of circles round this place in front of the screen's wall.</summary>
        const float Round = -10;
        public static readonly Vector3 Screen = new Vector3(0, 2.18f, Front + 0.10f);
        /// <summary>Where the staff stand, along the wall by the steps.</summary>
        public static readonly Vector2[] Posts = { new Vector2(3.72f, -3.05f), new Vector2(4.02f, -2.30f), new Vector2(3.80f, -1.55f), new Vector2(-3.95f, -2.75f), new Vector2(-3.95f, -1.90f) };

        public struct Place { public Vector2 At; public float High, Yaw; public int Row; }
        public readonly List<Place> Places = new List<Place>();
        public readonly Shape Set = new Shape();
        readonly List<Vector3> lamps = new List<Vector3>();

        static float Level(int row) => row * Rise;
        /// <summary>How deep into the room a row's circle is, so far from the middle.</summary>
        static float Arc(float z, float x) => Round + MathF.Sqrt((z - Round) * (z - Round) - x * x);

        public Cinema(TeamSpec team)
        {
            Vector3 up = Vector3.UnitY, club = Shape.Rgb(team.primary);
            Vector3 red = new Vector3(0.165f, 0.062f, 0.027f), deep = red * 0.55f, plaster = new Vector3(0.50f, 0.47f, 0.42f), dark = new Vector3(0.012f);
            Vector3 carpet = Vector3.Lerp(new Vector3(0.030f, 0.030f, 0.034f), club, 0.06f);
            Vector2 paint = Fittings.Of(Fittings.Paint, 0.9f), rug = Fittings.Of(Fittings.Carpet, 0.97f), wood = Fittings.Of(Fittings.Wood, 0.42f);

            // The floor in curved steps, each with a wooden nose.
            for (int r = 0; r < Rows; r++)
            {
                float a = r == 0 ? 0 : First + (r - 0.5f) * Deep + 0.12f, b = First + (r + 0.5f) * Deep + 0.12f, y = Level(r);
                int row = r;
                float From(float x) => row == 0 ? Front : Arc(a, x);
                float To(float x) => row == Rows - 1 ? Back : Arc(b, x);
                Set.Skin(48, r == 0 ? 28 : 14, (u, v) => { float x = (2 * u - 1) * Side; return new Vector3(x, y, From(x) + (To(x) - From(x)) * v); }, (u, v) => carpet, rug, -up * 9);
                if (r > 0)
                {
                    Set.Skin(48, 3, (u, v) => { float x = (2 * u - 1) * Side; return new Vector3(x, y - Rise * v, From(x)); }, (u, v) => carpet * 0.8f, rug, new Vector3(0, y, a + 5));
                    Set.Skin(48, 4, (u, v) => { float x = (2 * u - 1) * Side, t = v * MathF.PI; return new Vector3(x, y - 0.018f + 0.022f * MathF.Sin(t), From(x) - 0.012f - 0.030f * MathF.Cos(t)); }, (u, v) => red, wood, new Vector3(0, y - 3, a));
                }
                for (int i = 0; i < Across; i++)
                {
                    float far = First + r * Deep - Round, turn = ((i - (Across - 1) / 2f) * Apart + (r % 2 == 0 ? 0 : 0.24f)) / far;
                    var at = new Vector2(far * MathF.Sin(turn), Round + far * MathF.Cos(turn));
                    var f = new Vector3(-MathF.Sin(turn), 0, -MathF.Cos(turn));
                    Places.Add(new Place { At = at, High = y, Row = r, Yaw = MathF.Atan2(f.X, f.Z) });
                    Fittings.Armchair(Set, new Vector3(at.X, y, at.Y), f, new Vector3(f.Z, 0, -f.X));
                }
            }

            // Wood on every wall: broad panels with a shadow between them, a rail over the lower ones.
            void Panels(Vector3 from, Vector3 along, float length, Vector3 inward, float low, float high, int many)
            {
                Set.Skin((int)(length / 0.3f), (int)((high - low) / 0.3f) + 1, (u, v) => from + along * (u * length) + up * (low + (high - low) * v), (u, v) => deep, wood, from + along * (length / 2) - inward * 9);
                float each = length / many, yaw = MathF.Atan2(inward.X, inward.Z);
                for (int i = 0; i < many; i++) Set.Slab(from + along * ((i + 0.5f) * each) + up * ((low + high) / 2) + inward * 0.02f, new Vector3(each - 0.05f, high - low - 0.05f, 0.04f), red, wood, yaw, 0.28f);
            }
            Vector3 x1 = Vector3.UnitX, z1 = Vector3.UnitZ;
            Panels(new Vector3(-Side, 0, Front), x1, 2 * Side, z1, 0, Top, 8);
            foreach (int s in new[] { -1, 1 })
            {
                var wall = new Vector3(s * Side, 0, Front);
                Panels(wall, z1, Back - Front, -x1 * s, 0, 1.05f, 7);
                Panels(wall, z1, Back - Front, -x1 * s, 1.12f, Top, 7);
                Set.Slab(new Vector3(s * (Side - 0.045f), 1.085f, (Front + Back) / 2), new Vector3(0.09f, 0.06f, Back - Front), deep, wood, 0, 0.3f);
            }
            // The arena on a full night across the back.
            const float Sill = 1.42f, Head = 4.05f;
            Panels(new Vector3(-Side, 0, Back), x1, 2 * Side, -z1, 0, Sill, 7);
            Panels(new Vector3(-Side, 0, Back), x1, 2 * Side, -z1, Head, Top, 7);
            Set.Skin(40, 14, (u, v) => new Vector3((1 - 2 * u) * (Side - 0.02f), Sill + (Head - Sill) * v, Back - 0.02f), (u, v) => new Vector3(1 - u, v, 0), Fittings.Of(Fittings.Mural, 0.6f), new Vector3(0, 2, Back + 5));
            foreach (float y in new[] { Sill, Head }) Set.Slab(new Vector3(0, y, Back - 0.04f), new Vector3(2 * Side, 0.07f, 0.08f), deep, wood, 0, 0.3f);

            // A light ceiling with an oval of wood let into it, and round lamps.
            Set.Skin(40, 40, (u, v) => new Vector3((2 * u - 1) * Side, Top, Front + (Back - Front) * v), (u, v) => plaster, paint, up * 50);
            var oval = new Vector3(0, Top - 0.07f, -0.5f);
            Set.Skin(48, 8, (u, v) => oval + new Vector3(2.9f * v * MathF.Cos(u * 2 * MathF.PI), 0, 1.7f * v * MathF.Sin(u * 2 * MathF.PI)), (u, v) => red * 1.25f, wood, up * 50);
            Set.Skin(48, 2, (u, v) => oval + new Vector3(2.9f * MathF.Cos(u * 2 * MathF.PI), 0.07f * v, 1.7f * MathF.Sin(u * 2 * MathF.PI)), (u, v) => deep, wood, oval);
            void Lamp(float x, float z, float y)
            {
                var at = new Vector3(x, y - 0.012f, z);
                Set.Skin(16, 1, (u, v) => at + new Vector3(0.075f * v * MathF.Cos(u * 2 * MathF.PI), 0, 0.075f * v * MathF.Sin(u * 2 * MathF.PI)), (u, v) => new Vector3(1, 0.90f, 0.76f), Fittings.Lamp(0.55f), up * 50);
                Set.Ring(at, 0.085f, 0.010f, new Vector3(0.5f), 18, 4);
                lamps.Add(at);
            }
            foreach (float x in new[] { -3.8f, 3.8f }) foreach (float z in new[] { -4.4f, -2.2f, 0, 2.2f, 3.7f }) Lamp(x, z, Top);
            foreach (float x in new[] { -1.6f, 0, 1.6f }) { Lamp(x, 0.45f, Top - 0.07f); Lamp(x, -1.45f, Top - 0.07f); }
            Lamp(-1.3f, 2.6f, Top);
            Lamp(1.3f, 2.6f, Top);

            // The screen in its frame, a long low cabinet under it, and the board beside it.
            Set.Slab(new Vector3(Screen.X, Screen.Y, Front + 0.055f), new Vector3(Wide + 0.14f, High + 0.14f, 0.08f), dark, Fittings.Of(Fittings.Paint, 0.35f), 0, 0.3f);
            Set.Slab(new Vector3(0, 0.29f, Front + 0.27f), new Vector3(5.2f, 0.50f, 0.42f), deep, wood, 0, 0.2f);
            Set.Slab(new Vector3(0, 0.555f, Front + 0.27f), new Vector3(5.3f, 0.035f, 0.47f), red * 1.2f, wood, 0, 0.2f);
            var board = new Vector3(-3.55f, 1.78f, Front + 0.06f);
            Set.Slab(board, new Vector3(1.56f, 1.12f, 0.03f), new Vector3(0.30f, 0.31f, 0.32f), Fittings.Of(Fittings.Metal, 0.35f), 0, 0.3f);
            Set.Slab(board + z1 * 0.012f, new Vector3(1.48f, 1.04f, 0.02f), new Vector3(0.74f, 0.75f, 0.76f), Fittings.Of(Fittings.Paint, 0.25f), 0, 0.2f);
            Set.Slab(board + new Vector3(0, -0.57f, 0.05f), new Vector3(1.2f, 0.02f, 0.08f), new Vector3(0.30f, 0.31f, 0.32f), Fittings.Of(Fittings.Metal, 0.35f), 0, 0.3f);
            // The club's mark on either side of its name.
            foreach (int s in new[] { -1, 1 })
            {
                var on = new Vector3(s * 3.55f, 3.62f, Front + 0.047f);
                Set.Skin(6, 6, (u, v) => on + new Vector3((0.5f - u) * 0.92f, (v - 0.5f) * 0.92f, 0), (u, v) => new Vector3(u, v, 0), Fittings.Of(Fittings.Mark, 0.5f), on - z1);
            }
            Light();
        }

        /// <summary>The club's name over the screen, raised off the wood.</summary>
        public static void Name(Letters letters, Shape ink, TeamSpec team)
        {
            string name = (team.name ?? "").ToUpperInvariant();
            Vector3 at = new Vector3(0, 3.70f, Front + 0.075f), right = -Vector3.UnitX, up = Vector3.UnitY;
            letters.Write(ink, name, at + new Vector3(-0.012f, -0.012f, -0.02f), right, up, 0.27f, new Vector4(0.03f, 0.012f, 0.006f, 1), 0.5f, 5.6f);
            letters.Write(ink, name, at, right, up, 0.27f, new Vector4(0.62f, 0.60f, 0.56f, 1), 0.5f, 5.6f);
        }

        /// <summary>How much light falls on every corner, and how warm it is.</summary>
        void Light()
        {
            for (int i = 0; i < Set.P.Count; i++)
            {
                if (Set.Uv[i].Y > 0) continue;
                Vector3 p = Set.P[i], n = Set.N[i];
                // What comes back off the pale ceiling, less of it low down between the chairs and in the corners of the room.
                float corner = Math.Min(1, 0.55f + 0.45f * Math.Min(Side - MathF.Abs(p.X), Math.Min(p.Z - Front, Back - p.Z)) / 0.8f);
                float all = (0.24f + 0.12f * n.Y) * corner * (0.60f + 0.40f * Math.Min(1, p.Y / 1.1f));
                if (p.Y > Top - 0.10f && n.Y < 0) all = 0.52f * corner;
                foreach (var l in lamps)
                {
                    Vector3 to = l - p;
                    float d = to.LengthSquared();
                    if (d < 0.03f || to.Y <= 0) continue;
                    to /= MathF.Sqrt(d);
                    all += 1.05f * Math.Max(0, 0.06f + 0.94f * Vector3.Dot(n, to)) * to.Y * to.Y * to.Y / (1.2f + d);
                }
                var c = Set.Col[i];
                Set.Col[i] = new Vector4(c.X, c.Y, c.Z, Math.Min(4, all * 1.45f));
                Set.Uv[i] = new Vector2(Set.Uv[i].X, -0.42f);
            }
        }
    }
}
