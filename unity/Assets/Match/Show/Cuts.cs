using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The cameras of a talk: still pictures from different places, one after another, the way a director cuts between them.
    /// The coach's face comes round most often. When somebody speaks up or a line lands, the picture goes there at once.
    /// Each picture is only taken from where nobody stands in the way.
    /// </summary>
    public sealed class Cuts
    {
        public struct View
        {
            public Vector3 At, Look;
            public float Fov;
            public View(Vector3 at, Vector3 look, float fov) { At = at; Look = look; Fov = fov; }
        }
        sealed class Angle { public string Name; public float Hold; public bool Wide, Goes; public Func<int, View?>[] Ways; }

        const float Clear = 0.34f;
        readonly Dictionary<string, Angle> angles = new Dictionary<string, Angle>();
        readonly string[] round;
        readonly Func<Vector3, bool> inside;
        IReadOnlyList<Actor> people;
        Angle now;
        Func<int, View?> way;
        string wanted;
        float wantedHold, left, since, hidden;
        Vector3 at, aim, first, apart;
        int next, turn;

        /// <summary>What is on the screen: wide, face, men, back, side or single.</summary>
        public string On => now?.Name ?? "";

        /// <param name="lead">Who has the floor.</param>
        /// <param name="speaker">The player they are talking with, or nobody.</param>
        /// <param name="listener">Somebody who is listening, another one for each number.</param>
        /// <param name="wide">The whole group from behind the coach.</param>
        /// <param name="inside">Whether a camera fits there.</param>
        public Cuts(Func<Performer> lead, Func<Performer> speaker, Func<int, Performer> listener, Func<View> wide, Func<Vector3, bool> inside)
        {
            this.inside = inside;
            // From the front of someone, turned this much to one side.
            View Front(Performer p, float turned, float far, float high, float fov, float low)
            {
                Vector3 f = p.Forward, head = p.Chest + new Vector3(0, 0.3f * p.Scale, 0);
                float c = MathF.Cos(turned), s = MathF.Sin(turned);
                Vector3 d = new Vector3(f.X * c + f.Z * s, 0, f.Z * c - f.X * s);
                return new View(head + d * far + new Vector3(0, high, 0), head - new Vector3(0, low, 0), fov);
            }
            void Add(string name, float hold, params Func<int, View?>[] ways) => angles[name] = new Angle { Name = name, Hold = hold, Ways = ways, Wide = name == "wide", Goes = name == "face" || name == "single" };
            Func<int, View?> Face(float turned, float far) => n => Front(lead(), n % 2 == 0 ? turned : -turned, far + 0.15f, -0.02f, 36, 0.05f);
            Add("wide", 5.5f, n => wide());
            Add("face", 4.6f, Face(0.35f, 1.75f), Face(-0.35f, 1.75f), Face(0.7f, 1.6f), Face(-0.7f, 1.6f), Face(0.15f, 1.35f), Face(1.0f, 1.5f), Face(-1.0f, 1.5f));
            // A listener with the ones beside them, seen from where the coach is.
            Func<int, View?> Man(float turned, float far) => n => Front(listener(n), turned, far, 0.16f, 40, 0.2f);
            Add("men", 3.4f, Man(0.4f, 2.1f), Man(-0.4f, 2.1f), Man(0.8f, 1.8f), Man(-0.8f, 1.8f), Man(0, 1.6f));
            Func<int, View?> One(float turned, float far) => n => speaker() is Performer p ? Front(p, turned, far, 0.1f, 36, 0.10f) : (View?)null;
            Add("single", 3.6f, One(0.4f, 1.8f), One(-0.4f, 1.8f), One(0.8f, 1.6f), One(-0.8f, 1.6f), One(0.1f, 1.4f));
            Func<int, View?> Back(float side) => n =>
            {
                var p = lead();
                Vector3 f = p.Forward, r = new Vector3(f.Z, 0, -f.X), high = p.World + new Vector3(0, 1.72f, 0);
                return new View(high - f * 1.25f + r * side, high + f * 2.4f - new Vector3(0, 0.62f, 0), 52);
            };
            Add("back", 4.6f, Back(0.62f), Back(-0.62f), Back(0.95f), Back(-0.95f));
            Func<int, View?> Side(float side) => n =>
            {
                var p = lead();
                Vector3 f = p.Forward, r = new Vector3(f.Z, 0, -f.X), mid = p.World + new Vector3(0, 1.32f, 0) + f * 0.45f;
                return new View(mid + r * side + new Vector3(0, 0.12f, 0), mid, 44);
            };
            Add("side", 4.2f, Side(2.4f), Side(-2.4f), Side(1.9f), Side(-1.9f));
            round = new[] { "wide", "face", "men", "back", "face", "side", "men" };
        }

        /// <summary>From the first picture again.</summary>
        public void Begin() { now = null; wanted = null; next = 0; left = 0; }

        /// <summary>This picture next, now, for that long.</summary>
        public void To(string name, float hold) { wanted = name; wantedHold = hold; }

        public void Update(float dt, Eye eye, IReadOnlyList<Actor> people)
        {
            this.people = people;
            left -= dt;
            since += dt;
            if (wanted != null)
            {
                var a = angles[wanted];
                wanted = null;
                // Already there: it only stays longer.
                if (now == a && since < 6 && a.Name != "men") left = Math.Max(left, wantedHold);
                else Cut(a, wantedHold);
            }
            if (now == null || left <= 0) Following();
            View? seen = way(turn);
            if (seen is View v && !now.Wide)
            {
                // A close picture goes along with whoever is in it. Any other stand stays put, and only the head on it turns.
                // Once they have walked or turned out of the picture it is time for another.
                if (now.Goes && since > 0 && inside(v.Look + apart)) at += (v.Look + apart - at) * (1 - MathF.Exp(-dt * 9));
                Vector3 to = v.Look - at, was = first - at;
                hidden = Room(at, v.Look) < Clear * 0.5f ? hidden + dt : 0;
                float off = MathF.Acos(Math.Max(-1, Math.Min(1, Vector3.Dot(Vector3.Normalize(to), Vector3.Normalize(was))))), nearer = to.Length() / was.Length();
                bool away = now.Goes ? Vector3.Dot(Vector3.Normalize(new Vector3(v.At.X - v.Look.X, 0, v.At.Z - v.Look.Z)), Vector3.Normalize(new Vector3(apart.X, 0, apart.Z))) < 0.1f : off > 0.6f || nearer < 0.6f || nearer > 1.7f;
                if (since > 1.2f && (hidden > 0.4f || away)) { Following(); seen = way(turn); }
            }
            else if (seen == null) { Following(); seen = way(turn); }
            var on = seen ?? new View(at, aim, eye.Fov);
            bool cut = since == 0;
            if (cut) { at = on.At; aim = first = on.Look; apart = at - aim; }
            else aim += (on.Look - aim) * (1 - MathF.Exp(-dt * (now.Goes ? 9 : 4)));
            // A breath of a push in, so it does not look frozen.
            eye.Set(at + (aim - at) * (0.008f * Math.Min(6, since)), aim, on.Fov);
            if (cut) since = 1e-4f;
        }

        void Following()
        {
            for (int k = 0; k < round.Length; k++)
                if (Cut(angles[round[next++ % round.Length]], 0)) return;
            Cut(angles["wide"], 0);
        }

        /// <summary>Takes the first place this picture can be taken from. False when there is none.</summary>
        bool Cut(Angle a, float hold)
        {
            turn++;
            foreach (var w in a.Ways)
            {
                if (!(w(turn) is View v)) continue;
                if (!a.Wide && (!inside(v.At) || Room(v.At, v.Look) < Clear)) continue;
                now = a;
                way = w;
                left = hold > 0 ? hold : a.Hold;
                since = hidden = 0;
                return true;
            }
            return false;
        }

        /// <summary>How far the nearest person is from the line between the camera and what it looks at.</summary>
        float Room(Vector3 from, Vector3 to)
        {
            Vector2 a = new Vector2(from.X, from.Z), d = new Vector2(to.X, to.Z) - a;
            float room = 9, length = d.Length();
            if (length < 0.1f) return 0;
            d /= length;
            foreach (var who in people)
            {
                Vector3 head = who.Body.Chest + new Vector3(0, 0.3f, 0);
                Vector2 p = new Vector2(head.X, head.Z);
                if (Vector2.Distance(p, new Vector2(to.X, to.Z)) < 0.45f) continue;
                float along = Vector2.Dot(p - a, d);
                if (along < -0.35f || along > length) continue;
                along = Math.Max(0, along);
                // Whoever sits under the line is no trouble.
                if (from.Y + (to.Y - from.Y) * along / length > head.Y + 0.22f + 0.12f * along) continue;
                // The nearer to the lens, the more of the picture they take.
                room = Math.Min(room, Vector2.Distance(p, a + d * along) - 0.2f * along * (1 - along / length) - 0.3f * Math.Max(0, 1 - along / 0.9f));
            }
            return room;
        }
    }
}
