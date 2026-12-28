using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>A cut-out of a player's face on a stick. The renderer takes the picture.</summary>
    public struct Face { public Actor Of; public Performer Pose; public Vector3 At, Right, Up; }

    /// <summary>
    /// The fans the cameras go looking for: real bodies in the stand, in their favourite's jersey, with signs.
    /// They are only there while the picture is on them.
    /// </summary>
    public sealed class Stands
    {
        sealed class Fan { public Actor Who; public Gesturer Hands = new Gesturer(); public Agent Of; public string[] Sign; public bool Face; public float Luck; }

        readonly Show show;
        readonly Letters letters;
        readonly List<Fan>[] groups = { new List<Fan>(), new List<Fan>() };
        readonly Dictionary<Agent, Performer> poses = new Dictionary<Agent, Performer>();
        readonly MotionLibrary library;
        readonly Skeleton body;
        readonly Random rng = new Random(31);
        List<Fan> now;
        float clock, length;
        int turn;

        const float Row = 2.15f;
        static readonly Vector2 Spot = new Vector2(3.4f, 14.95f);

        public bool Active { get; private set; }
        /// <summary>Where the painted crowd steps aside: x, z, radius.</summary>
        public Vector3 Gap => Active ? new Vector3(Spot.X, Spot.Y + 0.05f, 1.75f) : Vector3.Zero;
        /// <summary>The camera brings a light of its own.</summary>
        public Vector2 Lamp => Spot;
        public readonly List<Face> Faces = new List<Face>();

        public Stands(Show show, MotionLibrary library, Skeleton body, Letters letters)
        {
            this.show = show;
            this.library = library;
            this.body = body;
            this.letters = letters;
            for (int s = 0; s < 2; s++)
            {
                var side = show.Sim.Sides[s];
                var stars = side.Roster.OrderByDescending(a => a.Spec.overall).ToList();
                for (int i = 0; i < (s == 0 ? 4 : 2); i++)
                {
                    // Shorter than the players they came to see.
                    float tall = 1.62f + 0.07f * ((i * 3 + s) % 4);
                    int build = body.People?.Cast(null, tall, side.Spec.name.Length * 31 + i * 17 + s, 17 + i * 9) ?? i % 3;
                    var idol = stars[Math.Min(i / 2, stars.Count - 1)];
                    var a = new Actor { Body = new Performer(library, body, build, tall, i % 5 == 4), Name = "Fan", Outfit = Outfit.For(idol.Spec, side.Spec, s == 0, build, letters).As(body.People?.At(build)), Walk = new Walker() };
                    groups[s].Add(new Fan { Who = a, Luck = (float)rng.NextDouble() });
                }
            }
        }

        static string Short(string name) => name.Length > 11 ? name.Substring(0, 11) : name;

        /// <summary>What people write depends on who did it and how.</summary>
        string[] Words(Agent a, string how)
        {
            string last = Short(a.Last), n = "#" + a.Spec.number;
            var list = new List<string[]> { new[] { last, "IS THE BEST" }, new[] { last, "FOR MVP" }, new[] { "IN " + last, "WE TRUST" }, new[] { "I CAME FOR", n + " " + last } };
            if (a.Spec.rookie) { list.Clear(); list.Add(new[] { "BEST ROOKIE!", last }); list.Add(new[] { "ROOKIE OF", "THE YEAR " + n }); }
            if (a.Spec.overall >= 88 || a.Spec.rookie && a.Spec.overall >= 80) list.Add(new[] { last, "NEXT MJ" });
            if (a.Spec.overall >= 92) list.Add(new[] { last, "THE GOAT" });
            if (how == "Poster" || how == "Dunk") list.Add(new[] { "FRAME", "THAT POSTER" });
            if (how == "Big three") { list.Add(new[] { "SPLASH!", last }); list.Add(new[] { "IT'S RAINING", "3'S" }); }
            if (how == "Buzzer beater") list.Add(new[] { last, "TIME!" });
            return list[rng.Next(list.Count)];
        }

        public void Begin(Agent hero, string how)
        {
            now = groups[hero.Team.Index];
            Active = true;
            clock = 0;
            length = 2.9f;
            turn++;
            for (int i = 0; i < now.Count; i++)
            {
                var f = now[i];
                var w = f.Who.Walk;
                float x = (i - (now.Count - 1) / 2f) * 0.78f;
                w.At = w.Goal = Spot + new Vector2(x, i % 2 * 0.2f);
                w.Speed = Vector2.Zero;
                w.Yaw = w.Face = MathF.PI - x * 0.12f;
                f.Who.Body.Restart();
                f.Of = hero;
                // One sign and one face between them; the rest have their hands free.
                f.Face = i == (turn + 1) % now.Count;
                f.Sign = i == turn % now.Count ? Words(hero, how) : null;
            }
        }

        public void Skip() => Active = false;

        Performer Portrait(Agent a)
        {
            if (poses.TryGetValue(a, out var p)) return p;
            var who = show.ActorOf(a);
            p = new Performer(library, body, who.Body.Build, Performer.VisualHeight(a.Spec.heightCm / 100f), false);
            var w = new Walker();
            p.LookAt = new Vector3(0, a.Spec.heightCm / 100f * 0.93f, 6);
            for (int i = 0; i < 20; i++) w.Update(p, i / 30f, 1 / 30f);
            return poses[a] = p;
        }

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            if (clock > length) { Active = false; return; }
            Vector3 lens = new Vector3(Spot.X + 0.5f - clock * 0.12f, Row + 1.78f, Spot.Y - 3.7f + clock * 0.12f);
            Faces.Clear();
            foreach (var f in now)
            {
                var p = f.Who.Body;
                float hop = 0.09f * MathF.Abs(MathF.Sin(clock * (5.5f + f.Luck) + f.Luck * 9)), beat = MathF.Sin(clock * (7 + f.Luck * 2) + f.Luck * 7);
                Vector3 forward = p.Forward, r = new Vector3(forward.Z, 0, -forward.X), up = Vector3.UnitY;
                Vector3 head = p.World + up * (Row + 1.62f * p.Scale + hop);
                if (f.Sign != null)
                {
                    const float w = 1.12f, h = 0.56f;
                    float tip = 0.06f * beat;
                    Vector3 right = Vector3.Normalize(-r + up * tip), over = Vector3.Normalize(up + r * tip), c = head + up * 0.62f + forward * 0.16f;
                    Card(c, right, over, w, h, forward, new Vector3(0.86f, 0.85f, 0.80f));
                    Vector3 face = c + forward * 0.012f, ink = new Vector3(0.02f), team = Shape.Rgb(f.Of.Team.Spec.primary);
                    if (Shape.Light(team) > 0.4f) team = ink;
                    letters.Write(show.Ink, f.Sign[0], face + over * 0.05f, right, over, 0.17f, new Vector4(team, 1), 0.5f, w * 0.88f);
                    letters.Write(show.Ink, f.Sign[1], face - over * 0.2f, right, over, 0.14f, new Vector4(ink, 1), 0.5f, w * 0.88f);
                    p.Reach(!p.Lefty, c - right * w * 0.36f - over * (h / 2 - 0.03f), 1);
                    p.Reach(p.Lefty, c + right * w * 0.36f - over * (h / 2 - 0.03f), 1);
                }
                else if (f.Face)
                {
                    const float w = 0.62f, h = 0.78f;
                    float tip = 0.14f * beat;
                    Vector3 right = Vector3.Normalize(-r + up * tip), over = Vector3.Normalize(up + r * tip), hold = p.Chest + r * 0.24f + forward * 0.3f + up * (0.3f + hop);
                    Vector3 c = hold + over * (0.16f + h / 2);
                    show.Props.Box(hold + over * 0.1f, new Vector3(0.03f, 0.5f, 0.012f), new Vector3(0.5f, 0.36f, 0.2f));
                    Faces.Add(new Face { Of = show.ActorOf(f.Of), Pose = Portrait(f.Of), At = c, Right = right * (w / 2), Up = over * (h / 2) });
                    p.Reach(!p.Lefty, hold, 1);
                    p.Reach(p.Lefty, p.World + up * (Row + 1.95f * p.Scale + 0.12f * beat) - r * 0.3f, 1);
                }
                else if (f.Luck > 0.5f)
                {
                    p.Reach(true, p.World + up * (Row + (2.02f + 0.07f * beat) * p.Scale) + r * (p.Lefty ? -0.26f : 0.26f) + forward * 0.1f, 1);
                    p.Reach(false, p.World + up * (Row + (1.98f - 0.07f * beat) * p.Scale) - r * (p.Lefty ? -0.28f : 0.28f) + forward * 0.1f, 1);
                }
                else { f.Hands.Do(Gesture.Clap, 0, 99); f.Hands.Apply(p, clock); }
                p.LookAt = lens + new Vector3(0, 0, 1);
                f.Who.Walk.Update(p, clock, dt, lift: Row + hop);
                f.Who.Near = false;
                into.Add(f.Who);
            }
            eye.Set(lens, new Vector3(Spot.X, Row + 1.84f, Spot.Y), 42);
        }

        void Card(Vector3 c, Vector3 right, Vector3 up, float w, float h, Vector3 n, Vector3 col)
        {
            Vector3 x = right * w / 2, y = up * h / 2;
            show.Props.Quad(c - x - y, c + x - y, c + x + y, c - x + y, new Vector4(col, 1), new Vector2(0.9f, 0));
            // The lights are above and behind the camera here, so the card is told which way it faces.
            for (int i = show.Props.N.Count - 4; i < show.Props.N.Count; i++) show.Props.N[i] = Vector3.Normalize(n + Vector3.UnitY * 0.5f);
        }
    }
}
