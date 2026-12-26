using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The home side's mascot and dancers, and what they do all night: loosen up with the teams, run out ahead of the starters
    /// with the club's flag, work the crowd from beside the floor, dance through timeouts and join the party after a win.
    /// They keep off the court while the ball is live.
    /// </summary>
    public sealed class Spirit
    {
        /// <summary>One count of a routine: where the hands go from the chest, and what the body does with them.</summary>
        readonly struct Count
        {
            public readonly Vector3 R, L;
            public readonly float Low, Twist, Tip, Hop;
            public Count(Vector3 r, Vector3 l, float low = 0, float twist = 0, float tip = 0, float hop = 0) { R = r; L = l; Low = low; Twist = twist; Tip = tip; Hop = hop; }
        }

        // Hands are given for the right; the left is its mirror unless a pose says otherwise.
        static Count Same(float x, float y, float z, float low = 0, float hop = 0) => new Count(new Vector3(x, y, z), new Vector3(-x, y, z), low, 0, 0, hop);
        static readonly Dictionary<char, Count> poses = new Dictionary<char, Count>
        {
            ['V'] = Same(0.56f, 0.86f, 0.12f),                                                                              // both up and out
            ['T'] = Same(0.86f, 0.33f, 0.06f),
            ['W'] = Same(0.56f, -0.18f, 0.14f, 0.05f),                                                                      // both down and out
            ['H'] = Same(0.27f, -0.27f, 0.05f),                                                                             // on the hips
            ['U'] = Same(0.12f, 0.98f, 0.12f),
            ['D'] = Same(0.22f, 0.24f, 0.24f, 0.04f),                                                                       // fists at the shoulders
            ['C'] = Same(0.09f, 0.20f, 0.42f, 0.03f),                                                                       // together in front
            ['K'] = Same(0.12f, -0.30f, 0.34f, 0.15f),                                                                      // down low, knees bent
            ['J'] = Same(0.58f, 0.84f, 0.10f, 0, 0.16f),                                                                    // jump
            ['P'] = new Count(new Vector3(0.20f, 0.98f, 0.12f), new Vector3(-0.27f, -0.27f, 0.05f), 0, -0.22f, -0.08f),     // one up, one on the hip
            ['Q'] = new Count(new Vector3(0.27f, -0.27f, 0.05f), new Vector3(-0.20f, 0.98f, 0.12f), 0, 0.22f, 0.08f),
            ['A'] = new Count(new Vector3(0.60f, 0.82f, 0.12f), new Vector3(-0.60f, -0.14f, 0.14f), 0.05f, 0, 0.13f),       // a long diagonal
            ['Z'] = new Count(new Vector3(0.60f, -0.14f, 0.14f), new Vector3(-0.60f, 0.82f, 0.12f), 0.05f, 0, -0.13f),
            ['E'] = new Count(new Vector3(0.84f, 0.33f, 0.10f), new Vector3(-0.16f, 0.28f, 0.34f), 0.07f, -0.30f),          // bow and arrow
            ['F'] = new Count(new Vector3(0.16f, 0.28f, 0.34f), new Vector3(-0.84f, 0.33f, 0.10f), 0.07f, 0.30f),
            ['S'] = new Count(new Vector3(0.46f, 0.50f, 0.22f), new Vector3(-0.30f, 0.05f, 0.34f), 0.08f, -0.18f, 0.12f),   // shaken out to one side
            ['R'] = new Count(new Vector3(0.30f, 0.05f, 0.34f), new Vector3(-0.46f, 0.50f, 0.22f), 0.08f, 0.18f, -0.12f),
        };

        const float Tempo = 0.5f;           // seconds a count: 120 to the minute
        // Eight counts a phrase. "+" turns once round over the phrase, "~" lets each row follow a little later.
        static readonly string[] routine = { "HHVVTTDD", "PQPQAZAZ", "KKUUWWVV", "~DVDVDVDV", "EFEFSRSR", "+HHHHUUVV", "SRSRCTCT", "KJKJHPHQ", "~WTVUVTWH", "AAZZEEFF" };
        /// <summary>Where each of the eight stands in a formation, from the middle, before it is spread out.</summary>
        static readonly Vector2[][] formations =
        {
            Lines(), Wedge(), Windows(), Ring()
        };
        static Vector2[] Lines() => Enumerable.Range(0, 8).Select(i => new Vector2((i % 4 - 1.5f) * 1.7f, i / 4 * 1.6f - 0.8f)).ToArray();
        static Vector2[] Windows() => Enumerable.Range(0, 8).Select(i => new Vector2((i % 4 - 1.5f) * 1.8f + (i / 4 == 0 ? 0.45f : -0.45f), i / 4 * 1.5f - 0.75f)).ToArray();
        static Vector2[] Wedge() => Enumerable.Range(0, 8).Select(i => { int k = (i + 1) / 2; return new Vector2((i % 2 == 0 ? 1 : -1) * k * 0.95f, k * 0.62f - 1.3f); }).ToArray();
        static Vector2[] Ring() => Enumerable.Range(0, 8).Select(i => i == 0 ? Vector2.Zero : new Vector2(MathF.Sin(i * 2 * MathF.PI / 7) * 2.2f, -MathF.Cos(i * 2 * MathF.PI / 7) * 1.7f)).ToArray();

        /// <summary>The apron along the far side, in front of the fans, and the corners behind both baselines.</summary>
        public const float Apron = 8.55f, Corner = 15.35f;

        readonly Show show;
        readonly Dictionary<Actor, Gesturer> hands = new Dictionary<Actor, Gesturer>();
        readonly Random rng = new Random(41);
        readonly Vector3 first, second;
        readonly Actor[] all;
        float clock, lastCheer = -99, lastGroan = -99, strollAt, sceneAt, tossAt;
        int mood, timeouts;
        string where = "";
        Vector3 floorAt;

        public readonly Actor Mascot;
        public readonly Actor[] Dancers;
        /// <summary>T-shirts on their way into the stands.</summary>
        readonly List<(Vector3 from, Vector3 speed, float born)> shirts = new List<(Vector3, Vector3, float)>();

        public string Name => Mascot.Costume.Name;

        public Spirit(Show show, MotionLibrary library, Skeleton body, Letters letters, byte[] mascot, byte[] squad)
        {
            this.show = show;
            var team = show.Sim.Sides[0].Spec;
            Outfit.Colours(team, false, out var kit, out var trim, out _, out _);
            first = kit;
            second = trim;
            var costume = new Costume(mascot, kit, trim);
            var suit = Outfit.For(new PlayerSpec { last = costume.Name.ToUpperInvariant(), number = 0, look = new LookSpec() }, team, false, 0, letters);
            Mascot = new Actor { Body = new Performer(library, body, Math.Max(0, Array.IndexOf(body.Builds, "wing")), 1.92f, false), Name = costume.Name, Costume = costume, Outfit = suit, Walk = new Walker() };
            var women = new Squad(squad, body);
            // One uniform, so one picture, for all of them.
            var uniform = new Outfit { Kit = kit, Trim = trim, Print = Outfit.Chest(team, letters) };
            Dancers = new Actor[women.Women.Length];
            for (int i = 0; i < Dancers.Length; i++)
                Dancers[i] = new Actor { Body = new Performer(library, women.Skeleton, i, women.Women[i].Height, false), Name = "Dancer", Squad = women, Dancer = i, Outfit = uniform, Walk = new Walker() };
            all = Dancers.Append(Mascot).ToArray();
        }

        // ---- moving them -----------------------------------------------------------

        Gesturer Hands(Actor a) { if (!hands.TryGetValue(a, out var g)) hands[a] = g = new Gesturer(); return g; }
        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }
        static float Beat(float t) => MathF.Abs(MathF.Sin(t * MathF.PI / Tempo / 2));

        static void Put(Actor a, Vector2 at, float yaw)
        {
            var w = a.Walk;
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Top = 1.6f;
            w.Via.Clear();
            a.Body.Restart();
        }

        void Move(Actor a, float dt, List<Actor> into, Vector3? look = null, float lift = 0)
        {
            if (a.Dancer >= 0) { a.Body.Shape(true, HandShape.Fist); a.Body.Shape(false, HandShape.Fist); }
            Hands(a).Apply(a.Body, clock);
            a.Body.LookAt = look;
            a.Walk.Update(a.Body, clock, dt, lift: lift);
            a.Near = true;
            into.Add(a);
        }

        /// <summary>A new scene starts from its own places, not from wherever the last one ended.</summary>
        bool Enter(string scene)
        {
            if (where == scene) return false;
            where = scene;
            sceneAt = clock;
            shirts.Clear();
            hands.Clear();
            return true;
        }

        static void Pose(Performer p, Count from, Count to, float k, float w)
        {
            // A hand goes round, not through her: it swings out in front half way.
            var out1 = new Vector3(0, 0, 0.16f * 4 * k * (1 - k) * Math.Min(1, Vector3.Distance(from.R, to.R)));
            p.ReachFrom(true, Vector3.Lerp(from.R, to.R, k) + out1, w);
            p.ReachFrom(false, Vector3.Lerp(from.L, to.L, k) + out1, w);
            p.Crouch = (from.Low + (to.Low - from.Low) * k) * w;
            p.Twist = (from.Twist + (to.Twist - from.Twist) * k) * w;
            p.Tip = (from.Tip + (to.Tip - from.Tip) * k) * w;
        }

        /// <summary>Dances the routine at this time on the clock. Returns how far off the floor she is, and turns her round when it says so.</summary>
        static float Dance(Performer p, float time, int row, float w, out float spin)
        {
            spin = 0;
            float c = Math.Max(0, time / Tempo);
            int phrase = (int)(c / 8) % routine.Length;
            string s = routine[phrase];
            if (s[0] == '~') c = Math.Max(0, c - 0.5f * row);
            int count = (int)c;
            float t = c - count;
            Count At(int n) { string q = routine[n / 8 % routine.Length].TrimStart('+', '~'); return poses[q[n % 8]]; }
            var now = At(count);
            var was = count > 0 ? At(count - 1) : poses['H'];
            // Sharp: there in a third of a count, then held.
            Pose(p, was, now, Smooth(t / 0.38f), w);
            p.Crouch += 0.055f * MathF.Pow(1 - t, 2) * w;
            p.Tip += 0.055f * MathF.Cos((count + t) * MathF.PI) * w;
            if (s[0] == '+') { float into = c % 8; spin = 2 * MathF.PI * Smooth((into - 1) / 3); }
            return now.Hop > 0 ? now.Hop * 4 * t * (1 - t) * w : 0;
        }

        /// <summary>The whole line shakes it up high, each in her own time.</summary>
        static float Shake(Performer p, float time, int who, float w)
        {
            float t = time * 13 + who * 1.9f;
            p.ReachFrom(true, new Vector3(0.50f + 0.05f * MathF.Sin(t), 0.84f + 0.06f * MathF.Cos(t * 1.13f), 0.14f), w);
            p.ReachFrom(false, new Vector3(-0.50f + 0.05f * MathF.Sin(t * 0.93f), 0.84f + 0.06f * MathF.Cos(t), 0.14f), w);
            return 0.10f * w * MathF.Max(0, MathF.Sin(time * 7.4f + who * 0.5f));
        }

        // What a mascot does when nothing is asked of him: big, slow and readable from the last row.
        float Perform(int what, float t, Vector3 crowd)
        {
            var p = Mascot.Body;
            float w = Smooth(t / 0.3f), beat = MathF.Sin(t * 7), b = Beat(t);
            switch (what % 6)
            {
                case 0:         // come on, louder
                    p.ReachFrom(true, new Vector3(0.62f, 0.42f + 0.32f * MathF.Sin(t * 6), 0.24f), w);
                    p.ReachFrom(false, new Vector3(-0.62f, 0.42f + 0.32f * MathF.Sin(t * 6), 0.24f), w);
                    p.Crouch = 0.08f * (1 - b) * w;
                    return 0;
                case 1:         // a hand behind the ear
                    p.ReachFrom(true, new Vector3(0.40f, 0.74f, 0.10f), w);
                    p.ReachFrom(false, new Vector3(-0.32f, -0.22f, 0.10f), w);
                    p.Tip = 0.22f * w;
                    p.Bend = 0.10f * w;
                    return 0;
                case 2:         // the strong man
                    p.ReachFrom(true, new Vector3(0.52f, 0.62f + 0.04f * beat, 0.10f), w);
                    p.ReachFrom(false, new Vector3(-0.52f, 0.62f + 0.04f * beat, 0.10f), w);
                    p.Shape(true, HandShape.Fist);
                    p.Shape(false, HandShape.Fist);
                    p.Twist = 0.35f * MathF.Sin(t * 1.9f) * w;
                    return 0;
                case 3:         // his own dance
                    p.ReachFrom(true, new Vector3(0.44f, 0.20f + 0.40f * MathF.Max(0, beat), 0.34f), w);
                    p.ReachFrom(false, new Vector3(-0.44f, 0.20f + 0.40f * MathF.Max(0, -beat), 0.34f), w);
                    p.Tip = 0.20f * beat * w;
                    p.Crouch = 0.10f * b * w;
                    return 0;
                case 4:         // both fists in the air, off the floor
                    p.ReachFrom(true, new Vector3(0.36f, 0.92f, 0.14f), w);
                    p.ReachFrom(false, new Vector3(-0.36f, 0.92f, 0.14f), w);
                    p.Shape(true, HandShape.Fist);
                    p.Shape(false, HandShape.Fist);
                    return 0.17f * w * Math.Max(0, MathF.Sin(t * 8));
                default:        // a slow wave with the whole arm
                    p.ReachFrom(true, new Vector3(0.44f + 0.22f * MathF.Sin(t * 4.5f), 0.86f, 0.12f), w);
                    p.ReachFrom(false, new Vector3(-0.34f, -0.24f, 0.08f), w);
                    p.Tip = -0.08f * MathF.Sin(t * 4.5f) * w;
                    return 0;
            }
        }

        // ---- before the tip ----------------------------------------------------------

        /// <summary>Beside the floor while the teams shoot around: the squad marks the routine, he greets the early crowd.</summary>
        public void WarmUp(float dt, List<Actor> into)
        {
            clock += dt;
            if (Enter("warmup"))
            {
                for (int i = 0; i < Dancers.Length; i++) Put(Dancers[i], new Vector2(-14.4f + i * 1.05f, Apron - 0.2f + i % 2 * 0.5f), MathF.PI);
                Put(Mascot, new Vector2(-4.6f, Apron), MathF.PI);
            }
            float t = clock - sceneAt;
            for (int i = 0; i < Dancers.Length; i++)
            {
                // Half of it, small, the way it is walked through before the doors are full.
                float up = Dance(Dancers[i].Body, t, i % 2, 0.85f, out float spin);
                Dancers[i].Walk.Face = MathF.PI + spin;
                Move(Dancers[i], dt, into, null, up * 0.5f);
            }
            Stroll(t, dt, into, -6.5f, 3);
        }

        /// <summary>Up and down the apron, stopping for a turn every few metres.</summary>
        void Stroll(float t, float dt, List<Actor> into, float from, float to)
        {
            var w = Mascot.Walk;
            if (clock > strollAt)
            {
                strollAt = clock + 5.5f + 3 * (float)rng.NextDouble();
                mood = rng.Next(6);
                w.Goal = new Vector2(from + (to - from) * (float)rng.NextDouble(), Apron);
                w.Top = 1.5f;
            }
            float since = clock - (strollAt - 4.5f), lift = 0;
            if (w.There)
            {
                // To the crowd for the first half, to the floor for the rest.
                w.Face = mood % 2 == 0 ? 0.25f : MathF.PI - 0.2f;
                if (since > 0) lift = Perform(mood, since, Vector3.Zero);
            }
            Move(Mascot, dt, into, Mascot.Body.World + Mascot.Body.Forward * 5 + new Vector3(0, 2.2f, 0), lift);
        }

        /// <summary>Lights down: the squad makes a lane and he comes through it with the club's flag.</summary>
        public const float RunOutLength = 7.2f;
        public void RunOut(float t, float dt, List<Actor> into, Eye eye, out Vector2 spot)
        {
            clock += dt;
            if (Enter("runout") || t < dt * 1.5f && sceneAt < clock - 1)
            {
                sceneAt = clock;
                for (int i = 0; i < Dancers.Length; i++) Put(Dancers[i], new Vector2(-6.2f + i / 2 * 1.75f, i % 2 == 0 ? -1.5f : 1.5f), i % 2 == 0 ? 0 : MathF.PI);
                Put(Mascot, new Vector2(-13.2f, 0), MathF.PI / 2);
                Mascot.Walk.Goal = new Vector2(2.6f, 0);
                Mascot.Walk.Top = 3.9f;
                Mascot.Walk.Speed = new Vector2(2, 0);
            }
            Vector3 him = Mascot.Body.World;
            for (int i = 0; i < Dancers.Length; i++)
            {
                var b = Dancers[i].Body;
                bool passed = him.X > b.World.X + 0.6f;
                // Poms make a roof over him; once he is through they turn to the front.
                if (passed) Dancers[i].Walk.Face = -MathF.PI / 2 * 0 + MathF.PI / 2;
                float up = Shake(b, t, i, 1);
                Move(Dancers[i], dt, into, passed ? new Vector3(9, 1.7f, 0) : Mascot.Body.Chest + new Vector3(0, 0.5f, 0), passed ? up : 0);
            }
            var p = Mascot.Body;
            float stop = Smooth((t - 4.6f) / 0.6f), wave = MathF.Sin(t * (4 + 2 * stop));
            Vector3 f = p.Forward, r = new Vector3(f.Z, 0, -f.X), grip = p.Chest + f * 0.40f * p.Scale + r * 0.30f + new Vector3(0, -0.12f, 0);
            p.Shape(true, HandShape.Fist);
            p.Shape(false, HandShape.Fist);
            Vector3 lean = Vector3.Normalize(Vector3.UnitY - f * (0.12f - 0.30f * stop) + r * (0.34f + 0.26f * wave * stop));
            p.Reach(true, grip + lean * 0.20f, 1);
            p.Reach(false, grip - lean * 0.22f, 1);
            Move(Mascot, dt, into, him + f * 6 + new Vector3(0, 2, 0));
            Flag(show.Props, grip - lean * 0.5f, lean, -f * (1 - 0.8f * stop) - r * (0.15f + 0.9f * wave * stop), t);
            spot = new Vector2(him.X, him.Z);
            if (t < 4.4f) eye.Set(new Vector3(him.X + 5.4f - t * 0.35f, 1.15f, -0.9f), new Vector3(him.X, 1.75f, 0), 50);
            else eye.Set(new Vector3(8.0f - (t - 4.4f) * 0.3f, 1.35f + (t - 4.4f) * 0.25f, -2.6f), new Vector3(1.6f, 1.75f, 0), 44);
        }

        /// <summary>A pole and a flag in the club's colours that streams away from it.</summary>
        void Flag(Shape into, Vector3 foot, Vector3 up, Vector3 stream, float t)
        {
            Vector3 tip = foot + up * 3.0f;
            into.Tube(foot, tip, 0.017f, new Vector3(0.55f), 0.3f, 8);
            Cutscenes.Globe(into, tip, 0.04f, second);
            stream = Vector3.Normalize(stream - up * Vector3.Dot(stream, up) + new Vector3(0, -0.12f, 0));
            Vector3 side = Vector3.Normalize(Vector3.Cross(stream, up));
            const int Along = 32;
            const float Long = 1.85f, High = 1.2f;
            Vector3 P(float u, float v) => tip - up * (High * v + 0.05f) + stream * (Long * u) + side * (0.17f * u * MathF.Sin(u * 7.5f - t * 9 + v * 1.2f)) - up * (0.10f * u * u);
            float[] bands = { 0, 0.14f, 0.20f, 0.80f, 0.86f, 1 };
            for (int i = 0; i < Along; i++)
                for (int k = 0; k < bands.Length - 1; k++)
                {
                    float a = i / (float)Along, b = (i + 1f) / Along;
                    // A bold disc in the middle, a band along both edges.
                    float mid = (a + b) / 2 - 0.5f;
                    var col = k == 0 || k == 4 ? second : k == 1 || k == 3 ? new Vector3(0.8f) : MathF.Abs(mid) < 0.20f ? second : first;
                    float light = 0.75f + 0.35f * MathF.Cos((a + b) / 2 * 7.5f - t * 9);
                    into.Quad(P(a, bands[k + 1]), P(b, bands[k + 1]), P(b, bands[k]), P(a, bands[k]), new Vector4(col * light, 1), new Vector2(0.75f, 0.12f));
                }
        }

        // ---- while the ball is live ----------------------------------------------------

        /// <summary>The home side scored, or had it done to them.</summary>
        public void Scored(int side, bool big)
        {
            if (side == 0) lastCheer = clock + (big ? 1.2f : 0);
            else if (side == 1 && big) lastGroan = clock;
        }

        static bool Sees(Eye eye, Vector3 at)
        {
            Vector3 d = at - eye.At, look = Vector3.Normalize(eye.Look - eye.At);
            float ahead = Vector3.Dot(d, look);
            return ahead > -1 && (d - look * ahead).Length() < 1.5f + Math.Max(0, ahead) * MathF.Tan(eye.Fov * MathF.PI / 360) * 1.95f;
        }

        /// <summary>
        /// Four in each far corner behind the baseline, and he works the far side. Whoever the camera can't see is left out
        /// altogether, which costs nothing.
        /// </summary>
        public void Live(float dt, List<Actor> into, Eye eye, bool homeBall)
        {
            clock += dt;
            if (Enter("live"))
            {
                for (int i = 0; i < Dancers.Length; i++)
                {
                    float end = i < 4 ? -1 : 1;
                    int k = i % 4;
                    var at = new Vector2(end * (Corner + 0.12f * k), 7.15f + k * 0.78f);
                    Put(Dancers[i], at, MathF.Atan2(-at.X, -at.Y * 0.4f));
                }
                Put(Mascot, new Vector2(show.Stage.Ball.X > 0 ? -5 : 5, Apron), MathF.PI);
                strollAt = clock + 2;
            }
            float since = clock - lastCheer, sad = clock - lastGroan;
            for (int i = 0; i < Dancers.Length; i++)
            {
                var a = Dancers[i];
                if (!Sees(eye, new Vector3(a.Walk.At.X, 1.2f, a.Walk.At.Y))) continue;
                float up = 0;
                var b = a.Body;
                if (since < 2.6f) up = Shake(b, clock, i, Smooth(since / 0.25f + 0.1f) * (1 - Smooth((since - 2.1f) / 0.5f)));
                else
                {
                    // On the hips and swaying, or a quiet clap with the poms when the other side has it.
                    float beat = clock / Tempo / 2;
                    b.Tip = 0.06f * MathF.Sin(beat * MathF.PI);
                    if (homeBall) Pose(b, poses['H'], poses['H'], 1, 1);
                    else Pose(b, poses['C'], Same(0.22f, 0.20f, 0.40f), 0.5f + 0.5f * MathF.Sin(beat * 2 * MathF.PI), 1);
                }
                Move(a, dt, into, show.Stage.Ball, up);
            }
            if (!Sees(eye, new Vector3(Mascot.Walk.At.X, 1.2f, Mascot.Walk.At.Y))) return;
            if (since < 2.4f) { Mascot.Walk.Face = MathF.PI; Move(Mascot, dt, into, show.Stage.Ball, Perform(4, since, Vector3.Zero)); }
            else if (sad < 2.2f)
            {
                float w = Smooth(sad / 0.3f) * (1 - Smooth((sad - 1.8f) / 0.4f));
                // Both hands on the head: how did that go in.
                Mascot.Body.ReachFrom(true, new Vector3(0.36f, 0.80f, 0.12f), w);
                Mascot.Body.ReachFrom(false, new Vector3(-0.36f, 0.80f, 0.12f), w);
                Mascot.Body.Bend = 0.16f * w;
                Move(Mascot, dt, into, show.Stage.Ball);
            }
            else Stroll(clock - sceneAt, dt, into, -9.5f, 9.5f);
        }

        // ---- timeouts ------------------------------------------------------------------

        /// <summary>The floor is theirs while the teams talk. He joins them one time and throws shirts into the seats the next.</summary>
        public void Timeout(float dt, List<Actor> into, Vector2 huddle)
        {
            clock += dt;
            if (Enter("timeout"))
            {
                timeouts++;
                // Out on the open floor, where the picture over the coach's shoulder finds them.
                floorAt = new Vector3(huddle.X * 0.62f, 0, 3.1f);
                for (int i = 0; i < Dancers.Length; i++)
                {
                    var to = formations[0][i];
                    Put(Dancers[i], new Vector2(floorAt.X + to.X * 1.6f, 8.6f + i / 4 * 0.9f), MathF.PI);
                    Dancers[i].Walk.Top = 3.0f;
                }
                Put(Mascot, new Vector2(floorAt.X - MathF.Sign(huddle.X + 0.01f) * 4.6f, 7.6f), MathF.PI);
                tossAt = clock + 2.5f;
            }
            float t = clock - sceneAt - 2.2f;
            // A new shape every four phrases of eight.
            int shape = Math.Max(0, (int)(t / (Tempo * 32))) % formations.Length;
            for (int i = 0; i < Dancers.Length; i++)
            {
                var a = Dancers[i];
                var to = formations[shape][i];
                a.Walk.Goal = new Vector2(floorAt.X - to.X, floorAt.Z + to.Y);
                if (t > 0) a.Walk.Top = 1.9f;
                float up = 0, spin = 0;
                if (t > 0) up = Dance(a.Body, t, i / 4, Smooth(t / 0.4f), out spin);
                else Pose(a.Body, poses['D'], poses['D'], 1, 1);
                a.Walk.Face = MathF.PI + spin;
                Move(a, dt, into, a.Body.World + new Vector3(0, 1.75f, -8), up);
            }
            var m = Mascot.Walk;
            float toss = 0;
            if (timeouts % 2 == 1)
            {
                m.Goal = new Vector2(floorAt.X, floorAt.Z - 2.9f + 5.4f);
                m.Face = MathF.PI;
                if (t > 0.4f) toss = Perform(3 + (int)(t / 6) % 2, t % 6, Vector3.Zero);
            }
            else
            {
                m.Goal = new Vector2(floorAt.X - MathF.Sign(huddle.X + 0.01f) * 4.2f + 1.4f * MathF.Sin(t * 0.25f), 8.4f);
                m.Face = 0;
                Shirts(t);
            }
            Move(Mascot, dt, into, timeouts % 2 == 1 ? new Vector3(floorAt.X, 1.8f, -8) : new Vector3(m.At.X, 5, 18), toss);
            Fly();
        }

        /// <summary>A wind-up, and a rolled shirt goes up into the seats.</summary>
        void Shirts(float t)
        {
            const float Every = 2.6f;
            var p = Mascot.Body;
            float phase = Every - (tossAt - clock);
            if (clock > tossAt && t > 0)
            {
                tossAt = clock + Every;
                shirts.Add((p.Palm(true), new Vector3(((float)rng.NextDouble() - 0.5f) * 5, 8.6f + 2 * (float)rng.NextDouble(), 9 + 3 * (float)rng.NextDouble()), clock));
            }
            float throws = Smooth((phase - Every + 0.22f) / 0.2f), after = Smooth((phase - 0.1f) / 0.6f);
            Vector3 back = new Vector3(0.44f, 0.36f, -0.30f), front = new Vector3(0.26f, 0.92f, 0.42f), rest = new Vector3(0.34f, -0.1f, 0.28f);
            float wind = Smooth((phase - 1.2f) / 0.7f);
            var hand = phase < 0.8f ? Vector3.Lerp(front, rest, after) : Vector3.Lerp(Vector3.Lerp(rest, back, wind), front, throws);
            p.ReachFrom(true, hand, 1);
            p.ReachFrom(false, Vector3.Lerp(new Vector3(-0.34f, -0.05f, 0.30f), new Vector3(-0.42f, 0.62f, 0.44f), wind * (1 - throws)), 1);
            p.Twist = -0.35f * wind * (1 - throws);
            if (phase > 0.9f) Roll(p.Palm(true) + new Vector3(0, 0.05f, 0), 0);
        }
        void Roll(Vector3 at, float turn)
        {
            var d = new Vector3(MathF.Cos(turn), MathF.Sin(turn), 0) * 0.13f;
            show.Props.Tube(at - d, at + d, 0.055f, new Vector3(0.8f), 0.9f, 10);
            show.Props.Tube(at - d * 0.25f, at + d * 0.25f, 0.058f, first, 0.9f, 10);
        }
        void Fly()
        {
            shirts.RemoveAll(s => clock - s.born > 1.9f);
            foreach (var s in shirts)
            {
                float t = clock - s.born;
                Roll(s.from + s.speed * t - new Vector3(0, 4.9f * t * t, 0), t * 9);
            }
        }

        // ---- between plays and after the horn ----------------------------------------------

        /// <summary>A short look at him or at them after a big play. True while it is on.</summary>
        public void Scene(string kind, float t, float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            if (Enter(kind) || t < dt * 1.5f)
            {
                sceneAt = clock;
                mood = kind == "mascot" ? new[] { 4, 2, 3, 0 }[rng.Next(4)] : rng.Next(3);
                if (kind == "mascot") Put(Mascot, new Vector2(-2.2f, Apron - 0.1f), MathF.PI - 0.3f);
                else for (int i = 0; i < Dancers.Length; i++) Put(Dancers[i], new Vector2((3.5f - i) * 1.05f, Apron - 0.45f + i % 2 * 0.75f), MathF.PI);
            }
            if (kind == "mascot")
            {
                float up = Perform(mood, t + 0.25f, Vector3.Zero);
                Move(Mascot, dt, into, eye.At + new Vector3(0, 0.25f, 0), up);
                eye.Set(new Vector3(-1.5f - t * 0.25f, 1.45f, 5.2f), new Vector3(-2.2f, 1.42f, Apron), 42);
                return;
            }
            for (int i = 0; i < Dancers.Length; i++)
            {
                float up = mood == 0 ? Shake(Dancers[i].Body, t + 1, i, 1) : Dance(Dancers[i].Body, t + 0.3f + 8 * Tempo * (mood == 1 ? 1 : 6), 0, 1, out _);
                Move(Dancers[i], dt, into, new Vector3(0, 1.7f, -4), up);
            }
            eye.Set(new Vector3(4.6f - t * 0.55f, 1.35f, 5.1f), new Vector3(1.2f - t * 0.45f, 1.32f, Apron), 44);
        }

        /// <summary>The home side has won: they come on and dance behind the players, he waves the flag, and paper falls.</summary>
        public void Party(float t, float dt, List<Actor> into)
        {
            clock += dt;
            if (Enter("party"))
            {
                for (int i = 0; i < Dancers.Length; i++) { Put(Dancers[i], new Vector2((3.5f - i) * 1.3f, 9.3f), MathF.PI); Dancers[i].Walk.Goal = new Vector2((3.5f - i) * 1.3f, 5.6f + 0.35f * MathF.Abs(3.5f - i)); Dancers[i].Walk.Top = 3; }
                Put(Mascot, new Vector2(-6, 7.5f), MathF.PI * 0.8f);
                Mascot.Walk.Goal = new Vector2(-4.3f, 3.2f);
                Mascot.Walk.Top = 3.4f;
            }
            for (int i = 0; i < Dancers.Length; i++)
            {
                Dancers[i].Walk.Face = MathF.PI;
                float up = t % 24 < 6 ? Shake(Dancers[i].Body, t, i, 1) : Dance(Dancers[i].Body, t - 6, i % 2, 1, out _);
                Move(Dancers[i], dt, into, new Vector3(0, 1.6f, 0), up);
            }
            var p = Mascot.Body;
            float wave = MathF.Sin(t * 3.4f);
            Vector3 f = p.Forward, r = new Vector3(f.Z, 0, -f.X), grip = p.Chest + f * 0.40f * p.Scale + r * 0.30f + new Vector3(0, -0.12f, 0);
            Vector3 lean = Vector3.Normalize(Vector3.UnitY + r * 0.5f * wave);
            p.Shape(true, HandShape.Fist);
            p.Shape(false, HandShape.Fist);
            p.Reach(true, grip + lean * 0.20f, 1);
            p.Reach(false, grip - lean * 0.22f, 1);
            Mascot.Walk.Face = MathF.PI * 0.85f;
            Move(Mascot, dt, into, new Vector3(0, 1.7f, 0));
            Flag(show.Props, grip - lean * 0.5f, lean, -r * (0.2f + MathF.Cos(t * 3.4f)) - f * 0.3f, t);
            Paper(t);
        }

        /// <summary>Paper from the roof, in the club's two colours and white.</summary>
        void Paper(float t)
        {
            float R(int i, int k) { uint h = (uint)(i * 73856093 ^ k * 19349663); h = (h ^ h >> 13) * 1274126177u; return (h >> 8 & 0xffff) / 65535f; }
            float on = Smooth(t / 1.5f) * (1 - Smooth((t - 22) / 5));
            for (int i = 0; i < 420 * on; i++)
            {
                float fall = 1.0f + 0.5f * R(i, 1), life = 9.5f / fall, age = (t + R(i, 2) * life) % life, x = (R(i, 3) - 0.5f) * 18, z = (R(i, 4) - 0.5f) * 13, a = t * (3 + 4 * R(i, 5)) + i;
                if (t < age * 0.98f) continue;       // it has not been let go yet
                var at = new Vector3(x + 0.35f * MathF.Sin(age * 2.1f + i), 9.5f - age * fall, z + 0.3f * MathF.Cos(age * 1.7f + i));
                Vector3 u = new Vector3(MathF.Cos(a), 0.4f * MathF.Sin(a * 1.3f), MathF.Sin(a)) * 0.028f, v = new Vector3(-MathF.Sin(a) * 0.5f, MathF.Cos(a * 1.3f), MathF.Cos(a) * 0.5f) * 0.045f;
                show.Props.Quad(at - u - v, at + u - v, at + u + v, at - u + v, new Vector4(i % 3 == 0 ? first : i % 3 == 1 ? second : new Vector3(0.8f), 1), new Vector2(0.7f, 0.15f));
            }
        }

        /// <summary>Everybody, for whoever counts them.</summary>
        public IEnumerable<Actor> All => all;
    }
}
