using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The coach and the team behind closed doors: before the game, at the half and after the horn. A few short shots of the
    /// room first, then the coach comes in and has the floor, seen by one still camera after another: how they walk, where they stop and what their hands do follows from what they say. Their staff stand to the sides and
    /// can be given the floor instead.
    /// </summary>
    public sealed class Speech
    {
        enum Beat { Scenes, Enter, Talk, Break, Leave, Done }
        sealed class Seat
        {
            public Actor Who;
            public LockerRoom.Stall Stall;
            public Gesturer Hands = new Gesturer();
            public float Lean, Pace = 1.5f, Nod = -9, NodSize, Up = -1;       // Up: when they got off the bench, below zero while sitting
            public int Job, Turn;
            /// <summary>On their feet by the locker instead of in the chair.</summary>
            public bool Stands;
            public Vector2 Spot;
        }
        sealed class Helper { public Actor Who; public Vector2 Spot; public float Next; public Gesturer Hands = new Gesturer(); }
        sealed class Shot { public float Length; public Action Begin; public Action<float, Eye> Look; }

        readonly Show show;
        readonly Letters letters;
        readonly MotionLibrary library;
        readonly Random rng = new Random(31);
        readonly List<Seat> seats = new List<Seat>();
        List<Agent> lockers;
        readonly List<Shot> shots = new List<Shot>();
        readonly Gesturer coachHands = new Gesturer(), aside = new Gesturer();
        readonly List<Helper> staff = new List<Helper>();
        /// <summary>Whoever has the floor: the head coach, or one of the staff.</summary>
        Actor coach, head;
        string tone = "calm";
        float force, forceTo, toneAt = -99, said = -99;
        int step;
        Beat beat = Beat.Done;
        Seat speaker, star, holds;
        float clock, all, coachMove, ballAt = -9;
        int shot;
        bool won;

        public LockerRoom Room { get; private set; }
        /// <summary>pre, half or post.</summary>
        public string Moment { get; private set; } = "";
        public bool Active => beat != Beat.Done;
        public bool Loud => Active && (beat == Beat.Scenes && (Moment == "pre" || Moment == "post" && won));
        public float Light => Moment == "post" && !won ? 0.62f : 0.92f;

        readonly Cuts cuts;
        readonly int skull;
        public Speech(Show show, MotionLibrary library, Letters letters, Skeleton body)
        {
            this.show = show;
            this.letters = letters;
            this.library = library;
            skull = body.Find("Head");
            // The card along the bottom covers the foot of the picture, so everyone sits a little high in it.
            cuts = new Cuts(() => coach.Body, () => speaker?.Who.Body, n => seats[n * 5 % seats.Count].Who.Body,
                () => new Cuts.View(new Vector3(0, 2.12f, -3.12f), new Vector3(0, 0.86f, 1.3f), 73),
                at => at.Z > LockerRoom.Near + 0.15f && new Vector2(at.X, at.Z).Length() < 3.35f);
        }
        /// <summary>Which picture is on.</summary>
        public string Picture => beat == Beat.Scenes ? "scene " + shot : cuts.On;

        // ---- on and off -----------------------------------------------------------

        public void Begin(string moment, bool victory)
        {
            var side = show.Sim.Sides[Math.Max(0, show.Sim.UserSide)];
            var squad = side.Five.Concat(side.Roster.Where(a => !side.Five.Contains(a)).OrderByDescending(a => a.Spec.targetMin)).ToList();
            // Everyone keeps the locker with his name on it all night, whoever is on the floor by then.
            if (Room == null) { Room = new LockerRoom(side.Spec, show.Sim.Sides[0].Spec, squad, letters); lockers = squad; }
            else squad = lockers;
            coach = head = show.Sideline.Coaches[side.Index];
            Moment = moment;
            won = victory;
            seats.Clear();
            for (int i = 0; i < squad.Count && i < Room.Stalls.Count; i++)
            {
                var s = new Seat { Who = show.ActorOf(squad[i]), Stall = Room.Stalls[i], Job = i, Lean = moment == "pre" ? 0.25f + 0.4f * (float)rng.NextDouble() : moment == "half" ? 0.5f + 0.4f * (float)rng.NextDouble() : won ? 0.3f : 0.8f + 0.3f * (float)rng.NextDouble() };
                if (s.Who.Walk == null) s.Who.Walk = new Walker();
                // Most of them sit. Before a game a few would rather stand; after a win nearly everyone does.
                s.Stands = moment == "post" ? won && i % 5 != 3 : moment == "pre" ? i == 5 || i == 6 || i > 9 : i == 6 || i == 11;
                s.Spot = Near(s, won && moment == "post");
                Place(s.Who, s.Stall.Seat, s.Stall.Yaw);
                seats.Add(s);
            }
            staff.Clear();
            var crew = show.Sideline.Staff(side.Index);
            for (int i = 0; i < crew.Count; i++)
            {
                var h = new Helper { Who = crew[i], Spot = Posts[i % Posts.Length] };
                if (h.Who.Walk == null) h.Who.Walk = new Walker();
                Place(h.Who, h.Spot, MathF.Atan2(-h.Spot.X, 0.6f - h.Spot.Y));
                staff.Add(h);
            }
            tone = "calm";
            force = forceTo = 0.3f;
            toneAt = said = -99;
            star = seats.Where(s => side.Five.Contains(s.Who.Player)).OrderByDescending(s => s.Who.Player.Spec.overall).First();
            speaker = holds = null;
            Place(coach, new Vector2(LockerRoom.Door.X, -4.3f), 0);
            shots.Clear();
            if (moment == "pre") Before();
            else if (moment == "half") AtHalf();
            else if (won) Party();
            else Quiet();
            beat = Beat.Scenes;
            shot = -1;
            all = 0;
            ballAt = -9;
            // Those who sit or stand in the room are already in their places before anybody looks in.
            if (moment != "half" && !(moment == "post" && won)) foreach (var s in seats) Settle(s);
            NextShot();
        }

        static void Place(Actor a, Vector2 at, float yaw)
        {
            var w = a.Walk;
            w.Leave(a.Body);
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Via.Clear();
            w.Snap = 1.7f;
            a.Body.Ground = 0;
            a.Body.World = new Vector3(at.X, 0, at.Y);
            a.Body.Yaw = yaw;
            a.Body.Restart();
        }

        /// <summary>The next shot of the room, or the coach at the door.</summary>
        public void NextShot()
        {
            if (beat != Beat.Scenes) return;
            clock = 0;
            show.Dip();
            if (++shot < shots.Count) { shots[shot].Begin?.Invoke(); return; }
            beat = Beat.Enter;
            foreach (var s in seats) Settle(s);
            // The staff are in their places when the coach comes in, so nobody walks through the picture.
            for (int i = 0; i < staff.Count; i++)
            {
                var h = staff[i];
                Place(h.Who, h.Spot, MathF.Atan2(-h.Spot.X, 1.6f - h.Spot.Y));
                h.Who.Walk.Goal = h.Spot;
                h.Next = all + 6;
            }
            Place(coach, new Vector2(LockerRoom.Door.X, -2.75f), -0.6f);
            coach.Walk.Goal = Stand;
            coach.Walk.Face = 0;
            coach.Walk.Top = 1.45f;
            cuts.Begin();
            Say("talk");
        }
        /// <summary>Where the coach begins, a little to one side so nobody in the middle is hidden.</summary>
        static readonly Vector2 Stand = new Vector2(0.75f, 0.1f);
        /// <summary>Where the staff stand: a step or two behind the coach, to both sides, so the players see all of them and the picture keeps its middle.</summary>
        static readonly Vector2[] Posts = { new Vector2(-1.55f, -0.10f), new Vector2(1.70f, -0.20f), new Vector2(-2.15f, -0.50f), new Vector2(2.30f, -0.62f), new Vector2(-2.65f, -1.05f) };

        /// <summary>They drift after the coach, each a moment later and only when it is worth a step.</summary>
        void Trail(int i)
        {
            var h = staff[i];
            if (all < h.Next || beat != Beat.Talk) return;
            h.Next = all + 1.1f + 1.6f * (float)rng.NextDouble();
            Vector2 at = coach.Walk.Goal, to = h.Spot + new Vector2(at.X * 0.25f, Math.Max(-0.2f, Math.Min(0.45f, (at.Y - 0.3f) * 0.5f)));
            // Nobody stands on anybody, or in front of the one who talks.
            if (Math.Abs(to.X) < 1.05f) to.X = to.X < 0 || to.X == 0 && h.Spot.X < 0 ? -1.05f : 1.05f;
            if (Vector2.Distance(to, h.Who.Walk.Goal) < 0.45f || Vector2.Distance(to, at) < 0.8f) return;
            h.Who.Walk.Goal = to;
            h.Who.Walk.Top = 0.85f + 0.2f * (float)rng.NextDouble();
        }

        /// <summary>A place on their feet by their own locker, and after a win a few steps in from it. No two stand the same way.</summary>
        Vector2 Near(Seat s, bool party)
        {
            Vector2 f = Ahead(s), across = new Vector2(f.Y, -f.X);
            return s.Stall.Seat + f * (party ? 0.84f + 0.42f * (s.Job / 2 % 2) + 0.16f * MathF.Sin(s.Job * 3.7f) : 0.56f) + across * (0.26f * MathF.Sin(s.Job * 5.3f + 1));
        }

        static Vector2 Ahead(Seat s) => new Vector2(MathF.Sin(s.Stall.Yaw), MathF.Cos(s.Stall.Yaw));

        /// <summary>In their chairs or on their feet, each by their own locker.</summary>
        void Settle(Seat s)
        {
            Vector2 wantAt = s.Stands ? s.Spot : s.Stall.Seat;
            Vector2 to = Stand - s.Spot;
            float wantYaw = s.Stands ? MathF.Atan2(to.X, to.Y) + 0.22f * MathF.Sin(s.Job * 2.9f) : s.Stall.Yaw;
            // Somebody already sitting in his own chair stays seated smoothly without restarting his pose.
            if (!s.Stands && s.Up < 0 && s.Who.Body.Sitting && Vector2.Distance(s.Who.Walk.At, wantAt) < 0.2f)
            {
                s.Who.Walk.At = s.Who.Walk.Goal = wantAt;
                s.Who.Walk.Yaw = s.Who.Walk.Face = wantYaw;
                return;
            }
            s.Up = s.Stands ? all : -1;
            Place(s.Who, wantAt, wantYaw);
        }

        void Say(string what) => show.Outbox.Enqueue(new Json().Open().Add("type", "room").Add("moment", Moment).Add("beat", what).Close().ToString());

        /// <summary>
        /// The talk is over. A win ends in the middle of the room with every hand up; before a game and at the half they get up
        /// and go to work; after a loss the coach just leaves them to it.
        /// </summary>
        public void End()
        {
            if (beat == Beat.Scenes) { shot = shots.Count; NextShot(); }
            if (beat != Beat.Talk && beat != Beat.Enter) return;
            clock = 0;
            speaker = null;
            var c = coach.Walk;
            c.Via.Clear();
            if (Moment == "post" && !won) { beat = Beat.Leave; c.Goal = new Vector2(LockerRoom.Door.X, -2.9f); c.Top = 1.25f; return; }
            if (Moment == "post") { beat = Beat.Break; foreach (var s in seats) if (s.Up < 0) s.Up = all; return; }
            beat = Beat.Leave;
            // Beside the door, not in front of it.
            c.Goal = new Vector2(0.65f, -2.15f);
            foreach (var h in staff) if (h.Who != coach) { h.Who.Walk.Via.Clear(); h.Who.Walk.Goal = h.Who.Walk.At; }
            c.Top = 1.5f;
            coachHands.Do(Gesture.Clap, all + 0.2f, 3.4f);
            // Not as one: some are up before the last word, some take a breath first.
            // Whoever sits by the door goes first, so they file out rather than cross each other.
            int turn = 0;
            foreach (var s in seats.OrderBy(s => Vector2.Distance(s.Who.Walk.At, LockerRoom.Door)))
                if (s.Up < 0) s.Up = all + 0.15f + 0.2f * turn++ + 0.15f * (float)rng.NextDouble();
        }
        public void Skip() => beat = Beat.Done;

        // ---- the shots ------------------------------------------------------------

        void Wide(float length, float drift) => shots.Add(new Shot
        {
            Length = length,
            Look = (t, eye) => eye.Set(new Vector3(-2.2f + drift * t, 1.95f - 0.05f * t, -3.0f + 0.03f * t), new Vector3(0.4f + 0.05f * t, 1.0f, 1.3f), 70)
        });

        void Close(Seat s, float length, float high, float fov = 34, float low = 0) => shots.Add(new Shot
        {
            Length = length,
            // Whoever it is about is in their chair by now, however soon the last shot was cut.
            Begin = () => { if (Moment != "post" || !won) { if (s.Up >= 0 || !s.Who.Body.Sitting) Place(s.Who, s.Stall.Seat, s.Stall.Yaw); s.Up = -1; } },
            Look = (t, eye) =>
            {
                Vector3 f = s.Who.Body.Forward, r = new Vector3(f.Z, 0, -f.X), head = s.Who.Body.Chest + new Vector3(0, 0.18f - low, 0);
                eye.Ease(new Vector3(s.Stall.Seat.X, high, s.Stall.Seat.Y) + f * (2.5f - 0.07f * t) + r * (0.8f - 0.05f * t), head, fov + 4, 6, 1 / 30f, t <= 0.1f);
            }
        });

        void Before()
        {
            Wide(3.6f, 0.13f);
            // Everybody gets himself ready his own way, and nobody says much.
            star.Lean = 1.5f;
            Close(star, 2.8f, 1.02f, 44, 0.42f);
            foreach (var how in new[] { Prep.Tape, Prep.Music, Prep.Loose })
            {
                var s = seats.FirstOrDefault(x => Ready(x) == how);
                if (s == null) continue;
                if (how == Prep.Loose) Upright(s, 2.6f);
                else Close(s, 2.8f, how == Prep.Tape ? 1.18f : 1.0f, 38, how == Prep.Tape ? 0.26f : 0.12f);
            }
        }

        /// <summary>One of them on his feet by his locker, head to knee.</summary>
        void Upright(Seat s, float length) => shots.Add(new Shot
        {
            Length = length,
            Begin = () => Settle(s),
            Look = (t, eye) =>
            {
                Vector3 f = s.Who.Body.Forward, r = new Vector3(f.Z, 0, -f.X), c = new Vector3(s.Spot.X, 1.28f, s.Spot.Y);
                eye.Set(c + f * (2.2f - 0.03f * t) + r * 0.8f + new Vector3(0, 0.1f, 0), c, 42);
            }
        });

        // ---- getting ready ----------------------------------------------------------

        enum Prep { Laces, Tape, Music, Ball, Socks, Quiet, Loose }

        /// <summary>What each of them does before a game: the same thing every night.</summary>
        Prep Ready(Seat s) => s == star && !s.Stands ? Prep.Laces : s.Stands ? Prep.Loose : (Prep)(1 + (s.Job + s.Who.Player.Spec.number) % 5);

        /// <summary>The hands and eyes of someone getting ready. Returns how far he leans over it.</summary>
        float Prepare(Seat s, Performer b)
        {
            Vector3 f = b.Forward, r = new Vector3(f.Z, 0, -f.X);
            float t = all + s.Job * 0.77f;
            switch (Ready(s))
            {
                case Prep.Laces:
                {
                    // Folded right down over one shoe, eyes on it, pulling them tight.
                    float pull = 0.045f * MathF.Max(0, MathF.Sin(all * 5));
                    Vector3 foot = b.Foot(!b.Lefty) + f * 0.09f + new Vector3(0, 0.07f + pull, 0);
                    b.Reach(!b.Lefty, foot + r * (0.05f + pull), 1);
                    b.Reach(b.Lefty, foot - r * (0.05f + pull), 1);
                    b.LookAt = foot;
                    return 1.5f;
                }
                case Prep.Tape:
                {
                    // Round and round the wrist of the other hand.
                    Vector3 wrist = b.Chest + f * 0.33f * b.Scale - r * 0.05f - new Vector3(0, 0.11f, 0);
                    float turn = t * 4.2f;
                    b.Shape(false, HandShape.Fist);
                    b.Reach(b.Lefty, wrist, 1);
                    b.Reach(!b.Lefty, wrist + r * 0.10f + new Vector3(0, 0.055f * MathF.Sin(turn), 0) + f * (0.02f + 0.055f * MathF.Cos(turn)), 1);
                    b.LookAt = wrist;
                    return 0.35f;
                }
                case Prep.Ball:
                {
                    // Turns it over in his hands and feels for the seams.
                    Vector3 at = Lap(b);
                    b.Reach(true, at + (b.Lefty ? -r : r) * 0.13f, 1);
                    b.Reach(false, at - (b.Lefty ? -r : r) * 0.13f, 1);
                    b.LookAt = at;
                    return 0.4f;
                }
                case Prep.Socks:
                {
                    // Up one shin with both hands, then the other.
                    bool right = (int)(t / 2.4f) % 2 == 0;
                    float up = 0.16f + 0.20f * Smooth(t % 2.4f / 1.5f);
                    Vector3 shin = b.Foot(right) + new Vector3(0, up, 0) + f * 0.02f;
                    b.Reach(!b.Lefty, shin + r * 0.07f, 1);
                    b.Reach(b.Lefty, shin - r * 0.07f, 1);
                    b.LookAt = shin;
                    return 1.35f;
                }
                default:
                {
                    // Elbows on the knees, hands together, eyes on one spot on the floor.
                    Vector3 mid = b.Chest + f * 0.34f * b.Scale - new Vector3(0, 0.25f, 0);
                    b.Reach(!b.Lefty, mid + r * 0.035f, 1);
                    b.Reach(b.Lefty, mid - r * 0.035f + new Vector3(0, 0.02f, 0), 1);
                    b.LookAt = b.World + f * 1.5f + new Vector3(0, 0.25f, 0);
                    return 0.85f;
                }
            }
        }

        static readonly string[] Loose = { "PrepShoulders", "PrepArms", "PrepSides", "PrepLegs", "PrepReach", "PrepSwing", "PrepKnees", "PrepHop", "PrepToes" };

        /// <summary>On his feet: one way of loosening up after another, the way people were recorded doing it.</summary>
        void Loosen(Seat s, Performer b, Walker w)
        {
            b.LookAt = null;
            if (!w.There || b.Busy(all)) return;
            w.Yaw = w.Face;
            w.Play(library, b, Loose[(s.Job * 4 + s.Turn++) % Loose.Length], all);
        }

        /// <summary>How somebody sits who is not busy with anything: the recording that goes with his mood, or nothing for the plain chair.</summary>
        string Way(Seat s, bool getting)
        {
            string Of(params string[] ways) => ways[s.Job % ways.Length];
            if (getting) return Ready(s) == Prep.Quiet ? Of("SeatPray", "SeatChin", "SeatRest", "SeatThink") : Ready(s) == Prep.Music ? Of("SeatEasy", "SeatLegs") : null;
            if (s == holds || s.Hands.Busy(all)) return null;
            if (s.Lean > 0.75f) return Of("SeatSad", "SeatSweat", "SeatThink", "SeatRest", "SeatPray", "SeatChin");
            if (s.Lean > 0.5f) return Of("SeatSweat", "SeatRest", "SeatLace", "SeatChinLap", "SeatChin", "SeatLegs");
            return Of("SeatLegs", "SeatEasy", "SeatChinLap", "SeatLean");
        }

        static float Bent(string way) => way == "SeatPray" ? 0.75f : way == "SeatChin" ? 0.5f : way == "SeatLegs" || way == "SeatEasy" ? 0.15f : 0;

        /// <summary>Headphones on: two cups and a band over the top.</summary>
        void Headphones(Performer b)
        {
            var turn = Quaternion.CreateFromAxisAngle(Vector3.UnitY, b.Yaw) * b.Pose.World[skull];
            Vector3 c = b.Joint(skull), black = new Vector3(0.018f);
            Vector3 P(float x, float y) => c + Vector3.Transform(new Vector3(x, y, 0.018f), turn) * b.Scale;
            for (int side = -1; side <= 1; side += 2) show.Props.Tube(P(side * 0.070f, 0.045f), P(side * 0.105f, 0.045f), 0.036f, black, 0.5f, 12);
            Vector3 last = P(-0.095f, 0.06f);
            for (int i = 1; i <= 8; i++)
            {
                float a = MathF.PI * i / 8;
                Vector3 p = P(-0.095f * MathF.Cos(a), 0.06f + 0.125f * MathF.Sin(a));
                show.Props.Tube(last, p, 0.010f, black, 0.4f, 6);
                last = p;
            }
        }

        void AtHalf()
        {
            // In through the door, one after another, and down onto the cushions.
            shots.Add(new Shot
            {
                Length = 4.4f,
                Begin = () =>
                {
                    for (int i = 0; i < seats.Count; i++)
                    {
                        var s = seats[i];
                        Vector2 seat = s.Stall.Seat, way = LockerRoom.Door - seat;
                        Vector2 from = i % 3 == 2 ? new Vector2(1.7f - 0.3f * i % 1.2f, -2.2f + 0.12f * i) : seat + Vector2.Normalize(way) * (1.0f + 0.22f * i);
                        Place(s.Who, from, MathF.Atan2(-way.X, -way.Y));
                        s.Up = all;
                        s.Who.Walk.Goal = seat + new Vector2(MathF.Sin(s.Stall.Yaw), MathF.Cos(s.Stall.Yaw)) * 0.32f;
                        s.Who.Walk.Face = s.Stall.Yaw;
                        s.Who.Walk.Top = 1.35f;
                    }
                },
                Look = (t, eye) => eye.Set(new Vector3(-2.3f, 1.75f, -2.95f + 0.04f * t), new Vector3(0.6f - 0.1f * t, 1.0f, 1.1f), 71)
            });
            star.Lean = 0.95f;
            Close(star, 2.8f, 0.95f);
        }

        void Party()
        {
            shots.Add(new Shot
            {
                Length = 4.6f,
                Begin = () =>
                {
                    for (int i = 0; i < seats.Count; i++)
                    {
                        float g = i * 2.4f, r = seats[i] == star ? 0 : 0.70f + 0.062f * i; // inside the ring the staff stand in
                        Vector2 at = new Vector2(MathF.Sin(g), MathF.Cos(g)) * r + new Vector2(0, 0.4f);
                        seats[i].Up = all;
                        Place(seats[i].Who, at, r == 0 ? MathF.PI : MathF.Atan2(-at.X, 0.4f - at.Y));
                    }
                },
                Look = (t, eye) => eye.Set(new Vector3(-2.4f + 0.3f * t, 1.75f + 0.05f * MathF.Sin(t * 5), -2.9f), new Vector3(0.1f, 1.25f, 0.5f), 70)
            });
            Close(star, 2.4f, 1.5f, 40);
            shots[1].Look = (t, eye) => eye.Set(new Vector3(1.75f - 0.12f * t, 2.62f, -2.15f), star.Who.Body.Chest + new Vector3(0, 0.05f, 0), 50);
        }

        void Quiet()
        {
            Wide(3.8f, 0.07f);
            Close(star, 3.2f, 0.9f);
        }

        // ---- the talk -------------------------------------------------------------

        Seat Find(string id) => seats.FirstOrDefault(s => s.Who.Player.Spec.id == id);

        /// <summary>The words land: everyone shows how they took them.</summary>
        public void React(IEnumerable<Reaction> list)
        {
            foreach (var r in list)
            {
                var s = Find(r.playerId);
                if (s == null) continue;
                s.Nod = all + 0.4f + 0.8f * (float)rng.NextDouble();
                s.NodSize = r.delta >= 1 ? 1 : r.delta <= -2 ? -1 : 0.3f;
                if (r.delta >= 4) s.Hands.Do(rng.NextDouble() < 0.35 ? Gesture.Fists : Gesture.Clap, s.Nod, 1.5f);
                else if (r.delta >= 1 && rng.NextDouble() < 0.5) s.Hands.Do(Gesture.Clap, s.Nod, 1.3f);
                s.Lean = r.delta <= -2 ? 1.0f : r.delta >= 4 ? 0.3f : s.Lean;
            }
        }

        public void Speak(Gesture g, string playerId = null)
        {
            if (beat != Beat.Talk && beat != Beat.Enter) return;
            // Words with a tone of their own are being acted out already.
            if (playerId == null && all - toneAt < 0.4f) return;
            speaker = Find(playerId);
            coachHands.Do(g, all, 1.8f, speaker != null ? speaker.Who.Body.Chest : new Vector3(0, 1, 2));
            cuts.To("face", 3.6f);
            coachMove = all + 3.2f;
        }

        /// <summary>
        /// How the next words are meant: fire, demand, calm, praise, back or challenge. It decides where the coach goes, how
        /// fast, and what their hands and head do on the way.
        /// </summary>
        public void Tone(string how)
        {
            if (beat != Beat.Talk && beat != Beat.Enter) return;
            beat = Beat.Talk;
            tone = how;
            toneAt = said = coachMove = all;
            step = 0;
            speaker = null;
            // The words are on their face first.
            cuts.To("face", 3.8f);
            forceTo = how == "fire" ? 1 : how == "challenge" ? 0.85f : how == "demand" ? 0.65f : how == "praise" ? 0.6f : 0.3f;
        }

        /// <summary>One of the staff takes the floor, or the head coach has it back.</summary>
        public void Voice(int who)
        {
            var next = who >= 0 && who < staff.Count ? staff[who].Who : head;
            if (!Active || next == coach) return;
            var w = coach.Walk;
            int now = staff.FindIndex(h => h.Who == coach);
            w.Via.Clear();
            w.Goal = now >= 0 ? staff[now].Spot : new Vector2(1.75f, -1.35f);
            w.Face = MathF.Atan2(-w.Goal.X, 1 - w.Goal.Y);
            w.Top = 1.1f;
            coach = next;
            coach.Walk.Goal = Stand;
            coach.Walk.Top = 1.4f;
            coachMove = all + 1.2f;
            said = -99;
        }

        /// <summary>One player is picked out: told off, backed, or handed the game ball.</summary>
        public void Single(string playerId, string how)
        {
            var s = Find(playerId);
            if (s == null) return;
            Tone(how == "challenge" ? "challenge" : how == "ball" ? "ball" : "back");
            speaker = s;
            cuts.To("single", 2.6f);
            if (how != "ball") return;
            coachMove = all + 4;
            ballAt = all + 0.7f;
            holds = s;
            foreach (var o in seats) if (o != s) o.Hands.Do(Gesture.Clap, all + 1.6f + 0.4f * (float)rng.NextDouble(), 3.2f);
        }

        public void Ask(string playerId)
        {
            var s = Find(playerId);
            if (s == null) return;
            s.Hands.Do(Gesture.Hands, all + 0.3f, 1.7f);
            speaker = s;
            coachMove = all + 9;
            cuts.To("single", 4);
        }

        public void Answer(string playerId, bool suits)
        {
            var s = Find(playerId);
            if (s == null) return;
            Speak(Gesture.Point, playerId);
            s.Nod = all + 0.7f;
            s.NodSize = suits ? 1 : 0.5f;
        }

        // ---- the picture ----------------------------------------------------------

        static float Smooth(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            dt = Math.Min(dt, 0.1f);
            clock += dt;
            all += dt;
            if (beat == Beat.Scenes && clock > shots[shot].Length) NextShot();
            if (beat == Beat.Enter && clock > 2.4f) { beat = Beat.Talk; clock = 0; cuts.To("face", 4.2f); if (tone == "calm" && said < 0) coachMove = all + 0.4f; }
            if (beat == Beat.Break && clock > 6.2f || beat == Beat.Leave && clock > (Moment == "post" ? 2.8f : 4.6f)) { beat = Beat.Done; return; }
            Vector3 face = coach.Body.Chest + new Vector3(0, 0.3f, 0);
            bool scenes = beat == Beat.Scenes;
            foreach (var s in seats) One(s, dt, into, scenes ? (Vector3?)null : face);
            // Before a game the players have the room to themselves until the coach comes in.
            if (!scenes || Moment != "pre") Staff(dt, into, scenes);
            if (!scenes) Coach(dt, into);
            Ball();
            show.Ink.P.AddRange(Room.Words.P);
            show.Ink.N.AddRange(Room.Words.N);
            show.Ink.Uv.AddRange(Room.Words.Uv);
            show.Ink.Col.AddRange(Room.Words.Col);
            int first = show.Ink.P.Count - Room.Words.P.Count;
            foreach (int t in Room.Words.T) show.Ink.T.Add(first + t);
            if (scenes) shots[shot].Look(clock, eye);
            else Frame(dt, eye);
        }

        void One(Seat s, float dt, List<Actor> into, Vector3? face)
        {
            var b = s.Who.Body;
            var w = s.Who.Walk;
            s.Who.Near = true;
            into.Add(s.Who);
            s.Hands.Apply(b, all);
            float nod = all - s.Nod;
            Vector3 floor = b.Chest + b.Forward * 0.8f - new Vector3(0, 1.1f, 0);
            Vector3 look = face ?? floor;
            if (face is Vector3 h)
            {
                if (nod > 0 && nod < 1.4f && s.NodSize != 0) look = h + new Vector3(0, s.NodSize < 0 ? -1.3f : 0.4f * MathF.Sin(nod * 11) * s.NodSize, 0);
                else if (s.Lean > 0.8f && MathF.Sin(all * 0.5f + s.Job * 2.1f) > -0.1f) look = floor;
            }
            b.LookAt = look;
            if (s == holds && beat != Beat.Break) Hold(b, Rest(b), Smooth((all - ballAt - 0.1f) / 0.4f));

            if (beat == Beat.Break) { Together(s, b, w, dt); return; }
            if (beat == Beat.Leave && Moment != "post" && all >= s.Up) { Out(s, b, w, dt); return; }
            if (s.Up < 0 || s.Up > all && !s.Stands)
            {
                bool getting = beat == Beat.Scenes && Moment == "pre";
                float lean = getting ? Prepare(s, b) : s.Lean;
                // Hard breathing at the half.
                if (Moment == "half") lean += 0.035f * MathF.Sin(all * 2.6f + s.Job);
                string way = Way(s, getting);
                if (way != null)
                {
                    // Those with their elbows on their knees sat lower than our chairs are.
                    lean = Bent(way) + (Moment == "half" ? 0.05f * MathF.Sin(all * 2.6f + s.Job) : 0);
                    // In his own thoughts the head stays where the man in the recording had it.
                    if (beat == Beat.Scenes) b.LookAt = way == "SeatPray" || way == "SeatChin" || way == "SeatSad" ? (Vector3?)null : b.World + b.Forward * (1.6f + 0.9f * MathF.Sin(s.Job * 2.3f)) + new Vector3(0, 0.3f, 0);
                }
                b.Sit(s.Stall.Seat, s.Stall.Yaw, 0.46f, lean, all, dt, way: way);
                if (getting && Ready(s) == Prep.Music) Headphones(b);
                if (getting && Ready(s) == Prep.Ball)
                {
                    // The hands close on it once the body is where it will be drawn.
                    b.Grasp(Lap(b), 0.121f, true, true, 0.12f + 0.12f * MathF.Sin(all * 1.3f + s.Job));
                    Cutscenes.Globe(show.Props, Lap(b), 0.121f, new Vector3(0.62f, 0.2f, 0.05f));
                }
                return;
            }
            float lift = 0;
            if (beat == Beat.Scenes && Moment == "post" && !s.Hands.Busy(all))
            {
                float t = all * 6.2f + s.Job * 0.5f;
                Vector3 r = new Vector3(b.Forward.Z, 0, -b.Forward.X);
                lift = 0.13f * MathF.Abs(MathF.Sin(t * 0.5f));
                b.Reach(true, b.World + new Vector3(0, (2.36f + 0.12f * MathF.Sin(t)) * b.Scale, 0) + b.Forward * 0.18f + r * 0.22f, 1);
                if (s.Job % 2 == 0) b.Reach(false, b.World + new Vector3(0, (2.3f + 0.12f * MathF.Sin(t + 1)) * b.Scale, 0) + b.Forward * 0.18f - r * 0.24f, 1);
                b.LookAt = new Vector3(0, 1.8f, 0.4f);
                if (s.Job % 4 == 1) Spray(b, s.Job);
            }
            else if (beat == Beat.Scenes && Moment == "pre") Loosen(s, b, w);
            else if (beat == Beat.Scenes && Moment == "half" && w.There) { s.Up = -1; b.Sit(s.Stall.Seat, s.Stall.Yaw, 0.46f, Bent(Way(s, false)), all, dt, way: Way(s, false)); return; }
            else if (w.There && !s.Hands.Busy(all) && (s != holds || all < ballAt)) Gesturer.Rest(b, all, s.Job);
            w.Update(b, all, dt, lift: lift);
        }

        /// <summary>Where a ball sits in the hands of somebody in a chair.</summary>
        static Vector3 Lap(Performer b) => b.Chest + b.Forward * (0.35f * b.Scale) - new Vector3(0, 0.17f, 0);

        /// <summary>A water bottle squeezed over the pile.</summary>
        void Spray(Performer b, int who)
        {
            for (int k = 0; k < 7; k++)
            {
                float t = (all * 1.7f + k / 7f + who * 0.13f) % 1;
                Vector3 from = b.Joint(0) + new Vector3(0, 1.25f, 0), to = new Vector3(0, 1.9f, 0.4f);
                Vector3 at = Vector3.Lerp(from, to, t) + new Vector3(0.12f * MathF.Sin(k * 9.1f), 0.9f * t * (1 - t), 0.12f * MathF.Cos(k * 5.3f));
                show.Glow(at, 0.03f + 0.05f * t, new Vector4(0.75f, 0.85f, 1, 0.22f * (1 - t)));
            }
        }

        /// <summary>
        /// The break after a win: they close in shoulder to shoulder, two deep, with an arm up into the middle over everyone's
        /// heads. Hands dip on the count and go up together, and it falls apart into claps.
        /// </summary>
        void Together(Seat s, Performer b, Walker w, float dt)
        {
            int row = s.Job % 2, many = (seats.Count + 1 - row) / 2;
            // The near side is the coach's.
            float g = ((s.Job / 2 + 0.5f) / many * 2 - 1) * 2.45f + (row == 0 ? 0 : 0.12f) + 0.06f * MathF.Sin(s.Job * 4.1f), radius = (row == 0 ? 0.74f : 1.22f) + 0.05f * MathF.Sin(s.Job * 2.3f);
            Vector2 dir = new Vector2(MathF.Sin(g), MathF.Cos(g));
            w.Goal = Middle + dir * (clock < 4.4f ? radius : radius + 0.35f);
            w.Face = MathF.Atan2(-dir.X, -dir.Y) + 0.18f * MathF.Sin(s.Job * 1.9f);
            w.Top = 1.6f;
            if (clock < 4.4f)
            {
                float near = Smooth((clock - 1.0f - 0.35f * MathF.Abs(MathF.Sin(s.Job * 2.7f))) / 0.7f) * (1 - Smooth((Vector2.Distance(w.At, w.Goal) - 0.3f) / 0.5f)) * (1 - Smooth((clock - 4.0f) / 0.4f));
                Vector3 up = Up(0.10f + 0.03f * (s.Job % 3));
                up.X += dir.X * (row == 0 ? 0.10f : 0.17f); up.Z += dir.Y * (row == 0 ? 0.10f : 0.17f);
                b.Shape(true, HandShape.Mix(HandShape.Loose, HandShape.Flat, 0.6f));
                b.Reach(true, up, near);
                // The other hand rests on the shoulder beside it.
                Vector3 r = new Vector3(b.Forward.Z, 0, -b.Forward.X) * (b.Lefty ? 1 : -1);
                b.Reach(false, b.Chest + r * 0.52f * b.Scale + new Vector3(0, 0.13f, 0) + b.Forward * 0.04f, near * 0.85f);
                b.LookAt = clock > 3.0f && clock < 3.9f ? new Vector3(Middle.X, 2.1f, Middle.Y) : coach.Body.Chest + new Vector3(0, 0.3f, 0);
            }
            else
            {
                if (!s.Hands.Busy(all)) s.Hands.Do(s.Job % 4 == 1 ? Gesture.Fists : Gesture.Clap, all + 0.1f * (s.Job % 3), 1.6f);
                b.LookAt = new Vector3(Middle.X, 1.6f, Middle.Y);
            }
            w.Update(b, all, dt);
        }
        static readonly Vector2 Middle = new Vector2(0, 0.45f);
        /// <summary>Where the hands meet over the middle: down on the count of three, then up.</summary>
        Vector3 Up(float spread)
        {
            float count = clock < 1.9f || clock > 3.1f ? 0 : 0.07f * MathF.Pow(MathF.Max(0, MathF.Sin((clock - 1.9f) * MathF.PI * 2 / 0.4f)), 2), high = 2.04f + spread - count + 0.24f * Smooth((clock - 3.1f) / 0.16f);
            return new Vector3(Middle.X, high, Middle.Y);
        }

        /// <summary>Off the chair and out through the door, past the coach, each in their own time.</summary>
        void Out(Seat s, Performer b, Walker w, float dt)
        {
            float since = all - s.Up;
            Vector2 door = LockerRoom.Door + new Vector2(0, -1.5f);
            if (w.Goal != door)
            {
                w.Via.Clear();
                w.Via.Add(w.At * 0.78f);
                w.Via.Add(new Vector2(LockerRoom.Door.X + 0.05f, -1.9f));
                Round(w);
                w.Goal = door;
                s.Pace = 1.40f + 0.25f * (float)rng.NextDouble();
            }
            // Nobody walks into the back of the one before him.
            float mine = Vector2.Distance(w.At, door);
            bool behind = seats.Any(o => o != s && Vector2.Distance(o.Who.Walk.At, w.At) < 0.8f && Vector2.Distance(o.Who.Walk.At, door) < mine - 0.05f);
            w.Top = behind ? 0.35f : s.Pace;
            if (since < 1.2f && s.Job % 3 == 0 && !s.Hands.Busy(all)) s.Hands.Do(Gesture.Clap, all, 1.1f);
            b.LookAt = Vector2.Distance(w.At, coach.Walk.At) < 1.5f ? coach.Body.Chest + new Vector3(0, 0.3f, 0) : (Vector3?)null;
            w.Update(b, all, dt);
        }

        /// <summary>Whoever stands between him and the door is walked round, on the side that is nearer.</summary>
        void Round(Walker w)
        {
            const float Clear = 0.85f;
            var standing = staff.Select(h => h.Who).Append(head).Append(coach).Distinct().Select(a => a.Walk.Goal).ToList();
            for (int turn = 0; turn < 6; turn++)
            {
                bool free = true;
                Vector2 from = w.At;
                for (int i = 0; i < w.Via.Count && free; from = w.Via[i++])
                {
                    Vector2 way = w.Via[i] - from;
                    float length = way.Length();
                    if (length < 0.1f) continue;
                    way /= length;
                    foreach (var man in standing)
                    {
                        float along = Vector2.Dot(man - from, way);
                        Vector2 off = from + way * Math.Max(0, Math.Min(length, along)) - man;
                        if (along < 0.2f || along > length - 0.05f || off.Length() > Clear - 0.12f) continue;
                        Vector2 aside = new Vector2(way.Y, -way.X);
                        w.Via.Insert(i, man + aside * (Vector2.Dot(off, aside) < 0 ? -Clear : Clear));
                        free = false;
                        break;
                    }
                }
                if (free) return;
            }
        }

        /// <summary>The staff listen, arms folded or on their hips, and give way to whoever has the floor.</summary>
        void Staff(float dt, List<Actor> into, bool scenes)
        {
            for (int i = 0; i < staff.Count; i++)
            {
                var h = staff[i];
                if (h.Who == coach && !scenes) continue;
                Trail(i);
                if (h.Who.Walk.There) h.Who.Walk.Face = MathF.Atan2(coach.Walk.At.X * 0.5f - h.Who.Walk.At.X, 1.6f - h.Who.Walk.At.Y);
                Listen(h.Who, h.Hands, 7 + i * 2, dt, into, scenes ? new Vector3(0, 1.2f, 1.5f) : coach.Body.Chest + new Vector3(0, 0.3f, 0));
            }
            if (!scenes && head != coach) Listen(head, aside, 3, dt, into, coach.Body.Chest + new Vector3(0, 0.3f, 0));
        }

        void Listen(Actor a, Gesturer hands, int who, float dt, List<Actor> into, Vector3 to)
        {
            var b = a.Body;
            if (beat == Beat.Break && clock > 4.3f || beat == Beat.Leave && Moment != "post" && clock > 0.4f) { if (!hands.Busy(all)) hands.Do(Gesture.Clap, all, 1.8f); }
            else if (!hands.Busy(all) && who % 4 != 1) hands.Do(Gesture.Arms, all, 9 + who);
            // Now and then they look at the players instead.
            b.LookAt = MathF.Sin(all * 0.37f + who * 1.3f) > 0.35f ? new Vector3(0.8f * MathF.Sin(who), 1.1f, 2.6f) : to;
            hands.Apply(b, all);
            if (!hands.Busy(all) && a.Walk.Speed.Length() < 0.4f) Gesturer.Rest(b, all, who);
            a.Walk.Update(b, all, dt);
            a.Near = true;
            into.Add(a);
        }

        // ---- the coach's manner -----------------------------------------------------

        Vector3 Eyes(Seat s) => s.Who.Body.Chest + new Vector3(0, 0.3f, 0);
        /// <summary>A step into the room from this one's place.</summary>
        static Vector2 Before(Seat s, float gap) => (s.Stands ? s.Spot : s.Stall.Seat) + Ahead(s) * gap;
        /// <summary>Beside them, on the side nearer the middle of the room, so both can be seen.</summary>
        static Vector2 Beside(Seat s)
        {
            Vector2 at = Before(s, s.Stands ? 0.25f : 0.42f), f = Ahead(s), along = new Vector2(-f.Y, f.X);
            return at + along * (at.X > 0 ? -0.56f : 0.56f);
        }
        Seat Pick(int from, int to) => seats[Math.Min(seats.Count - 1, from + rng.Next(Math.Max(1, to - from)))];

        /// <summary>The next thing they do while these words last. Every tone has its own order of steps, looks and gestures.</summary>
        void Act()
        {
            var c = coach.Walk;
            Vector3 mid = new Vector3(0, 1.1f, 2.6f);
            void Go(float x, float z, float top) { c.Goal = new Vector2(x, z); c.Top = top; }
            void Do(Gesture g, float seconds) => coachHands.Do(g, all, seconds, speaker != null ? speaker.Who.Body.Chest : mid);
            float wait = 2;
            switch (tone)
            {
                case "fire":
                    // Up and down in front of them, fists and all, and right into one face at a time.
                    if (step == 0) { Go(0.35f, 1.15f, 1.6f); Do(Gesture.Drive, 1.9f); wait = 1.7f; }
                    else if (step == 1) { speaker = Pick(0, 5); Go(-1.55f, 0.85f, 1.5f); Do(Gesture.Jab, 1.7f); wait = 1.9f; }
                    else if (step == 2) { speaker = null; Do(Gesture.Hands, 1.2f); wait = 1.3f; }
                    else if (step == 3) { speaker = Pick(2, 8); Go(1.5f, 0.85f, 1.5f); Do(Gesture.Drive, 2.0f); wait = 2.1f; }
                    else { speaker = null; Go(0.55f, 0.35f, 1.4f); Do(Gesture.Clap, 1.2f); wait = 1.6f; }
                    break;
                case "demand":
                    // Plants the feet and lays it out, one hand cutting into the other, from face to face.
                    if (step == 0) { Go(0.25f, 0.85f, 1.3f); Do(Gesture.Chop, 2.4f); wait = 2.2f; }
                    else if (step == 1) { speaker = Pick(0, 4); Do(Gesture.Point, 1.4f); wait = 1.7f; }
                    else if (step == 2) { speaker = Pick(4, 9); Go(-1.1f, 0.8f, 1.1f); Do(Gesture.Chop, 2.0f); wait = 2.2f; }
                    else { speaker = null; Go(0.6f, 0.3f, 1.0f); wait = 1.8f; }
                    break;
                case "praise":
                    // Along the line of them with open arms.
                    if (step == 0) { Go(-0.2f, 0.9f, 1.3f); Do(Gesture.Heart, 2.0f); wait = 1.9f; }
                    else if (step == 1) { speaker = Pick(0, 5); Go(-1.5f, 0.85f, 1.15f); Do(Gesture.Hands, 1.7f); wait = 2.0f; }
                    else if (step == 2) { speaker = Pick(3, 9); Go(1.4f, 0.85f, 1.2f); Do(Gesture.Point, 1.3f); wait = 1.9f; }
                    else { speaker = null; Do(Gesture.Clap, 2.0f); wait = 2.2f; }
                    break;
                case "back":
                    // Over to the player, a hand on the shoulder, and no hurry.
                    if (step == 0 && speaker != null) { c.Goal = Beside(speaker); c.Top = 1.35f; wait = 5.2f; }
                    else { speaker = null; Go(0.55f, 0.3f, 1.0f); wait = 2; }
                    break;
                case "challenge":
                    if (step == 0 && speaker != null) { c.Goal = Before(speaker, 1.05f); c.Top = 1.5f; coachHands.Do(Gesture.Jab, all + 0.9f, 2.6f, speaker.Who.Body.Chest); wait = 4.0f; }
                    else if (step == 1 && speaker != null) { Do(Gesture.Hands, 1.2f); wait = 1.5f; }
                    else { speaker = null; Go(0.55f, 0.3f, 1.2f); wait = 2; }
                    break;
                case "ball": wait = 5; break;
                default:
                    // Slow, hands low, all of them at once.
                    if (step == 0) { Go(0.4f, 0.7f, 0.9f); Do(Gesture.Palms, 2.2f); wait = 2.2f; }
                    else if (step == 1) { speaker = Pick(0, 6); Do(Gesture.Heart, 1.8f); wait = 2.2f; }
                    else { speaker = Pick(2, 9); Go(-1.0f, 0.55f, 0.9f); wait = 2.4f; }
                    break;
            }
            step++;
            coachMove = all + wait;
            if (step < (tone == "fire" ? 5 : tone == "ball" || tone == "back" ? 2 : tone == "challenge" ? 3 : 4)) return;
            // Said. A slow walk between thoughts until the next words.
            tone = "";
            forceTo = 0.12f;
            speaker = null;
        }

        void Wander()
        {
            speaker = rng.NextDouble() < 0.6 ? Pick(0, 9) : null;
            Vector2 to = new Vector2(rng.NextDouble() < 0.5 ? -1.3f : 1.3f, 0.2f) + new Vector2(0.35f * (float)(rng.NextDouble() - 0.5), 0.35f * (float)rng.NextDouble());
            coach.Walk.Goal = to;
            coach.Walk.Top = 0.95f;
            coachMove = all + 3.4f + 2.2f * (float)rng.NextDouble();
        }

        void Coach(float dt, List<Actor> into)
        {
            var c = coach.Walk;
            var b = coach.Body;
            force += (forceTo - force) * (1 - MathF.Exp(-dt * 2.2f));
            if (beat == Beat.Talk && all > coachMove) { if (all - toneAt < 60 && tone != "" && said > 0) Act(); else Wander(); }
            Vector3 at = speaker != null ? Eyes(speaker) : new Vector3(1.5f * MathF.Sin(all * 0.45f), 1.1f, 2.7f);
            bool talking = beat == Beat.Talk && tone != "" && said > 0;
            if (talking)
            {
                // The head goes with the words: nods on the beat, and shakes when they are angry.
                at.Y += 0.16f * (0.4f + force) * MathF.Sin(all * (4.5f + 3 * force)) * (0.5f + 0.5f * MathF.Sin(all * 0.9f));
                if (tone == "fire" || tone == "challenge") at += new Vector3(b.Forward.Z, 0, -b.Forward.X) * (0.30f * MathF.Max(0, MathF.Sin(all * 0.8f)) * MathF.Sin(all * 9));
            }
            b.LookAt = at;
            if (beat == Beat.Talk) c.Face = MathF.Atan2(at.X - c.At.X, speaker != null ? at.Z - c.At.Y : Math.Max(0.4f, at.Z - c.At.Y));
            if (beat == Beat.Break)
            {
                c.Goal = Middle + new Vector2(0, clock < 4.4f ? -0.72f : -1.2f);
                c.Face = 0;
                c.Top = 1.5f;
                float near = Smooth((clock - 1.0f) / 0.7f) * (1 - Smooth((clock - 4.0f) / 0.4f));
                b.Reach(true, Up(0) + new Vector3(0, -0.02f, -0.12f), near);
                b.LookAt = new Vector3(0, clock > 3.0f && clock < 3.9f ? 2.0f : 1.6f, 1.2f);
                if (clock > 4.3f && !coachHands.Busy(all)) coachHands.Do(Gesture.Clap, all, 1.8f);
                if (clock > 4.3f) coachHands.Apply(b, all);
            }
            else
            {
                if (talking && !coachHands.Busy(all) && (tone != "ball" || all > ballAt + 0.6f)) Gesturer.Speak(b, force);
                coachHands.Apply(b, all);
                if (talking && tone == "back" && speaker != null && Vector2.Distance(c.At, c.Goal) < 0.35f)
                {
                    // The hand comes down on the near shoulder and stays there while they talk.
                    var o = speaker.Who.Body;
                    Vector3 across = new Vector3(o.Forward.Z, 0, -o.Forward.X), shoulder = o.Chest + across * MathF.Sign(Vector3.Dot(across, b.World - o.World)) * 0.17f * o.Scale + new Vector3(0, 0.13f, 0);
                    b.Shape(true, HandShape.Loose);
                    b.Reach(true, shoulder, Smooth((all - toneAt - 0.8f) / 0.6f));
                }
                if (all < ballAt + 0.05f) Hold(b, b.Chest + b.Forward * 0.36f - new Vector3(0, 0.2f, 0), Smooth((all - ballAt + 0.7f) / 0.3f));
                if (beat == Beat.Leave && Moment != "post") { c.Face = MathF.PI * 0.25f; b.LookAt = new Vector3(1.6f, 1.6f, 0.2f); }
                if (!talking && !coachHands.Busy(all) && c.Speed.Length() < 0.4f && ballAt < all - 3) Gesturer.Rest(b, all, 3);
            }
            c.Update(b, all, dt);
            coach.Near = true;
            into.Add(coach);
        }

        /// <summary>The game ball: from under the coach's arm, through the air, into both hands.</summary>
        static Vector3 Rest(Performer b) => b.Chest + b.Forward * 0.34f * b.Scale - new Vector3(0, 0.2f, 0);

        /// <summary>Both hands go to where the ball is, one on each side.</summary>
        static void Hold(Performer b, Vector3 at, float w)
        {
            if (w <= 0) return;
            Vector3 side = new Vector3(b.Forward.Z, 0, -b.Forward.X) * (b.Lefty ? -0.13f : 0.13f);
            b.Reach(true, at + side, w);
            b.Reach(false, at - side, w);
        }

        void Ball()
        {
            if (holds == null || beat == Beat.Scenes) return;
            float t = all - ballAt, fly = 0.62f;
            var to = holds.Who.Body;
            Vector3 mine = coach.Body.Chest + coach.Body.Forward * 0.36f - new Vector3(0, 0.2f, 0), his = Rest(to), at;
            if (t < 0) at = mine;
            else if (t < fly) { at = Vector3.Lerp(mine, his, t / fly); at.Y += 0.8f * (t / fly) * (1 - t / fly) * 1.6f; }
            else at = his;
            if (t < 0.05f) coach.Body.Grasp(at, 0.121f, true, true, 0);
            if (t > fly - 0.05f && !holds.Hands.Busy(all) && beat != Beat.Break) to.Grasp(at, 0.121f, true, true, 0);
            if (beat == Beat.Break) at = to.Chest + to.Forward * 0.2f - new Vector3(0, 0.25f, 0);
            Cutscenes.Globe(show.Props, at, 0.121f, new Vector3(0.62f, 0.2f, 0.05f));
        }

        readonly List<Actor> crowd = new List<Actor>();
        /// <summary>The whole room while people come and go; the talk itself in one still picture after another.</summary>
        void Frame(float dt, Eye eye)
        {
            crowd.Clear();
            foreach (var q in seats) crowd.Add(q.Who);
            foreach (var h in staff) crowd.Add(h.Who);
            if (!crowd.Contains(head)) crowd.Add(head);
            if (beat != Beat.Talk && cuts.On != "wide") cuts.To("wide", 9);
            cuts.Update(dt, eye, crowd);
        }
    }
}
