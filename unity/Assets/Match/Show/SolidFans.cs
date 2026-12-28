using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The people close enough to be bodies instead of pictures, on the high setting. Reads crowd_people.bytes and, for every
    /// frame, lists who is near and in the picture, by person and by detail. The crowd shader leaves out exactly those fans.
    /// </summary>
    public sealed class SolidFans
    {
        public const int Most = 900, Floats = 12, Levels = 2;
        /// <summary>Only the lowest rows: a camera is never close to the others.</summary>
        public const float Top = 5.2f;

        public readonly int People, Poses, Corners;
        /// <summary>For each person and level: triangle corners, counted from the person's own first corner.</summary>
        public readonly ushort[][] Triangles;
        public readonly int[] First, Count;
        /// <summary>Four a corner: place in the picture, kind, spare.</summary>
        public readonly ushort[] Place;
        /// <summary>Half floats, eight for every corner and pose: position, then normal.</summary>
        public readonly byte[] Moves;

        /// <summary>Twelve floats a fan: place and facing; luck, size, spare, spare; shirt and spare.</summary>
        public readonly float[] List = new float[1024 * 4 * ((Most * 3 + 1023) / 1024)];
        /// <summary>Where each person and level starts in the list, and how many there are.</summary>
        public readonly int[] From, Many;
        /// <summary>Metres along the floor from the camera within which fans are solid.</summary>
        public float Reach { get; private set; }

        readonly List<Fan> low = new List<Fan>();
        readonly List<int>[] picked;

        public SolidFans(byte[] d, List<Fan> fans)
        {
            if (d[0] != 'F' || d[1] != 'A' || d[2] != 'N' || d[3] != 'S') throw new FormatException("not a fans file");
            People = BitConverter.ToInt32(d, 4);
            Poses = BitConverter.ToInt32(d, 8);
            Corners = BitConverter.ToInt32(d, 12);
            int o = 16, spans = o, buckets = People * Levels;
            o += buckets * 8;
            int all = BitConverter.ToInt32(d, o), start = o + 4;
            Triangles = new ushort[buckets][];
            for (int i = 0; i < buckets; i++)
            {
                Triangles[i] = new ushort[BitConverter.ToInt32(d, spans + i * 8 + 4)];
                Buffer.BlockCopy(d, start + BitConverter.ToInt32(d, spans + i * 8) * 2, Triangles[i], 0, Triangles[i].Length * 2);
            }
            o = start + all * 2 + all % 2 * 2;
            First = new int[People];
            Count = new int[People];
            for (int i = 0; i < People; i++, o += 8) { First[i] = BitConverter.ToInt32(d, o); Count[i] = BitConverter.ToInt32(d, o + 4); }
            Place = new ushort[Corners * 4];
            Buffer.BlockCopy(d, o, Place, 0, Place.Length * 2);
            o += Place.Length * 2;
            Moves = new byte[Corners * Poses * 16];
            Buffer.BlockCopy(d, o, Moves, 0, Moves.Length);
            From = new int[buckets];
            Many = new int[buckets];
            picked = new List<int>[buckets];
            for (int i = 0; i < buckets; i++) picked[i] = new List<int>();
            foreach (var f in fans) if (f.At.Y < Top) low.Add(f);
        }

        /// <summary>Lists the fans to draw as bodies. If too many are near, the reach shrinks, so a fan is never drawn twice or not at all.</summary>
        public void Pick(Vector3 eye, Vector3 look, float fov, float aspect)
        {
            float half = MathF.Tan(fov * MathF.PI / 360);
            Reach = Math.Min(60, 19 * 0.364f / half);
            Vector3 ahead = Vector3.Normalize(look - eye), side = Vector3.Normalize(new Vector3(ahead.Z, 0, -ahead.X)), over = Vector3.Cross(ahead, side);
            float wide = half * aspect;
            for (; ; Reach *= 0.85f)
            {
                foreach (var l in picked) l.Clear();
                int n = 0;
                for (int i = 0; i < low.Count && n <= Most; i++)
                {
                    var f = low[i];
                    float dx = f.At.X - eye.X, dz = f.At.Z - eye.Z, flat = dx * dx + dz * dz;
                    if (flat >= Reach * Reach || flat < Lens) continue;
                    Vector3 to = f.At + new Vector3(0, 1.1f, 0) - eye;
                    float deep = Vector3.Dot(to, ahead);
                    // Outside the picture, with a body's height to spare: neither the body nor its flat picture would be seen.
                    if (deep < -1.4f || MathF.Abs(Vector3.Dot(to, side)) > deep * wide + 1.6f || MathF.Abs(Vector3.Dot(to, over)) > deep * half + 1.8f) continue;
                    picked[f.Who * Levels + (flat * half * half < 2.6f * 2.6f ? 0 : 1)].Add(i);
                    n++;
                }
                if (n <= Most) break;
            }
            int at = 0;
            for (int b = 0; b < picked.Length; b++)
            {
                From[b] = at;
                Many[b] = picked[b].Count;
                foreach (int i in picked[b])
                {
                    var f = low[i];
                    int o = at++ * Floats;
                    List[o] = f.At.X; List[o + 1] = f.At.Y; List[o + 2] = f.At.Z; List[o + 3] = f.Yaw;
                    List[o + 4] = f.Luck; List[o + 5] = f.Size;
                    List[o + 8] = f.Shirt.X; List[o + 9] = f.Shirt.Y; List[o + 10] = f.Shirt.Z;
                }
            }
        }
        /// <summary>Nobody is drawn closer than this to the lens, squared; the crowd shader has the same number.</summary>
        const float Lens = 0.6f;
    }
}
