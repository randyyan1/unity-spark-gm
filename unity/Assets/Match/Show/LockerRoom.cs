using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The home team's locker room, or the visitors', in the club's colours: fourteen walnut stalls in a horseshoe, each with
    /// its player's name, a carpet with the club's mark, a ring of light above it and a screen on the near wall. It stands
    /// round the same origin as the court, and only one of the two is ever drawn.
    /// </summary>
    public sealed class LockerRoom
    {
        public const float HalfX = 3.75f, HalfZ = 3.25f, High = 2.95f;
        const float Wide = 1.05f, Deep = 0.58f;
        /// <summary>Where people come in and go out, on the near wall to the right.</summary>
        public static readonly Vector2 Door = new Vector2(2.55f, -2.9f);

        public struct Stall { public Vector2 Seat; public float Yaw; }
        public readonly List<Stall> Stalls = new List<Stall>();
        public readonly Shape Set = new Shape(), Words = new Shape();

        public LockerRoom(TeamSpec team, IReadOnlyList<Agent> squad, Letters letters)
        {
            Vector3 a = Shape.Rgb(team.primary), b = Shape.Rgb(team.secondary), up = Vector3.UnitY;
            // The brighter of the two for lettering on dark wood, the deeper for paint.
            Vector3 bright = Shape.Light(a) > Shape.Light(b) ? a : b, deep = Shape.Light(a) > Shape.Light(b) ? b : a;
            if (Shape.Light(bright) < 0.12f) bright = Vector3.Lerp(bright, Vector3.One, 0.5f);
            Vector3 club = Shape.Light(a) > 0.6f || Shape.Light(a) < 0.004f ? Shape.Light(b) > 0.6f ? new Vector3(0.05f, 0.06f, 0.08f) : b : a;

            // The best five sit across the far wall, where the coach looks; the bench runs down both sides.
            foreach (int i in new[] { 2, 3, 1, 4, 0, 5 }) Stalls.Add(new Stall { Seat = new Vector2((i - 2.5f) * Wide, HalfZ - 0.32f), Yaw = MathF.PI });
            for (int i = 0; i < 4; i++)
                for (int s = -1; s <= 1; s += 2) Stalls.Add(new Stall { Seat = new Vector2(s * (HalfX - 0.32f), 1.62f - i * Wide), Yaw = -s * MathF.PI / 2 });

            Shell(club, bright, team, letters);
            for (int i = 0; i < Stalls.Count; i++) Fit(Stalls[i], i < squad.Count ? squad[i] : null, club, bright, letters);
        }

        void Shell(Vector3 club, Vector3 bright, TeamSpec team, Letters letters)
        {
            Vector3 up = Vector3.UnitY, carpet = new Vector3(0.026f, 0.028f, 0.033f), wall = new Vector3(0.095f, 0.098f, 0.105f), wood = new Vector3(0.150f, 0.068f, 0.030f);
            const float t = 0.12f;
            Set.Box(new Vector3(0, -0.05f, 0), new Vector3(HalfX * 2, 0.1f, HalfZ * 2), carpet, 0.95f);
            Set.Box(new Vector3(0, High + t / 2, 0), new Vector3(HalfX * 2, t, HalfZ * 2), new Vector3(0.20f, 0.20f, 0.21f), 0.97f);
            Set.Box(new Vector3(0, High / 2, HalfZ + t / 2), new Vector3(HalfX * 2 + 2 * t, High, t), wall, 0.95f);
            for (int s = -1; s <= 1; s += 2) Set.Box(new Vector3(s * (HalfX + t / 2), High / 2, 0), new Vector3(t, High, HalfZ * 2), wall, 0.95f);
            // The near wall has the doorway in it.
            float left = Door.X - 0.55f, right = Door.X + 0.55f;
            Set.Box(new Vector3((left - HalfX) / 2, High / 2, -HalfZ - t / 2), new Vector3(left + HalfX, High, t), wall, 0.95f);
            Set.Box(new Vector3((right + HalfX) / 2, High / 2, -HalfZ - t / 2), new Vector3(HalfX - right, High, t), wall, 0.95f);
            Set.Box(new Vector3(Door.X, (High + 2.3f) / 2, -HalfZ - t / 2), new Vector3(1.1f, High - 2.3f, t), wall, 0.95f);
            Set.Box(new Vector3(Door.X, 1.15f, -HalfZ - 1.3f), new Vector3(1.6f, 2.3f, 0.05f), new Vector3(0.30f, 0.29f, 0.27f), 0.9f, 0.09f);
            Set.Box(new Vector3(Door.X, -0.04f, -HalfZ - 0.7f), new Vector3(1.6f, 0.08f, 1.4f), carpet * 1.4f, 0.9f);
            for (int s = -1; s <= 1; s += 2) Set.Box(new Vector3(Door.X + s * 0.58f, 1.17f, -HalfZ + 0.01f), new Vector3(0.09f, 2.34f, 0.05f), wood, 0.95f);
            Set.Box(new Vector3(Door.X, 2.36f, -HalfZ + 0.01f), new Vector3(1.25f, 0.09f, 0.05f), wood, 0.95f);

            // The club's mark in the carpet.
            Disc(0.004f, 1.62f, 1.70f, bright * 0.5f);
            Disc(0.004f, 0, 1.55f, club * 0.55f);
            letters.Write(Words, team.shortName, new Vector3(0, 0.012f, -0.31f), Vector3.UnitX, Vector3.UnitZ, 0.62f, new Vector4(bright, 0.95f), 0.5f, 2.5f);

            // Light: a ring over the mark in the club's colour, a bright one inside it, and downlights over the stalls.
            Halo(High - 0.02f, 1.50f, 1.72f, new Vector3(1, 0.97f, 0.92f), 0.62f);
            Halo(High - 0.015f, 1.80f, 1.86f, Vector3.Lerp(club, Vector3.One, 0.12f), 0.5f);
            foreach (var s in Stalls)
            {
                Vector3 f = Face(s.Yaw), at = new Vector3(s.Seat.X, High - 0.01f, s.Seat.Y) + f * 0.55f;
                Set.Box(at, new Vector3(0.16f, 0.02f, 0.16f), new Vector3(1, 0.95f, 0.95f), 0.5f, 0.55f);
            }

            // The screen the film runs on, and the board beside it.
            Vector3 back = new Vector3(-0.35f, 1.62f, -HalfZ);
            Set.Box(back + new Vector3(0, 0, 0.03f), new Vector3(2.5f, 1.42f, 0.06f), new Vector3(0.012f, 0.012f, 0.014f), 0.25f);
            Set.Box(back + new Vector3(0, 0, 0.062f), new Vector3(2.42f, 1.34f, 0.01f), Vector3.Lerp(club, new Vector3(0.02f), 0.55f), 0.3f, 0.16f);
            letters.Write(Words, team.name, back + new Vector3(0, 0.08f, 0.075f), -Vector3.UnitX, up, 0.17f, new Vector4(1, 1, 1, 0.95f), 0.5f, 2.1f);
            letters.Write(Words, "Every possession", back + new Vector3(0, -0.26f, 0.075f), -Vector3.UnitX, up, 0.10f, new Vector4(bright, 0.95f), 0.5f, 2.0f);
            Vector3 board = new Vector3(-2.65f, 1.55f, -HalfZ);
            Set.Box(board + new Vector3(0, 0, 0.02f), new Vector3(1.5f, 1.1f, 0.04f), new Vector3(0.35f, 0.35f, 0.36f), 0.3f);
            Set.Box(board + new Vector3(0, 0, 0.042f), new Vector3(1.42f, 1.02f, 0.01f), new Vector3(0.80f, 0.81f, 0.82f), 0.2f);
            // Half a court and a play on it.
            Vector4 pen = new Vector4(0.03f, 0.05f, 0.12f, 0.9f), red = new Vector4(0.45f, 0.03f, 0.03f, 0.9f);
            foreach (var (x, y, m) in new[] { (-0.45f, 0.1f, "X"), (-0.2f, -0.2f, "O"), (0.05f, 0.2f, "X"), (0.3f, -0.1f, "O"), (0.48f, 0.25f, "O") })
                letters.Write(Words, m, board + new Vector3(-x, y, 0.055f), -Vector3.UnitX, up, 0.085f, m == "X" ? red : pen);

            // Balls on a rack and the drinks, so the corner by the door is lived in.
            Vector3 rack = new Vector3(-3.3f, 0, -2.75f), steel = new Vector3(0.10f, 0.10f, 0.11f);
            for (int s = -1; s <= 1; s += 2) Set.Tube(rack + new Vector3(s * 0.38f, 0, 0), rack + new Vector3(s * 0.38f, 0.98f, 0), 0.016f, steel);
            for (int k = 0; k < 3; k++)
            {
                float y = 0.2f + k * 0.34f;
                Set.Tube(rack + new Vector3(-0.38f, y, -0.07f), rack + new Vector3(0.38f, y, -0.07f), 0.011f, steel);
                Set.Tube(rack + new Vector3(-0.38f, y, 0.07f), rack + new Vector3(0.38f, y, 0.07f), 0.011f, steel);
                for (int i = 0; i < 3; i++) Cutscenes.Globe(Set, rack + new Vector3((i - 1) * 0.25f, y + 0.1f, 0), 0.12f, new Vector3(0.62f, 0.2f, 0.05f));
            }
        }

        static Vector3 Face(float yaw) => new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw));

        /// <summary>One stall: drawer and cushion to sit on, sides, a shelf with shoes, a lit name and a warm-up top on its hook.</summary>
        void Fit(Stall s, Agent who, Vector3 club, Vector3 bright, Letters letters)
        {
            Vector3 f = Face(s.Yaw), up = Vector3.UnitY, r = Vector3.Cross(up, -f), wall = new Vector3(s.Seat.X, 0, s.Seat.Y) - f * 0.32f, wood = new Vector3(0.150f, 0.068f, 0.030f), dark = wood * 0.5f;
            Vector3 At(float x, float y, float z) => wall + r * x + up * y + f * z;
            void Block(float x, float y, float z, float w, float h, float d, Vector3 col, float rough = 0.95f, float glow = 0) => Set.Box(At(x, y, z), new Vector3(w, h, d), col, rough, glow, s.Yaw);
            Block(0, 1.2f, 0.02f, Wide, 2.4f, 0.04f, dark);
            for (int e = -1; e <= 1; e += 2) Block(e * (Wide / 2 - 0.02f), 1.2f, Deep / 2, 0.04f, 2.4f, Deep, wood);
            Block(0, 0.19f, Deep / 2 - 0.01f, Wide - 0.08f, 0.38f, Deep - 0.04f, wood * 0.85f);
            Block(0, 0.30f, Deep - 0.025f, 0.22f, 0.018f, 0.02f, new Vector3(0.35f, 0.34f, 0.32f), 0.25f);
            Set.Pad(At(0, 0.42f, Deep / 2 + 0.03f), r * (Wide / 2 - 0.06f), up * 0.042f, f * 0.27f, 0.035f, new Vector3(0.020f, 0.020f, 0.023f), 0.95f);
            Block(0, 1.86f, Deep / 2 - 0.02f, Wide - 0.08f, 0.035f, Deep - 0.04f, wood);
            Block(0, 2.30f, Deep / 2, Wide - 0.08f, 0.2f, Deep, wood);
            // A line of light in the club's colour under the shelf and over the top.
            Vector3 lit = Vector3.Lerp(club, Vector3.One, 0.16f);
            Block(0, 1.835f, Deep - 0.05f, Wide - 0.1f, 0.012f, 0.02f, lit, 0.5f, 0.55f);
            Block(0, 2.415f, Deep - 0.02f, Wide, 0.018f, 0.03f, lit, 0.5f, 0.5f);
            if (who == null) return;
            Block(0, 2.30f, Deep + 0.006f, 0.78f, 0.15f, 0.014f, new Vector3(0.012f, 0.012f, 0.015f), 0.3f);
            letters.Write(Words, who.Last, At(-0.36f, 2.268f, Deep + 0.018f), r, up, 0.068f, new Vector4(0.92f, 0.92f, 0.92f, 1), 0, 0.5f);
            letters.Write(Words, who.Spec.number.ToString(), At(0.36f, 2.255f, Deep + 0.018f), r, up, 0.092f, new Vector4(Vector3.Lerp(bright, Vector3.One, 0.2f), 1), 1);
            int k = who.Spec.number;
            // Tonight's other shirt on its hook, back out, and shoes on the shelf.
            float x = k % 2 == 0 ? 0.24f : -0.24f;
            Vector3 cloth = club * 0.6f + new Vector3(0.004f);
            Set.Pad(At(x, 1.28f, 0.10f), r * 0.185f, up * 0.27f, f * 0.03f, 0.03f, cloth, 0.95f);
            for (int e = -1; e <= 1; e += 2)
            {
                Set.Pad(At(x + e * 0.115f, 1.585f, 0.10f), r * 0.055f - up * (0.012f * e), up * 0.075f, f * 0.022f, 0.022f, cloth, 0.95f, 3);
                Set.Tube(At(x, 1.70f, 0.10f), At(x + e * 0.19f, 1.64f, 0.10f), 0.007f, new Vector3(0.3f, 0.3f, 0.3f), 0.5f, 5);
            }
            Set.Tube(At(x, 1.70f, 0.03f), At(x, 1.74f, 0.12f), 0.007f, new Vector3(0.3f, 0.3f, 0.3f), 0.5f, 5);
            Vector4 print = new Vector4(bright, 0.95f);
            letters.Write(Words, who.Last, At(x, 1.455f, 0.134f), r, up, 0.045f, print, 0.5f, 0.3f);
            letters.Write(Words, k.ToString(), At(x, 1.20f, 0.134f), r, up, 0.18f, print, 0.5f, 0.3f);
            for (int e = 0; e < 2; e++)
            {
                Vector3 shoe = At(-x + e * 0.12f - 0.06f, 1.92f, 0.34f), col = e == 0 && k % 3 == 0 ? bright : new Vector3(0.7f, 0.7f, 0.7f);
                Set.Pad(shoe, r * 0.045f, up * 0.04f, f * 0.14f, 0.035f, col, 0.6f, 3);
                Set.Pad(shoe + up * 0.05f - f * 0.07f, r * 0.04f, up * 0.05f, f * 0.06f, 0.035f, club, 0.6f, 3);
            }
        }

        void Disc(float y, float inner, float outer, Vector3 col)
        {
            for (int i = 0; i < 48; i++)
            {
                Vector3 P(int k, float r) => new Vector3(r * MathF.Sin(k * MathF.PI / 24), y, r * MathF.Cos(k * MathF.PI / 24));
                Set.Quad(P(i, inner), P(i, outer), P(i + 1, outer), P(i + 1, inner), new Vector4(col, 1), new Vector2(0.95f, 0));
            }
        }

        void Halo(float y, float inner, float outer, Vector3 col, float glow)
        {
            for (int i = 0; i < 48; i++)
            {
                Vector3 P(int k, float r) => new Vector3(r * MathF.Sin(k * MathF.PI / 24), y, r * MathF.Cos(k * MathF.PI / 24));
                Set.Quad(P(i + 1, inner), P(i + 1, outer), P(i, outer), P(i, inner), new Vector4(col, 1), new Vector2(0.5f, glow));
            }
        }
    }
}
