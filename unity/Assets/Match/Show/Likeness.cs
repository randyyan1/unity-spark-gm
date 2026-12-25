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
        const int Skin = 10, Fur = 11, Locs = 12, BeardFur = 13, Jersey = 14, Shorts = 15;

        sealed class Cut { public float Stubble, Top, Side, Curl, Rows, Comb, Flat, Dense = 1; public int Layers; public string Card; public bool HasLocs; }

        // Lengths in metres. Top and side are hair on the crown and round the ears; curl is how clumped it grows.
        static readonly Dictionary<string, Cut> cuts = new Dictionary<string, Cut>
        {
            ["bald"] = new Cut { Stubble = 0.12f },
            ["buzz"] = new Cut { Stubble = 0.85f, Top = 0.0042f, Side = 0.003f, Curl = 0.1f, Layers = 4 },
            ["fade"] = new Cut { Stubble = 0.9f, Top = 0.013f, Side = 0.0016f, Curl = 0.55f, Layers = 7 },
            ["hightop"] = new Cut { Stubble = 0.9f, Top = 0.066f, Side = 0.0025f, Curl = 0.75f, Layers = 14, Flat = 1 },
            ["afro"] = new Cut { Stubble = 0.95f, Top = 0.062f, Side = 0.044f, Curl = 0.95f, Layers = 14 },
            ["curls"] = new Cut { Stubble = 0.9f, Top = 0.034f, Side = 0.0035f, Curl = 1, Layers = 12, Dense = 0.95f },
            ["crop"] = new Cut { Stubble = 0.75f, Top = 0.016f, Side = 0.007f, Curl = 0.2f, Layers = 8, Comb = 0.9f },
            ["braids"] = new Cut { Stubble = 0.35f, Top = 0.0085f, Side = 0.0075f, Curl = 0.35f, Layers = 7, Rows = 3.9f },
            ["dreads"] = new Cut { Stubble = 0.85f, Top = 0.012f, Side = 0.01f, Curl = 0.8f, Layers = 5, HasLocs = true },
            ["quiff"] = new Cut { Stubble = 0.75f, Top = 0.03f, Side = 0.005f, Curl = 0.12f, Layers = 13, Comb = -0.9f },
            ["slick"] = new Cut { Stubble = 0.5f, Card = "Hair_short04" },
            ["swept"] = new Cut { Stubble = 0.5f, Card = "Hair_short01" },
        };

        /// <summary>Beard shade on the skin, then lengths on the jaw, the chin and the lip.</summary>
        static readonly Dictionary<string, float[]> facial = new Dictionary<string, float[]>
        {
            ["stubble"] = new[] { 0.5f, 0, 0, 0 }, ["goatee"] = new[] { 0.4f, 0, 0.0055f, 0.0045f }, ["short"] = new[] { 0.75f, 0.0042f, 0.0058f, 0.0042f }, ["full"] = new[] { 0.85f, 0.0125f, 0.0165f, 0.0065f }
        };
        static readonly float[] clean = { 0.06f, 0, 0, 0 };

        static Cut CutOf(LookSpec l) => cuts.TryGetValue(l.hairstyle ?? "", out var c) ? c : cuts["buzz"];
        static float[] FacialOf(LookSpec l) => facial.TryGetValue(l.beardStyle ?? "", out var f) ? f : clean;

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

        /// <summary>Everything the shader needs that is not a corner: x beard shade, y sleeve, z clipped scalp.</summary>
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
            if (!o.Suit) o.Sleeve = l.sleeve ? 1 : 0;
            o.Headband = l.headband;
            string tone = l.tight ? "dark" : "light";
            o.SkinTex = $"people_{tone}_young";
            o.OldTex = $"people_{tone}_old";
            o.EyeTex = "people_eye_" + (l.iris == "lightbrown" ? "brownlight" : l.iris);
            o.Age = new Vector4(l.lines, l.grey, l.beardGrey, l.tight ? 0.8f : 1);
            o.Style = new Vector4(cut.Curl, cut.Rows, cut.Comb, l.tight ? 0.75f : 0.25f);
        }

        // ---- meshes -----------------------------------------------------------------------------

        /// <summary>Adds the triangles of a piece, and only the corners they use.</summary>
        static void Append(PersonMesh m, People.Piece p, Detail detail, Vector3[] at, Vector3[] n, Func<int, Vector4> part)
        {
            var place = new int[p.Count];
            foreach (int i in p.At(detail))
            {
                if (place[i] == 0)
                {
                    m.P.Add(at[i]);
                    m.N.Add(n[i]);
                    m.Uv.Add(p.Uv[i]);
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
            Append(m, skin, detail, at, n, i =>
            {
                // Scalp and beard as distances from their edges, so the line stays crisp between corners.
                float hair = Math.Max(-3, Math.Min(Mix(0.4f, 1, e[People.Fade][i]), Hairline(e, i, look.hairline) * 250));
                float face = Math.Max(-3, Math.Min(1, Bearded(e, i, beard) * 130));
                float arm = 0;
                for (int k = i * 4; k < i * 4 + 4; k++) if (skin.Bones[k] == armR || skin.Bones[k] == armR + 1) arm += skin.Weights[k] / 255f;
                bool head = at[i].Y > shoulder + 0.08f;
                return new Vector4(Skin, head ? hair : -3, head ? face : arm, e[People.Sky][i]);
            });
            Wear(m, all, who, "Eyes", 1, detail);
            if (suit) { Wear(m, all, who, "Suit", 7, detail); Wear(m, all, who, "DressShoes", 8, detail); }
            else { Wear(m, all, who, "Jersey", Jersey, detail); Wear(m, all, who, "Shorts", Shorts, detail); Wear(m, all, who, "Shoes", 2, detail); }
            if (look.headband && !suit && detail != Detail.Faint) Band(m, all, who, skeleton.Find("Head"), at);
            return m;
        }

        static void Wear(PersonMesh m, People all, Person who, string name, int part, Detail detail)
        {
            var p = all.Get(name);
            Vector3[] at = all.Place(p, who), n = People.Normals(p, at);
            // Cloth carries centimetres to its cut edge and to the waistband; the shader trims it and draws the piping.
            Append(m, p, detail, at, n, i => part < Jersey ? new Vector4(part, 0, 0, 1)
                : new Vector4(part, p.Extra[0][i] * 100, p.Extra[1][i] * 100, part == Shorts ? 0.75f + 0.25f * Step(0.05f, 0.16f, MathF.Abs(at[i].X)) : 1));
        }

        /// <summary>Hair, beard, brows and lashes. They share one picture, people_hair.</summary>
        public static PersonMesh HairOf(People all, Person who, Skeleton skeleton, Detail detail)
        {
            bool near = detail == Detail.Full;
            var m = new PersonMesh();
            var look = who.Look;
            var cut = CutOf(look);
            Vector3 head = who.Joints[skeleton.Find("Head")];
            if (cut.Layers > 0) Grow(m, all, who, head, all.Get("Scalp"), near ? cut.Layers : Math.Min(5, 2 + cut.Layers / 4), cut, null, detail);
            var beard = FacialOf(look);
            if (beard[2] > 0 && look.beardAmount > 0.15f) Grow(m, all, who, head, all.Get("Chin"), beard[1] > 0.01f ? (near ? 9 : 4) : near ? 5 : 3, null, beard, detail);
            if (cut.Card != null) Cards(m, all, who, cut.Card, 0);
            Cards(m, all, who, "Brows" + (Math.Max(0, Math.Min(5, look.brows)) + 1), -0.3f);
            if (near) Cards(m, all, who, "Lashes", -0.92f);
            if (cut.HasLocs) Strands(m, all, who, head, skeleton.Find("Head"), near);
            return m;
        }

        static void Cards(PersonMesh m, People all, Person who, string name, float shade)
        {
            var p = all.Get(name);
            Vector3[] at = all.Place(p, who), n = People.Normals(p, at);
            // Close to the face the cards take its light instead of their own.
            Append(m, p, Detail.Full, at, n, i => new Vector4(9, shade, 0, 1));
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
                    float len = Mix(cut.Side, cut.Top, top * (1 - cut.Flat));
                    way[i] = n[i] + new Vector3(0, MathF.Abs(cut.Comb) * 0.35f, cut.Comb) * 0.6f;
                    way[i] = Vector3.Normalize(way[i]);
                    if (cut.Flat > 0)
                    {
                        // A flat top grows straight up and is cut to one height instead of one length.
                        way[i] = Vector3.Normalize(Vector3.Lerp(way[i], new Vector3(n[i].X * 0.12f, 1, n[i].Z * 0.12f), Step(0.1f, 0.45f, grown)));
                        len = Mix(len, Math.Max(cut.Side, Math.Min(cut.Top * 1.6f, (crown + 0.03f - at[i].Y) / Math.Max(0.2f, way[i].Y))), Step(0.4f, 0.95f, grown));
                    }
                    zone[i] = Hairline(e, i, look.hairline);
                    length[i] = len * Step(-0.004f, 0.012f, zone[i]);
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
                    length[i] = look.beardAmount * Math.Max(Math.Max(beard[1] * Step(-0.003f, 0.02f, e[People.Beard][i]), beard[2] * Step(-0.002f, 0.012f, e[People.Goatee][i])), beard[3] * Step(-0.002f, 0.008f, e[People.Stache][i]));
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

        /// <summary>Locs: tapered strands hanging from points spread over the scalp.</summary>
        static void Strands(PersonMesh m, People all, Person who, Vector3 head, int bone, bool near)
        {
            var p = all.Get("Scalp");
            Vector3[] at = all.Place(p, who), n = People.Normals(p, at);
            var look = who.Look;
            var roots = new List<int>();
            for (int i = 0; i < at.Length; i++)
            {
                if (Hairline(p.Extra, i, look.hairline) < 0.008f) continue;
                bool free = true;
                foreach (int r in roots) if (Vector3.DistanceSquared(at[r], at[i]) < 0.0168f * 0.0168f) { free = false; break; }
                if (free) roots.Add(i);
            }
            int sides = near ? 6 : 3, steps = near ? 9 : 5;
            var luck = new Random(who.Joints.Length + (int)(head.Y * 1e5f) + look.brows * 31);
            float R() => (float)luck.NextDouble();
            float all_ = 0.1f + R() * 0.1f;
            foreach (int i in roots)
            {
                int start = m.P.Count;
                Vector3 r = at[i], nr = n[i], sway = new Vector3((R() - 0.5f) * 0.35f, 0, (R() - 0.5f) * 0.35f);
                float front = Math.Max(0, r.Z - head.Z - 0.02f) * 9, over = Math.Max(0, nr.Y), side = r.X > 0.012f + 0.01f * R() ? 1 : -1;
                // Leaves the scalp low and away from a side parting, falls clear of the face, then hangs.
                var dir = new Vector3(nr.X * 0.9f + side * over * 0.75f, nr.Y * 0.3f, nr.Z * 0.7f - front * 0.55f - over * 0.25f);
                float length = all_ * (0.85f + R() * 0.3f) * (1 + over * 0.5f), thick = (near ? 0.0046f : 0.006f) + R() * 0.0012f, spin = R() * 6;
                Vector3 q = r - nr * 0.004f;
                for (int s = 0; s <= steps; s++)
                {
                    float t = s / (float)steps, wide = thick * (1 - 0.35f * t) * (0.94f + 0.12f * MathF.Sin(s * 2.4f + spin)) * (s == steps ? 0.45f : 1);
                    var d = Vector3.Normalize(dir);
                    var u = Vector3.Normalize(Vector3.Cross(d, MathF.Abs(d.Y) > 0.9f ? Vector3.UnitX : Vector3.UnitY));
                    var v = Vector3.Cross(d, u);
                    for (int k = 0; k < sides; k++)
                    {
                        float a = k * 2 * MathF.PI / sides;
                        Vector3 o = u * MathF.Cos(a) + v * MathF.Sin(a);
                        m.P.Add(q + o * wide);
                        m.N.Add(o);
                        m.Uv.Add(new Vector2(k / (float)sides, t * length * 60));
                        m.Bone.Add(new Vector4(bone, 0, 0, 0));
                        m.Weight.Add(new Vector4(1, 0, 0, 0));
                        m.Part.Add(new Vector4(Locs, 0, 0, 0.6f + 0.4f * t));
                        if (s == steps) continue;
                        int a0 = start + s * sides + k, a1 = start + s * sides + (k + 1) % sides;
                        m.T.Add(a0); m.T.Add(a1); m.T.Add(a0 + sides); m.T.Add(a1); m.T.Add(a1 + sides); m.T.Add(a0 + sides);
                    }
                    q += d * (length / steps);
                    // Slide round the head instead of through it.
                    Vector3 c = q - head - new Vector3(0, 0.045f, 0.012f);
                    float inside = new Vector3(c.X / 0.088f, c.Y / 0.118f, c.Z / 0.108f).Length();
                    if (inside < 1.06f && q.Y > head.Y - 0.02f) q = head + new Vector3(0, 0.045f, 0.012f) + c * (1.06f / inside);
                    else if (q.Y <= head.Y - 0.02f)
                    {
                        float dx = q.X - head.X, dz = q.Z - head.Z + 0.012f, away = MathF.Sqrt(dx * dx + dz * dz);
                        if (away < 0.076f) { q.X = head.X + dx / away * 0.076f; q.Z = head.Z - 0.012f + dz / away * 0.076f; }
                    }
                    dir = new Vector3(d.X * 0.72f + sway.X * 0.2f, d.Y * 0.72f - 0.42f, d.Z * 0.72f + sway.Z * 0.2f - (q.Z > head.Z + 0.06f ? 0.16f : 0));
                }
            }
        }

        /// <summary>A loop round the brow that follows whatever head it is on, a little lower at the back.</summary>
        static void Band(PersonMesh m, People all, Person who, int bone, Vector3[] skin)
        {
            const int around = 40;
            Vector3 head = who.Joints[bone];
            float midY = head.Y + 0.1126f, midZ = head.Z + 0.012f;
            float Tilt(float z) => Math.Max(0, 0.05f - z) * 0.13f;
            // How far the skull reaches in each direction, just above, at and below the band.
            var reach = new float[3, around];
            foreach (var v in skin)
            {
                float x = v.X - head.X, z = v.Z - midZ, y = v.Y + Tilt(z) - midY, far = MathF.Sqrt(x * x + z * z);
                if (MathF.Abs(y) > 0.03f || far < 0.055f || far > 0.13f) continue;
                float a = MathF.Atan2(x, z) / (2 * MathF.PI) * around;
                for (int r = 0; r < 3; r++)
                {
                    if (MathF.Abs(y - (r - 1) * 0.018f) > 0.0125f) continue;
                    for (int k = (int)MathF.Floor(a) - 1; k <= (int)MathF.Floor(a) + 2; k++) { int j = ((k % around) + around) % around; reach[r, j] = Math.Max(reach[r, j], far); }
                }
            }
            for (int r = 0; r < 3; r++)
            {
                for (int k = 0; k < around; k++) if (reach[r, k] == 0) reach[r, k] = reach[r, (k + around - 1) % around] > 0 ? reach[r, (k + around - 1) % around] : 0.09f;
                for (int pass = 0; pass < 3; pass++)
                {
                    var was = new float[around];
                    for (int k = 0; k < around; k++) was[k] = reach[r, k];
                    for (int k = 0; k < around; k++) reach[r, k] = (was[k] * 2 + was[(k + 1) % around] + was[(k + around - 1) % around]) / 4;
                }
            }
            // Across the towelling: tucked in at the rims, full in the middle.
            float[] up = { -1, -0.9f, -0.4f, 0.4f, 0.9f, 1 }, proud = { 0, 0.0042f, 0.0066f, 0.0066f, 0.0042f, 0 };
            int first = m.P.Count;
            for (int s = 0; s < up.Length; s++)
                for (int k = 0; k < around; k++)
                {
                    float a = k * 2 * MathF.PI / around, t = up[s] + 1;
                    int low = t < 1 ? 0 : 1;
                    float far = Mix(reach[low, k], reach[low + 1, k], t - low) + proud[s] + 0.001f;
                    var way = new Vector3(MathF.Sin(a), 0, MathF.Cos(a));
                    float y = midY + up[s] * 0.0185f, z = way.Z * far;
                    m.P.Add(new Vector3(head.X + way.X * far, y - Tilt(z), midZ + z));
                    m.N.Add(Vector3.Normalize(way + new Vector3(0, up[s] * 0.7f, 0)));
                    m.Uv.Add(Vector2.Zero);
                    m.Bone.Add(new Vector4(bone, 0, 0, 0));
                    m.Weight.Add(new Vector4(1, 0, 0, 0));
                    m.Part.Add(new Vector4(4, 0, 0, 1));
                    if (s == up.Length - 1) continue;
                    int i = first + s * around + k, j = first + s * around + (k + 1) % around;
                    m.T.Add(i); m.T.Add(i + around); m.T.Add(j); m.T.Add(j); m.T.Add(i + around); m.T.Add(j + around);
                }
        }
    }
}
