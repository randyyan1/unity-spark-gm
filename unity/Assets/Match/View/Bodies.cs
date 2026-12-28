using System;
using UnityEngine;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;

namespace Bm.Match.View
{
    /// <summary>Draws the fans near the lens as moving bodies, one instanced draw for each person and level of detail. High only.</summary>
    sealed class Bodies : IDisposable
    {
        const int Row = 2040, Wide = 1024;
        static readonly int solid = Shader.PropertyToID("_BmSolid"), from = Shader.PropertyToID("_FanFrom");
        static readonly Bounds everywhere = new Bounds(Vector3.zero, Vector3.one * 400);

        readonly SolidFans fans;
        readonly Mesh[] meshes;
        readonly Texture2D moves, list;
        readonly Material material;
        readonly MaterialPropertyBlock[] blocks;

        public static bool Possible => SystemInfo.supportsInstancing && SystemInfo.SupportsTextureFormat(TextureFormat.RGBAFloat) && SystemInfo.SupportsTextureFormat(TextureFormat.RGBAHalf)
            && Resources.Load<TextAsset>("crowd_people") != null && Resources.Load<Shader>("Shaders/Fans") is Shader s && s.isSupported;

        public Bodies(Arena arena)
        {
            fans = new SolidFans(Resources.Load<TextAsset>("crowd_people").bytes, arena.Fans);
            int rows = (fans.Corners * 12 + Row - 1) / Row;
            var data = new byte[Row * rows * 8];
            Buffer.BlockCopy(fans.Moves, 0, data, 0, fans.Moves.Length);
            moves = new Texture2D(Row, rows, TextureFormat.RGBAHalf, false, true) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp, name = "Bm fan moves" };
            moves.SetPixelData(data, 0);
            moves.Apply(false, true);
            list = new Texture2D(Wide, (SolidFans.Most * 3 + Wide - 1) / Wide, TextureFormat.RGBAFloat, false, true) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp, name = "Bm fan list" };
            material = new Material(Resources.Load<Shader>("Shaders/Fans")) { renderQueue = 2029, enableInstancing = true };
            material.SetTexture("_FanMoves", moves);
            material.SetTexture("_FanList", list);
            material.SetTexture("_FanTex", Resources.Load<Texture2D>("Textures/crowd_people"));
            meshes = new Mesh[fans.Triangles.Length];
            blocks = new MaterialPropertyBlock[meshes.Length];
            for (int i = 0; i < meshes.Length; i++)
            {
                int who = i / SolidFans.Levels, first = fans.First[who], n = fans.Count[who];
                var at = new Vector3[n];
                var place = new Vector3[n];
                var corner = new Vector2[n];
                for (int c = 0; c < n; c++)
                {
                    int o = (first + c) * 4;
                    place[c] = new Vector3(fans.Place[o] / 65535f, fans.Place[o + 1] / 65535f, fans.Place[o + 2]);
                    corner[c] = new Vector2(c, 0);
                }
                var m = new Mesh();
                m.SetVertices(at);
                m.SetUVs(0, place);
                m.SetUVs(1, corner);
                m.SetTriangles(fans.Triangles[i], 0, false);
                m.bounds = everywhere;
                m.UploadMeshData(true);
                meshes[i] = m;
                blocks[i] = new MaterialPropertyBlock();
            }
        }

        public void Draw(Camera camera, Eye eye)
        {
            fans.Pick(eye.At, eye.Look, eye.Fov, camera.aspect);
            Shader.SetGlobalVector(solid, new Vector4(fans.Reach, SolidFans.Top, 0, 0));
            list.SetPixelData(fans.List, 0);
            list.Apply(false, false);
            for (int i = 0; i < meshes.Length; i++)
            {
                if (fans.Many[i] == 0) continue;
                blocks[i].SetVector(from, new Vector4(fans.From[i], fans.First[i / SolidFans.Levels], 0, 0));
                var p = new RenderParams(material) { camera = camera, matProps = blocks[i], worldBounds = everywhere, shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
                Graphics.RenderMeshPrimitives(p, meshes[i], 0, fans.Many[i]);
            }
        }

        /// <summary>Everybody is a flat picture again.</summary>
        public static void Rest() => Shader.SetGlobalVector(solid, Vector4.zero);

        public void Dispose()
        {
            Rest();
            foreach (var m in meshes) Object.Destroy(m);
            Object.Destroy(moves);
            Object.Destroy(list);
            Object.Destroy(material);
        }
    }
}
