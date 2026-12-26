using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The team's locker room, after the ones NBA clubs have: walnut lockers in a horseshoe, each lit from inside with its
    /// player's things in it and a leather chair in front, a dark ceiling with a ring of wood round the club's lit mark, and
    /// carpet. It stands round the same origin as the court, and only one of the two is ever drawn.
    /// The light in it is worked out beforehand by unity/RoomLight and kept in Resources/room_light.bytes: after changing any
    /// shape here, run that again. Colours can change freely.
    /// </summary>
    public sealed class LockerRoom
    {
        public const float Wall = 4.42f, Near = -3.3f, High = 3.05f;
        const float Step = 17.2f * MathF.PI / 180, Front = 3.72f, Back = 4.36f, Chairs = 3.28f, Tall = 2.5f;
        /// <summary>Where people come in and go out, on the near wall to the right.</summary>
        public static readonly Vector2 Door = new Vector2(1.95f, -2.95f);
        /// <summary>The light on each corner: how much, then how warm.</summary>
        public static byte[] Baked;

        public struct Stall { public Vector2 Seat; public float Yaw; }
        public readonly List<Stall> Stalls = new List<Stall>();
        public readonly Shape Set = new Shape(), Words = new Shape();

        static readonly Vector3 Walnut = new Vector3(0.150f, 0.074f, 0.036f), Dark = new Vector3(0.020f, 0.019f, 0.019f), Steel = new Vector3(0.34f, 0.35f, 0.37f);

        public LockerRoom(TeamSpec team, IReadOnlyList<Agent> squad, Letters letters)
        {
            Vector3 a = Shape.Rgb(team.primary), b = Shape.Rgb(team.secondary);
            // The brighter of the two for lettering, the deeper for cloth.
            Vector3 bright = Shape.Light(a) > Shape.Light(b) ? a : b;
            if (Shape.Light(bright) < 0.12f) bright = Vector3.Lerp(bright, Vector3.One, 0.5f);
            Vector3 club = Shape.Light(a) > 0.6f || Shape.Light(a) < 0.004f ? Shape.Light(b) > 0.6f ? new Vector3(0.05f, 0.06f, 0.08f) : b : a;

            // The best five sit in the middle, where the coach looks; the others go round to both sides.
            for (int i = 0; i < 14; i++)
            {
                float turn = (i % 2 == 0 ? 0.5f : -0.5f) * Step + (i % 2 == 0 ? 1 : -1) * (i / 2) * Step;
                Stalls.Add(new Stall { Seat = new Vector2(MathF.Sin(turn), MathF.Cos(turn)) * Chairs, Yaw = turn + MathF.PI });
            }
            Shell(club, bright, team, letters);
            for (int i = 0; i < Stalls.Count; i++) Fit(Stalls[i], i, i < squad.Count ? squad[i] : null, club, bright, team, letters);
            for (int i = 0; i <= Stalls.Count; i++) Column((i - 7) * Step);
            Light();
        }

        void Light()
        {
            if (Baked == null || Baked.Length != Set.P.Count * 2) return;
            for (int i = 0; i < Set.P.Count; i++)
            {
                float v = Baked[i * 2] / 255f;
                var c = Set.Col[i];
                Set.Col[i] = new Vector4(c.X, c.Y, c.Z, v * v * 4);
                if (Set.Uv[i].Y <= 0) Set.Uv[i] = new Vector2(Set.Uv[i].X, -Baked[i * 2 + 1] / 255f);
            }
        }

        static Vector3 Round(float turn, float radius, float y) => new Vector3(MathF.Sin(turn) * radius, y, MathF.Cos(turn) * radius);

        void Shell(Vector3 club, Vector3 bright, TeamSpec team, Letters letters)
        {
            Vector3 up = Vector3.UnitY, carpet = new Vector3(0.034f, 0.035f, 0.039f), wall = new Vector3(0.060f, 0.058f, 0.057f), above = new Vector3(0.022f, 0.021f, 0.021f);
            const float Full = 2 * MathF.PI, Open = 139 * MathF.PI / 180;
            Vector3 mark = Vector3.Lerp(carpet, club, 0.42f);
            Set.Skin(100, 40, (u, v) => Round(u * Full, v * 4.5f, 0), (u, v) => v * 4.5f < 1.40f ? mark : v * 4.5f < 1.52f ? Vector3.Lerp(carpet, bright, 0.3f) : carpet, Fittings.Of(Fittings.Carpet, 0.97f), -up);
            Set.Skin(100, 34, (u, v) => Round(u * Full, v * 4.5f, High), (u, v) => above, Fittings.Of(Fittings.Paint, 0.9f), up * 9);
            Set.Skin(110, 22, (u, v) => Round((2 * u - 1) * Open, Wall, v * High), (u, v) => wall, Fittings.Of(Fittings.Paint, 0.9f), new Vector3(0, 1.5f, 60));
            for (int i = Set.P.Count - 111 * 23; i < Set.P.Count; i++) Set.N[i] = -Vector3.Normalize(new Vector3(Set.P[i].X, 0, Set.P[i].Z));
            letters.Write(Words, team.shortName, new Vector3(0, 0.008f, -0.30f), Vector3.UnitX, Vector3.UnitZ, 0.60f, new Vector4(bright * 0.42f, 0.9f), 0.5f, 2.2f);

            // The near wall, with the doorway and a corridor behind it.
            float left = Door.X - 0.55f, right = Door.X + 0.55f;
            var painted = Fittings.Of(Fittings.Paint, 0.9f);
            var wood = Fittings.Of(Fittings.Wood, 0.45f);
            Set.Slab(new Vector3((left - 3.1f) / 2, High / 2, Near - 0.06f), new Vector3(left + 3.1f, High, 0.12f), wall, painted, 0, 0.2f);
            Set.Slab(new Vector3((right + 3.1f) / 2, High / 2, Near - 0.06f), new Vector3(3.1f - right, High, 0.12f), wall, painted, 0, 0.2f);
            Set.Slab(new Vector3(Door.X, (High + 2.3f) / 2, Near - 0.06f), new Vector3(1.1f, High - 2.3f, 0.12f), wall, painted, 0, 0.2f);
            Set.Slab(new Vector3(Door.X, 1.15f, Near - 1.35f), new Vector3(1.9f, 2.4f, 0.05f), new Vector3(0.24f, 0.23f, 0.215f), painted, 0, 0.2f);
            for (int s = -1; s <= 1; s += 2) Set.Slab(new Vector3(Door.X + s * 0.60f, 1.17f, Near + 0.01f), new Vector3(0.11f, 2.36f, 0.07f), Walnut, wood);
            Set.Slab(new Vector3(Door.X, 2.38f, Near + 0.01f), new Vector3(1.31f, 0.11f, 0.07f), Walnut, wood);

            // Overhead: the club's mark on a lit disc, a ring of wooden fins round it, lamps over the chairs.
            Set.Skin(56, 4, (u, v) => Round(u * Full, v * 1.12f, High - 0.05f), (u, v) => new Vector3(1, 0.93f, 0.84f), Fittings.Lamp(0.34f), up * 9);
            Set.Skin(56, 6, (u, v) => { float b = v * Full; return Round(u * Full, 1.17f + 0.05f * MathF.Cos(b), High - 0.06f + 0.05f * MathF.Sin(b)); }, (u, v) => Vector3.Lerp(Dark, club, 0.5f), Fittings.Of(Fittings.Metal, 0.35f), new Vector3(0, High, 0));
            letters.Write(Words, team.shortName, new Vector3(0, High - 0.06f, 0.26f), Vector3.UnitX, -Vector3.UnitZ, 0.52f, new Vector4(club * 0.8f, 0.95f), 0.5f, 1.7f);
            for (int i = 0; i < 64; i++) Set.Slab(Round(i * Full / 64, 2.02f, High - 0.13f), new Vector3(0.035f, 0.17f, 1.25f), Walnut * 1.15f, wood, i * Full / 64, 0.42f);
            for (int i = 0; i < 14; i++)
            {
                Vector3 at = Round((i - 6.5f) * Step, 2.98f, High - 0.004f);
                Set.Skin(16, 2, (u, v) => at + new Vector3(MathF.Cos(u * Full), 0, MathF.Sin(u * Full)) * (0.052f * v), (u, v) => new Vector3(1, 0.90f, 0.76f), Fittings.Lamp(0.8f), at + up);
                Set.Skin(16, 3, (u, v) => at + new Vector3(MathF.Cos(u * Full), 0, MathF.Sin(u * Full)) * (0.052f + 0.02f * v) - up * (0.012f * MathF.Sin(v * MathF.PI)), (u, v) => Steel * 0.5f, Fittings.Of(Fittings.Metal, 0.4f), at + up);
            }

            // The screen the film runs on, and the board beside it.
            Vector3 back = new Vector3(0.05f, 1.72f, Near);
            Set.Slab(back + new Vector3(0, 0, 0.03f), new Vector3(2.1f, 1.2f, 0.05f), new Vector3(0.012f), Fittings.Of(Fittings.Paint, 0.2f));
            Set.Box(back + new Vector3(0, 0, 0.057f), new Vector3(2.05f, 1.15f, 0.006f), Vector3.Lerp(club, new Vector3(0.02f), 0.6f), 0.3f, 0.2f);
            letters.Write(Words, team.name, back + new Vector3(0, 0.05f, 0.066f), -Vector3.UnitX, up, 0.15f, new Vector4(1, 1, 1, 0.95f), 0.5f, 1.8f);
            Vector3 board = new Vector3(-1.95f, 1.6f, Near);
            Set.Slab(board + new Vector3(0, 0, 0.02f), new Vector3(1.4f, 1.0f, 0.035f), Steel * 0.7f, Fittings.Of(Fittings.Metal, 0.4f));
            Set.Slab(board + new Vector3(0, 0, 0.04f), new Vector3(1.34f, 0.94f, 0.008f), new Vector3(0.72f, 0.73f, 0.74f), Fittings.Of(Fittings.Paint, 0.25f));
            // Half a court and a play on it.
            Vector4 pen = new Vector4(0.03f, 0.05f, 0.12f, 0.9f), red = new Vector4(0.45f, 0.03f, 0.03f, 0.9f);
            foreach (var (x, y, m) in new[] { (-0.45f, 0.1f, "X"), (-0.2f, -0.2f, "O"), (0.05f, 0.2f, "X"), (0.3f, -0.1f, "O"), (0.48f, 0.25f, "O") })
                letters.Write(Words, m, board + new Vector3(-x, y, 0.05f), -Vector3.UnitX, up, 0.085f, m == "X" ? red : pen);
        }

        /// <summary>The post between two lockers and the partition behind it.</summary>
        void Column(float turn)
        {
            var wood = Fittings.Of(Fittings.Wood, 0.42f);
            Set.Slab(Round(turn, (Front + Back) / 2, Tall / 2), new Vector3(0.045f, Tall, Back - Front), Walnut * 0.8f, wood, turn);
            // A rounded front edge.
            Set.Skin(8, 18, (u, v) => { float a = (u - 0.5f) * MathF.PI; return Round(turn, Front + 0.02f - 0.045f * MathF.Cos(a), v * Tall) + new Vector3(MathF.Cos(turn), 0, -MathF.Sin(turn)) * (0.062f * MathF.Sin(a)); }, (u, v) => Walnut * 1.1f, wood, Round(turn, Back, Tall / 2));
        }

        /// <summary>One locker and what its player keeps in it, with the chair in front.</summary>
        void Fit(Stall s, int place, Agent who, Vector3 club, Vector3 bright, TeamSpec team, Letters letters)
        {
            float turn = s.Yaw - MathF.PI;
            Vector3 f = -Round(turn, 1, 0), up = Vector3.UnitY, r = Vector3.Cross(up, -f), wall = Round(turn, Back, 0);
            Vector3 At(float x, float y, float z) => wall + r * x + up * y + f * z;
            var wood = Fittings.Of(Fittings.Wood, 0.45f);
            void Board(float x, float y, float z, float w, float h, float d, Vector3 col, Vector2 uv, float cell = 0.16f) => Set.Slab(At(x, y, z), new Vector3(w, h, d), col, uv, s.Yaw, cell);
            Set.Skin(12, 20, (u, v) => At((2 * u - 1) * 0.655f, v * Tall, 0.01f), (u, v) => Walnut, wood, wall - f * 5);
            // Drawers under a ledge, a shelf above the rail, and the name across the top.
            Board(0, 0.17f, 0.33f, 1.13f, 0.34f, 0.54f, Walnut * 0.95f, wood);
            Board(0, 0.355f, 0.34f, 1.15f, 0.03f, 0.60f, Walnut * 1.2f, wood);
            for (int e = -1; e <= 1; e += 2)
            {
                Board(e * 0.265f, 0.18f, 0.605f, 0.50f, 0.27f, 0.018f, Walnut * 1.1f, wood);
                Set.Tube(At(e * 0.265f - 0.07f, 0.27f, 0.63f), At(e * 0.265f + 0.07f, 0.27f, 0.63f), 0.006f, Steel, Fittings.Metal + 0.25f);
            }
            Board(0, 1.80f, 0.29f, 1.15f, 0.028f, 0.55f, Walnut, wood);
            Board(0, 2.33f, 0.33f, 1.13f, 0.34f, 0.60f, Dark * 1.3f, Fittings.Of(Fittings.Paint, 0.35f));
            Board(0, Tall + 0.02f, 0.31f, 1.30f, 0.04f, 0.70f, Walnut * 0.8f, wood);
            // Thin lines of warm light: under the name and under the shelf.
            Board(0, 2.156f, 0.60f, 1.06f, 0.008f, 0.012f, new Vector3(1, 0.86f, 0.66f), Fittings.Lamp(0.42f), 9);
            Board(0, 1.782f, 0.53f, 1.06f, 0.008f, 0.012f, new Vector3(1, 0.86f, 0.66f), Fittings.Lamp(0.42f), 9);
            Set.Tube(At(-0.56f, 1.70f, 0.27f), At(0.56f, 1.70f, 0.27f), 0.011f, Steel, Fittings.Metal + 0.25f, 10);

            float seed = place * 1.7f;
            Vector3 cloth = club * 0.72f + new Vector3(0.006f), white = new Vector3(0.62f, 0.62f, 0.61f), black = new Vector3(0.016f, 0.016f, 0.018f);
            int k = who == null ? place : who.Spec.number;
            float side = place % 3 == 1 ? -1 : 1;
            Vector3 hook = At(-0.20f * side, 1.70f, 0.27f);
            Fittings.Jersey(Set, hook, f, r, seed, cloth, bright * 0.8f);
            // Turned a little on the rail, as things on hangers are.
            Vector3 tf = Vector3.Normalize(f + r * (0.25f * side));
            Fittings.Jacket(Set, At(0.33f * side, 1.70f, 0.25f), tf, Vector3.Cross(up, -tf), seed + 2, place % 4 == 2 ? new Vector3(0.12f, 0.12f, 0.125f) : black, club);
            for (int q = 0; q < 2; q++)
            {
                Vector3 toe = Vector3.Normalize(f + r * (0.18f * MathF.Sin(seed + q * 2))), across = Vector3.Cross(up, -toe);
                Vector3 main = (place + q) % 3 == 0 ? black : (place + q) % 3 == 1 ? white : club, second = (place + q) % 3 == 1 ? club : white;
                for (int e = -1; e <= 1; e += 2) Fittings.Shoe(Set, At(-0.30f + q * 0.30f, 1.815f, 0.33f) + across * (e * 0.058f), toe, across, e, main, second, white);
            }
            Fittings.Towels(Set, At(0.36f, 1.814f, 0.30f), f, r, 2 + place % 2, white, club);
            for (int e = -1; e <= 1; e += 2) Fittings.Shoe(Set, At(0.36f * side, 0.37f, 0.40f) + r * (e * 0.06f), f, r, e, white, club, white);
            if (place % 2 == 0) Fittings.Bag(Set, At(-0.22f * side, 0.37f, 0.27f), f, r, black * 1.5f, club);
            Fittings.Bottle(Set, At(0.10f * side, 0.37f, 0.50f), Vector3.Lerp(club, white, 0.25f), white);
            Fittings.Bottle(Set, At(0.17f * side, 0.37f, 0.46f), white * 0.9f, club);
            Fittings.Chair(Set, new Vector3(s.Seat.X, 0, s.Seat.Y), f, r, club * 0.8f);

            letters.Write(Words, team.shortName, new Vector3(s.Seat.X, 1.01f, s.Seat.Y) - f * 0.268f, r, up, 0.045f, new Vector4(bright * 0.4f, 0.9f), 0.5f, 0.2f);
            if (who == null) return;
            Vector4 ink = new Vector4(0.86f, 0.85f, 0.82f, 1);
            letters.Write(Words, k.ToString(), At(-0.49f, 2.275f, 0.636f), r, up, 0.115f, new Vector4(Vector3.Lerp(bright, Vector3.One, 0.25f), 1), 0);
            letters.Write(Words, who.Last, At(-0.22f, 2.297f, 0.636f), r, up, 0.072f, ink, 0, 0.72f);
            // Printed on the cloth, so it is no brighter than the cloth is lit.
            Vector4 print = new Vector4(bright * 0.62f, 0.96f);
            letters.Write(Words, who.Last, hook + f * 0.077f - up * 0.315f, r, up, 0.046f, print, 0.5f, 0.31f);
            letters.Write(Words, k.ToString(), hook + f * 0.080f - up * 0.60f, r, up, 0.215f, print, 0.5f, 0.33f);
        }
    }
}
