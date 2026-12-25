using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using N = System.Numerics;

namespace Bm.Match.View
{
    /// <summary>Turns the match's own shapes into Unity meshes and vectors.</summary>
    static class Convert
    {
        public static Vector3 V(N.Vector3 v) => new Vector3(v.X, v.Y, v.Z);
        public static Vector4 V4(N.Vector3 v, float w = 1) => new Vector4(v.X, v.Y, v.Z, w);

        static List<Vector3> All(List<N.Vector3> from) { var l = new List<Vector3>(from.Count); foreach (var v in from) l.Add(V(v)); return l; }
        static List<Vector2> All(List<N.Vector2> from) { var l = new List<Vector2>(from.Count); foreach (var v in from) l.Add(new Vector2(v.X, v.Y)); return l; }
        static List<Vector4> All(List<N.Vector4> from) { var l = new List<Vector4>(from.Count); foreach (var v in from) l.Add(new Vector4(v.X, v.Y, v.Z, v.W)); return l; }

        public static Mesh Fill(Mesh m, Shape s)
        {
            if (m == null) m = new Mesh { indexFormat = IndexFormat.UInt32 };
            m.Clear();
            var colours = new List<Color>(s.Col.Count);
            foreach (var c in s.Col) colours.Add(new Color(c.X, c.Y, c.Z, c.W));
            m.SetVertices(All(s.P));
            m.SetNormals(All(s.N));
            m.SetUVs(0, All(s.Uv));
            m.SetColors(colours);
            m.SetTriangles(s.T, 0, false);
            m.bounds = new Bounds(Vector3.zero, Vector3.one * 400);
            return m;
        }

        public static Mesh Person(PersonMesh p)
        {
            var m = new Mesh();
            m.SetVertices(All(p.P));
            m.SetNormals(All(p.N));
            m.SetUVs(0, All(p.Uv));
            m.SetUVs(1, All(p.Bone));
            m.SetUVs(2, All(p.Weight));
            m.SetUVs(3, All(p.Part));
            m.SetTriangles(p.T, 0, false);
            m.bounds = new Bounds(Vector3.zero, Vector3.one * 400);
            m.UploadMeshData(true);
            return m;
        }

        /// <summary>The upper decks, every second strip first for the same reason as the fans.</summary>
        public static Mesh Decks(List<Block> blocks)
        {
            const float tall = 1.9f;
            var at = new List<Vector3>();
            var uv = new List<Vector2>();
            var who = new List<Vector4>();
            List<int> first = new List<int>(), rest = new List<int>();
            for (int i = 0; i < blocks.Count; i++)
            {
                var b = blocks[i];
                for (int k = 0; k < 4; k++)
                {
                    at.Add(V((k & 1) == 0 ? b.Left : b.Right) + new Vector3(0, k > 1 ? tall : 0, 0));
                    uv.Add(new Vector2(k & 1, k >> 1));
                    who.Add(new Vector4(b.Luck, b.People, 0, 0));
                }
                int o = i * 4;
                (i % 2 == 0 ? first : rest).AddRange(new[] { o, o + 1, o + 3, o, o + 3, o + 2 });
            }
            var m = new Mesh { indexFormat = IndexFormat.UInt32, subMeshCount = 2 };
            m.SetVertices(at);
            m.SetUVs(0, uv);
            m.SetUVs(1, who);
            m.SetTriangles(first, 0, false);
            m.SetTriangles(rest, 1, false);
            m.bounds = new Bounds(Vector3.zero, Vector3.one * 400);
            m.UploadMeshData(true);
            return m;
        }

        /// <summary>One quad a fan. Taking every second fan first lets slower machines draw half the crowd.</summary>
        public static Mesh Crowd(List<Fan> fans)
        {
            var at = new List<Vector3>();
            var uv = new List<Vector2>();
            var who = new List<Vector4>();
            var col = new List<Color>();
            List<int> first = new List<int>(), rest = new List<int>();
            for (int i = 0; i < fans.Count; i++)
            {
                var f = fans[i];
                for (int k = 0; k < 4; k++)
                {
                    at.Add(V(f.At));
                    uv.Add(new Vector2(k & 1, k >> 1));
                    who.Add(new Vector4(f.Who, f.Yaw, f.Luck, f.Size));
                    col.Add(new Color(f.Shirt.X, f.Shirt.Y, f.Shirt.Z, 1));
                }
                int o = i * 4;
                (i % 2 == 0 ? first : rest).AddRange(new[] { o, o + 1, o + 3, o, o + 3, o + 2 });
            }
            var m = new Mesh { indexFormat = IndexFormat.UInt32, subMeshCount = 2 };
            m.SetVertices(at);
            m.SetUVs(0, uv);
            m.SetUVs(1, who);
            m.SetColors(col);
            m.SetTriangles(first, 0, false);
            m.SetTriangles(rest, 1, false);
            m.bounds = new Bounds(Vector3.zero, Vector3.one * 400);
            m.UploadMeshData(true);
            return m;
        }
    }
}
