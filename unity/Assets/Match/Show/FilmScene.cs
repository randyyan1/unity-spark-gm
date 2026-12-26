using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// A film session in the club's own cinema: the squad in three rising rows, the staff along the wall and the coach beside
    /// the screen. Every clip is a real trip down the floor between the two sides, played on the court as television showed
    /// it; then the room comes back and the coach talks. Players ask, and the coach can turn to one player or one of the
    /// staff. The page decides which clip is on and what is said.
    /// </summary>
    public sealed class FilmScene
    {
        enum Scene { Talk, Clip }
        sealed class Seat { public Actor Who; public Cinema.Place At; public int Job; public float Nod = -9; public bool Good; public Gesturer Hands = new Gesturer(); }

        public const float Light = 0.62f;
        const float Tick = 0.1f, Lead = 2.6f, Hold = 0.9f, Back = 3, Longest = 13;
        /// <summary>How many trips are looked through for one that shows the point.</summary>
        const int Tries = 40;
        /// <summary>Beside the screen while they watch, and in front of the first row to talk.</summary>
        static readonly Vector2 Aside = new Vector2(2.85f, -4.35f), Front = new Vector2(-0.10f, -2.75f);

        readonly Show show;
        readonly Letters letters;
        readonly ClipSpec[] clips;
        readonly List<Seat> seats = new List<Seat>();
        readonly List<Actor> staff = new List<Actor>();
        readonly Gesturer hands = new Gesturer();
        readonly Random rng = new Random(17);
        Scene scene = Scene.Talk;
        int index;
        float clock, until = -1, held, pointAt, from;
        bool framed, talks;
        /// <summary>Whoever the picture is on: a player who asks, or whoever the coach has turned to.</summary>
        Actor one;

        public readonly Cinema Room;
        public bool Inside => scene == Scene.Talk;
        public static bool Wanted(MatchSpec spec) => spec.film != null && spec.film.clips != null && spec.film.clips.Length > 0;

        Actor Coach => show.Sideline.Coaches[0];

        public FilmScene(Show show, MatchSpec spec, Letters letters)
        {
            this.show = show;
            this.letters = letters;
            clips = spec.film.clips;
            var side = show.Sim.Sides[0];
            var squad = side.Five.Concat(side.Roster.Where(a => !side.Five.Contains(a)).OrderByDescending(a => a.Spec.targetMin)).Take(14).ToList();
            Room = new Cinema(side.Spec);
            // The tall ones sit at the back. The middle of a row fills first.
            var order = squad.OrderBy(a => a.HeightFt).ToList();
            var places = Room.Places.OrderBy(p => p.Row).ThenBy(p => MathF.Abs(p.At.X)).ToList();
            int[] many = new int[Cinema.Rows];
            for (int i = 0; i < order.Count; i++) many[i % Cinema.Rows]++;
            for (int row = 0, next = 0; row < Cinema.Rows; row++)
                foreach (var p in places.Where(p => p.Row == row).Take(many[row])) { seats.Add(new Seat { Who = show.ActorOf(order[next]), At = p, Job = next }); next++; }
            staff.AddRange(show.Sideline.Staff(0).Take(Cinema.Posts.Length));
            show.Camera.View = Views.Broadcast;
            show.Started = true;
            show.Outbox.Clear();
            // An older build of the match knows nothing of this and stays silent, which is how the page can tell.
            show.Outbox.Enqueue(new Json().Open().Add("type", "film").Add("clips", clips.Length).Close().ToString());
            Gather();
        }

        static void Put(Actor a, Vector2 at, float yaw)
        {
            a.Walk = a.Walk ?? new Walker();
            var w = a.Walk;
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Top = 1.3f;
            w.Via.Clear();
            a.Body.Restart();
        }

        void Gather()
        {
            scene = Scene.Talk;
            framed = false;
            talks = false;
            one = null;
            pointAt = clock + 0.5f;
            show.Stage.Ball = new Vector3(0, -5, 0);
            show.Dip();
            foreach (var s in seats) { Put(s.Who, s.At.At, MathF.PI); s.Who.Body.Ground = s.At.High; }
            for (int i = 0; i < staff.Count; i++) Put(staff[i], Cinema.Posts[i], MathF.Atan2(Cinema.Screen.X - Cinema.Posts[i].X, Cinema.Screen.Z - Cinema.Posts[i].Y));
            Put(Coach, Aside, -0.45f);
        }

        // ---- the room -----------------------------------------------------------------

        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        static Vector3 Face(Actor a) => a.Body.Chest + new Vector3(0, 0.30f, 0);

        void Talk(float dt, List<Actor> into, Eye eye)
        {
            Vector3 screen = Cinema.Screen, him = Face(Coach);
            bool asks = one != null && one.Player != null && asking;
            foreach (var s in seats)
            {
                var b = s.Who.Body;
                float nod = clock - s.Nod;
                // Eyes go between the screen and whoever talks.
                Vector3 look = asks && s.Who != one ? Face(one) : talks || one != null || MathF.Sin(clock * 0.45f + s.Job * 1.9f) > 0.6f ? him : screen;
                if (nod > 0 && nod < 1.4f) look.Y += s.Good ? 0.4f * MathF.Sin(nod * 11) : -1.3f;
                b.LookAt = look;
                s.Hands.Apply(b, clock);
                b.Sit(s.At.At, MathF.PI, Cinema.Chair, s.Who == one ? 0.62f : 0.10f + 0.42f * (s.Job * 7 % 5) / 4, clock, dt);
                s.Who.Near = true;
                into.Add(s.Who);
            }
            for (int i = 0; i < staff.Count; i++) Upright(staff[i], i * 3 + 7, dt, into, staff[i] == one || talks ? him : asks ? Face(one) : screen);

            var c = Coach.Body;
            var w = Coach.Walk;
            w.Goal = talks || one != null ? Front : Aside;
            w.Top = 1.5f;
            bool pointing = false;
            if (!talks && one == null)
            {
                // At the screen, then back to them, over and over.
                if (clock > pointAt) { hands.Do(Gesture.Point, clock, 1.9f, screen); pointAt = clock + 4.2f + (float)rng.NextDouble() * 1.5f; }
                pointing = hands.Busy(clock);
            }
            Vector3 to = one != null ? Face(one) : pointing ? screen : new Vector3(1.6f * MathF.Sin(clock * 0.5f), 1.3f, 0.6f);
            w.Face = MathF.Atan2(to.X - w.At.X, to.Z - w.At.Y);
            c.LookAt = to;
            // While somebody asks, the coach listens.
            if (!hands.Busy(clock)) { if (asks) Gesturer.Rest(c, clock, 3); else Gesturer.Speak(c, clock, force, 1); }
            hands.Apply(c, clock);
            w.Update(c, clock, dt);
            Coach.Near = true;
            into.Add(Coach);

            Screen(clips[index]);
            Look(dt, eye);
        }
        bool asking;
        float force = 0.35f;

        /// <summary>
        /// Three places for the camera: over everybody's heads while they watch, under the screen when the coach talks to
        /// them, and close on whoever it is about. The card stands on the right, so what matters keeps left of the middle.
        /// </summary>
        void Look(float dt, Eye eye)
        {
            if (one != null)
            {
                Vector3 at = Face(one), f = one.Player != null ? -Vector3.UnitZ : Vector3.Normalize(new Vector3(Front.X - at.X, 0, Front.Y - at.Z)), r = new Vector3(f.Z, 0, -f.X);
                eye.Ease(at + f * 2.0f - r * 0.55f + new Vector3(0, 0.12f, 0), at - r * 0.42f - new Vector3(0, 0.12f, 0), 40, 2, dt, !framed);
            }
            else if (talks) eye.Ease(new Vector3(-2.35f, 2.05f, -5.0f), new Vector3(0.95f, 1.15f, 0.2f), 56, 2, dt, !framed);
            else eye.Ease(new Vector3(-0.55f + 0.15f * MathF.Sin(clock * 0.2f), 2.62f, 3.95f), new Vector3(-1.35f, 1.60f, Cinema.Screen.Z), 41, 2, dt, !framed);
            framed = true;
        }

        void Upright(Actor a, int who, float dt, List<Actor> into, Vector3 look)
        {
            a.Body.LookAt = look;
            Gesturer.Rest(a.Body, clock, who);
            a.Walk.Update(a.Body, clock, dt);
            a.Near = true;
            into.Add(a);
        }

        // ---- what is on the screen --------------------------------------------------------

        const float Foot = Cinema.High * 0.92f / 38, Wide = 50, Deep = 38, Loop = 4.6f;
        static readonly Vector4 Line = new Vector4(0.30f, 0.33f, 0.37f, 1), Path = new Vector4(0.62f, 0.66f, 0.70f, 0.75f), Man = new Vector4(0.42f, 0.78f, 0.55f, 1), Other = new Vector4(0.45f, 0.48f, 0.52f, 1);
        static readonly Vector2 Plain = new Vector2(-1, -1);

        /// <summary>From feet on the board to the wall. Whoever watches has x running the other way.</summary>
        static Vector3 On(Vector2 p, float lift = 0.006f) => Cinema.Screen + new Vector3(-(p.X - Wide / 2) * Foot, (Deep / 2 - Math.Min(Deep - 1.6f, p.Y)) * Foot, lift);
        static Vector2 Pair(float[] list, int i) => new Vector2(list[i * 2], list[i * 2 + 1]);

        void Stroke(Vector2 a, Vector2 b, float wide, Vector4 col, float lift = 0.006f)
        {
            Vector3 p = On(a, lift), q = On(b, lift), d = q - p;
            if (d.LengthSquared() < 1e-8f) return;
            Vector3 side = Vector3.Normalize(new Vector3(-d.Y, d.X, 0)) * (wide * Foot / 2);
            show.Ink.Sheet(p - side, q - side, q + side, p + side, Plain, Plain, Plain, Plain, col);
        }
        void Disc(Vector3 at, float feet, Vector4 col)
        {
            const int sides = 14;
            Vector3 Rim(int i) => at + new Vector3(MathF.Cos(i * 2 * MathF.PI / sides), MathF.Sin(i * 2 * MathF.PI / sides), 0) * (feet * Foot);
            for (int i = 0; i < sides; i += 2) show.Ink.Sheet(at, Rim(i), Rim(i + 1), Rim(i + 2), Plain, Plain, Plain, Plain, col);
        }

        void Screen(ClipSpec clip)
        {
            Vector3 up = Vector3.UnitY, right = -Vector3.UnitX;
            show.Props.Box(Cinema.Screen, new Vector3(Cinema.Wide, Cinema.High, 0.006f), new Vector3(0.030f, 0.036f, 0.043f), 0.5f, 0.6f);
            var b = clip.board;
            if (b == null || b.at == null || b.at.Length < 10)
            {
                var white = new Vector4(0.92f, 0.93f, 0.94f, 1);
                letters.Write(show.Ink, clip.big, Cinema.Screen + new Vector3(0, -0.20f, 0.006f), right, up, 0.80f, white, 0.5f, Cinema.Wide * 0.86f);
                letters.Write(show.Ink, clip.title, Cinema.Screen + new Vector3(0, -0.72f, 0.006f), right, up, 0.21f, Path, 0.5f, Cinema.Wide * 0.86f);
                return;
            }
            void Trace(Vector4 col, float wide, params float[] p) { for (int i = 1; i < p.Length / 2; i++) Stroke(Pair(p, i - 1), Pair(p, i), wide, col); }
            void Arc(float x, float y, float r, float a, float z, int steps)
            {
                for (int i = 0; i < steps; i++)
                {
                    float u = a + (z - a) * i / steps, v = a + (z - a) * (i + 1) / steps;
                    Stroke(new Vector2(x + r * MathF.Cos(u), y + r * MathF.Sin(u)), new Vector2(x + r * MathF.Cos(v), y + r * MathF.Sin(v)), 0.22f, Line);
                }
            }
            Trace(Line, 0.22f, 0, 0, 50, 0, 50, 36.4f, 0, 36.4f, 0, 0);
            Trace(Line, 0.22f, 17, 0, 17, 19, 33, 19, 33, 0);
            Trace(Line, 0.22f, 3, 0, 3, 14.2f);
            Trace(Line, 0.22f, 47, 0, 47, 14.2f);
            Trace(Line, 0.3f, 22, 4, 28, 4);
            Arc(25, 5.25f, 0.75f, 0, 2 * MathF.PI, 10);
            Arc(25, 19, 6, 0, MathF.PI, 14);
            Arc(25, 5.25f, 23.75f, 0.385f, MathF.PI - 0.385f, 28);

            // The play runs, stands a moment, and starts again.
            float t = clock % Loop / (Loop - 1.6f), go = Smooth(t / 0.65f);
            int men = b.at.Length / 2;
            var at = new Vector2[men];
            var end = new Vector2[men];
            for (int i = 0; i < men; i++) at[i] = end[i] = Pair(b.at, i);
            foreach (var r in b.runs ?? new RunSpec[0])
            {
                if (r.man < 0 || r.man >= men || r.path.Length < 2) continue;
                var path = new List<Vector2> { Pair(b.at, r.man) };
                for (int i = 0; i < r.path.Length / 2; i++) path.Add(Pair(r.path, i));
                for (int i = 1; i < path.Count; i++) Stroke(path[i - 1], path[i], 0.34f, Path, 0.007f);
                at[r.man] = Along(path, go);
                end[r.man] = path[path.Count - 1];
            }
            bool passes = b.pass != null && b.pass.Length > 1;
            if (passes) for (int i = 0; i < 9; i++) Stroke(Vector2.Lerp(end[b.pass[0]], end[b.pass[1]], i / 9f), Vector2.Lerp(end[b.pass[0]], end[b.pass[1]], (i + 0.55f) / 9), 0.3f, Path, 0.007f);
            for (int i = 0; i < (b.against?.Length ?? 0) / 2; i++) Mark(Pair(b.against, i), Other, (i + 1).ToString(), 1.35f, 0.008f);
            bool defence = b.against != null && b.against.Length > 0;
            for (int i = 0; i < men; i++) Mark(at[i], Man, defence ? "X" : (i + 1).ToString(), 1.6f, 0.010f);
            if (passes) Disc(On(Vector2.Lerp(at[b.pass[0]], end[b.pass[1]], Smooth((t - 0.65f) / 0.35f)) + new Vector2(1.4f, 1.4f), 0.014f), 0.75f, new Vector4(0.80f, 0.36f, 0.10f, 1));
        }

        void Mark(Vector2 at, Vector4 col, string what, float feet, float lift)
        {
            Vector3 p = On(at, lift);
            Disc(p, feet, col);
            letters.Write(show.Ink, what, p + new Vector3(0, -0.72f * Foot, 0.002f), -Vector3.UnitX, Vector3.UnitY, 1.45f * Foot, new Vector4(0.02f, 0.03f, 0.03f, 1));
        }

        static Vector2 Along(List<Vector2> path, float t)
        {
            float left = 0;
            for (int i = 1; i < path.Count; i++) left += Vector2.Distance(path[i - 1], path[i]);
            left *= t;
            for (int i = 1; i < path.Count; i++)
            {
                float leg = Vector2.Distance(path[i - 1], path[i]);
                if (left <= leg) return leg < 0.001f ? path[i] : Vector2.Lerp(path[i - 1], path[i], left / leg);
                left -= leg;
            }
            return path[path.Count - 1];
        }

        // ---- the clip ---------------------------------------------------------------------

        /// <summary>Plays trips until one shows what the clip is about, and keeps the last one if none does.</summary>
        void Record(ClipSpec clip)
        {
            var sim = show.Sim;
            int side = clip.side == 1 ? 1 : 0;
            var drill = new DrillSpec { id = "film", kind = side == 0 ? "offense" : "defense", reps = 1 };
            var fives = sim.Sides.Select(s => s.Five.ToArray()).ToArray();
            var star = sim.Sides[side].Find(clip.playerId);
            // He is always out there for a clip about him, in the place of somebody of his kind.
            if (star != null && !fives[side].Contains(star)) fives[side][Math.Max(0, Array.FindIndex(fives[side], a => a.Big == star.Big))] = star;
            for (int n = 0; n < Tries; n++)
            {
                var s = sim.Sides[side];
                s.PlayType = string.IsNullOrEmpty(clip.play) ? "auto" : clip.play;
                s.PlayTargetId = clip.playerId ?? "";
                s.KeepPlay = true;
                sim.BeginDrill(drill, fives[0], fives[1]);
                int boards = s.Roster.Sum(a => a.Box.oreb);
                show.Tape.Clear();
                show.Tape.Record(sim);
                for (int guard = 0; guard < 900 && sim.Phase != Phase.Break; guard++) { sim.Step(Tick); show.Tape.Record(sim); }
                if (sim.Phase != Phase.Break) { sim.EndDrill(); continue; }
                var rep = sim.Reps[sim.Reps.Count - 1];
                bool enough = show.Tape.End - Start() > 5;
                bool good = clip.want == "stop" ? rep.Points == 0 && !rep.Fouled : clip.want == "board" ? rep.Points > 0 && s.Roster.Sum(a => a.Box.oreb) > boards : rep.Points > 0 && (star == null || rep.By == star);
                if (good && enough) break;
            }
        }

        /// <summary>The moment the ball is live. A long trip is cut to its last seconds.</summary>
        float Start()
        {
            for (int i = 0; i < show.Tape.Count; i++) if (show.Tape[i].Phase == Phase.Live) return show.Tape[i].Time;
            return show.Tape.Start;
        }

        void Roll()
        {
            foreach (var s in seats) s.Who.Body.Ground = 0;
            scene = Scene.Clip;
            until = -1;
            held = 0;
            show.Paused = false;
            show.Play = from = Math.Max(Math.Max(show.Tape.Start, show.Tape.End - Longest), Start() - 0.2f) + 0.01f;
            show.Sideline.Place();
            Cut();
            show.Outbox.Enqueue(new Json().Open().Add("type", "film").Add("clip", index).Add("on", true).Close().ToString());
        }

        void Cut() { show.Stage.Cut(); show.Camera.Cut(); show.Officials.Cut(); show.Dip(); }

        void Clip(float real, List<Actor> into, Eye eye)
        {
            var tape = show.Tape;
            float dt = show.Paused ? 0 : real * show.Speed;
            show.Play = Math.Min(show.Play + dt, tape.End);
            var f = tape[tape.IndexAt(show.Play)];
            float step = dt > 0 ? Math.Min(dt, 0.1f) : 0.0001f;
            show.Stage.Update(tape, show.Play, step);
            show.Everyone(f, step);
            if (dt > 0)
            {
                if (show.Stage.Bounced) show.Sounds.Add(Sound.Bounce);
                int total = f.HomeScore + f.AwayScore;
                if (total > lastTotal) show.Sounds.Add(Sound.Swish);
                lastTotal = total;
            }
            show.Camera.Live(eye, show.Stage, show.Sideline, f, Show.Attack(f), Math.Max(real, dt * 0.6f), 0);
            if (show.Play < tape.End - 0.001f || show.Paused) { held = 0; return; }
            held += real;
            if (held > Hold) Stop();
        }
        int lastTotal;

        void Stop()
        {
            show.Outbox.Enqueue(new Json().Open().Add("type", "film").Add("clip", index).Add("on", false).Close().ToString());
            Gather();
        }

        // ---- the coach's screen --------------------------------------------------------------

        public void Command(string name, string a, string b)
        {
            switch (name)
            {
                case "clip":
                    if (!int.TryParse(a, out int i) || i < 0 || i >= clips.Length) break;
                    // The first time there is a look at the room before the clip runs.
                    bool opening = b == "1";
                    index = i;
                    lastTotal = 0;
                    Record(clips[i]);
                    if (scene != Scene.Talk || !opening) Gather();
                    until = clock + (opening ? Lead : 0.7f);
                    break;
                case "again": if (scene == Scene.Talk) Roll(); break;
                case "back":
                    if (scene != Scene.Clip) break;
                    show.Play = Math.Max(from, show.Play - Back);
                    held = 0;
                    lastTotal = 0;
                    Cut();
                    break;
                case "skip": if (scene == Scene.Clip) Stop(); break;
                case "pause": show.Paused = a == "1"; break;
                case "speed": show.Speed = Math.Max(0.25f, Math.Min(4, float.Parse(a, System.Globalization.CultureInfo.InvariantCulture))); break;
                case "camera": show.Camera.View = a; show.Camera.Cut(); break;
                case "speak":
                    // What they should take from it. "1" when it was the right word.
                    if (scene != Scene.Talk) break;
                    Turn(null, false);
                    talks = true;
                    force = 0.45f;
                    hands.Do(a == "1" ? Gesture.Clap : Gesture.Palms, clock + 0.4f, 2.0f);
                    foreach (var s in seats) React(s, a == "1", s.Job % 3 == 0);
                    break;
                case "ask":
                    var asker = seats.Find(s => s.Who.Player.Spec.id == a);
                    if (scene != Scene.Talk || asker == null) break;
                    Turn(asker.Who, true);
                    asker.Hands.Do(Gesture.Up, clock + 0.1f, 1.3f);
                    break;
                case "answer":
                    if (scene != Scene.Talk || one == null) break;
                    asking = false;
                    hands.Do(Gesture.Point, clock, 1.6f, Face(one));
                    foreach (var s in seats) if (s.Who == one) React(s, a == "1", false);
                    break;
                case "single":
                    // One player by id, or one of the staff by place: praise or criticize, and whether it was taken well.
                    var how = (b ?? "").Split(':');
                    var mine = seats.Find(s => s.Who.Player.Spec.id == a);
                    var who = mine != null ? mine.Who : int.TryParse(a, out int n) && n >= 0 && n < staff.Count ? staff[n] : null;
                    if (scene != Scene.Talk || who == null) break;
                    bool hard = how[0] == "criticize", well = how.Length > 1 && how[1] == "1";
                    Turn(who, false);
                    force = hard ? 1 : 0.5f;
                    hands.Do(hard ? Gesture.Jab : Gesture.Clap, clock + 0.2f, 2.6f, Face(who));
                    if (mine != null) React(mine, well, false);
                    if (!hard) foreach (var s in seats) if (s != mine) s.Hands.Do(Gesture.Clap, clock + 0.5f + 0.6f * (float)rng.NextDouble(), 1.8f);
                    break;
                case "watch": if (scene == Scene.Talk) { talks = false; Turn(null, false); } break;
            }
        }

        void Turn(Actor to, bool asks)
        {
            one = to;
            asking = asks;
            talks = false;
            framed = false;
            show.Dip();
        }

        void React(Seat s, bool good, bool claps)
        {
            s.Good = good;
            s.Nod = clock + 0.7f + (float)rng.NextDouble();
            if (good && claps) s.Hands.Do(Gesture.Clap, s.Nod, 1.5f);
        }

        public void Update(float real, List<Actor> into, Eye eye)
        {
            real = Math.Min(real, 0.1f);
            clock += real;
            if (scene == Scene.Talk && until > 0 && clock > until) Roll();
            if (scene == Scene.Clip) Clip(real, into, eye); else Talk(real, into, eye);
        }
    }
}
