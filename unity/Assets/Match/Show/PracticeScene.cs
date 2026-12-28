using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// A practice instead of a match: an empty building, the squad in two groups, and the coach running it. Between drills
    /// everybody comes in and the coach talks; the page decides which drill is next and what is said. While a drill runs
    /// the coach has a hand in it: plays and coverages are called and run at once, a defender is told how to guard, one
    /// shooter gets the coach beside him, runs are pushed or eased, and anybody can be taken aside. The assistants are out
    /// there too.
    /// </summary>
    public sealed class PracticeScene
    {
        enum Scene { Talk, Shooting, Running, Live }
        sealed class Runner { public Actor Who; public float Lane, Late, Set, Began, Top; public bool Turned, Home; public int InTime; public float Best = 99; }
        struct Line { public int Pts, Fgm, Fga, Reb, Ast, Stl, Blk, To, Oreb; }

        const float Ahead = 0.85f, Tick = 0.1f, Far = 13.2f, Rest = 4.5f;
        /// <summary>Up the floor and back inside this many seconds, or it does not count.</summary>
        const float Limit = 11;

        readonly Show show;
        readonly DrillSpec[] drills;
        readonly List<Actor> squad = new List<Actor>();
        readonly Dictionary<Actor, Gesturer> hands = new Dictionary<Actor, Gesturer>();
        readonly Dictionary<Agent, int> used = new Dictionary<Agent, int>();
        readonly Dictionary<Agent, Line> before = new Dictionary<Agent, Line>();
        readonly Dictionary<Agent, (int made, int tried)> shots = new Dictionary<Agent, (int, int)>();
        readonly Dictionary<Agent, (int turn, bool good)> shot = new Dictionary<Agent, (int, bool)>();
        readonly List<Runner> runners = new List<Runner>();
        readonly List<Actor> staff = new List<Actor>();
        readonly Dictionary<Agent, (int made, int tried)> worked = new Dictionary<Agent, (int, int)>();
        readonly Stills stills;
        /// <summary>Who the coach stands beside while they shoot, and who is being taken aside.</summary>
        Actor with, aside;
        float asideAt = -9;
        string push = "";
        float spent;                        // what pushing has taken out of their legs, in metres a second
        readonly Queue<(float time, string json)> later = new Queue<(float, string)>();
        readonly Rng rng;
        Scene scene = Scene.Talk;
        DrillSpec drill;
        int index = -1, run, shotsFrom, repsSaid;
        float clock, sent = -9, squeakAt;
        bool framed;

        public PracticeScene(Show show, MatchSpec spec, Skeleton body)
        {
            this.show = show;
            drills = spec.practice.drills;
            rng = new Rng(spec.seed + 77);
            foreach (var s in show.Sim.Sides) foreach (var a in s.Roster) { squad.Add(show.ActorOf(a)); used[a] = 0; }
            show.Sideline.Practice = true;
            staff.AddRange(show.Sideline.Staff(0).Take(3));
            stills = new Stills(body);
            show.Camera.View = Views.Coach;
            show.Started = true;
            show.Outbox.Clear();
            // An older build of the match knows nothing of this and stays silent, which is how the page can tell.
            show.Outbox.Enqueue(new Json().Open().Add("type", "practice").Add("drills", drills.Length).Add("calls", true).Close().ToString());
            Gather(false);
        }

        public static bool Wanted(MatchSpec spec) => spec.practice != null && spec.practice.drills != null && spec.practice.drills.Length > 0;

        Actor Coach => show.Sideline.Coaches[0];
        Gesturer Hands(Actor a) { if (!hands.TryGetValue(a, out var g)) hands[a] = g = new Gesturer(); return g; }

        static void Put(Actor a, Vector2 at, float yaw)
        {
            a.Walk = a.Walk ?? new Walker();
            var w = a.Walk;
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Top = 1.6f;
            w.Via.Clear();
            a.Body.Restart();
        }

        void Move(Actor a, float dt, List<Actor> into, Vector3? look, bool rests = true)
        {
            if (rests && a.Walk.There) Gesturer.Rest(a.Body, clock, a.Player == null ? 2 : a.Player.Spec.number + a.Player.Team.Index * 5);
            Hands(a).Apply(a.Body, clock);
            a.Body.LookAt = look;
            a.Walk.Update(a.Body, clock, dt);
            a.Near = true;
            into.Add(a);
        }

        // ---- everybody in ------------------------------------------------------------

        /// <summary>A horseshoe in front of the coach, taller men behind.</summary>
        void Gather(bool walkIn)
        {
            scene = Scene.Talk;
            framed = false;
            show.Stage.Ball = new Vector3(0, -5, 0);
            Put(Coach, new Vector2(0, -0.9f), 0);
            var order = squad.OrderBy(a => a.Player.HeightFt).ToList();
            int front = Math.Min(6, order.Count / 2);
            for (int i = 0; i < order.Count; i++)
            {
                bool first = i < front;
                int n = first ? front : order.Count - front, k = first ? i : i - front;
                float angle = (n < 2 ? 0 : k / (n - 1f) - 0.5f) * (first ? 1.75f : 2.05f), r = first ? 2.35f : 3.35f;
                Vector2 dir = new Vector2(MathF.Sin(angle), MathF.Cos(angle)), at = new Vector2(0, -0.9f) + dir * r;
                Put(order[i], walkIn ? at + dir * (1.6f + 0.25f * (i % 4)) : at, MathF.Atan2(-dir.X, -dir.Y));
                order[i].Walk.Goal = at;
                order[i].Walk.Top = 1.5f + 0.2f * (i % 3);
            }
            // The assistants stand behind the coach's shoulders, a step out.
            for (int i = 0; i < staff.Count; i++)
            {
                var at = new Vector2(i == 0 ? 1.55f : i == 1 ? -1.65f : 2.5f, i == 2 ? -0.9f : -1.45f);
                Put(staff[i], at, MathF.Atan2(-at.X * 0.4f, 2.4f));
            }
            aside = with = null;
            Hands(Coach).Do(Gesture.Palms, clock + 0.8f, 2.4f);
            cuts = 0;
            next = -1;
        }

        int cuts;
        float next = -1;
        Actor heard;                        // who the last word was for

        void Talk(float dt, List<Actor> into, Eye eye)
        {
            Vector3 him = Coach.Body.World, face = him + new Vector3(0, 1.62f, 0);
            foreach (var a in squad) Move(a, dt, into, face);
            // Whoever has the picture to himself looks at the players in front of him, not past the camera.
            int on = (cuts + 5) % 6;
            foreach (var a in staff) Move(a, dt, into, on == 3 && a == staff[0] ? new Vector3(0.2f, 1.6f, 1.9f) : face);
            var to = heard != null ? heard.Body.World : squad[(int)(clock / 4) % squad.Count].Body.World;
            if (!Hands(Coach).Busy(clock)) Gesturer.Speak(Coach.Body, 0.45f);
            Move(Coach, dt, into, on % 2 == 0 ? new Vector3(Math.Max(0.3f, Math.Min(1.6f, to.X)), 1.6f, 1.6f) : new Vector3(to.X, 1.6f, to.Z), false);
            if (clock < next) return;
            // One still picture after another, and every second one is the coach.
            int n = cuts++ % 6;
            next = clock + (n % 2 == 0 ? 3.6f : 3);
            if (heard != null && n == 1) stills.Portrait(eye, heard, 1.7f, 33);
            else if (n % 2 == 0) stills.Portrait(eye, Coach, 1.5f, 31);
            else if (n == 1) stills.Group(eye, squad.OrderByDescending(a => a.Walk.Goal.Y - MathF.Abs(a.Walk.Goal.X)).Take(3).ToList(), 2.7f, 40);
            else if (n == 3 && staff.Count > 0) stills.Portrait(eye, staff[0], 1.8f, 36, -1);
            else eye.Set(new Vector3(2.4f, 1.95f, -3.7f), new Vector3(-0.35f, 1.25f, 1.1f), 52);
        }

        // ---- shooting ------------------------------------------------------------------

        /// <summary>Good shooters hit about seven in ten with nobody on them, poor ones about four.</summary>
        static float Open(Agent a) => M.Clamp(0.16f + 0.55f * a.Skill(Math.Max(a.Rt.three, a.Rt.mid - 4)), 0.2f, 0.85f);

        /// <summary>Whether this one drops, decided as he sets up for it. Counted once the next one starts.</summary>
        bool Drops(Agent a, int turn)
        {
            if (shot.TryGetValue(a, out var last) && last.turn == turn) return last.good;
            if (last.turn != turn && shot.ContainsKey(a)) Count(a, last.good);
            bool good = rng.Chance(Coached(a));
            shot[a] = (turn, good);
            return good;
        }

        /// <summary>With the coach beside him he hits more, most of all for the first few. An assistant helps a little.</summary>
        float Coached(Agent a)
        {
            float more = 0;
            if (with != null && with.Player == a) more = !worked.TryGetValue(a, out var w) || w.tried < 4 ? 0.24f : 0.08f;
            else if (helped.ContainsValue(a)) more = 0.05f;
            return Math.Min(0.92f, Open(a) + more);
        }
        readonly Dictionary<Actor, Agent> helped = new Dictionary<Actor, Agent>();

        void Count(Agent a, bool good)
        {
            shots.TryGetValue(a, out var s);
            if (s.tried >= drill.reps) return;
            if (with != null && with.Player == a) { worked.TryGetValue(a, out var w); worked[a] = (w.made + (good ? 1 : 0), w.tried + 1); }
            shots[a] = (s.made + (good ? 1 : 0), s.tried + 1);
            show.Sounds.Add(good ? Sound.Swish : Sound.Rim);
        }

        void Shooting(float dt, List<Actor> into, Eye eye)
        {
            show.Cutscenes.Drops = Drops;
            show.Cutscenes.WarmUp(dt, into, eye);
            // The assistants work with whoever needs it most, one at a time.
            foreach (var helper in staff)
            {
                if (!helped.TryGetValue(helper, out var a) || with != null && with.Player == a || shots.TryGetValue(a, out var had) && had.tried >= drill.reps)
                {
                    a = shot.Keys.Where(x => !helped.ContainsValue(x) && (with == null || with.Player != x) && (!shots.TryGetValue(x, out var t) || t.tried < drill.reps)).OrderBy(Open).FirstOrDefault();
                    if (a != null) helped[helper] = a; else helped.Remove(helper);
                }
                if (a != null) Beside(helper, show.ActorOf(a));
                Move(helper, dt, into, a != null ? show.ActorOf(a).Body.Chest : (Vector3?)null);
            }
            if (with != null)
            {
                Beside(Coach, with);
                if (Coach.Walk.There && !Hands(Coach).Busy(clock)) Hands(Coach).Do((int)(clock / 5) % 3 == 0 ? Gesture.Clap : (int)(clock / 5) % 3 == 1 ? Gesture.Up : Gesture.Palms, clock + 0.7f, 2.2f);
            }
            else if (Coach.Walk.There && !Hands(Coach).Busy(clock)) Hands(Coach).Do(Gesture.Arms, clock + 1.5f, 3);
            Move(Coach, dt, into, with != null ? with.Body.Chest : new Vector3(-9, 1.7f, 0));
            if (show.Camera.View == Views.Coach && with != null) Working(eye);
            else View(eye, -9);
            if (shot.Count > 0 && shot.Keys.All(a => shots.TryGetValue(a, out var s) && s.tried >= drill.reps)) Finish();
        }

        /// <summary>Half a step behind his shooting shoulder, on the side away from the basket.</summary>
        static void Beside(Actor who, Actor man)
        {
            Vector2 at = man.Walk.At, rim = new Vector2(MathF.Sign(at.X) * 12.6f, 0), to = Vector2.Normalize(rim - at), side = new Vector2(-to.Y, to.X) * (at.Y > 0 ? 1 : -1);
            Vector2 goal = at - to * 0.25f + side * 1.25f;
            if (Vector2.Distance(who.Walk.Goal, goal) > 0.5f) { who.Walk.Goal = goal; who.Walk.Top = 3.2f; }
            who.Walk.Face = MathF.Atan2(at.X - who.Walk.At.X, at.Y - who.Walk.At.Y) * 1;
        }

        /// <summary>The coach and his man in one still picture, from in front of them. It cuts to the other side now and then.</summary>
        void Working(Eye eye)
        {
            // The warm-up has its own camera and moves it every time, so this one is put back.
            if (clock < next) { eye.Set(still.At, still.Look, still.Fov); return; }
            cuts++;
            next = clock + 5;
            Vector2 at = with.Walk.At, to = Vector2.Normalize(new Vector2(MathF.Sign(at.X) * 12.6f, 0) - at), side = new Vector2(-to.Y, to.X) * (at.Y > 0 ? 1 : -1);
            Vector2 mid = at + side * 0.6f, from = cuts % 2 == 0 ? mid + to * 3.1f + side * 1.0f : mid - to * 2.9f - side * 1.3f;
            eye.Set(new Vector3(from.X, 1.75f, from.Y), new Vector3(mid.X, 1.55f, mid.Y), cuts % 2 == 0 ? 42 : 50);
            still.Set(eye.At, eye.Look, eye.Fov);
        }
        readonly Eye still = new Eye();

        /// <summary>The wide views, for scenes with no ball in play to follow.</summary>
        void View(Eye eye, float x)
        {
            switch (show.Camera.View)
            {
                case Views.Broadcast: eye.Set(new Vector3(0, 8.7f, -21.5f), new Vector3(0, 0.6f, 0.4f), 38); break;
                case Views.Top: eye.Set(new Vector3(0, 18.5f, -7.5f), new Vector3(0, 0, -0.3f), 62); break;
                case Views.Baseline: eye.Set(new Vector3(-17.0f, 3.3f, -5.4f), new Vector3(x + 2, 1.3f, 0), 44); break;
            }
        }

        // ---- running -------------------------------------------------------------------

        void LineUp()
        {
            for (int i = 0; i < runners.Count; i++)
            {
                var r = runners[i];
                r.Turned = r.Home = false;
                // Many of them go in two waves, every other lane first, so nobody runs on his neighbour's heels.
                // The second wave's whole track lies a step further back, so it is just as long.
                r.Began = clock + 1.2f + r.Late;
                var a = r.Who.Player;
                // Legs go with every run, sooner for those with little in them.
                r.Top = M.Clamp(4.6f + 2.5f * M.R(a.Rt.speed) - run * (0.62f - 0.5f * M.R(a.Rt.stamina)) - Math.Max(0, 80 - a.Energy) * 0.02f + rng.Gauss() * 0.12f - spent + Pushed, 3.6f, 7);
                Put(r.Who, new Vector2(-Far - r.Set, r.Lane), MathF.PI / 2);
            }
        }

        /// <summary>Pushed they run faster now and have less for the next one. Eased it is the other way round.</summary>
        float Pushed => push == "push" ? 0.42f : push == "ease" ? -0.34f : 0;
        void Pay() => spent = M.Clamp(spent + (push == "push" ? 0.30f : push == "ease" ? -0.26f : 0), -0.4f, 1.2f);

        void Running(float dt, List<Actor> into, Eye eye)
        {
            bool all = true;
            float lead = -Far;
            foreach (var r in runners)
            {
                var w = r.Who.Walk;
                float t = clock - r.Began;
                if (t > 0 && !r.Home)
                {
                    w.Top = r.Top;
                    w.Goal = new Vector2((r.Turned ? -Far : Far) - r.Set, r.Lane);
                    w.Face = r.Turned ? -MathF.PI / 2 : MathF.PI / 2;
                    if (!r.Turned && w.At.X > Far - r.Set - 0.5f) r.Turned = true;
                    else if (r.Turned && w.At.X < -Far - r.Set + 0.7f) Arrive(r, t);
                }
                if (r.Home) { w.Face = MathF.PI / 2; Hands(r.Who).Apply(r.Who.Body, clock); }
                all &= r.Home;
                lead = r.Turned ? lead : Math.Max(lead, w.At.X);
                Move(r.Who, dt, into, new Vector3(w.At.X + (r.Turned && !r.Home ? -4 : 4), 1.5f, r.Lane));
            }
            Coach.Walk.Goal = new Vector2(Math.Max(-7, Math.Min(3, runners[0].Who.Walk.At.X)), -8.3f);
            Coach.Walk.Face = 0;
            if (!Hands(Coach).Busy(clock)) Hands(Coach).Do(push == "push" ? Gesture.Drive : push == "ease" ? Gesture.Palms : Gesture.Clap, clock + 1, 2.2f);
            // One assistant at each end, calling the turn and the finish.
            for (int i = 0; i < staff.Count; i++)
            {
                staff[i].Walk.Goal = new Vector2(i == 0 ? Far + 0.9f : -Far - 1.0f, i == 2 ? 3 : -7.9f);
                staff[i].Walk.Face = i == 0 ? -MathF.PI / 2 : MathF.PI / 2;
                if (!Hands(staff[i]).Busy(clock)) Hands(staff[i]).Do(i % 2 == 0 ? Gesture.Clap : Gesture.Up, clock + 0.8f + i, 1.8f);
                Move(staff[i], dt, into, runners[runners.Count / 2].Who.Body.Chest);
            }
            Move(Coach, dt, into, runners[runners.Count / 2].Who.Body.Chest);
            float mid = runners.Average(r => r.Who.Walk.At.X);
            if (show.Camera.View == Views.Broadcast || show.Camera.View == Views.Top) View(eye, mid);
            else if (show.Camera.View == Views.Coach)
            {
                // Behind the coach, who walks along with them.
                Vector3 him = Coach.Body.World, stand = new Vector3(him.X - 0.55f, 2.12f, him.Z - 2.35f);
                eye.Ease(stand, new Vector3(him.X + Math.Max(-3.2f, Math.Min(3.2f, (mid - him.X) * 0.6f)), 1.2f, stand.Z + 9), 50, 5, dt, !framed);
            }
            else eye.Ease(new Vector3(mid * 0.55f - 2.5f, 2.1f, -10.2f), new Vector3(mid * 0.9f, 1.1f, 0.5f), 54, 2.2f, dt, !framed);
            framed = true;
            if (!all) { restAt = clock; return; }
            if (run + 1 >= drill.reps) { if (clock > restAt + 1.5f) Finish(); return; }
            if (clock > restAt + Rest) { Pay(); run++; show.Sounds.Add(Sound.Whistle); LineUp(); show.Dip(); }
        }
        float restAt;

        void Arrive(Runner r, float t)
        {
            r.Home = true;
            r.Best = Math.Min(r.Best, t);
            if (t <= Limit) r.InTime++;
        }

        // ---- five on five, and one on one --------------------------------------------------

        Line Now(Agent a)
        {
            var b = a.Box;
            return new Line { Pts = b.pts, Fgm = b.fgm, Fga = b.fga, Reb = b.oreb + b.dreb, Oreb = b.oreb, Ast = b.ast, Stl = b.stl, Blk = b.blk, To = b.to };
        }

        /// <summary>Whoever has played least so far. The first group starts together.</summary>
        List<Agent> Five(Side s)
        {
            var five = s.Roster.Select((a, i) => (a, i)).OrderBy(x => used[x.a]).ThenBy(x => x.i).Take(5).Select(x => x.a).ToList();
            foreach (var a in five) used[a]++;
            return five;
        }

        void StepSim()
        {
            var sim = show.Sim;
            sim.Step(Tick);
            show.Tape.Record(sim);
            if (sim.Reps.Count == repsSaid && sim.Time - sent < 0.5f) return;
            repsSaid = sim.Reps.Count;
            sent = sim.Time;
            later.Enqueue((sim.Time, Score(false)));
        }

        void Live(float dt, float real, List<Actor> into, Eye eye)
        {
            var sim = show.Sim;
            var tape = show.Tape;
            while (tape.End < show.Play + Ahead + dt && sim.Phase != Phase.Break) StepSim();
            show.Play = Math.Min(show.Play + dt, tape.End);
            while (later.Count > 0 && later.Peek().time <= show.Play + 0.001f) show.Outbox.Enqueue(later.Dequeue().json);
            var f = tape[tape.IndexAt(show.Play)];
            float step = dt > 0 ? Math.Min(dt, 0.1f) : 0.0001f, attack = (f.Offense == 0 ? 1 : -1) * (f.Q <= 2 ? 1 : -1);
            show.Stage.Update(tape, show.Play, step);
            for (int i = 0; i < 10; i++)
            {
                var a = show.ActorOf(f.Agents[i].Who);
                a.Near = true;
                into.Add(a);
            }
            show.Sideline.Update(show.Play, step, show.Stage.Ball, f.Offense, into, show.Camera.View != Views.Broadcast && show.Camera.View != Views.Top);
            // One coach runs a practice.
            into.Remove(show.Sideline.Coaches[1]);
            Around(real, into);
            foreach (var n in show.Nets) n.Step(step, show.Stage.Ball);
            Listen(f);
            // Whoever is taken aside gets two still pictures: the coach's face, then his own.
            float ago = clock - asideAt;
            if (aside != null && ago < 3.4f)
            {
                var on = ago < 1.9f ? Coach : aside;
                Vector3 at = on.Body.World;
                if (!framed || on != seen)
                {
                    framed = true;
                    seen = on;
                    on.Walk.At = new Vector2(at.X, at.Z);
                    on.Walk.Yaw = on.Body.Yaw;
                    stills.Single(eye, on, on == Coach ? 1.5f : 1.9f, 34, into);
                }
                else { eye.At += at - seenAt; eye.Look += at - seenAt; }
                seenAt = at;
            }
            else
            {
                if (aside != null) { aside = null; show.Camera.Cut(); }
                show.Camera.Live(eye, show.Stage, show.Sideline, f, attack, Math.Max(real, dt * 0.6f), 0);
            }
            if (show.Play >= tape.End - 0.001f && sim.Phase == Phase.Break) Finish();
        }

        Actor seen;
        Vector3 seenAt;

        /// <summary>The assistants stay grounded at fixed coaching spots near half-court rather than running up and down the sideline.</summary>
        void Around(float real, List<Actor> into)
        {
            for (int i = 0; i < staff.Count; i++)
            {
                var a = staff[i];
                into.Remove(a);
                var spot = new Vector2(i == 0 ? 3.2f : i == 1 ? -3.2f : 0.0f, i == 2 ? 8.5f : -8.5f);
                if (a.Walk == null) Put(a, spot, i == 2 ? MathF.PI : 0);
                a.Walk.Goal = spot;
                a.Walk.Top = 0.9f;
                a.Walk.Face = MathF.Atan2(show.Stage.Ball.X - a.Walk.At.X, show.Stage.Ball.Z - a.Walk.At.Y);
                if (!Hands(a).Busy(clock) && (int)(clock / 4 + i * 1.7f) % 4 == 0) Hands(a).Do(i % 2 == 0 ? Gesture.Point : Gesture.Clap, clock, 1.5f, show.Stage.Ball);
                Move(a, real, into, show.Stage.Ball);
            }
        }

        void Listen(Frame f)
        {
            show.Hear();
            if (show.Play < squeakAt || f.Phase != Phase.Live) return;
            squeakAt = show.Play + 0.35f + (show.Play * 7919 % 1) * 1.1f;
            show.Sounds.Add(Sound.Squeak);
        }

        // ---- starting and stopping ------------------------------------------------------------

        void Begin(int i)
        {
            if (i < 0 || i >= drills.Length) return;
            index = i;
            drill = drills[i];
            show.Dip();
            show.Camera.Cut();
            show.Sounds.Add(Sound.Whistle);
            framed = false;
            sent = -9;
            next = -1;
            with = aside = heard = null;
            push = "";
            spent = 0;
            worked.Clear();
            helped.Clear();
            show.Stage.Ball = new Vector3(0, -5, 0);
            for (int k = 0; k < staff.Count; k++) Put(staff[k], new Vector2(k == 0 ? 3.4f : k == 1 ? -4.2f : 6.5f, k == 1 ? 8.5f : -8.6f), k == 1 ? MathF.PI : 0);
            switch (drill.kind)
            {
                case "shooting":
                    scene = Scene.Shooting;
                    shots.Clear();
                    shot.Clear();
                    show.Cutscenes.Again();
                    Put(Coach, new Vector2(-6.4f, -4.9f), -0.35f);
                    break;
                case "sprints":
                    scene = Scene.Running;
                    run = 0;
                    runners.Clear();
                    for (int k = 0; k < squad.Count; k++) runners.Add(new Runner { Who = squad[k], Lane = -6.6f + 13.2f * k / Math.Max(1, squad.Count - 1), Late = squad.Count > 8 && k % 2 == 1 ? 1.3f : 0, Set = squad.Count > 8 && k % 2 == 1 ? 1.1f : 0 });
                    Put(Coach, new Vector2(-7, -8.3f), 0);
                    LineUp();
                    break;
                default:
                    scene = Scene.Live;
                    foreach (var a in squad) before[a.Player] = Now(a.Player);
                    shotsFrom = show.Sim.Shots.Count;
                    repsSaid = 0;
                    later.Clear();
                    show.Sim.Setting = drill.kind == "ones" ? 3.6f : 1.8f;
                    show.Sim.BeginDrill(drill, Five(show.Sim.Sides[0]), Five(show.Sim.Sides[1]));
                    show.Tape.Clear();
                    show.Tape.Record(show.Sim);
                    StepSim();
                    show.Play = show.Tape.Start + 0.01f;
                    show.Stage.Cut();
                    show.Sideline.Place();
                    break;
            }
        }

        /// <summary>What happened so far, for the page to grade.</summary>
        string Score(bool done)
        {
            var j = new Json().Open().Add("type", "drill").Add("index", index).Add("kind", drill.kind).Add("done", done);
            if (drill.kind == "shooting")
            {
                j.Add("of", drill.reps).Open("players");
                foreach (var kv in shots) j.List(kv.Key.Spec.id).Add(null, kv.Value.made).Add(null, kv.Value.tried).End();
                j.Close().Add("with", with?.Player.Spec.id).Open("worked");
                foreach (var kv in worked) j.List(kv.Key.Spec.id).Add(null, kv.Value.made).Add(null, kv.Value.tried).End();
                j.Close().Open("helped");
                foreach (var kv in helped) j.Add(kv.Key.Name, kv.Value.Spec.id);
                return j.Close().Close().ToString();
            }
            if (drill.kind == "sprints")
            {
                j.Add("rep", run + 1).Add("of", drill.reps).Add("push", push).Open("players");
                foreach (var r in runners) j.List(r.Who.Player.Spec.id).Add(null, r.InTime).Add(null, run + (r.Home ? 1 : 0)).Add(null, r.Best).End();
                return j.Close().Close().ToString();
            }
            var sim = show.Sim;
            j.Add("rep", sim.Reps.Count).Add("of", drill.reps).Add("clock", sim.Clock).Add("told", sim.Told).Add("one", sim.One?.Spec.id).Add("other", sim.Other?.Spec.id).List("score").Add(null, sim.Sides[0].Score).Add(null, sim.Sides[1].Score).End().List("reps");
            foreach (var r in sim.Reps) j.Open().Add("side", r.Side).Add("points", r.Points).Add("by", r.By?.Spec.id).Add("on", r.On?.Spec.id).Add("lost", r.Lost).Add("fouled", r.Fouled).Add("call", r.Call).Close();
            j.End().List("sides");
            foreach (var s in sim.Sides)
            {
                j.Open();
                foreach (var zone in new[] { "rim", "mid", "three" })
                {
                    var taken = sim.Shots.Skip(shotsFrom).Where(x => x.side == s.Index && x.zone == zone).ToList();
                    j.List(zone).Add(null, taken.Count(x => x.made)).Add(null, taken.Count).End();
                }
                Line sum = default;
                foreach (var a in s.Roster) { var d = Since(a); sum.Ast += d.Ast; sum.To += d.To; sum.Oreb += d.Oreb; }
                j.Add("ast", sum.Ast).Add("to", sum.To).Add("oreb", sum.Oreb).Close();
            }
            j.End().Open("box");
            foreach (var a in squad)
            {
                if (used[a.Player] == 0) continue;
                var d = Since(a.Player);
                j.List(a.Player.Spec.id);
                foreach (int v in new[] { d.Pts, d.Fgm, d.Fga, d.Reb, d.Ast, d.Stl, d.Blk, d.To }) j.Add(null, v);
                j.End();
            }
            j.Close().List("floor");
            foreach (var a in sim.Floor) j.Add(null, a.Spec.id);
            return j.End().Close().ToString();
        }

        Line Since(Agent a)
        {
            Line n = Now(a), b = before[a];
            return new Line { Pts = n.Pts - b.Pts, Fgm = n.Fgm - b.Fgm, Fga = n.Fga - b.Fga, Reb = n.Reb - b.Reb, Oreb = n.Oreb - b.Oreb, Ast = n.Ast - b.Ast, Stl = n.Stl - b.Stl, Blk = n.Blk - b.Blk, To = n.To - b.To };
        }

        void Finish()
        {
            later.Clear();
            show.Outbox.Enqueue(Score(true));
            show.Sounds.Add(Sound.Whistle);
            show.Cutscenes.Drops = null;
            show.Dip();
            Gather(true);
        }

        /// <summary>The whistle. Whatever has been done by now is what the drill is judged on.</summary>
        void Whistle()
        {
            if (scene == Scene.Talk) return;
            if (scene == Scene.Live)
            {
                if (show.Sim.Phase != Phase.Break) show.Sim.EndDrill();
                show.Tape.Record(show.Sim);
                show.Play = show.Tape.End;
            }
            Finish();
        }

        /// <summary>Runs the rest of the drill without pictures.</summary>
        void PlayOut()
        {
            switch (scene)
            {
                case Scene.Talk: return;
                case Scene.Shooting:
                    foreach (var side in show.Sim.Sides)
                        foreach (var a in side.Roster.Take(Cutscenes.Shooting))
                            for (int n = shots.TryGetValue(a, out var s) ? s.tried : 0; n < drill.reps; n++) Count(a, rng.Chance(Coached(a)));
                    show.Sounds.Clear();
                    break;
                case Scene.Running:
                    for (; run < drill.reps; run++)
                    {
                        // Two lengths, plus what getting going, turning and pulling up cost.
                        foreach (var r in runners) if (!r.Home) Arrive(r, 4 * Far / r.Top + 0.42f * r.Top);
                        if (run + 1 >= drill.reps) break;
                        Pay();
                        int now = ++run;
                        LineUp();
                        run = now - 1;
                    }
                    break;
                default:
                    for (int guard = 0; guard < 20000 && show.Sim.Phase != Phase.Break; guard++) StepSim();
                    show.Play = show.Tape.End;
                    break;
            }
            Finish();
        }

        public Reply Command(string name, string a, string b, string c = "")
        {
            switch (name)
            {
                case "drill": Begin(int.Parse(a)); break;
                case "whistle": Whistle(); break;
                case "skip": PlayOut(); break;
                case "pause": show.Paused = a == "1"; break;
                case "speed": show.Speed = Math.Max(0.25f, Math.Min(8, float.Parse(a, System.Globalization.CultureInfo.InvariantCulture))); break;
                case "camera": show.Camera.View = a; show.Camera.Cut(); framed = false; break;
                case "speak":
                    // A word with one man, or with everybody. "1" when it was the right one.
                    var who = squad.Find(x => x.Player.Spec.id == a);
                    heard = who;
                    cuts = 0;
                    next = -1;
                    Hands(Coach).Do(who != null ? Gesture.Point : Gesture.Clap, clock, 1.8f, who?.Body.World ?? Vector3.Zero);
                    foreach (var x in who != null ? new List<Actor> { who } : squad)
                        Hands(x).Do(b == "1" ? Gesture.Clap : b == "0" ? Gesture.Hands : Gesture.None, clock + 0.9f + 0.05f * (x.Player.Spec.number % 7), 1.7f);
                    break;
                case "tell":
                    // A play, a coverage or how to guard, run from this moment on.
                    if (scene != Scene.Live) break;
                    show.Sim.Tell(a, b);
                    show.Sideline.Signal(0, a == "auto" ? Gesture.Palms : a == "crowd" || a == "three" ? Gesture.Up : a == "low" || a == "post" ? Gesture.Drive : Gesture.Point, show.Play, 1.8f, show.Stage.Ball);
                    show.Outbox.Enqueue(Score(false));
                    break;
                case "work":
                    // The coach goes over to one shooter.
                    if (scene != Scene.Shooting) break;
                    with = squad.Find(x => x.Player.Spec.id == a && shot.ContainsKey(x.Player));
                    next = -1;
                    if (with != null && MathF.Sign(Coach.Walk.At.X) != MathF.Sign(with.Walk.At.X)) Put(Coach, new Vector2(with.Walk.At.X * 0.7f, -4.9f), 0);
                    show.Outbox.Enqueue(Score(false));
                    break;
                case "push":
                    if (scene != Scene.Running) break;
                    float was = Pushed;
                    push = a == "push" || a == "ease" ? a : "";
                    foreach (var x in runners) x.Top = M.Clamp(x.Top + Pushed - was, 3.6f, 7);
                    Hands(Coach).Do(push == "push" ? Gesture.Drive : Gesture.Palms, clock, 1.8f);
                    show.Outbox.Enqueue(Score(false));
                    break;
                case "teach":
                    // One man, there and then. "1" when it was what he needed.
                    var man = squad.Find(x => x.Player.Spec.id == a);
                    if (scene != Scene.Live || man == null) break;
                    show.Sim.Teach(a, b == "1");
                    aside = man;
                    asideAt = clock;
                    framed = false;
                    show.Sideline.Signal(0, c == "hard" ? Gesture.Jab : Gesture.Palms, show.Play, 2.2f, man.Body.Chest);
                    break;
                case "shout":
                    if (scene != Scene.Live) { Hands(Coach).Do(a == "calm" ? Gesture.Palms : Gesture.Clap, clock, 1.8f); return new Reply { ok = true, message = "They hear you." }; }
                    var r = show.Sim.Shout(a);
                    if (r.ok) show.Sideline.Signal(0, a == "calm" ? Gesture.Palms : a == "demand" ? Gesture.Hands : Gesture.Clap, show.Play, 1.8f);
                    return r;
            }
            return new Reply { ok = true };
        }

        public void Update(float real, List<Actor> into, Eye eye)
        {
            float dt = show.Paused ? 0 : real * show.Speed;
            if (scene == Scene.Live) { clock += real; Live(dt, real, into, eye); return; }
            if (scene == Scene.Talk) { clock += real; Talk(real, into, eye); return; }
            // Bodies are moved in short steps, however fast the drill is played.
            float left = Math.Max(dt, 0.0001f);
            while (left > 0 && scene != Scene.Talk)
            {
                float step = Math.Min(left, 0.05f);
                left -= step;
                clock += step;
                into.Clear();
                show.Props.Clear();
                if (scene == Scene.Shooting) Shooting(step, into, eye); else Running(step, into, eye);
            }
            if (scene != Scene.Talk && clock - sent > 0.5f) { sent = clock; show.Outbox.Enqueue(Score(false)); }
            if (scene == Scene.Talk) { into.Clear(); show.Props.Clear(); Talk(0.0001f, into, eye); }
        }
    }
}
