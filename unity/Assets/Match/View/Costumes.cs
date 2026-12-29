using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using N = System.Numerics;

namespace Bm.Match.View
{
    /// <summary>
    /// Draws the mascot and the dancers for the Painter. Fur is the same skin drawn several times, each time a little further out:
    /// a dozen layers when he fills the picture, three from the far side of the arena.
    /// </summary>
    public sealed class Costumes : System.IDisposable
    {
        static readonly int bones = Shader.PropertyToID("_Bones"), sway = Shader.PropertyToID("_Sway"), kit = Shader.PropertyToID("_Kit"), trim = Shader.PropertyToID("_Trim"), pass = Shader.PropertyToID("_Pass"),
            shell = Shader.PropertyToID("_Shell"), kitTex = Shader.PropertyToID("_KitTex"), skinTex = Shader.PropertyToID("_SkinTex"), eyeTex = Shader.PropertyToID("_EyeTex"), hairTex = Shader.PropertyToID("_HairTex"),
            skinTint = Shader.PropertyToID("_SkinTint"), hairTint = Shader.PropertyToID("_HairTint"), age = Shader.PropertyToID("_Age"), style = Shader.PropertyToID("_Style"), look = Shader.PropertyToID("_Look");
        const int Layers = 12;
        /// <summary>Metres from the bottom of the picture to the top beyond which the plainest figures serve, without a reflection.</summary>
        const float Far = 8;

        sealed class Worn
        {
            public Mesh Body, Hair, NearBody, NearHair, FaintBody, FaintHair;
            public MaterialPropertyBlock Block, Mirror;
            public MaterialPropertyBlock[] Shells;      // the mascot's, one for every layer
        }

        readonly Camera camera;
        readonly System.Func<string, Texture2D> picture;
        readonly List<Object> made = new List<Object>();
        readonly Dictionary<Actor, Worn> worn = new Dictionary<Actor, Worn>();
        readonly Dictionary<Outfit, Texture2D> prints = new Dictionary<Outfit, Texture2D>();
        readonly N.Vector4[] rows = new N.Vector4[105];
        readonly Vector4[] matrix = new Vector4[105];
        readonly Material plush, plushMirror, plushShadow, squad, squadMirror, squadShadow, hair, hairMirror;
        static readonly Bounds everywhere = new Bounds(Vector3.zero, Vector3.one * 400);
        bool tailored;

        public Costumes(Camera camera, System.Func<string, Texture2D> picture)
        {
            this.camera = camera;
            this.picture = picture;
            Material Make(string shader, int queue) => Keep(new Material(Resources.Load<Shader>("Shaders/" + shader)) { renderQueue = queue });
            plushMirror = Make("Plush", 1900);
            squadMirror = Make("Squad", 1900);
            hairMirror = Make("Hair", 1901);
            plush = Make("Plush", 2001);
            squad = Make("Squad", 2000);
            hair = Make("Hair", 2010);
            plushShadow = Make("PlushShadow", 2000);
            squadShadow = Make("SquadShadow", 2000);
        }

        T Keep<T>(T thing) where T : Object { made.Add(thing); return thing; }

        /// <summary>Whether this one is dressed here and not by the Painter.</summary>
        public static bool Wears(Actor a) => a.Costume != null || a.Dancer >= 0;

        Worn Dress(Actor a)
        {
            if (worn.TryGetValue(a, out var w)) return w;
            w = new Worn { Block = new MaterialPropertyBlock(), Mirror = new MaterialPropertyBlock() };
            var o = a.Outfit;
            var blocks = new List<MaterialPropertyBlock> { w.Block, w.Mirror };
            if (a.Costume != null)
            {
                w.Body = Keep(Suit(a.Costume));
                w.Shells = new MaterialPropertyBlock[Layers];
                for (int i = 0; i < Layers; i++) blocks.Add(w.Shells[i] = new MaterialPropertyBlock());
            }
            else
            {
                w.Body = Keep(Convert.Person(a.Squad.Dress(a.Dancer, Match.Detail.Light)));
                w.FaintBody = Keep(Convert.Person(a.Squad.Dress(a.Dancer, Match.Detail.Faint)));
                w.FaintHair = Keep(Convert.Person(a.Squad.HairOf(a.Dancer, Match.Detail.Faint)));
                w.Hair = Keep(Convert.Person(a.Squad.HairOf(a.Dancer, Match.Detail.Light)));
            }
            foreach (var b in blocks)
            {
                b.SetVector(kit, Convert.V4(o.Kit));
                b.SetVector(trim, Convert.V4(o.Trim));
                b.SetVector(pass, new Vector4(b == w.Mirror ? 1 : 0, 0, 0.45f, 0));
                b.SetVector(shell, new Vector4(0, 1, 0, 0));
                b.SetTexture(kitTex, Print(o));
                if (a.Dancer < 0) continue;
                var her = a.Squad.Women[a.Dancer];
                b.SetVector(skinTint, new Vector4(her.Shade, her.Shade, her.Shade, 1));
                b.SetVector(hairTint, Convert.V4(her.HairTint));
                b.SetTexture(skinTex, picture(her.SkinTex));
                b.SetTexture(eyeTex, picture(her.EyeTex));
                b.SetTexture(hairTex, picture("squad_hair"));
                b.SetVector(age, new Vector4(0, 0, 0, 1));
                b.SetVector(style, Vector4.zero);
                b.SetVector(look, Vector4.zero);
            }
            worn[a] = w;
            return w;
        }

        /// <summary>The print on the shirt. The dancers all wear the same one.</summary>
        Texture2D Print(Outfit o)
        {
            if (prints.TryGetValue(o, out var t)) return t;
            t = Keep(new Texture2D(Outfit.PrintSize, Outfit.PrintSize, TextureFormat.RGBA32, true, false) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 4 });
            t.SetPixelData(o.Print, 0);
            t.Apply(true, true);
            o.Print = null;
            return prints[o] = t;
        }

        static Vector4 All(N.Vector4 v) => new Vector4(v.X, v.Y, v.Z, v.W);

        /// <summary>All of it first, then once more only what has fur; and both again with fewer triangles.</summary>
        static Mesh Suit(Costume c)
        {
            int n = c.P.Length;
            var at = new Vector3[n];
            var up = new Vector3[n];
            var colour = new Color[n];
            var uv = new Vector2[n];
            var hold = new Vector4[n];
            var coat = new Vector2[n];
            for (int i = 0; i < n; i++)
            {
                at[i] = Convert.V(c.P[i]);
                up[i] = Convert.V(c.N[i]);
                colour[i] = All(c.Colour[i]);
                uv[i] = new Vector2(c.Uv[i].X, c.Uv[i].Y);
                hold[i] = All(c.Hold[i]);
                coat[i] = new Vector2(c.Coat[i].X, c.Coat[i].Y);
            }
            var m = new Mesh();
            m.SetVertices(at);
            m.SetNormals(up);
            m.SetColors(colour);
            m.SetUVs(0, uv);
            m.SetUVs(1, hold);
            m.SetUVs(2, coat);
            m.subMeshCount = 4;
            m.SetTriangles(c.Triangles, 0, false);
            m.SetTriangles(c.Furry, 1, false);
            m.SetTriangles(c.Faint, 2, false);
            m.SetTriangles(c.FaintFurry, 3, false);
            m.bounds = everywhere;
            m.UploadMeshData(true);
            return m;
        }

        /// <summary>Where the bones are now. Comes before the shadows, once a frame for everybody there.</summary>
        public void Pose(Actor a, CommandBuffer shadows)
        {
            var w = Dress(a);
            a.Body.Rows(rows);
            for (int i = 0; i < 105; i++) matrix[i] = All(rows[i]);
            Vector4 cloth = Convert.V4(a.Body.Sway);
            void Set(MaterialPropertyBlock b) { b.SetVectorArray(bones, matrix); b.SetVector(sway, cloth); }
            Set(w.Block);
            Set(w.Mirror);
            if (w.Shells != null) foreach (var b in w.Shells) Set(b);
            if (shadows == null) return;
            if (a.Costume != null) shadows.DrawMesh(w.Body, Matrix4x4.identity, plushShadow, 2, 0, w.Block);
            else shadows.DrawMesh(w.FaintBody, Matrix4x4.identity, squadShadow, 0, 0, w.Block);
        }

        public void Begin() => tailored = false;

        public void Draw(Actor a, int quality, bool reflected)
        {
            var w = Dress(a);
            // Metres from the bottom of the picture to the top, where they stand.
            float seen = Vector3.Distance(camera.transform.position, Convert.V(a.Body.Chest)) * Mathf.Tan(camera.fieldOfView * Mathf.Deg2Rad / 2) * 2;
            bool far = seen > Far;
            reflected &= !far;
            if (a.Costume != null)
            {
                Put(w.Body, plush, w.Block, far ? 2 : 0);
                int layers = seen < 5.5f ? Layers : !far ? 7 : 4;
                // Never fewer than four: with only the skin and the tips, the tips are white specks on bare cloth.
                if (quality < 2) layers = Mathf.Max(4, layers * 2 / 3);
                for (int i = 1; i < layers; i++)
                {
                    w.Shells[i].SetVector(shell, new Vector4(i / (layers - 1f), layers, 0, 0));
                    Put(w.Body, plush, w.Shells[i], far ? 3 : 1);
                }
                w.Block.SetVector(shell, new Vector4(0, layers, 0, 0));
                if (reflected) Put(w.Body, plushMirror, w.Mirror, 2);
                return;
            }
            Mesh body = far ? w.FaintBody : w.Body, head = far ? w.FaintHair : w.Hair;
            if (seen < (quality == 0 ? 3.5f : 5.5f))
            {
                // One detailed body a frame, so a cut to a close view does not stall.
                if (w.NearBody == null && !tailored)
                {
                    tailored = true;
                    w.NearBody = Keep(Convert.Person(a.Squad.Dress(a.Dancer, Match.Detail.Full)));
                    w.NearHair = Keep(Convert.Person(a.Squad.HairOf(a.Dancer, Match.Detail.Full)));
                }
                body = w.NearBody ?? body;
                head = w.NearHair ?? head;
            }
            Put(body, squad, w.Block);
            Put(head, hair, w.Block);
            if (!reflected) return;
            Put(w.FaintBody, squadMirror, w.Mirror);
            if (quality == 2) Put(w.FaintHair, hairMirror, w.Mirror);
        }

        void Put(Mesh mesh, Material material, MaterialPropertyBlock block, int part = 0)
        {
            var p = new RenderParams(material) { camera = camera, matProps = block, worldBounds = everywhere, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
            Graphics.RenderMesh(p, mesh, part, Matrix4x4.identity);
        }

        public void Dispose()
        {
            foreach (var o in made) if (o != null) Object.Destroy(o);
        }
    }
}
