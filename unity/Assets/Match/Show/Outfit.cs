using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>A dressed person ready to draw: one mesh for body and clothes, one for hair.</summary>
    public sealed class PersonMesh
    {
        public readonly List<Vector3> P = new List<Vector3>(), N = new List<Vector3>();
        public readonly List<Vector2> Uv = new List<Vector2>();
        public readonly List<Vector4> Bone = new List<Vector4>(), Weight = new List<Vector4>(), Part = new List<Vector4>();
        public readonly List<int> T = new List<int>();
    }

    /// <summary>Colours in linear light, and everything else that makes one person's look.</summary>
    public sealed class Outfit
    {
        public Vector3 Skin = Vector3.One, Hair, Kit = Vector3.One, Trim, Shoe = Vector3.One;
        /// <summary>How clearly muscles and tendons show.</summary>
        public float Muscle = 1;
        public string SkinTex = "skin_mid", HairMesh = "", OldTex, EyeTex;
        public Vector4 Age, Style;          // lines, grey, grey beard, contrast; curl, rows, comb, beard curl
        public Person Who;                  // null for the plain bodies
        public float Beard, Sleeve, Scalp, Bands;      // bands: 1 left wrist, 2 right, 3 both
        public bool Headband, Suit;
        public string Wear;                 // for a suit on a person of their own: suit, shirt or zip
        public bool Open;                   // the suit's shirt without a tie
        public Vector4[] Worn = new Vector4[4];         // sleeves and tights, see Gear.Reach
        public Vector3 GearTint, LegTint;
        public int Build;
        public byte[] Print;                // 1024 square RGBA, name and number
        public Vector4 Cut;                 // collar, side panels, logo on the shorts; see Kits.Cut
        public string Club;
        public string ShoeTex;              // null for the plain pair
        public Vector3 ShoeAccent, ShoeSole = new Vector3(0.72f), Sock = new Vector3(0.72f);
        public float ShoeCut;               // how far up the sock the shoe's knit collar runs, as a place on its picture
        public Vector3 Second;              // the club's second colour
        public const int PrintSize = 1024;

        static readonly Dictionary<string, string> hairOf = new Dictionary<string, string>
        {
            ["buzz"] = "", ["bald"] = "", ["fade"] = "short04", ["hightop"] = "short04", ["afro"] = "afro01", ["curls"] = "short01", ["dreads"] = "braid01", ["braids"] = "braid01", ["swept"] = "short02"
        };

        static Vector3 S(string hex, string other) { try { return Shape.Rgb(string.IsNullOrEmpty(hex) ? other : hex); } catch (FormatException) { return Shape.Rgb(other); } }
        static Vector3 ToSrgb(Vector3 c)
        {
            float F(float x) => x <= 0.0031308f ? x * 12.92f : 1.055f * MathF.Pow(x, 1 / 2.4f) - 0.055f;
            return new Vector3(F(c.X), F(c.Y), F(c.Z));
        }
        static float Far(Vector3 a, Vector3 b) => Vector3.Distance(ToSrgb(a), ToSrgb(b));

        // Average colour of each skin picture, so a tint can land on the shade the front office chose.
        static readonly (string name, Vector3 mean)[] skins = { ("skin_dark", new Vector3(0.115f, 0.050f, 0.027f)), ("skin_mid", new Vector3(0.40f, 0.235f, 0.15f)), ("skin_light", new Vector3(0.52f, 0.31f, 0.22f)) };

        public void Face(LookSpec look)
        {
            look = look ?? new LookSpec();
            var want = S(look.skin, "#8d5a3b");
            float l = Shape.Light(want);
            var pick = l < 0.15f ? skins[0] : l < 0.3f ? skins[1] : skins[2];
            SkinTex = pick.name;
            Vector3 t = want / pick.mean;
            float k = Math.Max(0.55f, Math.Min(1.7f, Shape.Light(want) / Shape.Light(pick.mean)));
            // Mostly brightness, a little hue: the pictures already have real skin's colour.
            Skin = Vector3.Lerp(new Vector3(k), Vector3.Clamp(t, new Vector3(0.5f), new Vector3(1.8f)), 0.35f) * (l < 0.3f ? 1 : 0.62f);
            Hair = S(look.hair, "#14100e") * 0.8f + new Vector3(0.004f);
            HairMesh = hairOf.TryGetValue(look.hairstyle ?? "", out var h) ? h : "short04";
            Scalp = look.hairstyle == "bald" ? 0 : HairMesh == "" ? 0.85f : 0.6f;
            Beard = look.beard ? 0.9f : 0.12f;
            Headband = look.headband;
            Sleeve = look.sleeve ? 1 : 0;
        }

        /// <summary>Gives the outfit to a person with a body and face of their own.</summary>
        public Outfit As(Person who)
        {
            Who = who;
            if (who != null && Suit) { Cloth(who.Look); who.Wear = Wear; }
            if (who != null) Likeness.Colours(this, who.Look);
            return this;
        }

        /// <summary>Home in white, away in their colours, with print that reads against the cloth.</summary>
        public static void Colours(TeamSpec team, bool home, out Vector3 kit, out Vector3 trim, out Vector3 print, out Vector3 edge)
        {
            Vector3 a = S(team.primary, "#1f5fae"), b = S(team.secondary, "#ffffff"), white = new Vector3(0.86f), black = new Vector3(0.012f);
            kit = home ? white : a;
            trim = home ? a : Far(b, a) > 0.35f ? b : white;
            print = home ? a : trim;
            if (Far(print, kit) < 0.45f) print = Shape.Light(kit) > 0.25f ? black : white;
            edge = home ? (Far(b, kit) > 0.3f && Far(b, print) > 0.3f ? b : print) : Shape.Light(print) < 0.6f ? white : print;
            if (!home && Far(edge, kit) < 0.2f) edge = print;
        }

        public static Outfit For(PlayerSpec p, TeamSpec team, bool home, int build, Letters letters)
        {
            var o = new Outfit { Build = build };
            o.Face(p.look);
            Colours(team, home, out o.Kit, out o.Trim, out var print, out var edge);
            int luck = p.number * 7 + (p.last ?? "").Length;
            o.Bands = luck % 5 == 0 ? 3 : luck % 5 == 1 ? 1 : luck % 5 == 2 ? 2 : 0;
            // Most wear white or black with a touch of the club's colour, some go all in.
            int taste = (p.number * 13 + (p.last ?? "").Length * 5) % 10;
            o.Shoe = taste < 4 ? new Vector3(0.72f) : taste < 7 ? new Vector3(0.012f) : home ? o.Trim : o.Kit;
            int n = PrintSize;
            var t = new byte[n * n * 4];
            Vector3 ink = ToSrgb(print), rim = ToSrgb(edge);
            o.Club = team.id;
            o.Second = S(team.secondary, "#ffffff");
            o.Lace(p.look?.shoe, S(team.primary, "#1f5fae"));
            o.Print = t;
            if (Kits.Loaded != null)
            {
                o.Cut = Kits.Loaded.Cut(team.id);
                Kits.Loaded.Letter(t, n, team, p.number.ToString(), p.last, ink, rim);
                return o;
            }
            // The left half is the chest and the right half the back; the picture is wider per metre than it is tall.
            const float squeeze = 0.73f;
            // Sizes are for a picture 512 wide.
            float big = n / 512f;
            void Text(string s, float u, float v, float cap, float fit, float fat)
            {
                if (fat > 0) letters.Paint(t, n, n, s, u * n, v * n, cap * big, squeeze, rim, fit * big, fat * big);
                letters.Paint(t, n, n, s, u * n, v * n, cap * big, squeeze, ink, fit * big);
            }
            Text(team.Chest, 0.25f, 0.62f, 52, 150, 0);
            Text(p.number.ToString(), 0.25f, 0.36f, 104, 140, 4);
            Text(p.last, 0.75f, 0.765f, 40, 178, 0);
            Text(p.number.ToString(), 0.75f, 0.38f, 158, 176, 5);
            return o;
        }

        /// <summary>The print of a dancer's top: only the club, small, high on the chest.</summary>
        public static byte[] Chest(TeamSpec team, Letters letters)
        {
            Colours(team, false, out _, out _, out var print, out var edge);
            var t = new byte[PrintSize * PrintSize * 4];
            if (Kits.Loaded != null) { Kits.Loaded.Name(t, PrintSize, team, ToSrgb(print), ToSrgb(edge)); return t; }
            letters.Paint(t, PrintSize, PrintSize, team.Chest, 0.25f * PrintSize, 0.70f * PrintSize, 104, 0.73f, ToSrgb(print), 330);
            return t;
        }

        /// <summary>Puts on the pair the player chose: src/core/shoes.js.</summary>
        void Lace(ShoeSpec s, Vector3 team)
        {
            ShoeAccent = Trim;
            if (s == null || string.IsNullOrEmpty(s.model) || s.colours == null || s.colours.Length < 3) return;
            Vector3 Of(string c) => c == "white" ? new Vector3(0.72f) : c == "black" ? new Vector3(0.012f) : c == "gum" ? new Vector3(0.42f, 0.21f, 0.09f) : c == "team" ? team : c == "second" ? Second : S(c, "#ffffff");
            ShoeTex = "people_shoe_" + s.look;
            Shoe = Of(s.colours[0]);
            ShoeAccent = Of(s.colours[1]);
            ShoeSole = Of(s.colours[2]);
            Sock = Of(s.sock);
            ShoeCut = s.cut == "high" ? 0.963f : s.cut == "mid" ? 0.953f : 0;
        }

        /// <summary>The clothes a coach was given in the menus. Whoever has none keeps the colours he came with, as a club top and slacks.</summary>
        void Cloth(LookSpec l)
        {
            Vector3 main = Trim, legs = new Vector3(0.012f, 0.0125f, 0.015f);
            Wear = string.IsNullOrEmpty(l.outfit) ? Wear ?? "zip" : l.outfit;
            if (string.IsNullOrEmpty(l.outfit))
            {
                Vector3 light = Shape.Light(main) > 0.3f ? new Vector3(0.012f) : new Vector3(0.8f);
                if (Wear == "zip") { Kit = GearTint = Shape.Rgb("#23252b"); Trim = Shape.Light(main) > 0.03f ? main : light; }
                else GearTint = Kit;
                LegTint = legs;
                ShoeSole = legs;
            }
            else
            {
                Kit = S(l.cloth, "#33353b");
                GearTint = S(l.shirt, "#eceef2");
                Trim = S(l.tie, "#eceef2");
                LegTint = S(l.trousers, "#1e1f24");
                ShoeSole = S(l.shoes, "#121214");
                Open = l.open;
            }
            bool zipLike = Wear == "zip" || Wear == "crew" || Wear == "track";
            if (!zipLike) return;
            Vector3 shoeCol = !string.IsNullOrEmpty(l.shoes) ? S(l.shoes, "#121214") : legs;
            Shoe = shoeCol;
            ShoeAccent = shoeCol * 1.8f + new Vector3(0.015f);
            Sock = legs;
            ShoeSole = shoeCol;
        }

        public static Outfit Coach(int seed, Vector3 tie, int build)
        {
            string[] skin = { "#e0ac85", "#8d5a3b", "#5c3a26", "#c98f68" }, hair = { "#6b6763", "#1a1411", "#14100e", "#3a2618" }, style = { "swept", "fade", "buzz", "fade" };
            string[] cloth = { "#2a3142", "#33353b", "#1d2026", "#454a55" };
            int k = (seed % 4 + 4) % 4;
            var o = new Outfit { Build = build, Suit = true, Kit = Shape.Rgb(cloth[k]) * 9, Shoe = Shape.Rgb(cloth[k]) * 9, Trim = tie };
            o.Face(new LookSpec { skin = skin[k], hair = hair[k], hairstyle = style[k], beard = k == 1 });
            return o;
        }

        /// <summary>Grey shirt, black trousers. A plain suit cut serves, with the print left off.</summary>
        public static Outfit Referee(int seed)
        {
            var o = Coach(seed, new Vector3(0.012f), seed % 2);
            o.Kit = new Vector3(0.21f, 0.22f, 0.24f);
            o.Shoe = new Vector3(0.012f);
            o.Sleeve = 1;
            o.Wear = "shirt";
            return o;
        }

        public string Key => $"{Build}|{(Suit ? "suit" : "kit")}|{Headband}";

        static float Step(float a, float b, float x) { x = Math.Max(0, Math.Min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }

        public static PersonMesh Dress(BodyData data, int build, bool suit, bool headband)
        {
            var m = new PersonMesh();
            void Add(string name, int part)
            {
                foreach (var p in data.Parts) if (p.Name == name) Append(m, data, p, build, part);
            }
            Add(suit ? "SkinHands" : "Skin", 0);
            Add("Eyes", 1);
            if (suit) { Add("Suit", 7); Add("DressShoes", 8); }
            else { Add("Jersey", 3); Add("JerseyTrim", 4); Add("Shorts", 5); Add("ShortsTrim", 6); Add("Shoes", 2); }
            if (headband) Band(m, data, build);
            return m;
        }

        public static PersonMesh HairOf(BodyData data, int build, string style)
        {
            var m = new PersonMesh();
            foreach (var p in data.Parts) if (p.Name == "Hair_" + style) Append(m, data, p, build, 9);
            return m;
        }

        static void Append(PersonMesh m, BodyData data, BodyPart p, int build, int part)
        {
            int first = m.P.Count, armR = data.Skeleton.Find("ArmR"), clav = data.Skeleton.Find("ClavicleR");
            Vector3 head = data.Skeleton.Rest[build][data.Skeleton.Find("Head")];
            for (int i = 0; i < p.Vertices; i++)
            {
                Vector3 v = p.Position[build][i], h = v - head;
                // Piping sits a little proud of the cloth, or the two flicker through each other.
                m.P.Add(part == 4 || part == 6 ? v + p.Normal[build][i] * 0.0045f : v);
                m.N.Add(p.Normal[build][i]);
                // The print reads left to right on each half.
                m.Uv.Add(part == 3 ? new Vector2((p.Uv[i].X < 0.5f ? 0.5f : 1.5f) - p.Uv[i].X, p.Uv[i].Y) : p.Uv[i]);
                m.Bone.Add(new Vector4(p.Bones[i * 4], p.Bones[i * 4 + 1], p.Bones[i * 4 + 2], p.Bones[i * 4 + 3]));
                m.Weight.Add(new Vector4(p.Weights[i * 4], p.Weights[i * 4 + 1], p.Weights[i * 4 + 2], p.Weights[i * 4 + 3]) / 255f);
                float hairy = 0, sleeve = 0, ao = 1;
                if (part == 0)
                {
                    // Beard: jaw and upper lip, in front of the ears. Scalp: everything above the hairline and round the back.
                    float beard = Step(0.012f, -0.022f, h.Y) * Step(-0.075f, -0.05f, h.Y) * Step(0.0f, 0.045f, h.Z);
                    float line = 0.105f + Math.Max(0, 0.03f - h.Z) * -0.9f;
                    float scalp = Step(line - 0.012f, line + 0.012f, h.Y) * Step(-0.02f, 0.0f, h.Y);
                    hairy = scalp > 0 ? -scalp : beard;
                    float arm = 0;
                    for (int k = 0; k < 4; k++) if (p.Bones[i * 4 + k] >= armR && p.Bones[i * 4 + k] < armR + 2) arm += p.Weights[i * 4 + k] / 255f;
                    sleeve = arm;
                    ao = 1 - 0.45f * Step(-0.03f, -0.09f, h.Y) * Step(-0.2f, -0.1f, h.Y);
                }
                else if (part == 5) ao = 0.75f + 0.25f * Step(0.05f, 0.16f, MathF.Abs(v.X));
                m.Part.Add(new Vector4(part, hairy, sleeve, ao));
            }
            for (int i = 0; i < p.Triangles.Length; i += 3)
            {
                // The braids came with a fringe over the eyes and one long tail in front. Keep what lies on the head.
                Vector3 mid = (p.Position[build][p.Triangles[i]] + p.Position[build][p.Triangles[i + 1]] + p.Position[build][p.Triangles[i + 2]]) / 3 - head;
                if (p.Name == "Hair_braid01" && (mid.Z > 0.03f && mid.Y < 0.115f || mid.Y < 0.04f)) continue;
                for (int k = 0; k < 3; k++) m.T.Add(first + p.Triangles[i + k]);
            }
        }

        static void Band(PersonMesh m, BodyData data, int build)
        {
            int bone = data.Skeleton.Find("Head");
            Vector3 head = data.Skeleton.Rest[build][bone];
            // Follows the skull itself: the widest skin in each direction at that height.
            BodyPart skin = null;
            foreach (var p in data.Parts) if (p.Name == "Skin") skin = p;
            const int around = 28;
            int first = m.P.Count;
            for (int j = 0; j < 2; j++)
                for (int i = 0; i <= around; i++)
                {
                    float a = i * 2 * MathF.PI / around, y = head.Y + 0.092f + j * 0.034f;
                    Vector3 dir = new Vector3(MathF.Sin(a), 0, MathF.Cos(a)), mid = head + new Vector3(0, 0, 0.03f);
                    float r = 0.07f;
                    for (int v = 0; v < skin.Vertices; v++)
                    {
                        Vector3 q = skin.Position[build][v] - mid;
                        if (MathF.Abs(skin.Position[build][v].Y - y) > 0.022f) continue;
                        float d = q.X * dir.X + q.Z * dir.Z;
                        if (d > r && d > 0.92f * MathF.Sqrt(q.X * q.X + q.Z * q.Z)) r = d;
                    }
                    m.P.Add(new Vector3(mid.X, y, mid.Z) + dir * (r + 0.015f));
                    m.N.Add(dir);
                    m.Uv.Add(Vector2.Zero);
                    m.Bone.Add(new Vector4(bone, 0, 0, 0));
                    m.Weight.Add(new Vector4(1, 0, 0, 0));
                    m.Part.Add(new Vector4(4, 0, 0, 1));
                    if (j == 1 || i == around) continue;
                    int k = first + i, up = k + around + 1;
                    m.T.Add(k); m.T.Add(up); m.T.Add(up + 1); m.T.Add(k); m.T.Add(up + 1); m.T.Add(k + 1);
                }
        }
    }
}
