using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>Anyone who can be drawn: a player, a coach, a mascot or a dancer.</summary>
    public sealed class Actor
    {
        public Performer Body;
        public Agent Player;                // null for coaches
        public Outfit Outfit;
        public string Name = "";
        public bool Near;                   // worth a shadow and a reflection
        public Walker Walk;
        public Costume Costume;             // a mascot: his suit is drawn instead of a person
        public Squad Squad;                 // a dancer, and which one she is
        public int Dancer = -1;
    }

    /// <summary>Moves someone who is not in play: strolls or jogs to a place, turns, and stops there.</summary>
    public sealed class Walker
    {
        public Vector2 At, Speed, Goal;
        public float Yaw, Face, Top = 1.6f;
        /// <summary>How hard they start and stop, in metres per second each second. Indoors, among chairs, a third of it is plenty.</summary>
        public float Snap = 4.5f;
        /// <summary>Points to pass on the way to the goal, in order.</summary>
        public readonly List<Vector2> Via = new List<Vector2>();
        public bool There => Via.Count == 0 && Vector2.Distance(At, Goal) < 0.12f;

        public static float Turn(float from, float to)
        {
            float d = (to - from) % (2 * MathF.PI);
            if (d > MathF.PI) d -= 2 * MathF.PI;
            if (d < -MathF.PI) d += 2 * MathF.PI;
            return d;
        }

        // ---- a recording that carries him ---------------------------------------

        MotionLibrary library;
        string clip;

        /// <summary>A whole recording from where he stands, the way he faces. It takes him along; he goes on by himself where it leaves him.</summary>
        public void Play(MotionLibrary lib, Performer p, string name, float now)
        {
            library = lib;
            clip = name;
            p.Play(name, now);
        }

        /// <summary>Two men greet: their hands meet over the spot, the first one facing `yaw` and the other one him.</summary>
        public static void Meet(MotionLibrary lib, Actor a, Actor b, string name, Vector2 spot, float yaw, float now)
        {
            bool two = lib.Has(name + "A");
            Performer.Meet(a.Body, b.Body, name, now);
            for (int i = 0; i < 2; i++)
            {
                var w = (i == 0 ? a : b).Walk;
                w.library = lib;
                w.clip = two ? name + (i == 0 ? "A" : "B") : name;
                w.At = spot;
                w.Yaw = i == 0 ? yaw : yaw + MathF.PI;
                w.Speed = Vector2.Zero;
                w.Via.Clear();
            }
        }

        /// <summary>Where a man has to stand to begin a greeting over that spot.</summary>
        public static Vector2 Before(MotionLibrary lib, Performer p, string name, bool first, Vector2 spot, float yaw, out float face) =>
            lib.Where(lib.Has(name + "A") ? name + (first ? "A" : "B") : name, 0, spot, first ? yaw : yaw + MathF.PI, p.Scale, false, out face);

        /// <summary>Lets go of the recording and stands where it has him now.</summary>
        public void Leave(Performer p)
        {
            if (clip == null) return;
            p.Stop();
            clip = null;
            At = Goal = new Vector2(p.World.X, p.World.Z);
            Yaw = Face = MathF.Atan2(p.Forward.X, p.Forward.Z);
            Speed = Vector2.Zero;
        }

        /// <summary>Forgets it, for somebody who is put somewhere else.</summary>
        public void Clear() => clip = null;

        void Step(ref Vector2 at, ref Vector2 speed, ref float yaw, ref int next, float dt)
        {
            while (next < Via.Count && Vector2.Distance(at, Via[next]) < 0.3f) next++;
            bool passing = next < Via.Count;
            Vector2 to = (passing ? Via[next] : Goal) - at;
            float d = to.Length(), face = Face;
            // Points on the way are rounded at a jog; only the last one is a stop.
            Vector2 want = d < 0.05f ? Vector2.Zero : to / d * Math.Min(Top, MathF.Sqrt(2 * 0.49f * Snap * (passing ? d + 0.6f : d)));
            Vector2 dv = want - speed;
            float max = Snap * dt, n = dv.Length();
            speed += n <= max ? dv : dv * (max / n);
            at += speed * dt;
            float look = speed.Length() > (Snap < 3 ? 0.3f : 0.7f) && (passing || d > 0.45f) ? MathF.Atan2(speed.X, speed.Y) : face;
            yaw += Math.Max(-5 * dt, Math.Min(5 * dt, Turn(yaw, look)));
        }

        public void Update(Performer p, float now, float dt, Act act = Act.None, float actStart = 0, float actLength = 0, float lift = 0)
        {
            if (clip != null && p.Busy(now))
            {
                // Something the scene still asks of him, such as a hand on his heart, goes on top.
                p.Lift = 0;
                p.Update(new Cue { At = At, Yaw = Yaw, Yaw1 = Yaw, Yaw2 = Yaw, Yaw3 = Yaw, Ahead1 = At, Ahead2 = At, Ahead3 = At, Now = now, Tags = MotionLibrary.Idle, Calm = true }, dt);
                return;
            }
            if (clip != null)
            {
                At = Goal = library.Where(clip, 99, At, Yaw, p.Scale, false, out Yaw);
                Face = Yaw;
                Speed = Vector2.Zero;
                clip = null;
            }
            int next = 0;
            Step(ref At, ref Speed, ref Yaw, ref next, dt);
            Via.RemoveRange(0, next);
            next = 0;
            var c = new Cue { At = At, Speed = Speed, Yaw = Yaw, Now = now, Act = act, ActStart = actStart, ActLength = actLength, Calm = Speed.Length() < 3.2f };
            Vector2 a = At, s = Speed;
            float y = Yaw;
            for (int k = 0; k < 12; k++)
            {
                Step(ref a, ref s, ref y, ref next, 0.05f);
                if (k == 3) { c.Ahead1 = a; c.Yaw1 = y; }
                if (k == 7) { c.Ahead2 = a; c.Yaw2 = y; }
                if (k == 11) { c.Ahead3 = a; c.Yaw3 = y; }
            }
            c.Tags = Speed.Length() < 0.5f && There ? MotionLibrary.Idle : Speed.Length() < 1.75f && Top < 1.9f ? MotionLibrary.Walk : MotionLibrary.Run;
            p.Lift = lift;
            p.Update(c, dt);
        }
    }

    public enum Gesture { None, Point, Clap, Arms, Hands, Fists, Palms, Up, Both, Chop, Heart, Jab, Drive }

    /// <summary>Arm gestures for people off the ball, eased in and out.</summary>
    public sealed class Gesturer
    {
        Gesture kind;
        float start, length;
        Vector3 target;
        public bool Busy(float now) => now < start + length;
        public void Do(Gesture g, float now, float seconds, Vector3 at = default) { kind = g; start = now; length = seconds; target = at; }

        /// <summary>
        /// What arms do while nothing is asked of them: hanging, on the hips, behind the back, folded, or loosely held in
        /// front. Everybody has his own order and changes over every ten seconds or so.
        /// </summary>
        public static void Rest(Performer p, float now, int who)
        {
            float beat = now / (9 + who % 4 * 1.7f) + who * 0.37f;
            int kind = (int)(((uint)((int)beat * 7 + who * 13) * 2654435761u >> 16) % 5);
            float w = Math.Min(1, Math.Min(beat - MathF.Floor(beat), 1 - beat + MathF.Floor(beat)) * 14);
            switch (kind)
            {
                case 0: Both(p, 0.27f, -0.58f, 0.05f, w * 0.9f); break;
                case 1: Both(p, 0.235f, -0.35f, 0.03f, w); break;
                case 2: Both(p, 0.05f, -0.46f, -0.17f, w); break;
                case 3:
                    p.ReachFrom(true, new Vector3(-0.12f, -0.1f, 0.25f), w);
                    p.ReachFrom(false, new Vector3(0.1f, -0.14f, 0.28f), w);
                    p.Face(true, -p.Forward);
                    p.Face(false, -p.Forward);
                    break;
            }
        }
        static void Both(Performer p, float x, float y, float z, float w) { p.ReachFrom(true, new Vector3(x, y, z), w); p.ReachFrom(false, new Vector3(-x, y, z), w); }

        /// <summary>
        /// Hands that go along with what is being said: never still, never twice the same, bigger and quicker the more he
        /// means it. Force runs from 0 to 1.
        /// </summary>
        public static void Speak(Performer p, float now, float force, float w)
        {
            float t = now * (1.5f + 1.5f * force), big = 0.35f + 0.65f * force;
            float phrase = 0.5f + 0.5f * MathF.Sin(now * 0.63f + 1), other = 0.5f + 0.5f * MathF.Sin(now * 0.41f + 4);
            float beat = MathF.Pow(MathF.Abs(MathF.Sin(t * 1.35f)), 2) * big, roll = MathF.Sin(t * 0.8f) * big;
            p.Shape(true, HandShape.Mix(HandShape.Loose, HandShape.Flat, phrase));
            Vector3 f = p.Forward, side = new Vector3(f.Z, 0, -f.X) * (p.Lefty ? -1 : 1);
            p.Face(true, Vector3.Normalize(-side + Vector3.UnitY * (0.9f * phrase - 0.2f)));
            p.Face(false, Vector3.Normalize(side + Vector3.UnitY * (0.9f * other - 0.2f)));
            p.ReachFrom(true, new Vector3(0.17f + 0.13f * phrase * big + 0.04f * roll, -0.10f + 0.13f * beat + 0.10f * phrase * force, 0.30f + 0.10f * beat), w * (0.55f + 0.45f * phrase));
            p.ReachFrom(false, new Vector3(-0.17f - 0.11f * other * big + 0.04f * roll, -0.15f + 0.11f * beat * other + 0.08f * other * force, 0.27f + 0.09f * beat * other), w * other);
        }

        public void Apply(Performer p, float now)
        {
            float t = now - start;
            if (kind == Gesture.None || t < 0 || t > length) return;
            float w = Math.Max(0, Math.Min(1, Math.Min(t / 0.25f, (length - t) / 0.3f)));
            Vector3 chest = p.Chest, f = p.Forward, r = new Vector3(f.Z, 0, -f.X);
            float s = p.Scale;
            if (kind == Gesture.Fists || kind == Gesture.Drive) { p.Shape(true, HandShape.Fist); p.Shape(false, HandShape.Fist); }
            else if (kind != Gesture.Arms) { p.Shape(true, HandShape.Flat); if (kind != Gesture.Point && kind != Gesture.Up && kind != Gesture.Jab) p.Shape(false, HandShape.Flat); }
            // Palms: open to them, down to settle them, towards himself when it is about him.
            Vector3 up = Vector3.UnitY, out1 = r * (p.Lefty ? -1 : 1);
            if (kind == Gesture.Clap || kind == Gesture.Chop) { p.Face(true, kind == Gesture.Chop ? -out1 * 0.6f - up * 0.4f : -out1); p.Face(false, kind == Gesture.Chop ? up : out1); }
            else if (kind == Gesture.Arms) { p.Face(true, -f); p.Face(false, -f); }
            else if (kind == Gesture.Hands) { p.Face(true, up + f * 0.4f); p.Face(false, up + f * 0.4f); }
            else if (kind == Gesture.Palms) { p.Face(true, -up); p.Face(false, -up); }
            else if (kind == Gesture.Heart) { p.Face(true, -f); p.Face(false, up + out1 * 0.4f); }
            else if (kind == Gesture.Fists || kind == Gesture.Drive) { p.Face(true, -out1); p.Face(false, out1); }
            else if (kind == Gesture.Point || kind == Gesture.Jab) p.Face(true, -up - out1 * 0.5f);
            switch (kind)
            {
                case Gesture.Point:
                    Vector3 d = target - chest;
                    d.Y = Math.Max(-0.1f, Math.Min(0.35f, d.Y));
                    p.Reach(true, chest + r * (p.Lefty ? -0.2f : 0.2f) + Vector3.Normalize(new Vector3(d.X, 0, d.Z)) * 0.75f * s + new Vector3(0, 0.12f + 0.04f * MathF.Sin(t * 9), 0), w);
                    break;
                case Gesture.Clap:
                    float gap = 0.05f + 0.13f * MathF.Abs(MathF.Sin(t * 8.5f));
                    p.Reach(true, chest + f * 0.36f * s + r * (p.Lefty ? -gap : gap) - new Vector3(0, 0.05f, 0), w);
                    p.Reach(false, chest + f * 0.36f * s + r * (p.Lefty ? gap : -gap) - new Vector3(0, 0.05f, 0), w);
                    break;
                case Gesture.Arms:      // folded: one hand on the other arm, one tucked under it
                    p.ReachFrom(true, new Vector3(-0.140f, 0.070f, 0.215f), w);
                    p.ReachFrom(false, new Vector3(0.135f, 0.000f, 0.250f), w);
                    break;
                case Gesture.Hands:     // out wide: what was that
                    p.Reach(true, chest + f * 0.25f * s + r * (p.Lefty ? -0.55f : 0.55f) + new Vector3(0, 0.02f, 0), w);
                    p.Reach(false, chest + f * 0.25f * s + r * (p.Lefty ? 0.55f : -0.55f) + new Vector3(0, 0.02f, 0), w);
                    break;
                case Gesture.Fists:
                    p.Reach(true, chest + f * 0.2f * s + r * (p.Lefty ? -0.28f : 0.28f) + new Vector3(0, 0.42f + 0.1f * MathF.Sin(t * 13), 0), w);
                    p.Reach(false, chest + f * 0.2f * s + r * (p.Lefty ? 0.28f : -0.28f) + new Vector3(0, 0.38f + 0.1f * MathF.Sin(t * 13 + 1), 0), w);
                    break;
                case Gesture.Up:        // a foul, or a three on its way
                    p.Reach(true, chest + f * 0.06f * s + r * (p.Lefty ? -0.2f : 0.2f) + new Vector3(0, 0.85f * s, 0), w);
                    break;
                case Gesture.Both:      // it counts for three
                    p.Reach(true, chest + f * 0.08f * s + r * (p.Lefty ? -0.24f : 0.24f) + new Vector3(0, 0.85f * s, 0), w);
                    p.Reach(false, chest + f * 0.08f * s + r * (p.Lefty ? 0.24f : -0.24f) + new Vector3(0, 0.85f * s, 0), w);
                    break;
                case Gesture.Chop:      // one hand cut into the other, on every word that counts
                    float cut = 0.16f * MathF.Pow(MathF.Abs(MathF.Sin(t * 5.2f)), 0.6f);
                    p.Reach(false, chest + f * 0.33f * s + r * (p.Lefty ? 0.05f : -0.05f) - new Vector3(0, 0.17f, 0), w);
                    p.Reach(true, chest + f * 0.35f * s + r * (p.Lefty ? -0.05f : 0.05f) + new Vector3(0, -0.11f + cut, 0), w);
                    break;
                case Gesture.Heart:     // I mean it
                    p.Reach(true, chest + f * 0.17f * s + r * (p.Lefty ? 0.04f : -0.04f) + new Vector3(0, -0.02f + 0.015f * MathF.Sin(t * 6), 0), w);
                    p.Reach(false, chest + f * 0.30f * s + r * (p.Lefty ? 0.30f : -0.30f) - new Vector3(0, 0.16f, 0), w * 0.8f);
                    break;
                case Gesture.Jab:       // a finger at one man, on the beat
                    Vector3 j = target - chest;
                    p.Reach(true, chest + r * (p.Lefty ? -0.16f : 0.16f) + Vector3.Normalize(new Vector3(j.X, 0, j.Z)) * (0.46f + 0.13f * MathF.Pow(MathF.Abs(MathF.Sin(t * 4.6f)), 3)) * s + new Vector3(0, 0.06f, 0), w);
                    break;
                case Gesture.Drive:     // a fist brought down in front of him
                    float down = MathF.Pow(MathF.Abs(MathF.Sin(t * 4.2f)), 2);
                    p.Shape(true, HandShape.Fist);
                    p.Reach(true, chest + f * (0.34f + 0.08f * down) * s + r * (p.Lefty ? -0.16f : 0.16f) + new Vector3(0, 0.20f - 0.26f * down, 0), w);
                    break;
                case Gesture.Palms:     // settle down
                    float press = 0.05f * MathF.Sin(t * 5);
                    p.Reach(true, chest + f * 0.45f * s + r * (p.Lefty ? -0.2f : 0.2f) + new Vector3(0, -0.08f + press, 0), w);
                    p.Reach(false, chest + f * 0.45f * s + r * (p.Lefty ? 0.2f : -0.2f) + new Vector3(0, -0.08f + press, 0), w);
                    break;
            }
        }
    }
}
