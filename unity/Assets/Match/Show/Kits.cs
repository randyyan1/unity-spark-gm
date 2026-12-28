using System;
using System.Collections.Generic;
using System.Numerics;
using System.Text;

namespace Bm.Match
{
    /// <summary>
    /// How each club's uniform is lettered and cut. scripts/build-kits.js draws it from the same tables as the menus
    /// (src/data/uniformData.js). Every word, digit and letter is kept as the distance to its edge, so a rim costs nothing.
    /// </summary>
    public sealed class Kits
    {
        sealed class Piece { public float Left, Top, Wide, High, Size, Tall; public int Collar, Side, W, H, At; public string Digits; }
        readonly Dictionary<string, Piece> pieces = new Dictionary<string, Piece>();
        readonly byte[] data;
        readonly float range;

        /// <summary>Set once when the match loads. Without it uniforms keep the plain lettering.</summary>
        public static Kits Loaded;

        public Kits(byte[] d)
        {
            data = d;
            int n = BitConverter.ToUInt16(d, 0), o = 6;
            range = BitConverter.ToSingle(d, 2);
            string Text() { string s = Encoding.ASCII.GetString(d, o + 1, d[o]); o += 1 + d[o]; return s; }
            for (int i = 0; i < n; i++)
            {
                string key = Text();
                var p = new Piece { Digits = Text() };
                float F(int k) => BitConverter.ToSingle(d, o + k * 4);
                p.Left = F(0); p.Top = F(1); p.Wide = F(2); p.High = F(3); p.Size = F(4); p.Tall = F(5);
                p.Collar = d[o + 24]; p.Side = d[o + 25];
                p.W = BitConverter.ToUInt16(d, o + 26); p.H = BitConverter.ToUInt16(d, o + 28);
                p.At = o += 30;
                o += p.W * p.H;
                pieces[key] = p;
            }
        }

        /// <summary>Practice sides are called BOS-1 and BOS-2, and wear the club's cut.</summary>
        Piece Club(string id) => pieces.TryGetValue("w:" + (id ?? "").Split('-')[0], out var p) ? p : pieces["w:none"];

        /// <summary>Collar: 0 double piping, 1 a broad band, 2 a thin line. Sides: 0 panel with lines, 1 plain panel, 2 two thin stripes, 3 none.</summary>
        public Vector4 Cut(string club) { var p = Club(club); return new Vector4(p.Collar, p.Side, 1, 0); }

        // The menus' picture is this large, with the chest's middle a quarter of the way across. Sizes and places below are theirs.
        const float Across = 1396, Down = 720;

        /// <summary>Letters the picture of a shirt: bottom row first, chest on the left, back on the right.</summary>
        public void Letter(byte[] rgba, int n, TeamSpec team, string number, string last, Vector3 ink, Vector3 rim)
        {
            var club = Club(team.id);
            bool practice = !string.IsNullOrEmpty(team.group);
            bool edged = !practice && Vector3.Distance(ink, rim) > 0.05f;
            if (!practice) Stamp(rgba, n, club, 349, 250, 1, 1, ink, rim, edged ? 0.06f : 0);
            else Row(rgba, n, "name:", team.group, 349, 250, 62, 260, ink, ink, 0);
            string digits = practice ? "block:" : club.Digits + ":";
            if (!pieces.ContainsKey(digits + number[0])) digits = club.Digits + ":";
            Row(rgba, n, digits, number, 349, 392, 150, 270, ink, rim, edged ? 0.045f : 0);
            Row(rgba, n, "name:", practice ? "PRACTICE" : Letters.Plain(last), 1047, 172, practice ? 42 : 50, 340, ink, ink, 0);
            Row(rgba, n, digits, number, 1047, 346, 236, 350, ink, rim, edged ? 0.045f : 0);
        }

        /// <summary>Only the club's name, small and high on the chest: the dancers' tops.</summary>
        public void Name(byte[] rgba, int n, TeamSpec team, Vector3 ink, Vector3 rim) =>
            Stamp(rgba, n, Club(team.id), 349, 226, 0.72f, 0.72f, ink, rim, Vector3.Distance(ink, rim) > 0.05f ? 0.06f : 0);

        void Row(byte[] rgba, int n, string font, string text, float x, float y, float tall, float most, Vector3 ink, Vector3 rim, float edge)
        {
            const float gap = 0.05f, space = 0.3f;
            float full = -gap;
            foreach (char c in text) full += (pieces.TryGetValue(font + c, out var p) ? p.Size : space) + gap;
            float fit = Math.Min(1, most / (full * tall)), at = -full / 2;
            // Rims first, or a letter's rim would lie over its neighbour.
            for (int pass = edge > 0 ? 0 : 1; pass < 2; pass++)
            {
                at = -full / 2;
                foreach (char c in text)
                {
                    bool known = pieces.TryGetValue(font + c, out var p);
                    float wide = known ? p.Size : space;
                    if (known) Stamp(rgba, n, p, x + (at + wide / 2) * tall * fit, y, tall * fit, tall, ink, rim, pass == 0 ? edge : 0);
                    at += wide + gap;
                }
            }
        }

        void Stamp(byte[] rgba, int n, Piece p, float x, float y, float sx, float sy, Vector3 ink, Vector3 rim, float edge)
        {
            float ux = n / Across, uy = n / Down;                                       // pixels a unit
            float x0 = (x + p.Left * sx) * ux, y0 = (y + p.Top * sy) * uy, w = p.Wide * sx * ux, h = p.High * sy * uy;
            float sharp = p.Tall * sy * 0.5f * (ux + uy);                               // pixels a letter's height
            for (int j = Math.Max(0, (int)y0); j < Math.Min(n, y0 + h); j++)
                for (int i = Math.Max(0, (int)x0); i < Math.Min(n, x0 + w); i++)
                {
                    float far = (At(p, (i + 0.5f - x0) / w * p.W - 0.5f, (j + 0.5f - y0) / h * p.H - 0.5f) / 127.5f - 1) * range * sharp;
                    float letter = Math.Max(0, Math.Min(1, far + 0.5f)), all = Math.Max(letter, Math.Min(1, far + edge * sharp + 0.5f));
                    if (all <= 0) continue;
                    int k = ((n - 1 - j) * n + i) * 4;
                    var colour = edge > 0 ? Vector3.Lerp(rim, ink, letter / all) : ink;
                    float was = rgba[k + 3] / 255f, a = all + was * (1 - all);
                    for (int q = 0; q < 3; q++)
                    {
                        float v = q == 0 ? colour.X : q == 1 ? colour.Y : colour.Z;
                        rgba[k + q] = (byte)Math.Min(255, (v * all + rgba[k + q] / 255f * was * (1 - all)) / a * 255 + 0.5f);
                    }
                    rgba[k + 3] = (byte)(a * 255 + 0.5f);
                }
        }

        float At(Piece p, float x, float y)
        {
            x = Math.Max(0, Math.Min(p.W - 1.001f, x)); y = Math.Max(0, Math.Min(p.H - 1.001f, y));
            int i = (int)x, j = (int)y, o = p.At + j * p.W + i;
            float a = x - i, b = y - j;
            return (data[o] * (1 - a) + data[o + 1] * a) * (1 - b) + (data[o + p.W] * (1 - a) + data[o + p.W + 1] * a) * b;
        }
    }
}
