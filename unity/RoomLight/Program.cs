// Works out the light in the locker rooms and writes it to Assets/Match/Resources, one room_light_ file for each room: two
// bytes for every corner, how much light and how warm it is. Run it after changing a shape in LockerRoom.cs or Fittings.cs:
//   dotnet run -c Release --project unity/RoomLight
// To do one room only, name the Resources folder and then the room, such as angled_visitors.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Threading.Tasks;
using Bm.Match;

static class Program
{
    struct Lamp { public Vector3 At, Down; public float Power, Warm, Narrow, Reach; }

    static Vector3[] P, N;
    static float[] glow;
    static int[] T;
    static readonly List<Lamp> lamps = new List<Lamp>();

    static int Main(string[] args)
    {
        string root = args.Length > 0 ? args[0] : Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../Assets/Match/Resources"));
        var letters = new Letters(File.ReadAllBytes(Path.Combine(root, "letters.bytes")));
        foreach (var (plan, visitors) in LockerRoom.All) if (args.Length < 2 || LockerRoom.Name(plan, visitors).EndsWith(args[1])) Bake(root, plan, visitors, letters);
        return 0;
    }

    static void Bake(string root, LockerRoom.Plan plan, bool visitors, Letters letters)
    {
        var team = new TeamSpec { name = "Club", shortName = "CLB", primary = "#406080", secondary = "#c0c0c0" };
        var room = new LockerRoom(plan, visitors, team, letters);
        var set = room.Set;
        P = set.P.ToArray(); N = set.N.ToArray(); T = set.T.ToArray();
        glow = set.Uv.Select(u => u.Y).ToArray();
        Console.WriteLine($"{LockerRoom.Name(plan, visitors)}: {P.Length} corners, {T.Length / 3} triangles");
        Lamps(room);
        var tree = new Tree(P, T, glow);
        int n = P.Length;
        var first = new Vector2[n];
        Parallel.For(0, n, i => first[i] = Direct(tree, P[i], N[i]));
        // What each corner throws back, and how warm: only an average of the real colours, so clubs do not change it.
        var back = new float[n];
        for (int i = 0; i < n; i++) { int kind = (int)MathF.Floor(set.Uv[i].X); back[i] = kind == 1 ? 0.24f : kind == 4 ? 0.3f : kind == 3 ? 0.08f : 0.13f; }
        var total = (Vector2[])first.Clone();
        for (int bounce = 0; bounce < 2; bounce++)
        {
            var next = new Vector2[n];
            var from = total;
            Parallel.For(0, n, i => next[i] = first[i] + Gather(tree, i, from, back));
            total = next;
        }
        var file = new byte[n * 2];
        for (int i = 0; i < n; i++)
        {
            float all = total[i].X + total[i].Y;
            file[i * 2] = (byte)Math.Clamp(MathF.Sqrt(all / 4) * 255 + 0.5f, 0, 255);
            file[i * 2 + 1] = (byte)Math.Clamp(1 + (all > 1e-5f ? total[i].Y / all : 0) * 254, 1, 255);
        }
        File.WriteAllBytes(Path.Combine(root, LockerRoom.Name(plan, visitors) + ".bytes"), file);
        Console.WriteLine($"mean light {total.Average(v => v.X + v.Y):0.00}, most {total.Max(v => v.X + v.Y):0.0}");
    }

    static void Lamps(LockerRoom room)
    {
        Vector3 down = -Vector3.UnitY;
        float high = LockerRoom.High;
        lamps.Clear();
        // The lit disc: enough points for its shadows to be soft.
        if (room.Visitors)
            foreach (var p in LockerRoom.Panels)
                for (int i = 0; i < 12; i++)
                    lamps.Add(new Lamp { At = new Vector3(p.X + (i % 3 - 1) * 0.2f, high - 0.04f, p.Y + (i / 3 - 1.5f) * 0.3f), Down = down, Power = 8.5f / 12, Warm = 0.15f, Narrow = 1 });
        else for (int i = 0; i < 40; i++)
        {
            float q = MathF.Sqrt((i + 0.5f) / 40) * 1.08f, a = i * 2.39996f;
            lamps.Add(new Lamp { At = new Vector3(q * MathF.Cos(a), high - 0.07f, q * MathF.Sin(a)), Down = down, Power = 5.2f / 40, Warm = 0.3f, Narrow = 1, Reach = 0 });
        }
        if (!room.Visitors) foreach (var s in room.Stalls)
        {
            Vector3 f = new Vector3(MathF.Sin(s.Yaw), 0, MathF.Cos(s.Yaw)), r = new Vector3(f.Z, 0, -f.X), seat = new Vector3(s.Seat.X, 0, s.Seat.Y), wall = s.Wall;
            // Over the chair, at the lip of the shelf, over the shoes, and on the name.
            lamps.Add(new Lamp { At = seat + f * 0.30f + new Vector3(0, high - 0.03f, 0), Down = down, Power = 2.6f, Warm = 0.6f, Narrow = 5 });
            for (int k = -2; k <= 2; k++)
            {
                lamps.Add(new Lamp { At = wall + f * 0.53f + r * (k * 0.21f) + new Vector3(0, 1.765f, 0), Down = Vector3.Normalize(down - f * 0.45f), Power = 0.24f, Warm = 0.85f, Narrow = 1 });
                lamps.Add(new Lamp { At = wall + f * 0.59f + r * (k * 0.21f) + new Vector3(0, 2.145f, 0), Down = Vector3.Normalize(down - f * 0.7f), Power = 0.10f, Warm = 0.85f, Narrow = 1 });
                // Hidden on top of the lockers, washing the wall and the edge of the ceiling.
                lamps.Add(new Lamp { At = wall + f * 0.32f + r * (k * 0.24f) + new Vector3(0, 2.57f, 0), Down = Vector3.Normalize(Vector3.UnitY - f * 0.35f), Power = 0.16f, Warm = 0.9f, Narrow = 1 });
            }
        }
        // The near wall gets its own two lamps, and the corridor one.
        lamps.Add(new Lamp { At = new Vector3(-1.9f, high - 0.05f, -2.5f), Down = down, Power = 1.6f, Warm = 0.4f, Narrow = 2 });
        lamps.Add(new Lamp { At = new Vector3(0.6f, high - 0.05f, -2.5f), Down = down, Power = 1.4f, Warm = 0.4f, Narrow = 2 });
        lamps.Add(new Lamp { At = new Vector3(LockerRoom.Door.X, 2.2f, LockerRoom.Near - 0.7f), Down = down, Power = 1.6f, Warm = 0.3f, Narrow = 1 });
    }

    /// <summary>Straight from the lamps: x the cool part, y the warm part.</summary>
    static Vector2 Direct(Tree tree, Vector3 p, Vector3 n)
    {
        Vector2 sum = Vector2.Zero;
        p += n * 0.006f;
        foreach (var l in lamps)
        {
            Vector3 to = l.At - p;
            float d2 = to.LengthSquared(), d = MathF.Sqrt(d2);
            to /= d;
            float c = Vector3.Dot(n, to), o = -Vector3.Dot(l.Down, to);
            if (c <= 0 || o <= 0) continue;
            float e = l.Power * c * MathF.Pow(o, l.Narrow) / (d2 + 0.02f);
            if (e < 0.0004f || tree.Hits(p, to, d - 0.02f)) continue;
            sum += new Vector2(e * (1 - l.Warm), e * l.Warm);
        }
        return sum;
    }

    const int Rays = 72;
    static Vector2 Gather(Tree tree, int i, Vector2[] from, float[] back)
    {
        Vector3 n = N[i], u = Vector3.Normalize(Vector3.Cross(n, MathF.Abs(n.Y) > 0.9f ? Vector3.UnitX : Vector3.UnitY)), v = Vector3.Cross(n, u), p = P[i] + n * 0.006f;
        Vector2 sum = Vector2.Zero;
        for (int k = 0; k < Rays; k++)
        {
            float a = k * 2.39996f, q = MathF.Sqrt((k + 0.5f) / Rays);
            Vector3 d = u * (q * MathF.Cos(a)) + v * (q * MathF.Sin(a)) + n * MathF.Sqrt(1 - q * q);
            if (!tree.First(p, d, out int t, out float b, out float c)) continue;
            int x = T[t * 3], y = T[t * 3 + 1], z = T[t * 3 + 2];
            if (glow[x] > 0) { sum += new Vector2(0.4f, 0.6f) * glow[x] * 1.2f; continue; }
            Vector2 light = from[x] * (1 - b - c) + from[y] * b + from[z] * c;
            float all = (light.X + light.Y) * back[x];
            // Off wood it comes back warmer than it went.
            float warm = back[x] > 0.23f && back[x] < 0.25f ? 0.7f : light.Y / Math.Max(1e-5f, light.X + light.Y);
            sum += new Vector2(all * (1 - warm), all * warm);
        }
        // A little for the light that has been round the room more often than is followed here.
        return sum / Rays * 1.25f + new Vector2(0.008f, 0.008f);
    }

    /// <summary>Boxes within boxes round the triangles, so a ray looks at few of them.</summary>
    sealed class Tree
    {
        struct Node { public Vector3 Low, High; public int Start, Count, Right; }
        readonly Vector3[] a, ab, ac;
        readonly int[] order;
        readonly bool[] lamp;
        readonly List<Node> nodes = new List<Node>();

        public Tree(Vector3[] p, int[] t, float[] glow)
        {
            int n = t.Length / 3;
            a = new Vector3[n]; ab = new Vector3[n]; ac = new Vector3[n]; lamp = new bool[n];
            var mid = new Vector3[n];
            for (int i = 0; i < n; i++)
            {
                a[i] = p[t[i * 3]]; ab[i] = p[t[i * 3 + 1]] - a[i]; ac[i] = p[t[i * 3 + 2]] - a[i];
                mid[i] = a[i] + (ab[i] + ac[i]) / 3;
                lamp[i] = glow[t[i * 3]] > 0;
            }
            order = Enumerable.Range(0, n).ToArray();
            Build(0, n, mid);
        }

        int Build(int start, int count, Vector3[] mid)
        {
            Vector3 low = new Vector3(9e9f), high = new Vector3(-9e9f), ml = low, mh = high;
            for (int i = start; i < start + count; i++)
            {
                int t = order[i];
                foreach (var q in new[] { a[t], a[t] + ab[t], a[t] + ac[t] }) { low = Vector3.Min(low, q); high = Vector3.Max(high, q); }
                ml = Vector3.Min(ml, mid[t]); mh = Vector3.Max(mh, mid[t]);
            }
            int me = nodes.Count;
            nodes.Add(new Node { Low = low - new Vector3(1e-5f), High = high + new Vector3(1e-5f), Start = start, Count = count });
            if (count <= 4) return me;
            Vector3 size = mh - ml;
            Func<Vector3, float> by = size.X > size.Y && size.X > size.Z ? v => v.X : size.Y > size.Z ? v => v.Y : (Func<Vector3, float>)(v => v.Z);
            Array.Sort(order, start, count, Comparer<int>.Create((x, y) => by(mid[x]).CompareTo(by(mid[y]))));
            int half = count / 2;
            Build(start, half, mid);
            int right = Build(start + half, count - half, mid);
            var node = nodes[me];
            node.Count = 0; node.Right = right;
            nodes[me] = node;
            return me;
        }

        bool Meets(int t, Vector3 p, Vector3 d, out float far, out float b, out float c)
        {
            far = b = c = 0;
            Vector3 h = Vector3.Cross(d, ac[t]);
            float det = Vector3.Dot(ab[t], h);
            if (MathF.Abs(det) < 1e-10f) return false;
            Vector3 s = p - a[t];
            b = Vector3.Dot(s, h) / det;
            if (b < 0 || b > 1) return false;
            Vector3 q = Vector3.Cross(s, ab[t]);
            c = Vector3.Dot(d, q) / det;
            if (c < 0 || b + c > 1) return false;
            far = Vector3.Dot(ac[t], q) / det;
            return far > 1e-4f;
        }
        static bool Inside(in Node n, Vector3 p, Vector3 inv, float most)
        {
            Vector3 x = (n.Low - p) * inv, y = (n.High - p) * inv, lo = Vector3.Min(x, y), hi = Vector3.Max(x, y);
            float s = MathF.Max(MathF.Max(lo.X, lo.Y), MathF.Max(lo.Z, 0)), e = MathF.Min(MathF.Min(hi.X, hi.Y), MathF.Min(hi.Z, most));
            return s <= e;
        }
        static Vector3 Over(Vector3 d) => new Vector3(1 / (MathF.Abs(d.X) < 1e-8f ? 1e-8f : d.X), 1 / (MathF.Abs(d.Y) < 1e-8f ? 1e-8f : d.Y), 1 / (MathF.Abs(d.Z) < 1e-8f ? 1e-8f : d.Z));

        /// <summary>Anything in the way? Lamps themselves are not.</summary>
        public bool Hits(Vector3 p, Vector3 d, float most)
        {
            Span<int> todo = stackalloc int[64];
            int n = 0;
            todo[n++] = 0;
            Vector3 inv = Over(d);
            while (n > 0)
            {
                int k = todo[--n];
                var node = nodes[k];
                if (!Inside(node, p, inv, most)) continue;
                if (node.Count == 0) { todo[n++] = k + 1; todo[n++] = node.Right; continue; }
                for (int i = node.Start; i < node.Start + node.Count; i++) if (!lamp[order[i]] && Meets(order[i], p, d, out float far, out _, out _) && far < most) return true;
            }
            return false;
        }

        public bool First(Vector3 p, Vector3 d, out int t, out float b, out float c)
        {
            Span<int> todo = stackalloc int[64];
            int n = 0;
            todo[n++] = 0;
            Vector3 inv = Over(d);
            float most = 99;
            t = -1; b = c = 0;
            while (n > 0)
            {
                int k = todo[--n];
                var node = nodes[k];
                if (!Inside(node, p, inv, most)) continue;
                if (node.Count == 0) { todo[n++] = k + 1; todo[n++] = node.Right; continue; }
                for (int i = node.Start; i < node.Start + node.Count; i++)
                    if (Meets(order[i], p, d, out float far, out float bb, out float cc) && far < most) { most = far; t = order[i]; b = bb; c = cc; }
            }
            return t >= 0;
        }
    }
}
