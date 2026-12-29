using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using N = System.Numerics;

namespace Bm.Match.View
{
    /// <summary>
    /// Draws a Show. Skinning, shadows, floor reflections and tone mapping all happen in the match's own shaders,
    /// so a frame is about sixty draws and no full-screen passes, which is what a laptop's built-in graphics can hold. Only the
    /// high setting adds some (Finish.cs).
    /// </summary>
    public sealed class Painter
    {
        const int ShadowSize = 1536;
        static readonly int bones = Shader.PropertyToID("_Bones"), skinTint = Shader.PropertyToID("_SkinTint"), hairTint = Shader.PropertyToID("_HairTint"), kit = Shader.PropertyToID("_Kit"),
            trim = Shader.PropertyToID("_Trim"), shoe = Shader.PropertyToID("_Shoe"), look = Shader.PropertyToID("_Look"), pass = Shader.PropertyToID("_Pass"), skinTex = Shader.PropertyToID("_SkinTex"),
            kitTex = Shader.PropertyToID("_KitTex"), shoeTex = Shader.PropertyToID("_ShoeTex"), hairTex = Shader.PropertyToID("_HairTex"), eyeTex = Shader.PropertyToID("_EyeTex"), signMode = Shader.PropertyToID("_SignMode"), sway = Shader.PropertyToID("_Sway"),
            oldTex = Shader.PropertyToID("_OldTex"), age = Shader.PropertyToID("_Age"), style = Shader.PropertyToID("_Style"), cut = Shader.PropertyToID("_Cut"), markTex = Shader.PropertyToID("_MarkTex"),
            shoeAccent = Shader.PropertyToID("_ShoeAccent"), shoeSole = Shader.PropertyToID("_ShoeSole"), sockId = Shader.PropertyToID("_Sock");

        static readonly int wornId = Shader.PropertyToID("_Worn"), gearTint = Shader.PropertyToID("_GearTint"), legTint = Shader.PropertyToID("_LegTint");
        readonly Vector4[] worn = new Vector4[4];

        sealed class Dressed { public Dressed Same; public Mesh Body, Hair, NearBody, NearHair, Faint; public MaterialPropertyBlock Block, Mirror; public Texture Print; public Vector4 Look; }
        bool tailored;                      // one detailed body a frame, so a cut to a close view does not stall

        readonly Show show;
        readonly BodyData data;
        readonly Letters letters;
        readonly Camera camera;
        readonly Dictionary<string, Mesh> meshes = new Dictionary<string, Mesh>();
        readonly Dictionary<string, Texture2D> pictures = new Dictionary<string, Texture2D>();
        readonly Dictionary<Actor, Dressed> wardrobe = new Dictionary<Actor, Dressed>();
        readonly List<Object> made = new List<Object>();
        readonly N.Vector4[] rows = new N.Vector4[105];
        readonly Vector4[] matrix = new Vector4[105];

        readonly Material person, mirror, hair, hairMirror, shadow, set, room, glass, floor, crowd, towel, paint, shade, sign, label, ink, card, flag, wall;
        readonly Mesh setMesh, seatMesh, boardTextMesh, rigMesh, glassMesh, courtMesh, paintMesh, crowdMesh, towelMesh, bannerMesh, ballMesh, boardMesh;
        readonly int footL, footR;
        Mesh roomMesh, shadeMesh, netMesh, hoopMesh, scoreMesh, stoolMesh, labelMesh, propMesh, inkMesh, cardMesh, flagMesh, wallMesh;
        readonly Shape scratch = new Shape();
        readonly RenderTexture shadowMap;
        readonly CommandBuffer shadowDraws = new CommandBuffer { name = "Bm shadows" };
        string scored = "";
        int stools = -1;
        bool netDrawn;
        /// <summary>2 is everything, 1 drops half the crowd, 0 also drops reflections.</summary>
        public int Quality = 2;
        /// <summary>The high setting: fans near the lens are bodies.</summary>
        public bool Rich;
        Bodies nearFans;
        readonly Costumes costumes;         // the mascot and the dancers

        public Painter(Show show, BodyData data, Letters letters, Camera camera)
        {
            this.show = show;
            this.data = data;
            this.letters = letters;
            this.camera = camera;
            Material Make(string shader, int queue) { var m = new Material(Resources.Load<Shader>("Shaders/" + shader)) { renderQueue = queue }; made.Add(m); return m; }
            mirror = Make("Person", 1900);
            hairMirror = Make("Hair", 1901);
            person = Make("Person", 2000);
            hair = Make("Hair", 2010);
            set = Make("Set", 2020);
            room = Make("Room", 2021);
            crowd = Make("Crowd", 2030);
            towel = Make("Towel", 2031);
            card = Make("Card", 2035);
            flag = Make("Flag", 2036);
            wall = Make("Screen", 2037);
            ink = Make("Sign", 2955);
            floor = Make("Floor", 2900);
            paint = Make("Sign", 2950);
            shade = Make("Sign", 2952);
            sign = Make("Sign", 2960);
            glass = Make("Glass", 2980);
            label = Make("Sign", 3000);
            shadow = Make("PersonShadow", 2000);
            if (show.Spirit != null) costumes = new Costumes(camera, Picture);

            var atlas = new Texture2D(letters.Width, letters.Height, TextureFormat.R8, true, true) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 8 };
            atlas.SetPixelData(letters.Pixels, 0);
            atlas.Apply(true, true);
            made.Add(atlas);
            foreach (var m in new[] { paint, shade, sign, label, ink }) m.SetTexture("_Letters", atlas);
            paint.SetVector(signMode, new Vector4(1, 1, 1, 0));
            shade.SetVector(signMode, new Vector4(1, 0, 1, 0));
            ink.SetVector(signMode, new Vector4(1, 1, 1, 0));
            sign.SetVector(signMode, new Vector4(1.1f, 0, 1, 0));
            label.SetVector(signMode, new Vector4(1, 0, 1, 0));
            crowd.SetTexture("_CrowdTex", Picture("crowd"));
            crowd.SetTexture("_CrowdMask", Picture("crowd_mask"));
            floor.SetTexture("_WoodTex", Picture("wood"));
            floor.SetTexture("_CourtTex", PaintCourt());
            foreach (var m in new[] { floor, flag }) m.SetTexture("_LogoTex", Logo(show.Sim.Sides[0].Spec.id));
            Shader.SetGlobalTexture("_ReliefTex", Picture("people_relief"));
            Shader.SetGlobalTexture("_HeadReliefTex", Picture("people_head_relief"));
            foreach (var m in new[] { person, mirror }) m.SetTexture(eyeTex, Picture("eyes"));
            var a = show.Arena;
            var spec = show.Sim.Sides[0].Spec;
            Shader.SetGlobalVector("_TeamA", Convert.V4(Shape.Rgb(spec.primary)));
            Shader.SetGlobalVector("_TeamB", Convert.V4(Shape.Rgb(spec.secondary)));

            setMesh = Keep(Convert.Fill(null, a.Set));
            seatMesh = Keep(Convert.Fill(null, a.Places));
            boardTextMesh = Keep(Convert.Fill(null, a.Boards));
            footL = data.Skeleton.Find("FootL");
            footR = data.Skeleton.Find("FootR");
            rigMesh = Keep(Convert.Fill(null, a.Rig));
            glassMesh = Keep(Convert.Fill(null, a.Glass));
            courtMesh = Keep(Convert.Fill(null, a.Court));
            paintMesh = Keep(Convert.Fill(null, a.Paint));
            crowdMesh = Keep(Convert.Crowd(a.Fans));
            towelMesh = Keep(Convert.Towels(a.Fans));
            bannerMesh = Keep(Convert.Fill(null, a.Banners));
            Shader.SetGlobalVector("_BmGiveaway", Convert.V4(show.Crowd.Shirt));
            Shader.SetGlobalVector("_BmTowel", Convert.V4(show.Crowd.Towel));
            ballMesh = Keep(Ball());
            scratch.Clear();
            scratch.Box(N.Vector3.Zero, new N.Vector3(0.24f, 0.012f, 0.34f), new N.Vector3(0.75f, 0.52f, 0.3f), 0.35f);
            scratch.Box(new N.Vector3(0, 0.008f, 0), new N.Vector3(0.2f, 0.004f, 0.005f), new N.Vector3(0.9f), 0.35f);
            scratch.Box(new N.Vector3(0, 0.008f, 0.13f), new N.Vector3(0.08f, 0.004f, 0.06f), new N.Vector3(0.1f, 0.25f, 0.6f), 0.35f);
            scratch.Box(new N.Vector3(0, 0.008f, -0.13f), new N.Vector3(0.08f, 0.004f, 0.06f), new N.Vector3(0.1f, 0.25f, 0.6f), 0.35f);
            boardMesh = Keep(Convert.Fill(null, scratch));

            var format = SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.RFloat) ? RenderTextureFormat.RFloat : RenderTextureFormat.RHalf;
            shadowMap = new RenderTexture(ShadowSize, ShadowSize, 24, format, RenderTextureReadWrite.Linear) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp, name = "Bm shadows" };
            shadowMap.Create();
            Shader.SetGlobalTexture("_BmShadowTex", shadowMap);
        }

        T Keep<T>(T thing) where T : Object { made.Add(thing); return thing; }

        Texture2D Picture(string name)
        {
            if (!pictures.TryGetValue(name, out var t)) pictures[name] = t = Resources.Load<Texture2D>("Textures/" + name);
            return t;
        }

        /// <summary>A club's logo as amounts of ink and second colour; scripts/build-logos.js draws them. Practice sides are called BOS-1 and BOS-2.</summary>
        Texture2D Logo(string club)
        {
            var t = Picture("logo_" + (club ?? "").Split('-')[0]);
            return t != null ? t : Picture("logo_none");
        }

        RenderTexture PaintCourt()
        {
            var rt = Keep(new RenderTexture(2048, 1084, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { useMipMap = true, autoGenerateMips = false, anisoLevel = 8, wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear });
            var m = Keep(new Material(Resources.Load<Shader>("Shaders/Court")));
            m.SetVector("_CourtSize", new Vector4(Arena.Painted.X, Arena.Painted.Y, 0, 0));
            m.SetVector("_PaintKey", Convert.V4(show.Arena.KeyPaint));
            m.SetVector("_PaintLine", new Vector4(0.85f, 0.85f, 0.85f, 1));
            m.SetVector("_PaintApron", Convert.V4(show.Arena.ApronPaint));
            m.SetVector("_PaintLogo", Convert.V4(show.Arena.LogoPaint));
            Graphics.Blit(null, rt, m);
            rt.GenerateMips();
            return rt;
        }

        static Mesh Ball()
        {
            var s = new Shape();
            const int n = 20;
            for (int i = 0; i <= n; i++)
                for (int j = 0; j <= n; j++)
                {
                    float a = i * Mathf.PI / n, b = j * 2 * Mathf.PI / n;
                    var d = new N.Vector3(Mathf.Sin(a) * Mathf.Cos(b), Mathf.Cos(a), Mathf.Sin(a) * Mathf.Sin(b));
                    // Seams: two rings and the curved pair.
                    float seam = Mathf.Min(Mathf.Min(Mathf.Abs(d.Y), Mathf.Abs(d.X)), Mathf.Abs(Mathf.Abs(d.Z) - 0.62f - 0.25f * d.Y * d.Y));
                    s.P.Add(d * 0.121f);
                    s.N.Add(d);
                    s.Uv.Add(new N.Vector2(0.72f, 0));
                    var c = seam < 0.03f ? new N.Vector3(0.03f, 0.015f, 0.01f) : new N.Vector3(0.62f, 0.17f, 0.035f);
                    s.Col.Add(new N.Vector4(c, 1));
                    if (i == n || j == n) continue;
                    int k = i * (n + 1) + j;
                    s.T.AddRange(new[] { k, k + 1, k + n + 2, k, k + n + 2, k + n + 1 });
                }
            return Convert.Fill(null, s);
        }

        // ---- people ---------------------------------------------------------------

        Dressed Dress(Actor a)
        {
            if (wardrobe.TryGetValue(a, out var d)) return d;
            var o = a.Outfit;
            // The same man a second time, in the film while he sits in the room: his clothes are made once, only his pose is his own.
            tailors.TryGetValue(o, out var same);
            Mesh Get(string key, System.Func<PersonMesh> build) { if (!meshes.TryGetValue(key, out var m)) meshes[key] = m = Keep(Convert.Person(build())); return m; }
            d = same != null ? new Dressed { Same = same, Body = same.Body, Hair = same.Hair, Faint = same.Faint, Print = same.Print, Look = same.Look, Block = new MaterialPropertyBlock(), Mirror = new MaterialPropertyBlock() } : new Dressed
            {
                Body = o.Who != null ? Keep(Convert.Person(Likeness.Dress(data.Skeleton.People, o.Who, data.Skeleton, o.Suit, Match.Detail.Light))) : Get(o.Key, () => Outfit.Dress(data, o.Build, o.Suit, o.Headband)),
                Hair = o.Who != null ? Keep(Convert.Person(Likeness.HairOf(data.Skeleton.People, o.Who, data.Skeleton, Match.Detail.Light))) : o.HairMesh == "" ? null : Get(o.Build + o.HairMesh, () => Outfit.HairOf(data, o.Build, o.HairMesh)),
                Faint = o.Who != null ? Keep(Convert.Person(Likeness.Dress(data.Skeleton.People, o.Who, data.Skeleton, o.Suit, Match.Detail.Faint))) : null,
                Block = new MaterialPropertyBlock(),
                Mirror = new MaterialPropertyBlock(),
                Look = new Vector4(o.Beard, o.Sleeve, o.Scalp, 0)
            };
            Texture print = same != null ? same.Print : Picture(o.Suit && o.Who != null ? "people_wear_" + o.Wear : "suit");
            if (o.Print != null)
            {
                var t = Keep(new Texture2D(Outfit.PrintSize, Outfit.PrintSize, TextureFormat.RGBA32, true, false) { wrapMode = TextureWrapMode.Clamp, anisoLevel = 4 });
                t.SetPixelData(o.Print, 0);
                t.Apply(true, true);
                print = t;
                o.Print = null;
            }
            d.Print = print;
            foreach (var b in new[] { d.Block, d.Mirror })
            {
                b.SetVector(skinTint, Convert.V4(o.Skin));
                b.SetVector(hairTint, Convert.V4(o.Hair));
                b.SetVector(kit, Convert.V4(o.Kit));
                b.SetVector(trim, Convert.V4(o.Trim));
                b.SetVector(cut, new Vector4(o.Cut.X, o.Cut.Y, o.Cut.Z, o.Cut.W));
                b.SetTexture(markTex, Logo(o.Club));
                b.SetVector(shoe, Convert.V4(o.Shoe));
                b.SetVector(shoeAccent, Convert.V4(o.ShoeTex == null && !o.Suit ? o.Trim : o.ShoeAccent));
                b.SetVector(shoeSole, Convert.V4(o.ShoeSole));
                b.SetVector(sockId, new Vector4(o.Sock.X, o.Sock.Y, o.Sock.Z, o.ShoeCut));
                b.SetVector(pass, new Vector4(b == d.Mirror ? 1 : 0, o.Bands, 0.45f, o.Muscle));
                b.SetTexture(skinTex, Picture(o.SkinTex));
                b.SetTexture(kitTex, print);
                b.SetTexture(shoeTex, Picture(o.Suit && o.Wear != "zip" ? "dress_shoes" : o.Who != null ? o.ShoeTex ?? "people_shoe" : "shoes"));
                if (d.Hair != null) b.SetTexture(hairTex, Picture(o.Who != null ? "people_hair" : "hair_" + o.HairMesh));
                if (o.Who == null) continue;
                b.SetTexture(oldTex, Picture(o.OldTex));
                b.SetTexture(eyeTex, Picture(o.EyeTex));
                b.SetVector(age, new Vector4(o.Age.X, o.Age.Y, o.Age.Z, o.Age.W));
                b.SetVector(style, new Vector4(o.Style.X, o.Style.Y, o.Style.Z, o.Style.W));
                for (int i = 0; i < 4; i++) worn[i] = new Vector4(o.Worn[i].X, o.Worn[i].Y, o.Worn[i].Z, o.Worn[i].W);
                b.SetVectorArray(wornId, worn);
                b.SetVector(gearTint, new Vector4(o.GearTint.X, o.GearTint.Y, o.GearTint.Z, o.Suit && !o.Open ? 0 : 1));
                b.SetVector(legTint, Convert.V4(o.LegTint));
            }
            if (same == null) tailors[o] = d;
            wardrobe[a] = d;
            return d;
        }
        readonly Dictionary<Outfit, Dressed> tailors = new Dictionary<Outfit, Dressed>();

        readonly List<(float size, Actor who)> closest = new List<(float size, Actor who)>();
        readonly HashSet<Actor> detailed = new HashSet<Actor>();

        /// <summary>
        /// Who gets the detailed body and hair this frame. Together they are over 60,000 triangles, so a huddle cannot give them to
        /// everybody: only the few who stand biggest in the picture, and whoever has them already keeps them in a close call.
        /// </summary>
        void Closest()
        {
            closest.Clear();
            float tall = Mathf.Tan(camera.fieldOfView * Mathf.Deg2Rad / 2) * 2, far = Quality == 0 ? 3.5f : 5.5f;
            foreach (var a in show.Actors)
            {
                if (a.Outfit.Who == null || !Seen(a)) continue;
                // Metres from the bottom of the picture to the top, where they stand.
                float size = Vector3.Distance(camera.transform.position, Convert.V(a.Body.Chest)) * tall;
                if (size > far) continue;
                // Whoever the picture is about stands in its middle; a back at the edge comes after.
                Vector3 to = Convert.V(a.Body.Chest) - camera.transform.position;
                size *= 1 + 0.6f * Mathf.Clamp01(Vector3.Angle(new Vector3(to.x, 0, to.z), new Vector3(camera.transform.forward.x, 0, camera.transform.forward.z)) / Mathf.Max(10, camera.fieldOfView));
                closest.Add((detailed.Contains(a) ? size * 0.85f : size, a));
            }
            closest.Sort((x, y) => x.size.CompareTo(y.size));
            detailed.Clear();
            int most = Rich ? 10 : Quality == 0 ? 2 : Quality == 1 ? 3 : 5;
            for (int i = 0; i < closest.Count && i < most; i++) detailed.Add(closest[i].who);
        }

        /// <summary>The detailed body and hair, for those who are big enough in the picture to need them.</summary>
        void Detail(Actor a, Dressed d, out Mesh body, out Mesh head)
        {
            body = d.Body;
            head = d.Hair;
            var who = a.Outfit.Who;
            if (who == null || !detailed.Contains(a)) return;
            d = d.Same ?? d;
            if (d.NearBody == null)
            {
                if (tailored) return;
                tailored = true;
                d.NearBody = Keep(Convert.Person(Likeness.Dress(data.Skeleton.People, who, data.Skeleton, a.Outfit.Suit, Match.Detail.Full)));
                d.NearHair = Keep(Convert.Person(Likeness.HairOf(data.Skeleton.People, who, data.Skeleton, Match.Detail.Full)));
            }
            body = d.NearBody;
            // Fine hair costs nearly as much as the body, so on the lighter settings only the person closest gets it.
            if (Quality == 2 || a == closest[0].who) head = d.NearHair;
        }

        readonly Plane[] sight = new Plane[6];
        /// <summary>Whether any of this person, or their reflection in the floor, can be in the picture.</summary>
        bool Seen(Actor a)
        {
            Vector3 chest = Convert.V(a.Body.Chest);
            return GeometryUtility.TestPlanesAABB(sight, new Bounds(new Vector3(chest.x, 0, chest.z), new Vector3(3, 2 * chest.y + 3, 3)));
        }

        static readonly Bounds everywhere = new Bounds(Vector3.zero, Vector3.one * 400);
        void Draw(Mesh mesh, Material material, MaterialPropertyBlock block = null, int part = 0) => Draw(mesh, material, Matrix4x4.identity, block, part);
        void Draw(Mesh mesh, Material material, Matrix4x4 at, MaterialPropertyBlock block = null, int part = 0)
        {
            var p = new RenderParams(material) { camera = camera, matProps = block, worldBounds = everywhere, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
            Graphics.RenderMesh(p, mesh, part, at);
        }

        // ---- the frame ------------------------------------------------------------

        public void Frame()
        {
            var eye = show.Eye;
            camera.transform.position = Convert.V(eye.At);
            camera.transform.rotation = Quaternion.LookRotation(Convert.V(eye.Look - eye.At), Vector3.up);
            camera.fieldOfView = eye.Fov;
            Vector3 ball = Convert.V(show.Stage.Ball);
            bool close = show.Huddle.Active || show.InReplay;
            Vector3 centre = show.Huddle.Active ? new Vector3(show.Huddle.Centre.X, 0, show.Huddle.Centre.Y) : new Vector3(Mathf.Clamp(ball.x, -8, 8), 0, 0);
            var intro = show.Intro;
            if (intro.Active && intro.Beam > 0) { centre = new Vector3(intro.Spot.X, 0, intro.Spot.Y); close = true; }
            bool room = show.Indoors != null;
            if (show.Film != null) Pictures(show.Film);
            if (room) { centre = new Vector3(0, 0, 0.4f); close = true; }
            Shader.SetGlobalFloat("_BmIndoor", room ? 1 : 0);
            var lamp = show.Stands.Lamp;
            Shader.SetGlobalVector(lights, room ? new Vector4(show.RoomLight, 0, 0, 0) : show.Stands.Active ? new Vector4(1, lamp.X, lamp.Y, 0.45f) : new Vector4(intro.Court, intro.Spot.X, intro.Spot.Y, intro.Beam));
            var gap = show.Stands.Gap;
            Shader.SetGlobalVector("_BmGap", new Vector4(gap.X, gap.Y, gap.Z * gap.Z, 0));
            Shadows(centre, close ? intro.Active ? 7.5f : 5.5f : 10.5f, show.Actors);
            var mood = show.Crowd.Now;
            Shader.SetGlobalVector("_BmHouse", new Vector4(mood.Lights, -show.Fade * 0.92f, show.Excitement, show.Clock));
            Shader.SetGlobalVector("_BmCrowd", new Vector4(mood.Stand, mood.Towels, mood.Spin, show.Crowd.Uniform));
            Shader.SetGlobalVector("_BmCrowd2", new Vector4(mood.Empty, mood.Phones, mood.Chant, mood.Spots));
            Shader.SetGlobalVector("_BmCrowd3", new Vector4(mood.Distract, mood.Boo, 0, 0));

            tailored = false;
            costumes?.Begin();
            GeometryUtility.CalculateFrustumPlanes(camera, sight);
            Closest();
            foreach (var a in show.Actors)
            {
                if (!Seen(a)) continue;
                if (Costumes.Wears(a)) { costumes.Draw(a, Quality, !room && Quality > 0 && a.Near); continue; }
                var d = Dress(a);
                Detail(a, d, out var body, out var head);
                Draw(body, person, d.Block);
                if (head != null) Draw(head, hair, d.Block);
                if (room || Quality < 1 || !a.Near) continue;
                Draw(d.Faint ?? d.Body, mirror, d.Mirror);
                if (Quality == 2 && d.Hair != null) Draw(d.Hair, hairMirror, d.Mirror);
            }
            if (room) { Room(); return; }
            Draw(setMesh, set);
            Draw(seatMesh, set);
            Draw(boardTextMesh, label);
            if (!Overhead) Draw(rigMesh, set);
            if (show.Fans)
            {
                if (Rich && nearFans == null && Bodies.Possible) nearFans = new Bodies(show.Arena);
                if (Rich && nearFans != null) nearFans.Draw(camera, show.Eye);
                else Bodies.Rest();
                Draw(crowdMesh, crowd, null, 0);
                if (Quality == 2) Draw(crowdMesh, crowd, null, 1);
                Faces();
                if (show.Crowd.Now.Towels > 0.01f || show.Crowd.Now.Distract != 0)
                {
                    Draw(towelMesh, towel, null, 0);
                    if (Quality == 2) Draw(towelMesh, towel, null, 1);
                }
            }
            else Bodies.Rest();
            if (!Overhead) Draw(bannerMesh, label);
            Draw(courtMesh, floor);
            Draw(paintMesh, paint);
            scratch.Clear();
            Arena.Shades(scratch, show.Actors, footL, footR);
            Draw(shadeMesh = Convert.Fill(shadeMesh, scratch), shade);
            Draw(glassMesh, glass);
            Solid();
            Signs();
        }

        /// <summary>The locker room has its own four walls, and nothing of the arena is drawn while they are up.</summary>
        void Room()
        {
            room.SetTexture("_LogoTex", Logo(show.Sim.Sides[0].Spec.id));
            room.SetVector("_RoomLogo", new Vector4(show.RoomLogo, show.Film != null ? 1 : 0, 0, 0));
            if (roomMesh == null) roomMesh = Convert.Fill(null, show.Indoors);
            Draw(roomMesh, room);
            if (show.Props.P.Count > 0) Draw(propMesh = Convert.Fill(propMesh, show.Props), set);
            scratch.Clear();
            Arena.Shades(scratch, show.Actors, footL, footR);
            Draw(shadeMesh = Convert.Fill(shadeMesh, scratch), shade);
            if (show.Film != null && show.Film.OnScreen && film != null)
            {
                // Whoever watches has x running the other way.
                N.Vector3 at = Cinema.Screen + new N.Vector3(0, 0, 0.004f), x = new N.Vector3(-Cinema.Wide / 2, 0, 0), y = new N.Vector3(0, Cinema.High / 2, 0);
                scratch.Clear();
                scratch.Sheet(at - x - y, at + x - y, at + x + y, at - x + y, new N.Vector2(0, 0), new N.Vector2(1, 0), new N.Vector2(1, 1), new N.Vector2(0, 1), N.Vector4.One);
                wall.SetTexture(faceTex, film);
                Draw(wallMesh = Convert.Fill(wallMesh, scratch), wall);
            }
            if (show.Ink.P.Count > 0) Draw(inkMesh = Convert.Fill(inkMesh, show.Ink), ink);
            scratch.Clear();
            Haze();
            if (scratch.P.Count > 0) Draw(labelMesh = Convert.Fill(labelMesh, scratch), label);
        }

        // ---- the film on the wall --------------------------------------------------

        RenderTexture film, mural;
        Mesh reelShade;
        int filmed;

        /// <summary>The court as the film shows it, and once a full arena for the wall at the back. Both are drawn before the room.</summary>
        void Pictures(FilmScene f)
        {
            if (mural == null)
            {
                mural = Keep(new RenderTexture(2048, 576, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 2, useMipMap = true, autoGenerateMips = false, anisoLevel = 4, wrapMode = TextureWrapMode.Clamp, name = "Bm mural" });
                Shoot(mural, new Eye { At = new N.Vector3(-3, 4.2f, -9.5f), Look = new N.Vector3(0.5f, 4.6f, 12), Fov = 36 }, null);
                room.SetTexture("_MuralTex", mural);
            }
            if (!f.OnScreen || filmed == f.Pictures) return;
            filmed = f.Pictures;
            if (film == null) film = Keep(new RenderTexture(960, 540, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = Quality == 0 ? 1 : 2, wrapMode = TextureWrapMode.Clamp, name = "Bm film" });
            Shoot(film, f.Reel, f.Court);
        }

        /// <summary>One picture of the arena into a texture. Without people in it, it is a full house on a big night.</summary>
        void Shoot(RenderTexture into, Eye eye, List<Actor> who)
        {
            bool house = who == null;
            who = who ?? new List<Actor>();
            Shader.SetGlobalFloat("_BmIndoor", 0);
            Shader.SetGlobalVector(lights, new Vector4(1, 0, 0, 0));
            Shader.SetGlobalVector("_BmGap", Vector4.zero);
            Shader.SetGlobalVector("_BmHouse", new Vector4(house ? 0.75f : show.Crowd.Now.Lights, 0, 0, show.Clock));
            Shader.SetGlobalVector("_BmCrowd", new Vector4(0, 0, 0, show.Crowd.Uniform));
            Shader.SetGlobalVector("_BmCrowd2", Vector4.zero);
            Shader.SetGlobalVector("_BmCrowd3", Vector4.zero);
            Shadows(new Vector3(Mathf.Clamp(show.Stage.Ball.X, -8, 8), 0, 0), 10.5f, who);
            Vector3 from = Convert.V(eye.At);
            Matrix4x4 view = Matrix4x4.TRS(from, Quaternion.LookRotation(Convert.V(eye.Look - eye.At), Vector3.up), new Vector3(1, 1, -1)).inverse;
            var c = new CommandBuffer { name = "Bm film" };
            Vector4 rich = Shader.GetGlobalVector("_BmLook");
            c.SetRenderTarget(into);
            c.ClearRenderTarget(true, true, new Color(0.01f, 0.011f, 0.014f, 1));
            c.SetViewProjectionMatrices(view, Matrix4x4.Perspective(eye.Fov, (float)into.width / into.height, 0.3f, 160));
            c.SetGlobalVector("_WorldSpaceCameraPos", from);
            c.SetGlobalVector("_BmLook", Vector4.zero);         // this picture gets no finishing pass
            void Put(Mesh mesh, Material material, MaterialPropertyBlock block = null, int part = 0) { if (mesh != null) c.DrawMesh(mesh, Matrix4x4.identity, material, part, 0, block); }
            foreach (var a in who)
            {
                var d = Dress(a);
                Put(d.Body, person, d.Block);
                if (d.Hair != null) Put(d.Hair, hair, d.Block);
            }
            Put(setMesh, set);
            Put(seatMesh, set);
            Hoops();
            Put(hoopMesh, set);
            var turn = show.Stage.BallTurn;
            if (!house) c.DrawMesh(ballMesh, Matrix4x4.TRS(Convert.V(show.Stage.Ball), new Quaternion(turn.X, turn.Y, turn.Z, turn.W), Vector3.one), set, 0, 0);
            if (house || show.Fans)
            {
                Put(crowdMesh, crowd, null, 0);
                Put(crowdMesh, crowd, null, 1);
            }
            Put(courtMesh, floor);
            Put(paintMesh, paint);
            if (!house)
            {
                scratch.Clear();
                Arena.Shades(scratch, who, footL, footR);
                Put(reelShade = Convert.Fill(reelShade, scratch), shade);
            }
            Put(glassMesh, glass);
            Put(netMesh, glass);
            Put(boardTextMesh, label);
            c.SetGlobalVector("_BmLook", rich);
            Graphics.ExecuteCommandBuffer(c);
            c.Release();
            if (into.useMipMap) into.GenerateMips();
        }

        void Haze()
        {
            N.Vector3 right = To(camera.transform.right), up = To(camera.transform.up);
            foreach (var h in show.Haze)
            {
                N.Vector3 x = right * h.size, y = up * h.size;
                scratch.Sheet(h.at - x - y, h.at + x - y, h.at + x + y, h.at - x + y, new N.Vector2(2, 2), new N.Vector2(4, 2), new N.Vector2(4, 4), new N.Vector2(2, 4), h.col);
            }
        }

        void Shadows(Vector3 centre, float reach, List<Actor> who)
        {
            Vector3 key = new Vector3(-0.35f, 1, -0.42f).normalized;
            Matrix4x4 view = Matrix4x4.TRS(centre + key * 30, Quaternion.LookRotation(-key, Vector3.forward), new Vector3(1, 1, -1)).inverse;
            Matrix4x4 project = Matrix4x4.Ortho(-reach, reach, -reach, reach, 0, 60);
            Matrix4x4 half = Matrix4x4.TRS(Vector3.one * 0.5f, Quaternion.identity, Vector3.one * 0.5f);
            Shader.SetGlobalMatrix("_BmShadowMatrix", half * project * view);
            Shader.SetGlobalVector("_BmShadowSize", new Vector4(ShadowSize, 1f / ShadowSize, 1, 0.0006f));
            Shader.SetGlobalVector("_BmKeyDir", new Vector4(key.x, key.y, key.z, 0));
            shadowDraws.Clear();
            shadowDraws.SetRenderTarget(shadowMap);
            shadowDraws.ClearRenderTarget(true, true, Color.white);
            shadowDraws.SetViewProjectionMatrices(view, project);
            foreach (var a in who)
            {
                if (Costumes.Wears(a)) { costumes.Pose(a, a.Near && Mathf.Abs(a.Body.Chest.X - centre.x) < reach + 2 && Mathf.Abs(a.Body.Chest.Z - centre.z) < reach + 2 ? shadowDraws : null); continue; }
                var d = Dress(a);
                a.Body.Rows(rows);
                for (int i = 0; i < 105; i++) matrix[i] = new Vector4(rows[i].X, rows[i].Y, rows[i].Z, rows[i].W);
                d.Look.w = a.Player == null ? 0 : 1 - a.Player.Energy / 100;
                d.Block.SetVectorArray(bones, matrix);
                d.Mirror.SetVectorArray(bones, matrix);
                Vector4 cloth = Convert.V4(a.Body.Sway);
                d.Block.SetVector(look, d.Look);
                d.Mirror.SetVector(look, d.Look);
                d.Block.SetVector(sway, cloth);
                d.Mirror.SetVector(sway, cloth);
                if (a.Near && Mathf.Abs(a.Body.Chest.X - centre.x) < reach + 3) shadowDraws.DrawMesh(d.Faint ?? d.Body, Matrix4x4.identity, shadow, 0, 0, d.Block);
            }
            Graphics.ExecuteCommandBuffer(shadowDraws);
        }

        /// <summary>Things that move but are not people. The set's shader works in world space, so they are placed here.</summary>
        void Solid()
        {
            var turn = show.Stage.BallTurn;
            if (show.Props.P.Count > 0) Draw(propMesh = Convert.Fill(propMesh, show.Props), set);
            if (show.Cloth.P.Count > 0) Draw(flagMesh = Convert.Fill(flagMesh, show.Cloth), flag);
            if (!show.Huddle.Active) stools = -1;                // the next timeout is somewhere else
            if (show.Intro.Active || show.Stands.Active) { }
            else if (!show.Huddle.Active) Draw(ballMesh, set, Matrix4x4.TRS(Convert.V(show.Stage.Ball), new Quaternion(turn.X, turn.Y, turn.Z, turn.W), Vector3.one));
            else
            {
                if (stools != show.Huddle.Stools.P.Count || stoolMesh == null) { stoolMesh = Convert.Fill(stoolMesh, show.Huddle.Stools); stools = show.Huddle.Stools.P.Count; }
                Draw(stoolMesh, set);
                var h = show.Huddle;
                Draw(boardMesh, set, Matrix4x4.TRS(Convert.V(h.BoardAt), Quaternion.LookRotation(Convert.V(h.BoardUp), Convert.V(h.BoardFace)), Vector3.one));
            }
            Hoops();
            Draw(hoopMesh, set);
            Draw(netMesh, glass);
        }

        void Hoops()
        {
            if (!netDrawn || show.Nets[0].Moving || show.Nets[1].Moving)
            {
                scratch.Clear();
                foreach (var n in show.Nets) n.Draw(scratch);
                netMesh = Convert.Fill(netMesh, scratch);
                scratch.Clear();
                foreach (var n in show.Nets) n.DrawRim(scratch);
                hoopMesh = Convert.Fill(hoopMesh, scratch);
                netDrawn = true;
            }
        }

        readonly Dictionary<Actor, RenderTexture> portraits = new Dictionary<Actor, RenderTexture>();
        static readonly int lights = Shader.PropertyToID("_BmShow"), faceTex = Shader.PropertyToID("_FaceTex");

        /// <summary>The cut-out faces fans hold up. Each player sits for the picture once.</summary>
        void Faces()
        {
            if (!show.Stands.Active) return;
            foreach (var f in show.Stands.Faces)
            {
                if (!portraits.TryGetValue(f.Of, out var photo)) portraits[f.Of] = photo = Photograph(f.Of, f.Pose);
                scratch.Clear();
                scratch.Sheet(f.At - f.Right - f.Up, f.At + f.Right - f.Up, f.At + f.Right + f.Up, f.At - f.Right + f.Up, new N.Vector2(0, 0), new N.Vector2(1, 0), new N.Vector2(1, 1), new N.Vector2(0, 1), N.Vector4.One);
                card.SetTexture(faceTex, photo);
                Draw(cardMesh = Convert.Fill(cardMesh, scratch), card);
            }
        }

        RenderTexture Photograph(Actor a, Performer pose)
        {
            var photo = Keep(new RenderTexture(320, 400, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) { antiAliasing = 4, useMipMap = true, autoGenerateMips = false, wrapMode = TextureWrapMode.Clamp, name = "Bm face" });
            var d = Dress(a);
            var who = a.Outfit.Who;
            Mesh body = who == null ? d.Body : Keep(Convert.Person(Likeness.Dress(data.Skeleton.People, who, data.Skeleton, a.Outfit.Suit, Match.Detail.Full))),
                head = who == null ? d.Hair : Keep(Convert.Person(Likeness.HairOf(data.Skeleton.People, who, data.Skeleton, Match.Detail.Full)));
            pose.Rows(rows);
            for (int i = 0; i < 105; i++) matrix[i] = new Vector4(rows[i].X, rows[i].Y, rows[i].Z, rows[i].W);
            d.Block.SetVectorArray(bones, matrix);
            Vector3 face = Convert.V(pose.Joint(data.Skeleton.Find("Head"))) + new Vector3(0, 0.045f, 0.02f), from = face + Convert.V(pose.Forward) * 2.2f;
            Matrix4x4 view = Matrix4x4.TRS(from, Quaternion.LookRotation(face - from, Vector3.up), new Vector3(1, 1, -1)).inverse;
            var c = new CommandBuffer { name = "Bm portrait" };
            c.SetRenderTarget(photo);
            c.ClearRenderTarget(true, true, Color.clear);
            c.SetViewProjectionMatrices(view, Matrix4x4.Perspective(9.4f, 0.8f, 0.5f, 6));
            c.SetGlobalVector("_WorldSpaceCameraPos", from);
            c.SetGlobalVector(lights, new Vector4(1, 0, 0, 0));
            Vector4 rich = Shader.GetGlobalVector("_BmLook");
            c.SetGlobalVector("_BmLook", Vector4.zero);         // this picture gets no finishing pass
            c.DrawMesh(body, Matrix4x4.identity, person, 0, 0, d.Block);
            if (head != null) c.DrawMesh(head, Matrix4x4.identity, hair, 0, 0, d.Block);
            c.SetGlobalVector("_BmLook", rich);
            Graphics.ExecuteCommandBuffer(c);
            c.Release();
            photo.GenerateMips();
            return photo;
        }

        /// <summary>From up among the lights they would only be in the way.</summary>
        bool Overhead => show.Eye.At.Y > 14;

        void Signs()
        {
            var f = show.Now;
            string shot = f.Phase == Phase.Live ? ((int)Mathf.Ceil(f.ShotClock)).ToString() : "", clock = MatchSim.ClockText(f.Clock), period = f.Q <= 4 ? "Q" + f.Q : f.Q == 5 ? "OT" : "OT" + (f.Q - 4);
            string now = f.HomeScore + "|" + f.AwayScore + "|" + period + clock + shot;
            if (now != scored)
            {
                scored = now;
                show.Arena.Score(scratch, f.HomeScore, f.AwayScore, period, clock, shot);
                scoreMesh = Convert.Fill(scoreMesh, scratch);
            }
            if (!Overhead) Draw(scoreMesh, sign);

            if (show.Ink.P.Count > 0) Draw(inkMesh = Convert.Fill(inkMesh, show.Ink), ink);
            scratch.Clear();
            N.Vector3 right = To(camera.transform.right), up = To(camera.transform.up);
            Haze();
            float away(N.Vector3 p) => Mathf.Clamp(N.Vector3.Distance(p, show.Eye.At) * Mathf.Tan(show.Eye.Fov * Mathf.Deg2Rad / 2), 1.2f, 12);
            if (!show.Huddle.Active && !show.Intro.Active && !show.Stands.Active)
            {
                var holder = show.Holder;
                if (holder != null && !show.InReplay)
                {
                    var p = show.ActorOf(holder).Body;
                    var at = p.World + new N.Vector3(0, 2.32f * p.Scale + 0.16f, 0);
                    letters.Write(scratch, holder.Last, at, right, up, 0.030f * away(at), new N.Vector4(1, 1, 1, 0.92f));
                }
                foreach (var pop in show.Pops)
                {
                    var p = show.ActorOf(pop.Who).Body;
                    float t = show.Clock - pop.Start, a = Mathf.Clamp01(t * 5) * Mathf.Clamp01((2.6f - t) * 2.5f);
                    var at = p.World + new N.Vector3(0, 2.32f * p.Scale + 0.16f, 0);
                    float size = away(at);
                    at += up * (size * (0.055f + 0.02f * Mathf.Clamp01(t * 3)));
                    // A dark edge, so the call reads on wood as well as on the crowd.
                    for (int e = 0; e < 4; e++)
                        letters.Write(scratch, pop.Text, at + (right * (e % 2 * 2 - 1) + up * (e / 2 * 2 - 1)) * (0.0026f * size), right, up, 0.036f * size, new N.Vector4(0.01f, 0.012f, 0.02f, a * 0.8f));
                    letters.Write(scratch, pop.Text, at, right, up, 0.036f * size, pop.Bad ? new N.Vector4(1, 0.16f, 0.08f, a) : new N.Vector4(1, 0.62f, 0.08f, a));
                }
            }
            if (scratch.P.Count == 0) return;
            labelMesh = Convert.Fill(labelMesh, scratch);
            Draw(labelMesh, label);
        }
        static N.Vector3 To(Vector3 v) => new N.Vector3(v.x, v.y, v.z);

        /// <summary>The player nearest a click, in viewport coordinates, or null.</summary>
        public string Pick(Vector2 at)
        {
            string best = null;
            float near = 0.05f;
            foreach (var a in show.Actors)
            {
                if (a.Player == null) continue;
                Vector3 p = camera.WorldToViewportPoint(Convert.V(a.Body.Chest));
                if (p.z < 0) continue;
                float d = Vector2.Distance(new Vector2((p.x - at.x) * camera.aspect, (p.y - at.y) * 0.6f), Vector2.zero);
                if (d < near) { near = d; best = a.Player.Spec.id; }
            }
            return best;
        }

        public void Dispose()
        {
            nearFans?.Dispose();
            costumes?.Dispose();
            foreach (var o in made) if (o != null) Object.Destroy(o);
            foreach (var o in new Object[] { roomMesh, shadeMesh, netMesh, hoopMesh, scoreMesh, stoolMesh, labelMesh, propMesh, inkMesh, cardMesh, wallMesh, reelShade }) if (o != null) Object.Destroy(o);
            shadowMap.Release();
            Object.Destroy(shadowMap);
            shadowDraws.Release();
        }
    }
}
