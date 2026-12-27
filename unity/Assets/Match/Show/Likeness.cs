using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Dresses one Person: their own skin, face, hair and beard, and the kit on top. Full detail is for
    /// close cameras, light for the broadcast view, faint for shadows and reflections. The cuts and beards are the same as src/figure/figure.js.
    /// </summary>
    public static class Likeness
    {
        // Numbers on each corner that tell the shader what it is drawing; see Person.hlsl.
        const int Skin = 10, Fur = 11, Locs = 12, BeardFur = 13, Jersey = 14, Shorts = 15, Sneakers = 16;

        sealed class Cut { public float Stubble, Top, Side, Curl, Rows, Comb, Flat, Dense = 1; public int Layers; public bool HasLocs, Combed; }

        // Lengths in metres. Top and side are hair on the crown and round the ears; curl is how clumped it grows.
        static readonly Dictionary<string, Cut> cuts = new Dictionary<string, Cut>
        {
            ["bald"] = new Cut { Stubble = 0.12f },
            ["buzz"] = new Cut { Stubble = 0.85f, Top = 0.0042f, Side = 0.003f, Curl = 0.1f, Layers = 4 },
            ["fade"] = new Cut { Stubble = 0.9f, Top = 0.013f, Side = 0.0016f, Curl = 0.55f, Layers = 7 },
            ["hightop"] = new Cut { Stubble = 0.9f, Top = 0.05f, Side = 0.0025f, Curl = 0.75f, Layers = 11, Flat = 1 },
            ["afro"] = new Cut { Stubble = 0.95f, Top = 0.062f, Side = 0.044f, Curl = 0.95f, Layers = 11 },
            ["curls"] = new Cut { Stubble = 0.9f, Top = 0.016f, Side = 0.0035f, Curl = 1, Layers = 7, Dense = 0.95f, Combed = true },
            ["crop"] = new Cut { Stubble = 0.8f, Top = 0.007f, Side = 0.005f, Curl = 0.2f, Layers = 5, Comb = 0.9f, Combed = true },
            ["braids"] = new Cut { Stubble = 0.8f, Top = 0.0085f, Side = 0.0075f, Curl = 0.35f, Layers = 7, Rows = 3.9f },
            ["dreads"] = new Cut { Stubble = 0.85f, Top = 0.012f, Side = 0.01f, Curl = 0.8f, Layers = 5, HasLocs = true },
            ["quiff"] = new Cut { Stubble = 0.8f, Top = 0.008f, Side = 0.004f, Curl = 0.12f, Layers = 5, Comb = -0.9f, Combed = true },
            ["slick"] = new Cut { Stubble = 0.8f, Top = 0.005f, Side = 0.004f, Curl = 0.1f, Layers = 4, Comb = -0.9f, Combed = true },
            ["swept"] = new Cut { Stubble = 0.8f, Top = 0.006f, Side = 0.004f, Curl = 0.1f, Layers = 4, Comb = -0.5f, Combed = true },
        };

        /// <summary>Beard shade on the skin, then lengths on the jaw, the chin and the lip.</summary>
        static readonly Dictionary<string, float[]> facial = new Dictionary<string, float[]>
        {
            ["stubble"] = new[] { 0.5f, 0, 0, 0 }, ["goatee"] = new[] { 0.7f, 0, 0.0055f, 0.0045f }, ["short"] = new[] { 0.95f, 0.0042f, 0.0058f, 0.0042f }, ["full"] = new[] { 1f, 0.0125f, 0.0165f, 0.0065f }
        };
        static readonly float[] clean = { 0.06f, 0, 0, 0 };

        static Cut CutOf(LookSpec l) => cuts.TryGetValue(l.hairstyle ?? "", out var c) ? c : cuts["buzz"];
        static float[] FacialOf(LookSpec l) => facial.TryGetValue(l.beardStyle ?? "", out var f) ? f : clean;

        static string BandOf(LookSpec l) => !l.headband ? "none" : l.gear == null || string.IsNullOrEmpty(l.gear.band) || l.gear.band == "none" ? "terry" : l.gear.band;

        static float Step(float a, float b, float x) { x = Math.Max(0, Math.Min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
        static float Mix(float a, float b, float t) => a + (b - a) * t;

        // Fields of the skin at one corner.
        /// <summary>Metres inside the hair. A receding line goes back at the temples first, then the crown thins.</summary>
        static float Hairline(float[][] e, int i, float recede) => Math.Min(e[People.Hair][i] - recede * 0.062f * e[People.Recede][i], (0.42f - Step(0.25f, 0.9f, recede) * e[People.Crown][i]) * 0.03f);
        static float Bearded(float[][] e, int i, float[] f)
        {
            float chin = Math.Max(e[People.Goatee][i], e[People.Stache][i]);
            return f[1] > 0 || f[2] == 0 ? Math.Max(e[People.Beard][i], chin) : chin;
        }

        /// <summary>Everything the shader needs that is not a corner: x beard shade, y sleeve on the plain bodies, z clipped scalp.</summary>
        public static void Colours(Outfit o, LookSpec l)
        {
            var cut = CutOf(l);
            // The arena's light is strong and warm, so fair skin is held back or it burns out.
            var skin = Shape.Rgb(l.skin);
            float light = Shape.Light(skin);
            o.Skin = Vector3.Lerp(new Vector3(light), skin, 0.9f) * Mix(1.12f, 0.62f, Step(0.06f, 0.4f, light));
            o.Hair = Shape.Rgb(l.hair);
            o.Beard = FacialOf(l)[0] * (l.beardStyle == "" || l.beardStyle == "none" ? 1 : l.beardAmount);
            o.Scalp = cut.Stubble;
            if (!o.Suit) o.Sleeve = 0;
            o.Bands = 0;
            o.Cut.W = l.fuzz;
            o.Muscle = l.cut;
            o.Headband = l.headband;
            o.Worn = Gear.Of(o.Suit ? null : l.gear);
            o.GearTint = Gear.Tint(l.gear?.tint, o.Trim);
            o.LegTint = l.gear?.legL == "sock" ? o.Sock : Gear.Tint(l.gear?.legTint, o.Trim);
            string tone = l.tight ? "dark" : "light";
            o.SkinTex = $"people_{tone}_young";
            o.OldTex = $"people_{tone}_old";
            o.EyeTex = "people_eye_" + (l.iris == "lightbrown" ? "brownlight" : l.iris);
            o.Age = new Vector4(l.lines, l.grey, l.beardGrey, l.tight ? 0.8f : 1);
            o.Style = new Vector4(cut.Curl, cut.Rows, cut.Comb, l.tight ? 0.75f : 0.25f);
        }

        // ---- meshes -----------------------------------------------------------------------------

        /// <summary>Adds the triangles of a piece, and only the corners they use.</summary>
        static void Append(PersonMesh m, People.Piece p, Detail detail, Vector3[] at, Vector3[] n, Func<int, Vector4> part, Func<int, Vector2> uv = null)
        {
            var place = new int[p.Count];
            foreach (int i in p.At(detail))
            {
                if (place[i] == 0)
                {
                    m.P.Add(at[i]);
                    m.N.Add(n[i]);
                    m.Uv.Add(uv == null ? p.Uv[i] : uv(i));
                    m.Bone.Add(new Vector4(p.Bones[i * 4], p.Bones[i * 4 + 1], p.Bones[i * 4 + 2], p.Bones[i * 4 + 3]));
                    m.Weight.Add(new Vector4(p.Weights[i * 4], p.Weights[i * 4 + 1], p.Weights[i * 4 + 2], p.Weights[i * 4 + 3]) / 255f);
                    m.Part.Add(part(i));
                    place[i] = m.P.Count;
                }
                m.T.Add(place[i] - 1);
            }
        }

        public static PersonMesh Dress(People all, Person who, Skeleton skeleton, bool suit, Detail detail)
        {
            var m = new PersonMesh();
            var look = who.Look;
            var skin = all.Get((detail == Detail.Full ? "Skin" : "FarSkin") + (suit ? "Hands" : ""));
            Vector3[] at = all.Place(skin, who), n = People.Normals(skin, at);
            int armR = skeleton.Find("ArmR");
            var e = skin.Extra;
            var beard = FacialOf(look);
            float shoulder = who.Joints[armR].Y;
            var groove = new float[at.Length];
            Array.Fill(groove, 1);
            int handL = skeleton.Find("HandL"), handR = skeleton.Find("HandR");
            if (!suit) People.Define(skin, at, n, groove, i =>
            {
                float hand = 0;
                for (int k = i * 4; k < i * 4 + 4; k++) if (skin.Bones[k] == handL || skin.Bones[k] == handR || skin.Bones[k] >= MotionLibrary.Bones) hand += skin.Weights[k] / 255f;
                return (at[i].Y > shoulder + 0.10f ? 0.3f : 1.5f) * (1 - 0.7f * hand);
            });
            // What he wears on his arms and legs lifts the skin under it by its own thickness.
            var limbs = Gear.Roots(skeleton);
            var worn = Gear.Of(suit ? null : look.gear);
            var bare = (Vector3[])at.Clone();
            var limb = new (int on, float along)[at.Length];
            for (int i = 0; i < at.Length; i++)
            {
                limb[i] = Gear.Place(skin, i, bare[i], who.Joints, limbs);
                if (limb[i].on > 0) at[i] += n[i] * Gear.Lift(worn[limb[i].on - 1], limb[i].along, n[i], limb[i].on > 2);
            }
            Append(m, skin, detail, at, n, i =>
            {
                // Scalp and beard as distances from their edges, so the line stays crisp between corners.
                float hair = Math.Max(-3, Math.Min(Mix(0.4f, 1, e[People.Fade][i]), Hairline(e, i, look.hairline) * 250));
                float face = Math.Max(-3, Math.Min(1, (Bearded(e, i, beard) + 0.003f) * 90));
                bool head = at[i].Y > shoulder + 0.08f;
                return new Vector4(Skin, head ? hair : -4 - limb[i].along, head ? face : limb[i].on, e[People.Sky][i] * groove[i]);
            });
            Wear(m, all, who, "Eyes", 1, detail);
            if (suit) { Wear(m, all, who, "Suit", 7, detail, skeleton); Collar(m, all, who, skeleton, at, detail); Wear(m, all, who, "DressShoes", 8, detail); }
            else { Wear(m, all, who, "Jersey", Jersey, detail); Wear(m, all, who, "Shorts", Shorts, detail); Wear(m, all, who, "Shoes", Sneakers, detail); }
            if (suit || detail == Detail.Faint) return m;
            string band = BandOf(look);
            if (band != "none") Gear.Band(m, who.Joints[skeleton.Find("Head")], skeleton.Find("Head"), bare, band, detail == Detail.Full);
            bool left = look.gear?.wristL == "band", right = look.gear?.wristR == "band";
            if (detail != Detail.Full && (left || right)) { skin = all.Get("Skin"); at = all.Place(skin, who); }
            if (left) Gear.Cuff(m, skin, at, who.Joints, limbs, 1, detail == Detail.Full);
            if (right) Gear.Cuff(m, skin, at, who.Joints, limbs, 2, detail == Detail.Full);
            return m;
        }

        /// <summary>A jacket is cut straight over the shoulder: the muscle under it does not show as a ball.</summary>
        static void Tailor(Vector3[] at, Person who, Skeleton skeleton)
        {
            for (int e = 0; e < 2; e++)
            {
                int arm = skeleton.Find(e == 0 ? "ArmL" : "ArmR");
                Vector3 a = who.Joints[arm], b = who.Joints[arm + 1], along = Vector3.Normalize(b - a);
                float len = Vector3.Distance(a, b);
                for (int i = 0; i < at.Length; i++)
                {
                    if (at[i].X * a.X < 0) continue;
                    Vector3 v = at[i] - a;
                    float t = Vector3.Dot(v, along) / len;
                    Vector3 off = v - along * (t * len);
                    float r = off.Length(), w = Step(-0.45f, 0.05f, t) * (1 - Step(0.7f, 1.1f, t)) * (1 - Step(0.13f, 0.17f, r));
                    // Only what stands out further than a sleeve would is taken in.
                    float most = Mix(0.068f, 0.056f, Math.Max(0, Math.Min(1, t)));
                    if (r > most) at[i] -= off / r * ((r - most) * 0.72f * w);
                }
            }
        }

        /// <summary>Trousers end in one clean line round the ankle, a little lower at the heel. The scan they come from is frayed there.</summary>
        static void Hem(People.Piece p, Vector3[] at)
        {
            var uses = new Dictionary<(int, int), int>();
            var t = p.At(Detail.Full);
            var same = Welded(at);
            for (int i = 0; i < t.Length; i += 3)
                for (int k = 0; k < 3; k++)
                {
                    int a = same[t[i + k]], b = same[t[i + (k + 1) % 3]];
                    var key = a < b ? (a, b) : (b, a);
                    uses[key] = uses.TryGetValue(key, out int n) ? n + 1 : 1;
                }
            var edge = new HashSet<int>();
            foreach (var u in uses) if (u.Value == 1 && at[u.Key.Item1].Y < 0.35f && at[u.Key.Item2].Y < 0.35f) { edge.Add(u.Key.Item1); edge.Add(u.Key.Item2); }
            for (int side = -1; side <= 1; side += 2)
            {
                float low = 9, back = 9, front = -9;
                foreach (int i in edge) if (at[i].X * side > 0) { low = Math.Min(low, at[i].Y); back = Math.Min(back, at[i].Z); front = Math.Max(front, at[i].Z); }
                if (low > 1) continue;
                for (int i = 0; i < at.Length; i++)
                    if (at[i].X * side > 0 && edge.Contains(same[i])) at[i].Y = low + 0.014f * (at[i].Z - back) / Math.Max(0.01f, front - back);
            }
        }

        /// <summary>For every corner the first one in the same place, so that a seam in the picture is not taken for an edge.</summary>
        static int[] Welded(Vector3[] at)
        {
            var first = new Dictionary<(int, int, int), int>();
            var same = new int[at.Length];
            for (int i = 0; i < at.Length; i++)
            {
                var key = ((int)MathF.Round(at[i].X * 20000), (int)MathF.Round(at[i].Y * 20000), (int)MathF.Round(at[i].Z * 20000));
                if (!first.TryGetValue(key, out same[i])) first[key] = same[i] = i;
            }
            return same;
        }

        /// <summary>
        /// The shirt collar: a band that stands round the neck, higher behind, with its leaf folded down over it to two points
        /// in front. It follows the neck it is on.
        /// </summary>
        static void Collar(PersonMesh m, People all, Person who, Skeleton skeleton, Vector3[] skin, Detail detail)
        {
            int neck = skeleton.Find("Neck"), chest = skeleton.Find("Chest");
            Vector3 n = who.Joints[neck], h = who.Joints[skeleton.Find("Head")];
            float tall = h.Y - n.Y;
            // Its cloth is the shirt's: that place on the suit's picture that shows between the lapels, high up.
            var suit = all.Get("Suit");
            Vector3[] worn = all.Place(suit, who);
            int shirt = 0;
            for (int i = 0; i < worn.Length; i++) if (worn[i].Z > n.Z && MathF.Abs(MathF.Abs(worn[i].X) - 0.045f) < 0.02f && (worn[shirt].Z <= n.Z || MathF.Abs(MathF.Abs(worn[shirt].X) - 0.045f) >= 0.02f || worn[i].Y > worn[shirt].Y)) shirt = i;
            const int Round = 36;
            var wide = new float[Round];
            Vector3 mid = n + new Vector3(0, tall * 0.25f, 0.004f);
            for (int k = 0; k < Round; k++) wide[k] = 0.052f;
            foreach (var v in skin)
            {
                float high = v.Y - Rise(mid, v);
                if (MathF.Abs(high) > 0.02f || MathF.Abs(v.X) > 0.11f) continue;
                float r = MathF.Sqrt(v.X * v.X + (v.Z - mid.Z) * (v.Z - mid.Z));
                if (r > 0.10f) continue;
                int k = (int)(MathF.Atan2(v.X, v.Z - mid.Z) / (2 * MathF.PI) * Round + Round * 1.5f) % Round;
                wide[k] = Math.Max(wide[k], r);
            }
            // An even loop, not one that follows every cord of the neck.
            for (int pass = 0; pass < 4; pass++) { var old = (float[])wide.Clone(); for (int k = 0; k < Round; k++) wide[k] = Math.Max(old[k] * 0.98f, (old[(k + Round - 1) % Round] + old[k] * 2 + old[(k + 1) % Round]) / 4); }
            // Inside up, over the fold, and down outside: how high, how far off the neck.
            var section = new (float up, float off)[] { (-0.030f, 0.004f), (0.000f, 0.003f), (0.020f, 0.004f), (0.0235f, 0.007f), (0.020f, 0.010f), (0.002f, 0.0145f), (-0.020f, 0.021f) };
            int first = m.P.Count, rows = section.Length;
            for (int k = 0; k <= Round; k++)
            {
                float a = (k + 0.5f) / Round * 2 * MathF.PI - MathF.PI, front = Step(0.72f, 1, MathF.Cos(a)), r = wide[k % Round];
                for (int j = 0; j < rows; j++)
                {
                    float up = section[j].up, off = section[j].off + 0.004f * Step(0.1f, 0.7f, -MathF.Cos(a));
                    // The leaf comes to a point on either side of the knot, and the band meets under it.
                    if (j >= 5) { up -= (j - 4) * 0.012f * Step(0.55f, 0.88f, MathF.Cos(a)) * (1 - Step(0.94f, 0.985f, MathF.Cos(a))); up += (j - 4) * 0.018f * Step(0.95f, 1, MathF.Cos(a)); }
                    // Behind and at the sides it goes on down into the jacket.
                    if (j == rows - 1) { float under = 1 - Step(0.1f, 0.6f, MathF.Cos(a)); up -= 0.052f * under; off += 0.014f * under; }
                    Vector3 p = new Vector3(MathF.Sin(a) * (r + off), 0, mid.Z + MathF.Cos(a) * (r + off));
                    p.Y = Rise(mid, p) + up - 0.010f * front;
                    m.P.Add(p);
                    Vector3 out_ = new Vector3(MathF.Sin(a), 0, MathF.Cos(a));
                    m.N.Add(Vector3.Normalize(j < 2 ? -out_ : j == 2 ? Vector3.UnitY - out_ * 0.6f : j == 3 ? Vector3.UnitY : out_ + new Vector3(0, 0.35f, 0)));
                    m.Uv.Add(suit.Uv[shirt]);
                    m.Bone.Add(new Vector4(chest, neck, 0, 0));
                    float hold = Math.Max(0.05f, 0.35f + 6 * up);
                    m.Weight.Add(new Vector4(1 - hold, hold, 0, 0));
                    m.Part.Add(new Vector4(7, 0, 0, j < 2 ? 0.45f : 1));
                    if (k == Round || j == rows - 1) continue;
                    int q = first + k * rows + j;
                    m.T.Add(q); m.T.Add(q + 1); m.T.Add(q + rows + 1); m.T.Add(q); m.T.Add(q + rows + 1); m.T.Add(q + rows);
                }
            }
        }
        /// <summary>The line a collar lies on: low at the throat, high at the nape.</summary>
        static float Rise(Vector3 mid, Vector3 at) => mid.Y + 0.012f - (at.Z - mid.Z) * 0.62f;

        static void Wear(PersonMesh m, People all, Person who, string name, int part, Detail detail, Skeleton tailored = null)
        {
            var p = all.Get(name);
            Vector3[] at = all.Place(p, who);
            if (tailored != null) { Tailor(at, who, tailored); Hem(p, at); }
            Vector3[] n = People.Normals(p, at);
            var mid = Vector3.Zero;
            if (name == "Eyes") { foreach (var v in at) mid += new Vector3(MathF.Abs(v.X), v.Y, v.Z); mid /= at.Length; }
            // Cloth carries how much light gets into its folds: the jersey where the shorts have the waistband, the shorts, which have
            // no print, in place of a spot on the picture. And centimetres to its cut edge and to the waistband, and metres to the side seam; the shader draws the
            // piping and the stripe. Eyes carry centimetres from their middle, so the lids can shade them.
            Append(m, p, detail, at, n, i => part == Jersey || part == Shorts ? new Vector4(part, p.Extra[0][i] * 100, part == Jersey ? p.Extra[3][i] : p.Extra[1][i] * 100, p.Extra[2][i])
                : name == "Eyes" ? new Vector4(part, (MathF.Abs(at[i].X) - mid.X) * 100, (at[i].Y - mid.Y) * 100, 1) : new Vector4(part, 0, 0, 1), part == Shorts ? i => new Vector2(p.Extra[3][i], 0) : (Func<int, Vector2>)null);
        }

        /// <summary>Hair, beard, brows and lashes. They share one picture, people_hair.</summary>
        public static PersonMesh HairOf(People all, Person who, Skeleton skeleton, Detail detail)
        {
            bool near = detail == Detail.Full;
            var m = new PersonMesh();
            var look = who.Look;
            var cut = CutOf(look);
            Vector3 head = who.Joints[skeleton.Find("Head")];
            if (cut.Rows > 0 && near) Plaits(m, all, who, head, skeleton.Find("Head"));
            else if (cut.Layers > 0) Grow(m, all, who, head, all.Get("Scalp"), near ? cut.Layers : Math.Min(5, 2 + cut.Layers / 4), cut, null, detail);
            var beard = FacialOf(look);
            if (beard[2] > 0 && look.beardAmount > 0.15f) Grow(m, all, who, head, all.Get("Chin"), beard[1] > 0.01f ? (near ? 9 : 4) : near ? 5 : 3, null, beard, detail);
            if (cut.Combed && detail != Detail.Faint)
            {
                var scalp = all.Get("Scalp");
                Vector3[] at = all.Place(scalp, who), n = People.Normals(scalp, at);
                var inside = new float[at.Length];
                for (int i = 0; i < inside.Length; i++) inside[i] = Hairline(scalp.Extra, i, look.hairline);
                Vector3 middle = head + new Vector3(0, 0.05f, 0.005f);
                var reach = new Reach(all.Place(all.Get("Skin"), who), middle);
                Locks.Grow(m, look.hairstyle, scalp, at, n, inside, reach.At, middle, skeleton.Find("Head"), (int)(head.Y * 1e5f) + look.brows * 31, look.headband ? head.Y + 0.1126f : (float?)null, near);
            }
            Cards(m, all, who, head, "Brows" + (Math.Max(0, Math.Min(5, look.brows)) + 1), -0.3f);
            if (near) Cards(m, all, who, head, "Lashes", -0.92f);
            if (cut.HasLocs) Strands(m, all, who, head, skeleton.Find("Head"), near);
            return m;
        }

        static void Cards(PersonMesh m, People all, Person who, Vector3 head, string name, float shade)
        {
            var p = all.Get(name);
            Vector3[] at = all.Place(p, who), n = People.Normals(p, at);
            if (shade == 0)
            {
                // Lit as one smooth head of hair, not card by card.
                Vector3 middle = head + new Vector3(0, 0.055f, 0.005f);
                for (int i = 0; i < n.Length; i++)
                {
                    var away = Vector3.Normalize(at[i] - middle);
                    n[i] = Vector3.Normalize(n[i] * (Vector3.Dot(n[i], away) < 0 ? -0.25f : 0.25f) + away * 0.75f);
                }
            }
            Append(m, p, Detail.Full, at, n, i => new Vector4(9, shade, 1, 1));
        }

        /// <summary>The same patch of skin many times over, each layer a little further out and a little thinner.</summary>
        static void Grow(PersonMesh m, People all, Person who, Vector3 head, People.Piece p, int layers, Cut cut, float[] beard, Detail detail)
        {
            var look = who.Look;
            Vector3[] at = all.Place(p, who), n = People.Normals(p, at), way = new Vector3[at.Length];
            var e = p.Extra;
            var length = new float[at.Length];
            var zone = new float[at.Length];
            float crown = 0, bandY = head.Y + 0.1126f, bandZ = head.Z + 0.012f;
            foreach (var v in at) crown = Math.Max(crown, v.Y);
            for (int i = 0; i < at.Length; i++)
            {
                if (beard == null)
                {
                    float grown = e[People.Fade][i], top = Step(0.25f, 0.85f, grown);
                    float len = Mix(cut.Side * Mix(0.3f, 1, Step(0, 0.1f, grown)), cut.Top, top * (1 - cut.Flat));
                    way[i] = n[i] + new Vector3(0, MathF.Abs(cut.Comb) * 0.35f, cut.Comb) * 0.6f;
                    way[i] = Vector3.Normalize(way[i]);
                    if (cut.Flat > 0)
                    {
                        // A flat top grows straight up and is cut to one height instead of one length.
                        way[i] = Vector3.Normalize(Vector3.Lerp(way[i], new Vector3(n[i].X * 0.12f, 1, n[i].Z * 0.12f), Step(0.1f, 0.45f, grown)));
                        len = Mix(len, Math.Max(cut.Side, Math.Min(cut.Top * 1.6f, (crown + 0.03f - at[i].Y) / Math.Max(0.2f, way[i].Y))), Step(0.4f, 0.95f, grown));
                    }
                    zone[i] = Hairline(e, i, look.hairline);
                    length[i] = len * (0.25f + 0.75f * Step(0, 0.026f, zone[i])) * Step(-0.005f, 0.004f, zone[i]);
                    if (look.headband)
                    {
                        // A headband presses the hair flat.
                        float under = (at[i].Y + Math.Max(0, 0.05f - (at[i].Z - bandZ)) * 0.13f - bandY) / 0.026f;
                        length[i] *= 1 - 0.9f * MathF.Exp(-under * under);
                    }
                }
                else
                {
                    zone[i] = Bearded(e, i, beard);
                    length[i] = look.beardAmount * Math.Max(Math.Max(beard[1] * Step(-0.004f, 0.026f, e[People.Beard][i]), beard[2] * Step(-0.003f, 0.016f, e[People.Goatee][i])), beard[3] * Step(-0.003f, 0.009f, e[People.Stache][i]));
                    way[i] = Vector3.Normalize(n[i] + new Vector3(0, -0.35f, 0.07f));
                }
            }
            var faces = new List<int>();
            int[] corners = p.At(detail);
            for (int i = 0; i < corners.Length; i += 3)
            {
                int a = corners[i], b = corners[i + 1], c = corners[i + 2];
                if (Math.Max(zone[a], Math.Max(zone[b], zone[c])) > -0.002f && Math.Max(length[a], Math.Max(length[b], length[c])) > 0.0004f) { faces.Add(a); faces.Add(b); faces.Add(c); }
            }
            // Only the corners that are used, so a small beard stays small.
            var used = new int[at.Length];
            var list = new List<int>();
            foreach (int v in faces) if (used[v] == 0) { list.Add(v); used[v] = list.Count; }
            for (int l = 1; l <= layers; l++)
            {
                float t = l / (float)layers;
                int first = m.P.Count - 1;
                foreach (int i in list)
                {
                    Vector3 from = at[i] - new Vector3(head.X, head.Y + 0.05f, head.Z + 0.01f);
                    // Places on the skin in metres: spread from the crown for hair, wrapped round the jaw for a beard.
                    Vector2 root;
                    if (beard == null)
                    {
                        float flat = MathF.Sqrt(from.X * from.X + from.Z * from.Z), round = MathF.Atan2(flat, from.Y) * 0.1f / Math.Max(1e-4f, flat);
                        root = new Vector2(from.X, from.Z) * round;
                    }
                    else root = new Vector2(MathF.Atan2(from.X, from.Z) * 0.08f, from.Y);
                    m.P.Add(at[i] + way[i] * (length[i] * t));
                    m.N.Add(Vector3.Normalize(Vector3.Lerp(n[i], way[i], 0.4f)));
                    m.Uv.Add(root);
                    m.Bone.Add(new Vector4(p.Bones[i * 4], p.Bones[i * 4 + 1], p.Bones[i * 4 + 2], p.Bones[i * 4 + 3]));
                    m.Weight.Add(new Vector4(p.Weights[i * 4], p.Weights[i * 4 + 1], p.Weights[i * 4 + 2], p.Weights[i * 4 + 3]) / 255f);
                    float thick = beard == null ? cut.Dense * Mix(0.55f, 1, Step(0, 0.3f, e[People.Fade][i])) : 1;
                    m.Part.Add(new Vector4(beard == null ? Fur : BeardFur, t, zone[i] * 100, thick));
                }
                foreach (int v in faces) m.T.Add(first + used[v]);
            }
        }

        /// <summary>How far out the head and neck go in every direction from the middle of the head.</summary>
        sealed class Reach
        {
            const int around = 40, up = 20;
            readonly float[] grid = new float[around * (up + 1)];

            public Reach(Vector3[] skin, Vector3 middle)
            {
                foreach (var v in skin)
                {
                    var d = v - middle;
                    float far = d.Length();
                    if (far > 0.2f || d.Y < -0.17f) continue;
                    Cell(d / far, out float a, out float u);
                    for (int k = 0; k < 4; k++)
                    {
                        int at = Math.Min(up, (int)u + k / 2) * around + ((int)a + k % 2) % around;
                        grid[at] = Math.Max(grid[at], far);
                    }
                }
            }

            static void Cell(Vector3 d, out float a, out float u)
            {
                a = (MathF.Atan2(d.X, d.Z) / (2 * MathF.PI) + 1) * around;
                u = MathF.Acos(Math.Max(-1, Math.Min(1, d.Y))) / MathF.PI * up;
            }

            public float At(Vector3 way)
            {
                Cell(way, out float a, out float u);
                int i = (int)a, j = Math.Min(up - 1, (int)u);
                float s = a - i, t = u - j;
                float G(int q, int r) => grid[(j + r) * around + (i + q) % around];
                return Mix(Mix(G(0, 0), G(1, 0), s), Mix(G(0, 1), G(1, 1), s), t);
            }
        }

        /// <summary>One ring of a strand's surface, joined to the ring before it.</summary>
        static void Ring(PersonMesh m, int bone, int sides, bool more, float loose, float open, Vector3 way, float twist, Func<int, (Vector3 at, Vector3 n)> corner)
        {
            int start = m.P.Count;
            for (int k = 0; k < sides; k++)
            {
                var (at, n) = corner(k);
                m.P.Add(at);
                m.N.Add(n);
                m.Uv.Add(new Vector2(k / (float)sides, twist));
                m.Bone.Add(new Vector4(bone, 0, 0, 0));
                m.Weight.Add(new Vector4(1, way.X, way.Y, way.Z));   // held by one bone, so the rest carries which way the hairs run
                m.Part.Add(new Vector4(Locs, loose, 0, open));
                if (!more) continue;
                int a0 = start + k, a1 = start + (k + 1) % sides;
                m.T.Add(a0); m.T.Add(a1); m.T.Add(a0 + sides); m.T.Add(a1); m.T.Add(a1 + sides); m.T.Add(a0 + sides);
            }
        }

        /// <summary>Locs: tapered strands that lie back over the head from points spread over the scalp, then hang.</summary>
        static void Strands(PersonMesh m, People all, Person who, Vector3 head, int bone, bool near)
        {
            var p = all.Get("Scalp");
            Vector3[] at = all.Place(p, who);
            var look = who.Look;
            Vector3 middle = head + new Vector3(0, 0.05f, 0.005f);
            var reach = new Reach(all.Place(all.Get("Skin"), who), middle);
            var roots = new List<Vector3>();
            float apart = near ? 0.0155f : 0.0235f;
            for (int i = 0; i < at.Length; i++)
            {
                if (Hairline(p.Extra, i, look.hairline) < 0.004f) continue;
                var away = at[i] - middle;
                if (away.Length() < 0.8f * reach.At(Vector3.Normalize(away))) continue; // the inside of the mouth
                bool free = true;
                foreach (var r in roots) if (Vector3.DistanceSquared(r, at[i]) < apart * apart) { free = false; break; }
                if (free) roots.Add(at[i]);
            }
            int sides = near ? 5 : 3, steps = near ? 11 : 5;
            var luck = new Random(who.Joints.Length + (int)(head.Y * 1e5f) + look.brows * 31);
            float R() => (float)luck.NextDouble() - 0.5f;
            float usual = 0.1675f + R() * 0.085f, parting = 0.012f * R();
            foreach (var root in roots)
            {
                // Those from the crown lie over the ones below.
                float high = Math.Max(0, (root.Y - middle.Y) / 0.12f), side = root.X > parting ? 1 : -1;
                float length = usual * (1 + R() * 0.3f) * (1 + high * 0.35f), lie = 0.003f + high * 0.011f + (R() + 0.5f) * 0.004f;
                float thick = (near ? 0.0051f : 0.0079f) + (R() + 0.5f) * 0.0013f, swayX = R() * 0.25f, swayZ = R() * 0.25f, spin = R() * 6;
                Vector3 q = root, dir = Vector3.Zero;
                for (int s = 0; s <= steps; s++)
                {
                    float t = s / (float)steps;
                    var d = q - middle;
                    // Away from the face first: outwards and back until it is past the temple, then straight down.
                    float front = Math.Max(0, Math.Min(1, (d.Z + 0.015f) / 0.05f)), top = Math.Max(0, Math.Min(1, d.Y / 0.09f));
                    var want = Vector3.Normalize(new Vector3(side * (0.25f * top + 0.55f * top * front) + swayX, -0.35f - 0.65f * (1 - front * top), -1.25f * front - 0.35f * top + swayZ));
                    float keep = MathF.Pow(0.55f, 16f / steps);
                    dir = s == 0 ? want : Vector3.Normalize(dir * keep + want * (1 - keep));
                    var next = q + dir * (length / steps);
                    // Slide over the head, the ears and the neck instead of through them.
                    var outwards = next - middle;
                    float far = outwards.Length(), clear = reach.At(outwards / far) + lie * Math.Min(1, 0.3f + t * 3);
                    if (far < clear) next = middle + outwards * (clear / far);
                    if (Vector3.DistanceSquared(next, q) > 1e-10f) dir = Vector3.Normalize(next - q);
                    var u = Vector3.Normalize(Vector3.Cross(dir, MathF.Abs(dir.Y) > 0.9f ? Vector3.UnitX : Vector3.UnitY));
                    var v = Vector3.Cross(dir, u);
                    float wide = thick * (1 - 0.3f * t) * (0.93f + 0.14f * MathF.Sin(s * 2.4f + spin)) * (s == steps ? 0.4f : 1);
                    var here = q;
                    Ring(m, bone, sides, s < steps, Math.Max(0, t * 1.6f - 0.6f), 0.6f + 0.4f * t, dir, t * length * 60, k =>
                    {
                        float a = k * 2 * MathF.PI / sides;
                        Vector3 o = u * MathF.Cos(a) + v * MathF.Sin(a);
                        return (here + o * wide, o);
                    });
                    q = next;
                }
            }
        }

        /// <summary>Cornrows: thin plaits that follow the head from the hairline to the nape and end in short tails.</summary>
        static void Plaits(PersonMesh m, People all, Person who, Vector3 head, int bone)
        {
            const int rows = 19, sides = 5;
            const float plait = 0.0115f;
            var p = all.Get("Scalp");
            Vector3[] at = all.Place(p, who);
            var middle = head + new Vector3(0, 0.055f, 0.004f);
            var ways = new List<(Vector3 way, float far, float hair)>();
            for (int i = 0; i < at.Length; i++)
            {
                var d = at[i] - middle;
                float far = d.Length();
                if (far > 0.07f) ways.Add((d / far, far, Hairline(p.Extra, i, who.Look.hairline)));
            }
            var luck = new Random(who.Joints.Length + (int)(head.Y * 1e5f));
            var path = new List<(Vector3 at, Vector3 n)>();
            for (int r = 0; r < rows; r++)
            {
                float lean = ((r + 0.5f) / rows - 0.5f) * 2 * 1.72f;
                path.Clear();
                for (float a = 0.35f; a < 3; a += 0.06f)
                {
                    float c = MathF.Cos(a), s = MathF.Sin(a), far = 0, hair = 0, sum = 0;
                    var way = new Vector3(s * MathF.Sin(lean), s * MathF.Cos(lean), c);
                    foreach (var w in ways)
                    {
                        float near = Vector3.Dot(w.way, way);
                        if (near < 0.985f) continue;
                        float k = 1 / ((1.0003f - near) * (1.0003f - near));
                        far += w.far * k;
                        hair += w.hair * k;
                        sum += k;
                    }
                    if (sum == 0 || hair / sum < 0.0015f)
                    {
                        if (path.Count > 3) break;
                        path.Clear();
                        continue;
                    }
                    path.Add((middle + way * (far / sum), way));
                }
                if (path.Count < 12) continue;      // too short to plait, by the ears
                var last = path[path.Count - 1];
                float tail = 0.03f + (float)luck.NextDouble() * 0.03f;
                for (int k = 1; k <= 5; k++) path.Add((last.at - new Vector3(0, tail * k / 5, 0.004f * MathF.Sin(k / 2.5f)), last.n));
                float total = 0;
                for (int i = 1; i < path.Count; i++) total += Vector3.Distance(path[i].at, path[i - 1].at);
                int steps = (int)(total / (plait / 3.4f)), on = 0;
                float passed = 0, link = Vector3.Distance(path[1].at, path[0].at);
                for (int j = 0; j <= steps; j++)
                {
                    float want = total * j / steps;
                    while (on < path.Count - 2 && passed + link < want) { passed += link; on++; link = Vector3.Distance(path[on + 1].at, path[on].at); }
                    float t = Math.Min(1, (want - passed) / Math.Max(1e-6f, link));
                    Vector3 here = Vector3.Lerp(path[on].at, path[on + 1].at, t), outwards = Vector3.Normalize(Vector3.Lerp(path[on].n, path[on + 1].n, t));
                    var along = Vector3.Normalize(path[on + 1].at - path[on].at);
                    var across = Vector3.Normalize(Vector3.Cross(outwards, along));
                    var up = Vector3.Cross(along, across);
                    if (Vector3.Dot(up, outwards) < 0) up = -up;
                    float end = Math.Min(1, Math.Min(j / 4f, (steps - j) / 5f + 0.25f));
                    Ring(m, bone, sides, j < steps, 0, 0.75f, along, want * 60, k =>
                    {
                        // Two strands crossing over: each side swells in turn.
                        float w = k * 2 * MathF.PI / sides + 0.3f, side = MathF.Cos(w);
                        float swell = 1 + 0.24f * MathF.Sin(want / plait * 2 * MathF.PI + (side > 0 ? 0 : MathF.PI)) * MathF.Abs(side) + 0.07f * MathF.Cos(want / plait * 4 * MathF.PI);
                        var o = across * (side * 0.0064f) + up * (MathF.Sin(w) * 0.0046f + 0.0022f);
                        var n = Vector3.Normalize(across * (side + 0.5f * MathF.Cos(want / plait * 2 * MathF.PI) * MathF.Abs(side)) + up * MathF.Sin(w));
                        return (here + o * (swell * end), n);
                    });
                }
            }
        }
    }
}
