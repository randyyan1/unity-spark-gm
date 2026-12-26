using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// A locker room, after the ones NBA clubs have. At home the lockers stand in a horseshoe, along three straight walls or
    /// round cut corners, in the wood, paint and carpet that club chose; each is lit from inside, with its player's things
    /// in it and a leather chair in front. Visitors get the plain room every arena keeps for them. It stands round the same
    /// origin as the court, and only one of the two is ever drawn.
    /// The light is worked out beforehand by unity/RoomLight and kept in Resources, one file for each floor plan: after
    /// changing any shape here, run that again. Colours can change freely.
    /// </summary>
    public sealed class LockerRoom
    {
        public enum Plan { Round, Square, Angled }
        public const float Near = -3.3f, High = 3.05f, Tall = 2.5f, Depth = 0.64f, Out = 1.08f;
        const float Step = 17.2f * MathF.PI / 180, Back = 4.36f, Pitch = 1.2f, Far = 3.9f, Full = 2 * MathF.PI;
        /// <summary>Where people come in and go out, on the near wall to the right.</summary>
        public static readonly Vector2 Door = new Vector2(1.95f, -2.95f);
        /// <summary>The light on each corner, by the name of the room: how much, then how warm.</summary>
        public static readonly Dictionary<string, byte[]> Baked = new Dictionary<string, byte[]>();
        /// <summary>Every room there is, in the order they are baked.</summary>
        public static readonly (Plan plan, bool visitors)[] All = { (Plan.Round, false), (Plan.Square, false), (Plan.Angled, false), (Plan.Square, true), (Plan.Angled, true) };
        public static string Name(Plan plan, bool visitors) => "room_light_" + plan.ToString().ToLowerInvariant() + (visitors ? "_visitors" : "");

        public struct Stall { public Vector2 Seat; public float Yaw; public Vector3 Wall; }
        public readonly List<Stall> Stalls = new List<Stall>();
        public readonly Shape Set = new Shape(), Words = new Shape();
        public readonly Plan Kind;
        public readonly bool Visitors;
        /// <summary>The plain light panels in a visitors' room.</summary>
        public static readonly Vector2[] Panels = { new Vector2(-1.5f, -1.4f), new Vector2(1.5f, -1.4f), new Vector2(-1.5f, 0.6f), new Vector2(1.5f, 0.6f), new Vector2(-1.5f, 2.6f), new Vector2(1.5f, 2.6f) };

        static readonly Vector3 Dark = new Vector3(0.020f, 0.019f, 0.019f), Steel = new Vector3(0.34f, 0.35f, 0.37f);
        // timber, oak, black ash, smoked oak and cherry.
        static readonly Vector3[] Woods = { new Vector3(0.118f, 0.064f, 0.036f), new Vector3(0.262f, 0.176f, 0.104f), new Vector3(0.040f, 0.036f, 0.034f), new Vector3(0.108f, 0.086f, 0.068f), new Vector3(0.150f, 0.062f, 0.034f) };
        static readonly Vector3[] Carpets = { new Vector3(0.034f, 0.035f, 0.039f), new Vector3(0.060f, 0.060f, 0.063f), new Vector3(0.024f, 0.027f, 0.036f), new Vector3(0.052f, 0.047f, 0.042f) };
        Vector3 timber, carpet;
        Vector2 finish;                     // what the lockers are made of

        static uint Luck(string name)
        {
            uint h = 1877;       // chosen so the league's thirty rooms are spread evenly
            foreach (char c in name ?? "") h = (h ^ c) * 16777619;
            return h ^ h >> 13;
        }
        /// <summary>The floor plan of a club's own room. Always the same one for the same club.</summary>
        public static Plan PlanOf(TeamSpec club) => (Plan)(Luck(club.shortName) % 3);

        /// <param name="host">Whose arena it is. When that is not the team itself, this is the visitors' room there.</param>
        public LockerRoom(TeamSpec team, TeamSpec host, IReadOnlyList<Agent> squad, Letters letters)
        {
            Visitors = team != host;
            Kind = Visitors ? (PlanOf(host) == Plan.Square ? Plan.Angled : Plan.Square) : PlanOf(team);
            Build(team, host, squad, letters);
        }
        /// <summary>One room of the list, for working out its light.</summary>
        public LockerRoom(Plan plan, bool visitors, TeamSpec team, Letters letters)
        {
            Kind = plan;
            Visitors = visitors;
            Build(team, team, new List<Agent>(), letters);
        }

        void Build(TeamSpec team, TeamSpec host, IReadOnlyList<Agent> squad, Letters letters)
        {
            Vector3 a = Shape.Rgb(team.primary), b = Shape.Rgb(team.secondary);
            // The brighter of the two for lettering, the deeper for cloth.
            Vector3 bright = Shape.Light(a) > Shape.Light(b) ? a : b;
            if (Shape.Light(bright) < 0.12f) bright = Vector3.Lerp(bright, Vector3.One, 0.5f);
            Vector3 club = Shape.Light(a) > 0.6f || Shape.Light(a) < 0.004f ? Shape.Light(b) > 0.6f ? new Vector3(0.05f, 0.06f, 0.08f) : b : a;
            uint luck = Luck(host.shortName);
            timber = Visitors ? (luck % 2 == 0 ? new Vector3(0.150f, 0.155f, 0.165f) : new Vector3(0.200f, 0.190f, 0.172f)) : Woods[luck / 3 % 5];
            carpet = Visitors ? Carpets[1] : Carpets[luck / 15 % 4];
            finish = Visitors ? Fittings.Of(Fittings.Paint, 0.5f) : Fittings.Of(Fittings.Wood, 0.45f);

            Lay();
            Shell(club, bright, team, host, letters);
            for (int i = 0; i < Stalls.Count; i++) Fit(Stalls[i], i, i < squad.Count ? squad[i] : null, club, bright, team, letters);
            Light();
        }

        // ---- the floor plan ---------------------------------------------------------

        /// <summary>A straight run of lockers: where its back starts, which way it runs, and how many. The room is to the right of it.</summary>
        struct Row { public Vector2 From, Along; public int Many; public Vector2 In => new Vector2(Along.Y, -Along.X); }
        const float Corner = 0.27f, Half = 0.70710678f;
        static readonly Row[] Square =
        {
            new Row { From = new Vector2(-4.6f, -2.05f), Along = new Vector2(0, 1), Many = 4 },
            new Row { From = new Vector2(-3.6f, Far), Along = new Vector2(1, 0), Many = 6 },
            new Row { From = new Vector2(4.6f, 2.75f), Along = new Vector2(0, -1), Many = 4 }
        };
        static readonly Row[] Angled = Cut();
        static Row[] Cut()
        {
            Vector2 c = new Vector2(2.4f + Corner, Far), way = new Vector2(Half, -Half), d = c + way * (2 * Pitch + 2 * Corner);
            Row right = new Row { From = c + way * Corner, Along = way, Many = 2 }, side = new Row { From = d + new Vector2(0, -Corner), Along = new Vector2(0, -1), Many = 3 };
            Row Other(Row r) { Vector2 end = r.From + r.Along * (r.Many * Pitch); return new Row { From = new Vector2(-end.X, end.Y), Along = new Vector2(r.Along.X, -r.Along.Y), Many = r.Many }; }
            return new[] { Other(side), Other(right), new Row { From = new Vector2(-2.4f, Far), Along = new Vector2(1, 0), Many = 4 }, right, side };
        }
        /// <summary>The walls behind them, from the near wall on the left round to the near wall on the right.</summary>
        Vector2[] Walls()
        {
            const float gap = 0.06f;
            if (Kind == Plan.Square) return new[] { new Vector2(-4.6f - gap, Near), new Vector2(-4.6f - gap, Far + gap), new Vector2(4.6f + gap, Far + gap), new Vector2(4.6f + gap, Near) };
            Vector2 c = new Vector2(2.4f + Corner + gap * 0.42f, Far + gap), d = c + new Vector2(Half, -Half) * (2 * Pitch + 2 * Corner + gap * 0.83f);
            return new[] { new Vector2(-d.X, Near), new Vector2(-d.X, d.Y), new Vector2(-c.X, c.Y), c, d, new Vector2(d.X, Near) };
        }

        static Vector3 Flat(Vector2 v, float y = 0) => new Vector3(v.X, y, v.Y);

        /// <summary>Puts the lockers along the walls, from left to right, then counts them out from the middle: the best five sit where the coach looks.</summary>
        void Lay()
        {
            var line = new List<Stall>();
            if (Kind == Plan.Round)
            {
                for (int i = 0; i < 14; i++) { float turn = (i - 6.5f) * Step; line.Add(new Stall { Wall = Round(turn, Back, 0), Yaw = turn + MathF.PI }); }
                for (int i = 0; i <= 14; i++) Column(Round((i - 7) * Step, Back, 0), (i - 7) * Step + MathF.PI);
            }
            else
            {
                var rows = Kind == Plan.Square ? Square : Angled;
                for (int k = 0; k < rows.Length; k++)
                {
                    var w = rows[k];
                    float yaw = MathF.Atan2(w.In.X, w.In.Y);
                    for (int i = 0; i < w.Many; i++) line.Add(new Stall { Wall = Flat(w.From + w.Along * ((i + 0.5f) * Pitch)), Yaw = yaw });
                    for (int i = 0; i <= w.Many; i++) Column(Flat(w.From + w.Along * (i * Pitch)), yaw);
                    if (k == 0) continue;
                    // A panel across the corner between two runs.
                    var v = rows[k - 1];
                    Vector2 a = v.From + v.Along * (v.Many * Pitch) + v.In * (Depth - 0.03f), b = w.From + w.In * (Depth - 0.03f);
                    if (Vector2.Distance(a, b) < 0.06f) continue;
                    Set.Skin(6, 18, (x, y) => Flat(Vector2.Lerp(a, b, x), y * (Tall + 0.02f)), (x, y) => timber * 0.9f, finish, Flat((a + b) * 0.7f, 1.2f));
                }
            }
            for (int i = 0; i < 14; i++)
            {
                var s = line[i % 2 == 0 ? 7 + i / 2 : 6 - i / 2];
                s.Seat = new Vector2(s.Wall.X, s.Wall.Z) + new Vector2(MathF.Sin(s.Yaw), MathF.Cos(s.Yaw)) * Out;
                Stalls.Add(s);
            }
        }

        void Light()
        {
            if (!Baked.TryGetValue(Name(Kind, Visitors), out var baked) || baked.Length != Set.P.Count * 2) return;
            for (int i = 0; i < Set.P.Count; i++)
            {
                float v = baked[i * 2] / 255f;
                var c = Set.Col[i];
                Set.Col[i] = new Vector4(c.X, c.Y, c.Z, v * v * 4);
                if (Set.Uv[i].Y <= 0) Set.Uv[i] = new Vector2(Set.Uv[i].X, -baked[i * 2 + 1] / 255f);
            }
        }

        static Vector3 Round(float turn, float radius, float y) => new Vector3(MathF.Sin(turn) * radius, y, MathF.Cos(turn) * radius);

        /// <summary>The outline marks and overhead things follow: how far out from the middle, this way round, for a reach of one.</summary>
        float Outline(float turn)
        {
            if (Kind == Plan.Round) return 1;
            float side = Kind == Plan.Square ? MathF.PI / 2 : MathF.PI / 4, off = turn % side;
            if (off > side / 2) off -= side;
            return 1 / MathF.Cos(off);
        }
        Vector3 Mark(float u, float reach, float y) => Round(u * Full, reach * Outline(u * Full), y);

        void Shell(Vector3 club, Vector3 bright, TeamSpec team, TeamSpec host, Letters letters)
        {
            Vector3 up = Vector3.UnitY, wall = Visitors ? new Vector3(0.24f, 0.235f, 0.225f) : new Vector3(0.060f, 0.058f, 0.057f), above = Visitors ? new Vector3(0.30f, 0.30f, 0.29f) : new Vector3(0.022f, 0.021f, 0.021f);
            const float Open = 139 * MathF.PI / 180;
            var painted = Fittings.Of(Fittings.Paint, 0.9f);
            var wood = finish;
            Vector3 mark = Vector3.Lerp(carpet, club, 0.42f);
            float half = 3.1f;
            var walls = Kind == Plan.Round ? null : Walls();
            if (Kind == Plan.Round)
            {
                Set.Skin(100, 40, (u, v) => Round(u * Full, v * 4.5f, 0), (u, v) => v * 4.5f < 1.40f ? mark : v * 4.5f < 1.52f ? Vector3.Lerp(carpet, bright, 0.3f) : carpet, Fittings.Of(Fittings.Carpet, 0.97f), -up);
                Set.Skin(100, 34, (u, v) => Round(u * Full, v * 4.5f, High), (u, v) => above, painted, up * 9);
                Set.Skin(110, 22, (u, v) => Round((2 * u - 1) * Open, 4.42f, v * High), (u, v) => wall, painted, new Vector3(0, 1.5f, 60));
                for (int i = Set.P.Count - 111 * 23; i < Set.P.Count; i++) Set.N[i] = -Vector3.Normalize(new Vector3(Set.P[i].X, 0, Set.P[i].Z));
            }
            else
            {
                half = walls[walls.Length - 1].X;
                float low = Near - 1.4f, deep = Far + 0.06f - low;
                Set.Skin(70, 64, (u, v) => new Vector3((2 * u - 1) * half, 0, low + v * deep), (u, v) => carpet, Fittings.Of(Fittings.Carpet, 0.97f), -up);
                Set.Skin(60, 54, (u, v) => new Vector3((2 * u - 1) * half, High, low + v * deep), (u, v) => above, painted, up * 9);
                for (int k = 1; k < walls.Length; k++)
                {
                    Vector2 a = walls[k - 1], b = walls[k];
                    Set.Skin((int)(Vector2.Distance(a, b) / 0.16f), 22, (u, v) => Flat(Vector2.Lerp(a, b, u), v * High), (u, v) => wall, painted, Flat((a + b) * 3, 1.5f));
                }
                if (!Visitors)
                {
                    // The club's own ground in the middle, in the shape of the room.
                    Set.Skin(112, 14, (u, v) => Mark(u, v * 1.42f, 0.003f), (u, v) => mark, Fittings.Of(Fittings.Carpet, 0.97f), -up);
                    Set.Skin(112, 2, (u, v) => Mark(u, 1.42f + v * 0.11f, 0.003f), (u, v) => Vector3.Lerp(carpet, bright, 0.3f), Fittings.Of(Fittings.Carpet, 0.97f), -up);
                }
            }
            if (!Visitors) letters.Write(Words, team.shortName, new Vector3(0, 0.008f, -0.30f), Vector3.UnitX, Vector3.UnitZ, 0.60f, new Vector4(bright * 0.42f, 0.9f), 0.5f, 2.2f);
            // Narrow upright battens over the lockers, so the wall there is not one bare band.
            if (!Visitors)
            {
                void Batten(Vector3 at, float yaw) => Set.Slab(at + up * ((High + Tall) / 2 + 0.02f), new Vector3(0.040f, High - Tall - 0.04f, 0.035f), timber * 0.9f, wood, yaw, 0.2f);
                if (Kind == Plan.Round) for (int i = 0; i < 170; i++) { float turn = (2 * (i + 0.5f) / 170 - 1) * 7 * Step; Batten(Round(turn, 4.40f, 0), turn); }
                else for (int k = 1; k < walls.Length; k++)
                {
                    Vector2 a = walls[k - 1], b = walls[k], along = Vector2.Normalize(b - a), inward = new Vector2(along.Y, -along.X) * 0.02f;
                    int many = (int)(Vector2.Distance(a, b) / 0.122f);
                    for (int i = 0; i < many; i++) Batten(Flat(Vector2.Lerp(a, b, (i + 0.5f) / many) + inward), MathF.Atan2(inward.X, inward.Y));
                }
            }

            // The near wall, with the doorway and a corridor behind it.
            float left = Door.X - 0.55f, right = Door.X + 0.55f;
            Set.Slab(new Vector3((left - half) / 2, High / 2, Near - 0.06f), new Vector3(left + half, High, 0.12f), wall, painted, 0, 0.2f);
            Set.Slab(new Vector3((right + half) / 2, High / 2, Near - 0.06f), new Vector3(half - right, High, 0.12f), wall, painted, 0, 0.2f);
            Set.Slab(new Vector3(Door.X, (High + 2.3f) / 2, Near - 0.06f), new Vector3(1.1f, High - 2.3f, 0.12f), wall, painted, 0, 0.2f);
            Set.Slab(new Vector3(Door.X, 1.15f, Near - 1.35f), new Vector3(1.9f, 2.4f, 0.05f), new Vector3(0.24f, 0.23f, 0.215f), painted, 0, 0.2f);
            for (int s = -1; s <= 1; s += 2) Set.Slab(new Vector3(Door.X + s * 0.60f, 1.17f, Near + 0.01f), new Vector3(0.11f, 2.36f, 0.07f), timber, wood);
            Set.Slab(new Vector3(Door.X, 2.38f, Near + 0.01f), new Vector3(1.31f, 0.11f, 0.07f), timber, wood);

            Overhead(club, team, letters);

            // The screen the film runs on, and the board beside it.
            Vector3 back = new Vector3(0.05f, 1.72f, Near);
            Set.Slab(back + new Vector3(0, 0, 0.03f), new Vector3(2.1f, 1.2f, 0.05f), new Vector3(0.012f), Fittings.Of(Fittings.Paint, 0.2f));
            Set.Box(back + new Vector3(0, 0, 0.057f), new Vector3(2.05f, 1.15f, 0.006f), Vector3.Lerp(club, new Vector3(0.02f), 0.6f), 0.3f, 0.2f);
            letters.Write(Words, Visitors ? "Visitors" : team.name, back + new Vector3(0, 0.05f, 0.066f), -Vector3.UnitX, up, 0.15f, new Vector4(1, 1, 1, 0.95f), 0.5f, 1.8f);
            Vector3 board = new Vector3(-1.95f, 1.6f, Near);
            Set.Slab(board + new Vector3(0, 0, 0.02f), new Vector3(1.4f, 1.0f, 0.035f), Steel * 0.7f, Fittings.Of(Fittings.Metal, 0.4f));
            Set.Slab(board + new Vector3(0, 0, 0.04f), new Vector3(1.34f, 0.94f, 0.008f), new Vector3(0.72f, 0.73f, 0.74f), Fittings.Of(Fittings.Paint, 0.25f));
            // Half a court and a play on it.
            Vector4 pen = new Vector4(0.03f, 0.05f, 0.12f, 0.9f), red = new Vector4(0.45f, 0.03f, 0.03f, 0.9f);
            foreach (var (x, y, m) in new[] { (-0.45f, 0.1f, "X"), (-0.2f, -0.2f, "O"), (0.05f, 0.2f, "X"), (0.3f, -0.1f, "O"), (0.48f, 0.25f, "O") })
                letters.Write(Words, m, board + new Vector3(-x, y, 0.05f), -Vector3.UnitX, up, 0.085f, m == "X" ? red : pen);
        }

        /// <summary>
        /// At home the club's mark on a lit panel, wood round it that fits the plan, and a lamp over every chair. Visitors get
        /// tiles and plain panels.
        /// </summary>
        void Overhead(Vector3 club, TeamSpec team, Letters letters)
        {
            Vector3 up = Vector3.UnitY;
            var wood = finish;
            if (Visitors)
            {
                foreach (var p in Panels)
                {
                    Set.Slab(Flat(p, High - 0.012f), new Vector3(0.70f, 0.03f, 1.30f), new Vector3(0.45f), Fittings.Of(Fittings.Paint, 0.5f));
                    Set.Skin(4, 6, (u, v) => new Vector3(p.X + (u - 0.5f) * 0.60f, High - 0.030f, p.Y + (v - 0.5f) * 1.20f), (u, v) => new Vector3(1, 0.98f, 0.94f), Fittings.Lamp(0.36f), up * 9);
                }
                for (int i = -7; i <= 7; i++) Set.Slab(new Vector3(i * 0.6f, High - 0.004f, 0.3f), new Vector3(0.022f, 0.008f, 7.2f), new Vector3(0.36f), Fittings.Of(Fittings.Paint, 0.6f), 0, 0.6f);
                for (int i = -5; i <= 6; i++) Set.Slab(new Vector3(0, High - 0.004f, i * 0.6f), new Vector3(9.2f, 0.008f, 0.022f), new Vector3(0.36f), Fittings.Of(Fittings.Paint, 0.6f), 0, 0.6f);
                return;
            }
            Set.Skin(56, 4, (u, v) => Mark(u, v * 1.10f, High - 0.05f), (u, v) => new Vector3(1, 0.93f, 0.84f), Fittings.Lamp(0.34f), up * 9);
            Set.Skin(56, 6, (u, v) => { float b = v * Full; return Mark(u, 1.15f + 0.05f * MathF.Cos(b), High - 0.06f + 0.05f * MathF.Sin(b)); }, (u, v) => Vector3.Lerp(Dark, club, 0.5f), Fittings.Of(Fittings.Metal, 0.35f), new Vector3(0, High, 0));
            letters.Write(Words, team.shortName, new Vector3(0, High - 0.06f, 0.26f), Vector3.UnitX, -Vector3.UnitZ, 0.52f, new Vector4(club * 0.8f, 0.95f), 0.5f, 1.7f);
            if (Kind == Plan.Round) for (int i = 0; i < 64; i++) Set.Slab(Round(i * Full / 64, 2.02f, High - 0.13f), new Vector3(0.035f, 0.17f, 1.25f), timber * 1.15f, wood, i * Full / 64, 0.42f);
            else if (Kind == Plan.Square)
                // Straight blades from wall to wall, stopping short of the panel.
                for (int i = 0; i < 34; i++)
                {
                    float x = (i - 16.5f) * 0.172f;
                    for (int e = -1; e <= 1; e += 2)
                    {
                        float from = Math.Abs(x) < 1.30f ? 1.30f : 0, to = e < 0 ? 2.5f : 2.7f;
                        Set.Slab(new Vector3(x, High - 0.13f, e * (from + to) / 2), new Vector3(0.035f, 0.17f, to - from), timber * 1.15f, wood, 0, 0.42f);
                    }
                }
            else
                // Three rings in the shape of the room, one inside the other, with a line of light in the last.
                for (int k = 0; k < 3; k++)
                    for (int i = 0; i < 8; i++)
                    {
                        float reach = 1.52f + k * 0.42f, turn = i * Full / 8, wide = 2 * reach * MathF.Tan(MathF.PI / 8);
                        Set.Slab(Round(turn, reach, High - 0.10f), new Vector3(wide + 0.05f, 0.20f, 0.11f), timber * 1.15f, wood, turn, 0.3f);
                        if (k == 2) Set.Slab(Round(turn, reach + 0.10f, High - 0.02f), new Vector3(wide + 0.08f, 0.02f, 0.03f), new Vector3(1, 0.90f, 0.76f), Fittings.Lamp(0.42f), turn, 0.5f);
                    }
            foreach (var s in Stalls)
            {
                Vector3 at = Flat(s.Seat + new Vector2(MathF.Sin(s.Yaw), MathF.Cos(s.Yaw)) * 0.30f, High - 0.004f);
                Set.Skin(16, 2, (u, v) => at + new Vector3(MathF.Cos(u * Full), 0, MathF.Sin(u * Full)) * (0.052f * v), (u, v) => new Vector3(1, 0.90f, 0.76f), Fittings.Lamp(0.8f), at + up);
                Set.Skin(16, 3, (u, v) => at + new Vector3(MathF.Cos(u * Full), 0, MathF.Sin(u * Full)) * (0.052f + 0.02f * v) - up * (0.012f * MathF.Sin(v * MathF.PI)), (u, v) => Steel * 0.5f, Fittings.Of(Fittings.Metal, 0.4f), at + up);
            }
        }

        /// <summary>The post between two lockers and the partition behind it.</summary>
        void Column(Vector3 back, float yaw)
        {
            Vector3 f = new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw)), r = new Vector3(-f.Z, 0, f.X);
            Set.Slab(back + f * (Depth / 2) + Vector3.UnitY * (Tall / 2), new Vector3(0.045f, Tall, Depth), timber * 0.8f, finish, yaw);
            // A rounded front edge.
            Set.Skin(8, 18, (u, v) => { float a = (u - 0.5f) * MathF.PI; return back + f * (Depth - 0.02f + 0.045f * MathF.Cos(a)) + Vector3.UnitY * (v * Tall) + r * (0.062f * MathF.Sin(a)); }, (u, v) => timber * 1.1f, finish, back + Vector3.UnitY * (Tall / 2));
        }

        /// <summary>One locker and what its player keeps in it, with the chair in front.</summary>
        void Fit(Stall s, int place, Agent who, Vector3 club, Vector3 bright, TeamSpec team, Letters letters)
        {
            Vector3 f = new Vector3(MathF.Sin(s.Yaw), 0, MathF.Cos(s.Yaw)), up = Vector3.UnitY, r = Vector3.Cross(up, -f), wall = s.Wall;
            float wide = Kind == Plan.Round ? 1.31f : Pitch;
            Vector3 At(float x, float y, float z) => wall + r * x + up * y + f * z;
            var wood = finish;
            void Board(float x, float y, float z, float w, float h, float d, Vector3 col, Vector2 uv, float cell = 0.16f) => Set.Slab(At(x, y, z), new Vector3(w, h, d), col, uv, s.Yaw, cell);
            Set.Skin(12, 20, (u, v) => At((2 * u - 1) * wide / 2, v * Tall, 0.01f), (u, v) => timber, wood, wall - f * 5);
            // Drawers under a ledge, a shelf above the rail, and the name across the top. Visitors get a bench and a name card.
            Board(0, 0.355f, 0.34f, 1.15f, 0.03f, 0.60f, timber * 1.2f, wood);
            Board(0, 1.80f, 0.29f, 1.15f, 0.028f, 0.55f, timber, wood);
            if (Visitors) Board(0, 2.38f, 0.34f, 1.13f, 0.26f, 0.60f, timber * 0.9f, wood);
            else
            {
                Board(0, 0.17f, 0.33f, 1.13f, 0.34f, 0.54f, timber * 0.95f, wood);
                for (int e = -1; e <= 1; e += 2)
                {
                    Board(e * 0.265f, 0.18f, 0.605f, 0.50f, 0.27f, 0.018f, timber * 1.1f, wood);
                    Set.Tube(At(e * 0.265f - 0.07f, 0.27f, 0.63f), At(e * 0.265f + 0.07f, 0.27f, 0.63f), 0.006f, Steel, Fittings.Metal + 0.25f);
                }
                Board(0, 2.33f, 0.33f, 1.13f, 0.34f, 0.60f, Dark * 1.3f, Fittings.Of(Fittings.Paint, 0.35f));
                // Thin lines of warm light: under the name and under the shelf.
                Board(0, 2.156f, 0.60f, 1.06f, 0.008f, 0.012f, new Vector3(1, 0.86f, 0.66f), Fittings.Lamp(0.42f), 9);
                Board(0, 1.782f, 0.53f, 1.06f, 0.008f, 0.012f, new Vector3(1, 0.86f, 0.66f), Fittings.Lamp(0.42f), 9);
            }
            Board(0, Tall + 0.02f, 0.31f, wide - 0.01f, 0.04f, 0.70f, timber * 0.8f, wood);
            Set.Tube(At(-0.56f, 1.70f, 0.27f), At(0.56f, 1.70f, 0.27f), 0.011f, Steel, Fittings.Metal + 0.25f, 10);

            float seed = place * 1.7f;
            Vector3 cloth = club * 0.72f + new Vector3(0.006f), white = new Vector3(0.62f, 0.62f, 0.61f), black = new Vector3(0.016f, 0.016f, 0.018f);
            int k = who == null ? place : who.Spec.number;
            float side = place % 3 == 1 ? -1 : 1;
            Vector3 hook = At(-0.20f * side, 1.70f, 0.27f);
            Fittings.Jersey(Set, hook, f, r, seed, cloth, bright * 0.8f);
            // Turned a little on the rail, as things on hangers are.
            Vector3 tf = Vector3.Normalize(f + r * (0.25f * side));
            Fittings.Jacket(Set, At(0.33f * side, 1.70f, 0.25f), tf, Vector3.Cross(up, -tf), seed + 2, place % 4 == 2 ? new Vector3(0.040f, 0.041f, 0.045f) : black, club);
            for (int q = 0; q < (Visitors ? 1 : 2); q++)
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

            if (!Visitors) letters.Write(Words, team.shortName, new Vector3(s.Seat.X, 1.01f, s.Seat.Y) - f * 0.268f, r, up, 0.045f, new Vector4(bright * 0.4f, 0.9f), 0.5f, 0.2f);
            if (Visitors) Board(0, 2.375f, 0.641f, 0.86f, 0.15f, 0.004f, new Vector3(0.62f, 0.62f, 0.60f), Fittings.Of(Fittings.Paint, 0.6f), 0.5f);
            if (who == null) return;
            Vector4 ink = new Vector4(0.86f, 0.85f, 0.82f, 1);
            // Number and name read as one line, centred on the plate.
            string number = k.ToString();
            float big = Visitors ? 0.075f : 0.105f, small = Visitors ? 0.055f : 0.072f, gap = 0.055f, first = letters.Measure(number) * big;
            float name = Math.Min(letters.Measure(Letters.Plain(who.Last)) * small, 0.98f - first - gap), start = -(first + gap + name) / 2, mid = Visitors ? 2.375f : 2.335f, z = 0.636f + (Visitors ? 0.01f : 0);
            if (Visitors) ink = new Vector4(0.03f, 0.03f, 0.035f, 1);
            letters.Write(Words, number, At(start, mid - big / 2, z), r, up, big, Visitors ? ink : new Vector4(Vector3.Lerp(bright, Vector3.One, 0.25f), 1), 0);
            letters.Write(Words, who.Last, At(start + first + gap, mid - small / 2, z), r, up, small, ink, 0, name + 0.001f);
            // Printed on the cloth, so it is no brighter than the cloth is lit.
            Vector4 print = new Vector4(bright * 0.62f, 0.96f);
            letters.Write(Words, who.Last, hook + f * 0.077f - up * 0.315f, r, up, 0.046f, print, 0.5f, 0.31f);
            letters.Write(Words, number, hook + f * 0.080f - up * 0.60f, r, up, 0.215f, print, 0.5f, 0.33f);
        }
    }
}
