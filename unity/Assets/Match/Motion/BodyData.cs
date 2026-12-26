using System;
using System.Numerics;
using System.Text;

namespace Bm.Match
{
    /// <summary>One piece of a body or outfit, with the same corners shaped for each build.</summary>
    public sealed class BodyPart
    {
        public string Name;
        public int Vertices;
        public Vector2[] Uv;
        public byte[] Bones, Weights;
        public int[] Triangles;
        public Vector3[][] Position, Normal;
    }

    /// <summary>Everything Tools/build_bodies.py wrote.</summary>
    public sealed class BodyData
    {
        public readonly Skeleton Skeleton = new Skeleton();
        public readonly BodyPart[] Parts;

        public BodyData(byte[] d)
        {
            int nb = BitConverter.ToUInt16(d, 8), nv = BitConverter.ToUInt16(d, 10), np = BitConverter.ToUInt16(d, 12), o = 14;
            string Text() { int n = d[o++]; string s = Encoding.UTF8.GetString(d, o, n); o += n; return s; }
            Vector3[] Points(int n)
            {
                var v = new Vector3[n];
                for (int i = 0; i < n; i++, o += 12) v[i] = new Vector3(BitConverter.ToSingle(d, o), BitConverter.ToSingle(d, o + 4), BitConverter.ToSingle(d, o + 8));
                return v;
            }
            Skeleton.Names = new string[nb];
            Skeleton.Parents = new int[nb];
            for (int i = 0; i < nb; i++, o += 2) { Skeleton.Names[i] = Text(); Skeleton.Parents[i] = BitConverter.ToInt16(d, o); }
            Skeleton.Builds = new string[nv];
            Skeleton.Heights = new float[nv];
            Skeleton.Rest = new Vector3[nv][];
            for (int k = 0; k < nv; k++)
            {
                Skeleton.Builds[k] = Text();
                Skeleton.Heights[k] = BitConverter.ToSingle(d, o);
                o += 4;
                Skeleton.Rest[k] = Points(nb);
                o += nb * 12;
            }
            Hands.Grow(Skeleton);
            Parts = new BodyPart[np];
            for (int p = 0; p < np; p++)
            {
                var part = Parts[p] = new BodyPart { Name = Text(), Vertices = BitConverter.ToUInt16(d, o) };
                int n = part.Vertices, t = BitConverter.ToInt32(d, o + 2);
                o += 6;
                part.Uv = new Vector2[n];
                for (int i = 0; i < n; i++, o += 8) part.Uv[i] = new Vector2(BitConverter.ToSingle(d, o), BitConverter.ToSingle(d, o + 4));
                part.Bones = new byte[n * 4];
                Array.Copy(d, o, part.Bones, 0, n * 4);
                o += n * 4;
                part.Weights = new byte[n * 4];
                Array.Copy(d, o, part.Weights, 0, n * 4);
                o += n * 4;
                part.Triangles = new int[t];
                for (int i = 0; i < t; i++, o += 2) part.Triangles[i] = BitConverter.ToUInt16(d, o);
                part.Position = new Vector3[nv][];
                part.Normal = new Vector3[nv][];
                for (int k = 0; k < nv; k++) { part.Position[k] = Points(n); part.Normal[k] = Points(n); }
                Hands.Share(Skeleton, Skeleton.Rest[1], part.Position[1], part.Bones, part.Weights);
            }
        }
    }
}
