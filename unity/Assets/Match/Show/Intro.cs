using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>What the building plays over its speakers.</summary>
    public enum Music { None, Anthem, Canada, Walkout }

    /// <summary>
    /// The night before the tip, in the order of a real one: both teams warm up, the club's mascot and dancers open the show,
    /// the anthem, the introductions from the bench, the star's chalk, the last huddle, and hands shaken at centre court.
    /// </summary>
    public sealed class Intro
    {
        sealed class Scene { public string Step; public float Length; public Action Begin; public Action<float, float, List<Actor>, Eye> Play; }
        sealed class Puff { public Vector3 At, Speed; public float Born, Size; }

        readonly Show show;
        readonly MotionLibrary library;
        readonly List<Scene> scenes = new List<Scene>();
        readonly Actor singer;
        readonly Random rng = new Random(23);
        readonly Dictionary<Actor, Gesturer> hands = new Dictionary<Actor, Gesturer>();
        readonly List<Puff> chalk = new List<Puff>();
        readonly Side home, away;
        static readonly bool[] both = { true, false };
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
            this.library = library;
            home = show.Sim.Sides[0];
            away = show.Sim.Sides[1];
            int build = body.People?.Cast(null, 1.77f, home.Spec.name.Length * 13 + 5, 34) ?? 1;
            singer = new Actor { Body = new Performer(library, body, build, 1.77f, false), Name = "Singer", Outfit = Outfit.Coach(2, Shape.Rgb(home.Spec.primary), build).As(body.People?.At(build)), Walk = new Walker() };
        }

        // ---- running it ----------------------------------------------------------

        public void Begin()
        {
            scenes.Clear();
            Warm();
            if (show.Spirit != null) RunOut();
            Anthem();
            Visitors();
            introduced = 0;
            foreach (var a in home.Five.OrderBy(a => a.Spec.overall)) Introduce(a);
            Ritual(home.Five.OrderByDescending(a => a.Spec.overall).First());
            Circle();
            Tip();
            Active = true;
            at = -1;
            Next();
        }

        /// <summary>On to the next part, or to the tip.</summary>
        public void Next()
        {
            if (!Active || scenes.Count == 0) { End(); return; }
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
            at = -1;
            Music = Music.None;
            Court = 1;
            Beam = 0;
            chalk.Clear();
        }

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            if (!Active || at < 0 || at >= scenes.Count) return;
            clock += dt;
            if (clock > scenes[at].Length) { Next(); if (!Active || at < 0 || at >= scenes.Count) return; }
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
            w.Clear();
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

        /// <summary>Both teams shooting around: down from the roof, then among them at each end.</summary>
        void Warm()
        {
            scenes.Add(new Scene
            {
                Step = "welcome",
                Length = 15,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Court = 1;
                    Mood = 0.4f;
                    show.Cutscenes.Again();
                    Say("title", $"{away.Spec.name} at {home.Spec.name}", show.Fans ? $"Attendance {show.Arena.Fans.Count:N0}" : "", $"Good evening, and welcome to tonight's game. The {away.Spec.name} visit the {home.Spec.name}.");
                },
                Play = (t, dt, into, eye) =>
                {
                    show.Cutscenes.WarmUp(dt, into, eye);
                    show.Spirit?.WarmUp(dt, into);
                    Still(eye, t,
                        (0, new Vector3(-13.5f, 9.2f, -9.2f), new Vector3(6, 0.5f, 5), 60),
                        (3.8f, new Vector3(4.2f, 1.35f, 5.0f), new Vector3(9.6f, 1.75f, -0.8f), 44),
                        (7.6f, new Vector3(-13.4f, 1.5f, -4.0f), new Vector3(-7.0f, 1.55f, 0.6f), 46),
                        (11.3f, new Vector3(-2.0f, 2.6f, -9.0f), new Vector3(8.0f, 1.4f, 0.5f), 46));
                }
            });
        }

        /// <summary>One still picture after another, each from its own second on, with a breath of a push in.</summary>
        static void Still(Eye eye, float t, params (float From, Vector3 At, Vector3 Look, float Fov)[] pictures)
        {
            var now = pictures[0];
            foreach (var p in pictures) if (t >= p.From) now = p;
            eye.Set(now.At + (now.Look - now.At) * (0.008f * (t - now.From)), now.Look, now.Fov);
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
                        // Most put a hand flat on their heart; the others stand with both folded, in front or behind their back.
                        if (i % 4 != 3) p.Rest(!p.Lefty, Rests.Heart);
                        else foreach (bool hand in both) p.Rest(hand, i % 8 == 3 ? Rests.Back : Rests.Front);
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
                    Still(eye, t,
                        (0, new Vector3(1.5f, 1.25f, -2.0f), new Vector3(0.1f, 2.05f, 1.2f), 50),
                        (3.6f, new Vector3(-2.6f, 1.72f, -0.2f), new Vector3(-5.2f, 1.55f, -2.6f), 46),
                        (6.8f, new Vector3(-4.0f, 1.80f, -1.15f), new Vector3(-3.4f, 1.72f, -2.6f), 40),
                        (9.4f, new Vector3(2.6f, 1.72f, -0.2f), new Vector3(5.2f, 1.55f, -2.6f), 46),
                        (12.6f, new Vector3(0, 4.2f, -9.2f), new Vector3(0, 4.9f, 6), 58));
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
                        Put(five[i], Arena.Seat(1, i + 1) + new Vector2(0, 0.95f), 0);
                        five[i].Walk.Via.Add(new Vector2(5.4f + i * 0.5f, -6.4f + (i % 2) * 0.7f));
                        five[i].Walk.Goal = new Vector2(2.6f + (i % 3) * 1.1f, -3.4f + i * 1.0f);
                        five[i].Walk.Top = 2.6f + 0.15f * i;
                    }
                    Say("five", away.Spec.name, string.Join("|", away.Five.Select(a => $"{a.Spec.number}  {a.Spec.name}  {a.Spec.pos}")), $"Here is the starting five for the {away.Spec.name}.");
                },
                Play = (t, dt, into, eye) =>
                {
                    foreach (var a in five) { a.Walk.Face = -MathF.PI / 2; if (a.Walk.There) Gesturer.Rest(a.Body, clock, a.Player.Spec.number); Move(a, dt, into, new Vector3(-8, 1.8f, -2)); }
                    var w = five[1].Body.World;
                    Spot = new Vector2(w.X, w.Z);
                    Beam = 0.55f;
                    eye.Set(new Vector3(w.X - 4.4f, 1.15f, w.Z + 2.2f), new Vector3(w.X, 1.4f, w.Z + 0.2f), 46);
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
        /// <summary>
        /// Called one by one: up from the bench his own way, through a lane of team-mates, a greeting with the man waiting at the
        /// end of it, and a moment in the light. Nobody does it like the one before him.
        /// </summary>
        void Introduce(Agent star)
        {
            int turn = introduced++, club = 0;
            foreach (char c in home.Spec.name) club = club * 31 + c;
            var (dash, greet, dance) = Greetings.Of(club & 0x7fff, turn);
            var him = show.ActorOf(star);
            // The man at the end of the lane: a reserve for the first, whoever was called before him for the rest.
            var order = home.Five.OrderBy(a => a.Spec.overall).ToList();
            var greets = turn == 0 ? home.Roster.First(a => !home.Five.Contains(a)) : order[turn - 1];
            var pal = show.ActorOf(greets);
            var lane = new List<Actor>();
            var called = new List<Actor>();
            Vector2 front = Vector2.UnitX;
            Vector2 way = Vector2.Normalize(new Vector2(0.62f, 1)), side = new Vector2(way.Y, -way.X), meet = new Vector2(-6.4f, -8.75f) + way * 8.2f;
            float yaw = MathF.Atan2(way.X, way.Y);
            const float Off = 0.5f, Alone = 2.6f;
            // Worked back from where their hands meet: where he starts the greeting, and where he has to come from for that.
            Vector2 start = Walker.Before(library, him.Body, greet, true, meet, yaw, out _);
            float run = Off + Greetings.Usable(library, dash, him.Body.Scale, out float far), shaken = run + library.Seconds(library.Has(greet) ? greet : greet + "A") - 0.1f;
            Vector2 from = start - way * far;
            // A long run starts in front of the chairs all the same, and ends further out on the floor.
            float behind = Arena.SidelineZ - 0.35f - from.Y;
            if (behind > 0) { Vector2 on = way * (behind / way.Y); meet += on; start += on; from += on; }
            scenes.Add(new Scene
            {
                Step = "starter",
                Length = shaken + Alone,
                Begin = () =>
                {
                    Music = Music.Walkout;
                    Court = 0.07f;
                    Mood = 0.95f;
                    lane.Clear();
                    called.Clear();
                    // Those already out wait round the middle.
                    for (int i = 0; i < turn; i++)
                    {
                        if (order[i] == greets) continue;
                        var m = show.ActorOf(order[i]);
                        // On the far side, so nobody stands between the camera and the greeting.
                        Vector2 spot = meet - side * (2.3f + 0.35f * (i % 2)) + way * (1.7f - 0.75f * called.Count), to = meet - spot;
                        Put(m, spot, MathF.Atan2(to.X, to.Y));
                        called.Add(m);
                    }
                    foreach (var a in home.Roster.Where(a => a != star && a != greets && !order.Take(turn).Contains(a)).Take(8))
                    {
                        int i = lane.Count;
                        float s = i % 2 == 0 ? 1 : -1, along = 1.5f + i / 2 * 1.1f;
                        var m = show.ActorOf(a);
                        // Where the run is short the lane reaches the greeting, and there its near side would stand in the picture.
                        bool close = s > 0 && along > Vector2.Dot(meet - from, way) - 4.0f;
                        Vector2 spot = from + way * (close ? along + 0.55f : along) + side * (close ? -2 : s) * 1.2f, to = meet - spot;
                        Put(m, spot, close ? MathF.Atan2(to.X, to.Y) : yaw - s * MathF.PI / 2);
                        lane.Add(m);
                    }
                    Vector2 waits = Walker.Before(library, pal.Body, greet, false, meet, yaw, out float face);
                    Put(pal, waits, face);
                    Put(him, from, yaw);
                    Say("player", star.Spec.name, $"{star.Spec.number}|{star.Spec.pos}|{Tall(star.Spec.heightCm, false)}|{star.Spec.archetype}", $"{Place(star.Spec.pos)}, {Tall(star.Spec.heightCm, true)}, number {star.Spec.number}, {star.Spec.name}!");
                },
                Play = (t, dt, into, eye) =>
                {
                    Performer p = him.Body, q = pal.Body;
                    bool Now(float moment) => t >= moment && t - dt < moment;
                    // A beat in front of the bench while his name goes up, then he is off.
                    if (Now(Off)) him.Walk.Play(library, p, dash, clock);
                    if (Now(run)) Walker.Meet(library, him, pal, greet, meet, yaw, clock);
                    if (Now(shaken))
                    {
                        him.Walk.Leave(p);
                        pal.Walk.Leave(q);
                        // The other steps away, and the light is his.
                        // He turns to where nobody stands, which is where the camera is.
                        front = Clear(him.Walk.At, side, lane.Concat(called).Append(pal));
                        him.Walk.Yaw = him.Walk.Face = MathF.Atan2(front.X, front.Y);
                        pal.Walk.Goal = him.Walk.At - front * 1.2f + way * (Vector2.Dot(pal.Walk.At - him.Walk.At, way) < 0 ? -1.5f : 1.5f);
                        him.Walk.Play(library, p, dance, clock);
                    }
                    Vector3 w = p.World;
                    var here = new Vector2(w.X, w.Z);
                    for (int i = 0; i < lane.Count; i++)
                    {
                        var b = lane[i].Body;
                        float near = Vector3.Distance(b.World, w), beat = MathF.Sin(t * 11 + i * 1.7f), hop = 0;
                        Vector3 f = b.Forward;
                        bool right = i % 2 == 1;
                        if (near < 1.6f && t > Off) b.Reach(right != b.Lefty, Vector3.Lerp(b.Chest + f * 0.5f, p.Chest, 0.3f) - new Vector3(0, 0.10f, 0), 1);
                        else if (i % 4 != 2) Clap(b, 0.05f + 0.10f * MathF.Abs(beat));
                        else { Greetings.Hand(b, true, 0.24f, 0.62f + 0.07f * beat, 0.14f); Greetings.Shape(b, true, HandShape.Fist); hop = 0.08f * Math.Max(0, beat); }
                        Move(lane[i], dt, into, p.Chest + new Vector3(0, 0.3f, 0), hop);
                    }
                    for (int i = 0; i < called.Count; i++)
                    {
                        Clap(called[i].Body, 0.05f + 0.10f * MathF.Abs(MathF.Sin(t * 9 + i)));
                        Move(called[i], dt, into, p.Chest + new Vector3(0, 0.3f, 0));
                    }
                    if (t > shaken)
                    {
                        pal.Walk.Face = MathF.Atan2(here.X - pal.Walk.At.X, here.Y - pal.Walk.At.Y);
                        if (t > shaken + 0.6f) Clap(q, 0.05f + 0.10f * MathF.Abs(MathF.Sin(t * 9)));
                    }
                    Move(pal, dt, into, p.Chest + new Vector3(0, 0.32f, 0));
                    Move(him, dt, into, t > run - 0.8f && t < shaken ? q.Chest + new Vector3(0, 0.32f, 0) : Ahead(p, t < shaken ? 6 : 3.1f));
                    Spot = here;
                    Beam = 1.15f;
                    Vector3 V(Vector2 at, float y) => new Vector3(at.X, y, at.Y);
                    float left = Vector2.Distance(here, meet);
                    if (t < run)
                    {
                        // In front of him down the lane, from low or from above it, and from the side once he is through.
                        float ahead = 3.6f - 0.7f * Smooth(t / run);
                        if (left < 3.6f) { var m = Vector2.Lerp(here, meet, 0.5f); eye.Set(V(m + side * 4.1f + way * 0.5f, 1.3f), V(m, 1.25f), 50); }
                        else eye.Set(V(here + way * ahead + side * (turn % 2 == 0 ? 0.25f : -0.2f), turn % 2 == 0 ? 1.25f : 2.1f), w + new Vector3(0, turn % 2 == 0 ? 1.25f : 1.05f, 0), 48);
                    }
                    else if (t < shaken) eye.Set(V(meet + side * 3.9f + way * 0.35f, 1.4f), V(meet, 1.22f), 44);
                    else eye.Set(V(here + front * 3.1f, 1.1f), V(here, 1.12f), 50);
                }
            });
        }

        /// <summary>Level, ahead of him: people who are recorded being happy look at the ceiling.</summary>
        static Vector3 Ahead(Performer p, float far) => p.World + p.Forward * far + new Vector3(0, 1.62f * p.Scale, 0);

        /// <summary>The way out from here with nobody in it, as near to the wanted one as there is.</summary>
        static Vector2 Clear(Vector2 from, Vector2 wanted, IEnumerable<Actor> others)
        {
            Vector2 best = wanted;
            float most = -99;
            for (int i = 0; i <= 16; i++)
            {
                float turn = (i + 1) / 2 * (i % 2 == 0 ? 0.2f : -0.2f), c = MathF.Cos(turn), s = MathF.Sin(turn), room = 9;
                Vector2 d = new Vector2(wanted.X * c - wanted.Y * s, wanted.X * s + wanted.Y * c);
                foreach (var o in others)
                {
                    Vector2 to = new Vector2(o.Body.World.X, o.Body.World.Z) - from;
                    float along = Vector2.Dot(to, d);
                    // The picture is taken from 3.1 m out and widens towards him, so near the camera less room will do.
                    if (along > 0 && along < 3.6f) room = Math.Min(room, MathF.Abs(to.X * d.Y - to.Y * d.X) - 0.75f * Math.Max(0, 3.1f - along) * Smooth(along / 0.8f));
                }
                if (room > 0.35f) return d;
                if (room > most) { most = room; best = d; }
            }
            return best;
        }

        /// <summary>Hands together in front of him, this far apart right now.</summary>
        static void Clap(Performer p, float gap)
        {
            Greetings.Hand(p, true, gap, 0.02f, 0.36f);
            Greetings.Hand(p, false, -gap, 0.02f, 0.36f);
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
                    Still(eye, t,
                        (0, new Vector3(2.6f, 1.0f, -4.7f), new Vector3(0, 1.4f, 0), 50),
                        (2.5f, new Vector3(-4.2f, 2.9f, -3.6f), new Vector3(0, 1.2f, 0), 48));
                }
            });
        }

        /// <summary>The last thing before the ball goes up: the ten who start meet at the circle and shake hands.</summary>
        void Tip()
        {
            var ours = home.Five.OrderByDescending(a => a.HeightFt).Select(show.ActorOf).ToList();
            var theirs = away.Five.OrderByDescending(a => a.HeightFt).Select(show.ActorOf).ToList();
            var at = new[] { new Vector2(-0.46f, 0), new Vector2(-1.5f, 2.1f), new Vector2(-1.5f, -2.1f), new Vector2(-3.3f, 1.2f), new Vector2(-3.3f, -1.2f) };
            string[] shakes = { "Shake", "LowFive", "Shake" };
            scenes.Add(new Scene
            {
                Step = "tip",
                Length = 5.2f,
                Begin = () =>
                {
                    Music = Music.None;
                    Court = 1;
                    Mood = 1;
                    for (int i = 0; i < 5; i++)
                        for (int k = 0; k < 2; k++)
                        {
                            var a = (k == 0 ? ours : theirs)[i];
                            // Across the line from each other, one step apart.
                            float x = k == 0 ? 1 : -1;
                            float face = x * MathF.PI / 2;
                            var to = i < 3 ? Walker.Before(library, a.Body, shakes[i], k == 0, new Vector2(0, at[i].Y), MathF.PI / 2, out face) : new Vector2(at[i].X * x, at[i].Y);
                            Put(a, to + new Vector2(-1.9f * x, 0.3f * (i - 2)), x * MathF.PI / 2);
                            a.Walk.Face = face;
                            a.Walk.Goal = to;
                            a.Walk.Top = 1.5f;
                        }
                    Say("lower", "Tip-off", $"{home.Spec.shortName} and {away.Spec.shortName}", "");
                },
                Play = (t, dt, into, eye) =>
                {
                    Beam = 0;
                    for (int i = 0; i < 5; i++)
                    {
                        float s = t - 1.9f - 0.25f * i;
                        Performer p = ours[i].Body, q = theirs[i].Body;
                        if (i < 3 && s >= 0 && s - dt < 0) Walker.Meet(library, ours[i], theirs[i], shakes[i], new Vector2(0, at[i].Y), MathF.PI / 2, clock);
                        if (i > 2 || s < 0 || !p.Busy(clock))
                        {
                            if (ours[i].Walk.There) Gesturer.Rest(p, clock, i * 3 + 1);
                            if (theirs[i].Walk.There) Gesturer.Rest(q, clock, i * 3 + 2);
                        }
                        Vector3 eyes = new Vector3(0, 0.32f, 0);
                        Move(ours[i], dt, into, i < 3 ? q.Chest + eyes : new Vector3(0, 1.8f, 0));
                        Move(theirs[i], dt, into, i < 3 ? p.Chest + eyes : new Vector3(0, 1.8f, 0));
                    }
                    if (t < 3.7f) eye.Set(new Vector3(0.5f - 0.1f * t, 1.5f, -3.6f), new Vector3(0, 1.4f, 0), 48);
                    else eye.Set(new Vector3(0, 3.6f + (t - 3.7f) * 0.5f, -9.5f), new Vector3(0, 1.2f, 0), 50);
                }
            });
        }
    }
}
