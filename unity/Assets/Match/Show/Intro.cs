using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>What the building plays over its speakers.</summary>
    public enum Music { None, Anthem, Canada, Walkout }

    /// <summary>
    /// The night before the tip: the building fills, the anthem, lights out, the introductions through a line of
    /// team-mates, the star's chalk, and the last huddle at centre court.
    /// </summary>
    public sealed class Intro
    {
        sealed class Scene { public string Step; public float Length; public Action Begin; public Action<float, float, List<Actor>, Eye> Play; }
        sealed class Puff { public Vector3 At, Speed; public float Born, Size; }

        readonly Show show;
        readonly List<Scene> scenes = new List<Scene>();
        readonly Actor singer;
        readonly Random rng = new Random(23);
        readonly Dictionary<Actor, Gesturer> hands = new Dictionary<Actor, Gesturer>();
        readonly List<Puff> chalk = new List<Puff>();
        readonly Side home, away;
        int at = -1;
        float clock, puffAt;

        public bool Active { get; private set; }
        public Music Music { get; private set; }
        /// <summary>How bright the court is, 0 to 1.</summary>
        public float Court { get; private set; } = 1;
        public float Mood { get; private set; } = 0.3f;
        public Vector2 Spot { get; private set; }
        public float Beam { get; private set; }

        public Intro(Show show, MotionLibrary library, Skeleton body)
        {
            this.show = show;
            home = show.Sim.Sides[0];
            away = show.Sim.Sides[1];
            int build = body.People?.Cast(null, 1.77f, home.Spec.name.Length * 13 + 5, 34) ?? 1;
            singer = new Actor { Body = new Performer(library, body, build, 1.77f, false), Name = "Singer", Outfit = Outfit.Coach(2, Shape.Rgb(home.Spec.primary), build).As(body.People?.At(build)), Walk = new Walker() };
        }

        // ---- running it ----------------------------------------------------------

        public void Begin()
        {
            scenes.Clear();
            Arrive();
            Anthem();
            Visitors();
            if (show.Spirit != null) RunOut();
            foreach (var a in home.Five.OrderBy(a => a.Spec.overall)) Introduce(a);
            Ritual(home.Five.OrderByDescending(a => a.Spec.overall).First());
            Circle();
            Active = true;
            at = -1;
            Next();
        }

        /// <summary>On to the next part, or to the tip.</summary>
        public void Next()
        {
            if (++at >= scenes.Count) { End(); return; }
            clock = 0;
            chalk.Clear();
            Beam = 0;
            scenes[at].Begin();
            show.Crowd.Pregame(scenes[at].Step);
            show.Dip();
        }

        public void End()
        {
            Active = false;
            Music = Music.None;
            Court = 1;
            Beam = 0;
            chalk.Clear();
        }

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            if (clock > scenes[at].Length) { Next(); if (!Active) return; }
            scenes[at].Play(clock, dt, into, eye);
            foreach (var p in chalk)
            {
                p.At += p.Speed * dt;
                p.Speed *= MathF.Exp(-dt * 1.7f);
                p.Speed.Y -= dt * 0.35f;
                float t = clock - p.Born, a = Math.Min(1, t * 9) * Math.Max(0, 1 - t / 2.6f);
                show.Glow(p.At, p.Size * (1 + t * 1.6f), new Vector4(0.9f, 0.92f, 0.95f, a * 0.24f));
            }
        }

        void Say(string kind, string title, string text, string spoken) =>
            show.Outbox.Enqueue(new Json().Open().Add("type", "caption").Add("kind", kind).Add("title", title).Add("text", text).Add("say", spoken).Close().ToString());

        // ---- moving people ---------------------------------------------------------

        Gesturer Hands(Actor a) { if (!hands.TryGetValue(a, out var g)) hands[a] = g = new Gesturer(); return g; }

        static void Put(Actor a, Vector2 at, float yaw)
        {
            if (a.Walk == null) a.Walk = new Walker();
            var w = a.Walk;
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Via.Clear();
            a.Body.Restart();
        }

        void Move(Actor a, float dt, List<Actor> into, Vector3? look = null, float lift = 0)
        {
            Hands(a).Apply(a.Body, clock);
            a.Body.LookAt = look;
            a.Walk.Update(a.Body, clock, dt, lift: lift);
            a.Near = true;
            into.Add(a);
        }

        static void RightHand(Performer p, Vector3 to, float w = 1) => p.Reach(!p.Lefty, to, w);
        static void LeftHand(Performer p, Vector3 to, float w = 1) => p.Reach(p.Lefty, to, w);
        static Vector3 Across(Performer p) => new Vector3(p.Forward.Z, 0, -p.Forward.X);
        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        // ---- the scenes --------------------------------------------------------------

        void Arrive()
        {
            var lines = new List<Actor>();
            scenes.Add(new Scene
            {
                Step = "welcome",
                Length = 7.5f,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Court = 1;
                    Mood = 0.4f;
                    lines.Clear();
                    // Both squads loosen up, jogging round their own half.
                    foreach (var side in new[] { home, away })
                    {
                        float end = side == home ? 1 : -1;
                        var squad = side.Roster.Take(8).ToList();
                        for (int i = 0; i < squad.Count; i++)
                        {
                            var a = show.ActorOf(squad[i]);
                            float t = i / (float)squad.Count * 2 * MathF.PI;
                            Vector2 Lap(float u) => new Vector2(end * 7.2f + 5.0f * MathF.Cos(u), 4.6f * MathF.Sin(u));
                            Put(a, Lap(t), 0);
                            for (int k = 1; k < 14; k++) a.Walk.Via.Add(Lap(t + k * 0.42f));
                            a.Walk.Goal = Lap(t + 14 * 0.42f);
                            a.Walk.Top = 2.7f;
                            Vector2 d = a.Walk.Via[0] - a.Walk.At;
                            a.Walk.Yaw = MathF.Atan2(d.X, d.Y);
                            lines.Add(a);
                        }
                    }
                    Say("title", $"{away.Spec.name} at {home.Spec.name}", $"Attendance {show.Arena.Fans.Count:N0}", $"Good evening, and welcome to tonight's game. The {away.Spec.name} visit the {home.Spec.name}.");
                },
                Play = (t, dt, into, eye) =>
                {
                    foreach (var a in lines) Move(a, dt, into);
                    // Down from the upper decks to the floor.
                    float k = Smooth(t / 7);
                    eye.Set(Vector3.Lerp(new Vector3(-13.5f, 9.2f, -9.2f), new Vector3(-5.5f, 3.1f, -9.4f), k), Vector3.Lerp(new Vector3(14, 19.5f, 34), new Vector3(2.5f, 2.2f, 4), k), 66 - 18 * k);
                }
            });
        }

        void Anthem()
        {
            bool canada = home.Spec.name.Contains("Toronto") || home.Spec.shortName == "TOR";
            var ours = new List<Actor>();
            var theirs = new List<Actor>();
            Vector3 flag = new Vector3(0, 6.6f, 9.2f);
            scenes.Add(new Scene
            {
                Step = "anthem",
                Length = 17,
                Begin = () =>
                {
                    Music = canada ? Music.Canada : Music.Anthem;
                    Court = 0.42f;
                    Mood = 0.12f;
                    ours.Clear();
                    theirs.Clear();
                    foreach (var side in new[] { home, away })
                    {
                        float end = side == home ? -1 : 1;
                        var squad = side.Roster.Take(8).ToList();
                        for (int i = 0; i < squad.Count; i++)
                        {
                            var a = show.ActorOf(squad[i]);
                            Put(a, new Vector2(end * (3.0f + i * 0.78f), -2.6f), 0);
                            (side == home ? ours : theirs).Add(a);
                        }
                    }
                    Put(singer, new Vector2(0, 1.2f), MathF.PI);
                    Say("lower", "The national anthem", "Please rise", "Ladies and gentlemen, please rise for the national anthem.");
                },
                Play = (t, dt, into, eye) =>
                {
                    Spot = singer.Walk.At;
                    Beam = 0.8f;
                    var all = ours.Concat(theirs).ToList();
                    for (int i = 0; i < all.Count; i++)
                    {
                        var p = all[i].Body;
                        Vector3 f = p.Forward, r = Across(p);
                        // Most put a hand on their heart; a few stand with both behind their back.
                        if (i % 4 != 3)
                        {
                            RightHand(p, p.Chest + f * 0.19f * p.Scale - r * 0.05f + new Vector3(0, 0.13f, 0));
                            LeftHand(p, p.World + new Vector3(0, 0.84f * p.Scale, 0) - r * 0.24f + f * 0.03f, 0.7f);
                        }
                        else
                        {
                            RightHand(p, p.World + new Vector3(0, 0.98f * p.Scale, 0) - f * 0.16f + r * 0.04f);
                            LeftHand(p, p.World + new Vector3(0, 0.98f * p.Scale, 0) - f * 0.18f - r * 0.04f);
                        }
                        Move(all[i], dt, into, flag);
                    }
                    var s = singer.Body;
                    Vector3 sf = s.Forward, sr = Across(s), mouth = s.Chest + sf * 0.27f + new Vector3(0, 0.17f * s.Scale, 0);
                    RightHand(s, mouth + sr * 0.05f - new Vector3(0, 0.07f, 0));
                    float sweep = MathF.Sin(t * 0.8f);
                    LeftHand(s, s.Chest - sr * (0.38f + 0.12f * sweep) + sf * 0.25f - new Vector3(0, 0.22f - 0.14f * sweep, 0), 0.8f);
                    Move(singer, dt, into, new Vector3(0, 2.6f, -9));
                    Vector3 grip = s.Palm(!s.Lefty);
                    show.Props.Tube(grip - new Vector3(0, 0.08f, 0) + sf * 0.02f, grip + new Vector3(0, 0.08f, 0) - sf * 0.02f, 0.014f, new Vector3(0.02f));
                    show.Props.Box(grip + new Vector3(0, 0.1f, 0) - sf * 0.025f, new Vector3(0.05f, 0.06f, 0.05f), new Vector3(0.12f), 0.3f);
                    Flag(show.Props, flag, 5.4f, 2.9f, t, canada);
                    if (t < 4.6f) eye.Set(new Vector3(1.5f - t * 0.12f, 1.25f, -2.0f - t * 0.05f), new Vector3(0.1f, 2.05f, 1.2f), 50);
                    else if (t < 9) eye.Set(new Vector3(-8.6f + (t - 4.6f) * 1.05f, 1.72f, -0.15f), new Vector3(-7.7f + (t - 4.6f) * 1.05f, 1.62f, -2.6f), 42);
                    else if (t < 12.6f) eye.Set(new Vector3(8.4f - (t - 9) * 1.0f, 1.72f, -0.15f), new Vector3(7.5f - (t - 9) * 1.0f, 1.62f, -2.6f), 42);
                    else eye.Set(new Vector3(0, 4.2f + (t - 12.6f) * 0.35f, -9.2f), new Vector3(0, 4.9f, 6), 58);
                    if (t > 15) Mood = 0.85f;
                }
            });
        }

        /// <summary>Hangs from the roof and stirs a little.</summary>
        static void Flag(Shape into, Vector3 c, float w, float h, float t, bool canada)
        {
            Vector3 red = new Vector3(0.52f, 0.02f, 0.035f), white = new Vector3(0.82f), blue = new Vector3(0.018f, 0.03f, 0.13f);
            // Seen from the near side, so it reads left to right along X.
            Vector3 P(float u, float v) => c + new Vector3((u - 0.5f) * w, (v - 0.5f) * h, 0.09f * MathF.Sin(u * 7 + t * 1.3f) + 0.05f * MathF.Sin(v * 4 + t));
            void Patch(float u0, float v0, float u1, float v1, Vector3 col, float near = 0)
            {
                int n = Math.Max(1, (int)((u1 - u0) * 16));
                Vector3 o = new Vector3(0, 0, -near);
                for (int i = 0; i < n; i++)
                {
                    float a = u0 + (u1 - u0) * i / n, b = u0 + (u1 - u0) * (i + 1) / n;
                    into.Quad(P(a, v0) + o, P(b, v0) + o, P(b, v1) + o, P(a, v1) + o, new Vector4(col, 1), new Vector2(0.8f, 0.12f));
                }
            }
            if (canada)
            {
                Patch(0, 0, 0.25f, 1, red); Patch(0.25f, 0, 0.75f, 1, white); Patch(0.75f, 0, 1, 1, red);
                // Half of the leaf, from the stem to the top point.
                float[] x = { 0.012f, 0.014f, 0.15f, 0.125f, 0.25f, 0.225f, 0.245f, 0.165f, 0.15f, 0.085f, 0.105f, 0.055f, 0f }, y = { 0.06f, 0.24f, 0.21f, 0.28f, 0.47f, 0.50f, 0.60f, 0.585f, 0.63f, 0.53f, 0.78f, 0.74f, 0.92f };
                for (int s = -1; s <= 1; s += 2)
                    for (int i = 0; i + 1 < x.Length; i++)
                    {
                        Vector3 o = new Vector3(0, 0, -0.02f), mid = P(0.5f, 0.45f) + o, p = P(0.5f + s * x[i] * 0.8f, y[i]) + o, q = P(0.5f + s * x[i + 1] * 0.8f, y[i + 1]) + o;
                        into.Quad(mid, p, q, q, new Vector4(red, 1), new Vector2(0.8f, 0.12f));
                    }
                return;
            }
            for (int i = 0; i < 13; i++) Patch(0, i / 13f, 1, (i + 1) / 13f, i % 2 == 0 ? red : white);
            Patch(0, 6 / 13f, 0.4f, 1, blue, 0.05f);
            for (int r = 0; r < 9; r++)
                for (int k = 0; k < (r % 2 == 0 ? 6 : 5); k++)
                {
                    float u = 0.4f * ((r % 2 == 0 ? 1 : 2) + k * 2) / 12f, v = 1 - 7 / 13f * (r + 1) / 10f;
                    Vector3 m = P(u, v) - new Vector3(0, 0, 0.075f);
                    for (int s = 0; s < 5; s++)
                    {
                        float a = s * 2 * MathF.PI / 5 + MathF.PI / 2, b = a + 0.63f;
                        Vector3 D(float g, float size) => new Vector3(MathF.Cos(g), MathF.Sin(g), 0) * size;
                        into.Quad(m, m + D(a - 0.63f, 0.028f), m + D(a, 0.07f), m + D(b, 0.028f), new Vector4(white, 1), new Vector2(0.8f, 0.14f));
                    }
                }
        }

        void Visitors()
        {
            var five = away.Five.Select(show.ActorOf).ToList();
            scenes.Add(new Scene
            {
                Step = "visitors",
                Length = 5.2f,
                Begin = () =>
                {
                    Music = Music.None;
                    Court = 0.3f;
                    Mood = 0.05f;
                    for (int i = 0; i < 5; i++)
                    {
                        Put(five[i], new Vector2(11.5f + i * 0.9f, -6.2f + (i % 2) * 1.1f), -MathF.PI / 2);
                        five[i].Walk.Goal = new Vector2(3.6f + (i % 3) * 1.1f, -3.4f + i * 1.0f);
                        five[i].Walk.Top = 2.6f + 0.15f * i;
                    }
                    Say("five", away.Spec.name, string.Join("|", away.Five.Select(a => $"{a.Spec.number}  {a.Spec.name}  {a.Spec.pos}")), $"Here is the starting five for the {away.Spec.name}.");
                },
                Play = (t, dt, into, eye) =>
                {
                    foreach (var a in five) { a.Walk.Face = -MathF.PI / 2; Move(a, dt, into, new Vector3(-8, 1.8f, -2)); }
                    var w = five[1].Body.World;
                    Spot = new Vector2(w.X, w.Z);
                    Beam = 0.55f;
                    eye.Set(new Vector3(w.X - 4.6f, 1.05f, w.Z - 1.8f), new Vector3(w.X, 1.45f, w.Z + 0.6f), 44);
                }
            });
        }

        void RunOut()
        {
            scenes.Add(new Scene
            {
                Step = "callout",
                Length = Spirit.RunOutLength,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Court = 0.22f;
                    Mood = 0.9f;
                    Say("lower", show.Spirit.Name, $"{home.Spec.name} dancers", $"Make some noise for {show.Spirit.Name}, and your {home.Spec.name} dancers!");
                },
                Play = (t, dt, into, eye) =>
                {
                    show.Spirit.RunOut(t, dt, into, eye, out var spot);
                    Spot = spot;
                    Beam = 1.1f;
                }
            });
        }

        static string Place(string pos) => pos == "C" ? "At center" : pos == "PG" || pos == "SG" ? "At guard" : "At forward";
        static string Tall(float cm, bool spoken)
        {
            int inches = (int)MathF.Round(cm / 2.54f);
            return spoken ? $"{inches / 12} foot {inches % 12}" : $"{inches / 12}'{inches % 12}";
        }

        int introduced;
        void Introduce(Agent star)
        {
            int turn = introduced++ % 5;
            var him = show.ActorOf(star);
            var lines = new List<Actor>();
            const float z = -4.3f;
            float length = 4.1f;
            scenes.Add(new Scene
            {
                Step = "starter",
                Length = length,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Court = 0.07f;
                    Mood = 0.95f;
                    lines.Clear();
                    // Everyone not yet called makes the tunnel; those already out wait at the end of it.
                    foreach (var a in home.Roster.Where(a => a != star).Take(10))
                    {
                        int i = lines.Count;
                        var m = show.ActorOf(a);
                        float side = i % 2 == 0 ? 1 : -1;
                        Put(m, new Vector2(-8.6f + (i / 2) * 1.15f, z + side * 1.2f), side > 0 ? MathF.PI : 0);
                        lines.Add(m);
                    }
                    Put(him, new Vector2(-12.4f, z), MathF.PI / 2);
                    him.Walk.Goal = new Vector2(-0.6f, z + 0.5f);
                    him.Walk.Top = 3.7f;
                    him.Walk.Speed = new Vector2(1.5f, 0);
                    if (turn == 4) Hands(him).Do(Gesture.Fists, 2.7f, 1.6f);
                    else if (turn % 2 == 0) Hands(him).Do(Gesture.Up, 2.8f, 1.3f);
                    Say("player", star.Spec.name, $"{star.Spec.number}|{star.Spec.pos}|{Tall(star.Spec.heightCm, false)}|{star.Spec.archetype}", $"{Place(star.Spec.pos)}, {Tall(star.Spec.heightCm, true)}, number {star.Spec.number}, {star.Spec.name}!");
                },
                Play = (t, dt, into, eye) =>
                {
                    Vector3 w = him.Body.World;
                    for (int i = 0; i < lines.Count; i++)
                    {
                        var p = lines[i].Body;
                        float near = Vector3.Distance(p.World, w), beat = MathF.Sin(t * 11 + i * 1.7f);
                        Vector3 f = p.Forward, r = Across(p);
                        if (near < 1.5f)
                        {
                            // Low five as he comes by.
                            p.Reach(true, Vector3.Lerp(p.Chest + f * 0.55f, him.Body.Chest, 0.35f) - new Vector3(0, 0.12f, 0), 1);
                        }
                        else if (i % 5 != 2)
                        {
                            float gap = 0.05f + 0.12f * MathF.Abs(beat);
                            p.Reach(true, p.Chest + f * 0.38f + r * (p.Lefty ? -gap : gap) + new Vector3(0, 0.06f, 0), 1);
                            p.Reach(false, p.Chest + f * 0.38f + r * (p.Lefty ? gap : -gap) + new Vector3(0, 0.06f, 0), 1);
                        }
                        else p.Reach(true, p.World + new Vector3(0, (2.0f + 0.1f * beat) * p.Scale, 0) + f * 0.25f + r * 0.2f, 1);
                        Move(lines[i], dt, into, him.Body.Chest + new Vector3(0, 0.3f, 0), i % 5 == 2 ? 0.09f * Math.Max(0, beat) : 0);
                    }
                    if (w.X > -9 && w.X < -4)
                    {
                        // Hands out to both sides through the line.
                        Vector3 r = Across(him.Body), f = him.Body.Forward;
                        RightHand(him.Body, him.Body.Chest + r * 0.5f + f * 0.2f - new Vector3(0, 0.1f, 0), 0.9f);
                        LeftHand(him.Body, him.Body.Chest - r * 0.5f + f * 0.2f - new Vector3(0, 0.1f, 0), 0.9f);
                    }
                    Move(him, dt, into);
                    Spot = new Vector2(w.X, w.Z);
                    Beam = 1.15f;
                    float lead = 3.3f - 0.9f * Smooth((t - 1.8f) / 2);
                    if (turn % 2 == 0) eye.Set(new Vector3(w.X + lead, 1.2f, z + 0.25f), new Vector3(w.X, 1.42f, w.Z), 46);
                    else eye.Set(new Vector3(w.X + 2.4f, 2.35f, z - 3.3f), new Vector3(w.X + 0.2f, 1.25f, w.Z), 46);
                }
            });
        }

        void Ritual(Agent star)
        {
            var him = show.ActorOf(star);
            var pals = home.Five.Where(a => a != star).Take(2).Select(show.ActorOf).ToArray();
            const float leap = 0.9f;
            scenes.Add(new Scene
            {
                Step = "starter",
                Length = 7.6f,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Court = 0.35f;
                    Mood = 1;
                    Put(him, new Vector2(0, -7.0f), MathF.PI);
                    Put(pals[0], new Vector2(-6.6f, 0.6f), MathF.PI / 2);
                    Put(pals[1], new Vector2(-4.4f, 0.6f), -MathF.PI / 2);
                    pals[0].Walk.Goal = new Vector2(-5.76f, 0.6f);
                    pals[1].Walk.Goal = new Vector2(-5.24f, 0.6f);
                    foreach (var p in pals) p.Walk.Top = 1.5f;
                    puffAt = 0;
                    Say("lower", star.Spec.name, "Chalk up", "");
                },
                Play = (t, dt, into, eye) =>
                {
                    Beam = 0.9f;
                    if (t < 3)
                    {
                        // Two team-mates go up for the bump.
                        float air = t - leap, up = air > 0 && air < 0.62f ? 4 * 0.42f * (air / 0.62f) * (1 - air / 0.62f) : 0;
                        for (int i = 0; i < 2; i++)
                        {
                            var p = pals[i].Body;
                            if (air > -0.2f && air < 0.7f) p.Reach(true, p.Chest + new Vector3(0, 0.75f * p.Scale, 0) + p.Forward * 0.1f + Across(p) * 0.2f, 1);
                            Move(pals[i], dt, into, pals[1 - i].Body.Chest + new Vector3(0, 0.35f, 0), up);
                        }
                        if (air > 0.3f && air - dt <= 0.3f) { pals[0].Body.Shove(new Vector2(-1.4f, 0)); pals[1].Body.Shove(new Vector2(1.4f, 0)); pals[0].Walk.Goal.X -= 0.5f; pals[1].Walk.Goal.X += 0.5f; }
                        Spot = new Vector2(-5.5f, 0.6f);
                        eye.Set(new Vector3(-5.0f + t * 0.2f, 0.8f, -3.4f), new Vector3(-5.5f, 1.6f, 0.6f), 46);
                        return;
                    }
                    t -= 3;
                    var b = him.Body;
                    Vector3 f = b.Forward, r = Across(b);
                    // Rub it in, a clap at the waist, then everything thrown at the roof.
                    float toss = Smooth((t - 1.55f) / 0.32f), rub = 0.03f * MathF.Sin(t * 16) * (1 - toss);
                    Vector3 low = b.Chest + f * 0.34f - new Vector3(0, 0.2f, 0), high = b.World + new Vector3(0, 2.28f * b.Scale, 0) + f * 0.12f;
                    RightHand(b, Vector3.Lerp(low + r * 0.05f + f * rub, high + r * (0.2f + 0.3f * Smooth((t - 1.9f) / 0.8f)), toss));
                    LeftHand(b, Vector3.Lerp(low - r * 0.05f - f * rub, high - r * (0.2f + 0.3f * Smooth((t - 1.9f) / 0.8f)), toss));
                    Move(him, dt, into, t < 1.5f ? b.World + f * 0.8f + new Vector3(0, 0.9f, 0) : new Vector3(0, 9, -14));
                    if (clock > puffAt)
                    {
                        bool thrown = t > 1.6f && t < 1.95f;
                        puffAt = clock + (thrown ? 0.012f : 0.16f);
                        if (t < 2)
                            for (int k = 0; k < (thrown ? 3 : 1); k++)
                            {
                                float R(float s) => ((float)rng.NextDouble() * 2 - 1) * s;
                                chalk.Add(new Puff { At = (b.Left + b.Right) / 2 + new Vector3(R(0.12f), R(0.06f), R(0.1f)), Speed = thrown ? new Vector3(R(1.3f), 1.9f + R(1.1f), R(0.9f)) : new Vector3(R(0.2f), 0.15f, R(0.2f)), Born = clock, Size = 0.16f + (float)rng.NextDouble() * 0.2f });
                            }
                    }
                    Spot = new Vector2(0, -7);
                    Beam = 1.1f;
                    eye.Set(new Vector3(0.75f - t * 0.1f, 1.35f, -9.15f - t * 0.05f), new Vector3(0.05f, 1.95f, -7.0f), 62);
                }
            });
        }

        void Circle()
        {
            var ring = new List<Actor>();
            scenes.Add(new Scene
            {
                Step = "tip",
                Length = 5,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Mood = 1.15f;
                    ring.Clear();
                    var squad = home.Roster.Take(11).ToList();
                    for (int i = 0; i < squad.Count; i++)
                    {
                        var a = show.ActorOf(squad[i]);
                        float g = i * 2 * MathF.PI / squad.Count;
                        Put(a, new Vector2(MathF.Sin(g), MathF.Cos(g)) * 1.42f, g + MathF.PI);
                        ring.Add(a);
                    }
                    Say("lower", home.Spec.name, "One more time before the tip", $"Make some noise for your {home.Spec.name}!");
                },
                Play = (t, dt, into, eye) =>
                {
                    // The house comes up as they break.
                    Court = 0.12f + 0.88f * Smooth((t - 3) / 1.8f);
                    Spot = Vector2.Zero;
                    Beam = 1 - Smooth((t - 3) / 1.8f);
                    for (int i = 0; i < ring.Count; i++)
                    {
                        var p = ring[i].Body;
                        // Arms over the shoulders either side.
                        var l = ring[(i + 1) % ring.Count].Body;
                        var o = ring[(i + ring.Count - 1) % ring.Count].Body;
                        Vector3 back = -p.Forward * 0.12f + new Vector3(0, 0.2f, 0), r = Across(p);
                        bool turned = Vector3.Dot(l.World - p.World, r) > 0;
                        RightHand(p, (turned ? l : o).Chest + back);
                        LeftHand(p, (turned ? o : l).Chest + back);
                        Move(ring[i], dt, into, new Vector3(0, 0.9f, 0), 0.11f * MathF.Abs(MathF.Sin(t * 6.4f)));
                    }
                    float a = 0.5f + t * 0.2f;
                    eye.Set(new Vector3(5.4f * MathF.Sin(a), 1.0f + t * 0.45f, -5.4f * MathF.Cos(a)), new Vector3(0, 1.5f - t * 0.05f, 0), 50);
                }
            });
        }
    }
}
