using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The club's own cinema, where film is watched: a wide screen on a black wall, three rising rows of leather chairs, dark
    /// panelled walls with small lamps, and thin lines of the club's colour along the steps. It stands round the same origin
    /// as the court, and only one of the two is ever drawn. The light is worked out here, corner by corner: most of it comes
    /// off the screen.
    /// </summary>
    public sealed class Cinema
    {
        public const int Rows = 3, Across = 5;
        public const float Wide = 4.8f, High = 2.7f, Chair = 0.46f;
        const float Side = 4.7f, Front = -5.62f, Back = 4.35f, Top = 4.1f, Rise = 0.32f, Deep = 1.45f, First = -0.55f;
        public static readonly Vector3 Screen = new Vector3(0, 2.18f, Front + 0.10f);
        /// <summary>Where the staff stand, along the wall by the steps.</summary>
        public static readonly Vector2[] Posts = { new Vector2(3.72f, -3.05f), new Vector2(3.98f, -2.30f), new Vector2(3.72f, -1.62f), new Vector2(-3.85f, -2.75f), new Vector2(-3.95f, -1.90f) };

        public struct Place { public Vector2 At; public float High; public int Row; }
        public readonly List<Place> Places = new List<Place>();
        public readonly Shape Set = new Shape();
        readonly List<Vector3> lamps = new List<Vector3>();

        static float Level(int row) => row * Rise;

        public Cinema(TeamSpec team)
        {
            Vector3 up = Vector3.UnitY, club = Shape.Rgb(team.primary), second = Shape.Rgb(team.secondary);
            if (Shape.Light(club) > 0.6f || Shape.Light(club) < 0.004f) club = Shape.Light(second) > 0.6f ? new Vector3(0.05f, 0.07f, 0.11f) : second;
            // The lines of light want the colour at full strength, however deep the club's own is.
            Vector3 line = club / Math.Max(0.05f, Math.Max(club.X, Math.Max(club.Y, club.Z)));
            Vector3 wall = new Vector3(0.050f, 0.048f, 0.050f), dark = new Vector3(0.012f), carpet = Vector3.Lerp(new Vector3(0.040f, 0.041f, 0.046f), club, 0.10f), panel = new Vector3(0.075f, 0.050f, 0.036f);
            Vector2 paint = Fittings.Of(Fittings.Paint, 0.9f), rug = Fittings.Of(Fittings.Carpet, 0.97f), wood = Fittings.Of(Fittings.Wood, 0.55f), cloth = Fittings.Of(Fittings.Cloth, 0.9f);

            // The floor in steps, each with its riser and a line of light under the edge.
            float from = Front;
            for (int r = 0; r < Rows; r++)
            {
                float to = r == Rows - 1 ? Back : First + (r + 0.5f) * Deep + 0.12f, y = Level(r), a = from;
                Set.Skin(48, (int)((to - a) / 0.18f), (u, v) => new Vector3((2 * u - 1) * Side, y, a + (to - a) * v), (u, v) => carpet, rug, -up * 9);
                if (r > 0)
                {
                    Set.Skin(48, 3, (u, v) => new Vector3((2 * u - 1) * Side, y - Rise * v, a), (u, v) => dark, rug, new Vector3(0, y, a + 5));
                    Set.Slab(new Vector3(0, y - 0.035f, a - 0.006f), new Vector3(2 * Side, 0.012f, 0.012f), line, Fittings.Lamp(0.16f), 0, 9);
                }
                from = to;
                for (int i = 0; i < Across; i++)
                {
                    var at = new Vector2((i - (Across - 1) / 2f) * 1.02f + (r % 2 == 0 ? 0 : 0.22f), First + r * Deep);
                    Places.Add(new Place { At = at, High = y, Row = r });
                    Fittings.Chair(Set, new Vector3(at.X, y, at.Y), -Vector3.UnitZ, -Vector3.UnitX, club * 0.8f);
                }
            }

            // Four walls and a ceiling, black round the screen.
            Set.Skin(40, 20, (u, v) => new Vector3((2 * u - 1) * Side, v * Top, Front), (u, v) => dark, paint, new Vector3(0, 2, Front - 5));
            Set.Skin(40, 20, (u, v) => new Vector3((2 * u - 1) * Side, v * Top, Back), (u, v) => wall, paint, new Vector3(0, 2, Back + 5));
            Set.Skin(40, 40, (u, v) => new Vector3((2 * u - 1) * Side, Top, Front + (Back - Front) * v), (u, v) => dark * 1.4f, paint, up * 50);
            for (int s = -1; s <= 1; s += 2)
            {
                Set.Skin(44, 20, (u, v) => new Vector3(s * Side, v * Top, Front + (Back - Front) * u), (u, v) => wall, paint, new Vector3(s * 50, 2, 0));
                // Cloth panels that swallow the sound, with a wooden post and a small lamp between them.
                const int panels = 5;
                float each = (Back - Front) / panels;
                for (int i = 0; i < panels; i++)
                {
                    float z = Front + (i + 0.5f) * each;
                    Set.Slab(new Vector3(s * (Side - 0.04f), 1.95f, z), new Vector3(0.08f, 3.0f, each - 0.34f), Vector3.Lerp(wall, club, 0.12f) * 0.8f, cloth, 0, 0.3f);
                    if (i == 0) continue;
                    float post = Front + i * each;
                    Set.Slab(new Vector3(s * (Side - 0.05f), Top / 2, post), new Vector3(0.10f, Top, 0.16f), panel, wood, 0, 0.25f);
                    var lamp = new Vector3(s * (Side - 0.13f), 2.35f, post);
                    Set.Slab(lamp, new Vector3(0.05f, 0.26f, 0.07f), new Vector3(1, 0.80f, 0.56f), Fittings.Lamp(0.30f), 0, 9);
                    lamps.Add(lamp + new Vector3(-s * 0.12f, 0, 0));
                }
            }
            // The frame of the screen, the stage below it and the speakers beside it.
            Set.Slab(new Vector3(Screen.X, Screen.Y, Front + 0.045f), new Vector3(Wide + 0.16f, High + 0.16f, 0.08f), dark, Fittings.Of(Fittings.Paint, 0.4f), 0, 0.3f);
            Set.Slab(new Vector3(0, 0.10f, Front + 0.24f), new Vector3(2 * Side - 0.4f, 0.20f, 0.46f), panel * 0.8f, wood, 0, 0.2f);
            Set.Slab(new Vector3(0, 0.205f, Front + 0.475f), new Vector3(2 * Side - 0.4f, 0.010f, 0.010f), line, Fittings.Lamp(0.16f), 0, 9);
            // The window the picture comes from.
            Set.Slab(new Vector3(0, 3.35f, Back - 0.03f), new Vector3(0.62f, 0.34f, 0.05f), dark, Fittings.Of(Fittings.Metal, 0.3f), 0, 0.3f);
            Set.Slab(new Vector3(0, 3.35f, Back - 0.06f), new Vector3(0.16f, 0.12f, 0.01f), new Vector3(0.75f, 0.86f, 1), Fittings.Lamp(0.7f), 0, 9);
            Light(line);
        }

        /// <summary>How much light falls on every corner, and how warm it is.</summary>
        void Light(Vector3 line)
        {
            for (int i = 0; i < Set.P.Count; i++)
            {
                if (Set.Uv[i].Y > 0) continue;
                Vector3 p = Set.P[i], n = Set.N[i];
                // The screen as six patches of light.
                float cool = 0.10f + 0.05f * Math.Max(0, n.Y), warm = 0;
                for (int k = 0; k < 6; k++)
                {
                    Vector3 to = Screen + new Vector3((k % 3 - 1) * Wide / 3, (k / 3 - 0.5f) * High / 2, 0.05f) - p;
                    float d = to.LengthSquared();
                    to /= MathF.Sqrt(d);
                    cool += 1.15f * Math.Max(0, 0.12f + 0.88f * Vector3.Dot(n, to)) * Math.Max(0, -to.Z) / (1.8f + d);
                }
                foreach (var l in lamps)
                {
                    Vector3 to = l - p;
                    float d = to.LengthSquared();
                    warm += 0.13f * Math.Max(0, 0.2f + 0.8f * Vector3.Dot(n, to / MathF.Sqrt(d))) / (0.12f + d);
                }
                float all = cool + warm;
                var c = Set.Col[i];
                Set.Col[i] = new Vector4(c.X, c.Y, c.Z, Math.Min(4, all * 1.7f));
                Set.Uv[i] = new Vector2(Set.Uv[i].X, -0.9f * warm / all);
            }
        }
    }
}
