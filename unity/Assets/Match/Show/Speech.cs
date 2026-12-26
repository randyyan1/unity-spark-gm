using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The coach and the team behind closed doors: before the game, at the half and after the horn. A few short shots of the
    /// room first, then the door opens and the view stays behind the coach's shoulder, as it does in a timeout, until they go.
    /// </summary>
    public sealed class Speech
    {
        enum Beat { Scenes, Enter, Talk, Hands, Leave, Done }
        sealed class Seat
        {
            public Actor Who;
            public LockerRoom.Stall Stall;
            public Gesturer Hands = new Gesturer();
            public float Lean, Nod = -9, NodSize, Up = -1;       // Up: when they got off the bench, below zero while sitting
            public int Job;
        }
        sealed class Shot { public float Length; public Action Begin; public Action<float, Eye> Look; }

        readonly Show show;
        readonly Letters letters;
        readonly Random rng = new Random(31);
        readonly List<Seat> seats = new List<Seat>();
        readonly List<Shot> shots = new List<Shot>();
        readonly Gesturer coachHands = new Gesturer();
        Actor coach;
        Beat beat = Beat.Done;
        Seat speaker, star, holds;
        float clock, all, coachMove, ballAt = -9;
        int shot;
        bool framed, won;

        public LockerRoom Room { get; private set; }
        /// <summary>pre, half or post.</summary>
        public string Moment { get; private set; } = "";
        public bool Active => beat != Beat.Done;
        public bool Loud => Active && (beat == Beat.Scenes && (Moment == "pre" || Moment == "post" && won));
        public float Light => Moment == "post" && !won ? 0.62f : 0.92f;

        public Speech(Show show, Letters letters) { this.show = show; this.letters = letters; }

        // ---- on and off -----------------------------------------------------------

        public void Begin(string moment, bool victory)
        {
            var side = show.Sim.Sides[Math.Max(0, show.Sim.UserSide)];
            var squad = side.Five.Concat(side.Roster.Where(a => !side.Five.Contains(a)).OrderByDescending(a => a.Spec.targetMin)).ToList();
            if (Room == null) Room = new LockerRoom(side.Spec, squad, letters);
            coach = show.Sideline.Coaches[side.Index];
            Moment = moment;
            won = victory;
            seats.Clear();
            for (int i = 0; i < squad.Count && i < Room.Stalls.Count; i++)
            {
                var s = new Seat { Who = show.ActorOf(squad[i]), Stall = Room.Stalls[i], Job = i, Lean = moment == "pre" ? 0.25f + 0.4f * (float)rng.NextDouble() : moment == "half" ? 0.5f + 0.4f * (float)rng.NextDouble() : won ? 0.3f : 0.8f + 0.3f * (float)rng.NextDouble() };
                if (s.Who.Walk == null) s.Who.Walk = new Walker();
                Place(s.Who, s.Stall.Seat, s.Stall.Yaw);
                seats.Add(s);
            }
            star = seats.Take(5).OrderByDescending(s => s.Who.Player.Spec.overall).First();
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
            NextShot();
        }

        static void Place(Actor a, Vector2 at, float yaw)
        {
            var w = a.Walk;
            w.At = w.Goal = at;
            w.Speed = Vector2.Zero;
            w.Yaw = w.Face = yaw;
            w.Via.Clear();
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
            Place(coach, new Vector2(1.9f, -2.3f), -0.7f);
            coach.Walk.Goal = Stand;
            coach.Walk.Face = 0;
            coach.Walk.Top = 1.5f;
            framed = false;
            Say("talk");
        }
        static readonly Vector2 Stand = new Vector2(0, -0.75f);

        /// <summary>Back on their seats, or on their feet round the middle after a win.</summary>
        void Settle(Seat s)
        {
            s.Up = Moment == "post" && won ? all : -1;
            Vector2 at = s.Stall.Seat;
            if (s.Up >= 0)
            {
                float turn = (s.Job - (seats.Count - 1) / 2f) * 0.33f;
                at = new Vector2(MathF.Sin(turn), MathF.Cos(turn)) * (1.75f + 0.5f * (s.Job % 2)) + new Vector2(0, -0.35f);
            }
            Vector2 to = Stand - at;
            Place(s.Who, at, s.Up >= 0 ? MathF.Atan2(to.X, to.Y) : s.Stall.Yaw);
        }

        void Say(string what) => show.Outbox.Enqueue(new Json().Open().Add("type", "room").Add("moment", Moment).Add("beat", what).Close().ToString());

        /// <summary>The talk is over. Hands in and out they go; after a loss, or for the night, the coach just leaves them to it.</summary>
        public void End()
        {
            if (beat == Beat.Scenes) { shot = shots.Count; NextShot(); }
            if (beat != Beat.Talk && beat != Beat.Enter) return;
            clock = 0;
            speaker = null;
            if (Moment == "post" && !won) { beat = Beat.Leave; coach.Walk.Goal = new Vector2(1.9f, -2.4f); coach.Walk.Top = 1.3f; return; }
            beat = Beat.Hands;
            foreach (var s in seats) if (s.Up < 0) s.Up = all;
        }
        public void Skip() => beat = Beat.Done;

        // ---- the shots ------------------------------------------------------------

        void Wide(float length, float drift) => shots.Add(new Shot
        {
            Length = length,
            Look = (t, eye) => eye.Set(new Vector3(-3.2f + drift * t, 2.05f - 0.04f * t, -2.75f + 0.05f * t), new Vector3(0.7f + 0.05f * t, 0.85f, 1.2f), 64)
        });

        void Close(Seat s, float length, float high, float fov = 34) => shots.Add(new Shot
        {
            Length = length,
            Look = (t, eye) =>
            {
                Vector3 f = s.Who.Body.Forward, r = new Vector3(f.Z, 0, -f.X), head = s.Who.Body.Chest + new Vector3(0, 0.18f, 0);
                eye.Ease(new Vector3(s.Stall.Seat.X, high, s.Stall.Seat.Y) + f * (1.9f - 0.07f * t) + r * (0.65f - 0.05f * t), head, fov, 6, 1 / 30f, t < 0.05f);
            }
        });

        void Before()
        {
            Wide(3.6f, 0.13f);
            // The star does the laces and shuts the world out.
            star.Lean = 1.25f;
            Close(star, 3.0f, 0.75f);
            // Two of the bench meet in the middle of the carpet: the same handshake every night.
            Seat one = seats[Math.Min(6, seats.Count - 1)], two = seats[Math.Min(7, seats.Count - 1)];
            shots.Add(new Shot
            {
                Length = 3.4f,
                Begin = () =>
                {
                    one.Up = two.Up = all;
                    Place(one.Who, new Vector2(-1.3f, 0.2f), MathF.PI / 2);
                    Place(two.Who, new Vector2(1.3f, 0.2f), -MathF.PI / 2);
                    one.Who.Walk.Goal = new Vector2(-0.44f, 0.2f);
                    two.Who.Walk.Goal = new Vector2(0.44f, 0.2f);
                },
                Look = (t, eye) => eye.Set(new Vector3(-0.9f + 0.1f * t, 1.45f, -2.3f), new Vector3(0, 1.35f, 0.2f), 46)
            });
            pair = (one, two);
        }
        (Seat a, Seat b) pair;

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
                        Vector2 from = i % 3 == 2 ? new Vector2(1.9f - 0.3f * i % 1.2f, -2.2f + 0.12f * i) : seat + Vector2.Normalize(way) * (1.0f + 0.22f * i);
                        Place(s.Who, from, MathF.Atan2(-way.X, -way.Y));
                        s.Up = all;
                        s.Who.Walk.Goal = seat + new Vector2(MathF.Sin(s.Stall.Yaw), MathF.Cos(s.Stall.Yaw)) * 0.32f;
                        s.Who.Walk.Face = s.Stall.Yaw;
                        s.Who.Walk.Top = 1.35f;
                    }
                },
                Look = (t, eye) => eye.Set(new Vector3(-3.1f, 1.7f, -2.5f + 0.06f * t), new Vector3(0.9f - 0.1f * t, 1.0f, 0.9f), 62)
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
                        float g = i * 2.4f, r = seats[i] == star ? 0 : 0.7f + 0.115f * i;
                        Vector2 at = new Vector2(MathF.Sin(g), MathF.Cos(g)) * r + new Vector2(0, 0.4f);
                        seats[i].Up = all;
                        Place(seats[i].Who, at, r == 0 ? MathF.PI : MathF.Atan2(-at.X, 0.4f - at.Y));
                    }
                },
                Look = (t, eye) => eye.Set(new Vector3(-2.4f + 0.3f * t, 1.75f + 0.05f * MathF.Sin(t * 5), -2.6f), new Vector3(0.1f, 1.35f, 0.5f), 58)
            });
            Close(star, 2.4f, 1.5f, 40);
            shots[1].Look = (t, eye) => eye.Set(new Vector3(0.75f - 0.1f * t, 2.55f, -1.15f), star.Who.Body.Chest + new Vector3(0, 0.12f, 0), 50);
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
                if (r.delta >= 4) s.Hands.Do(s.Up < 0 ? Gesture.Fists : Gesture.Clap, s.Nod, 1.8f);
                else if (r.delta >= 1 && rng.NextDouble() < 0.5) s.Hands.Do(Gesture.Clap, s.Nod, 1.3f);
                s.Lean = r.delta <= -2 ? 1.0f : r.delta >= 4 ? 0.3f : s.Lean;
            }
        }

        public void Speak(Gesture g, string playerId = null)
        {
            if (beat != Beat.Talk && beat != Beat.Enter) return;
            speaker = Find(playerId);
            coachHands.Do(g, all, 1.8f, speaker != null ? speaker.Who.Body.Chest : new Vector3(0, 1, 2));
            coachMove = all + 3.2f;
        }

        /// <summary>One player is picked out: told off, backed, or handed the game ball.</summary>
        public void Single(string playerId, string how)
        {
            var s = Find(playerId);
            if (s == null) return;
            Speak(how == "ball" ? Gesture.None : how == "challenge" ? Gesture.Point : Gesture.Hands, playerId);
            coachMove = all + 6;
            if (how != "ball") return;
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
            if (beat == Beat.Enter && clock > 2.4f) { beat = Beat.Talk; clock = 0; coachMove = all + 0.4f; }
            if (beat == Beat.Hands && clock > 5.0f || beat == Beat.Leave && clock > 2.6f) { beat = Beat.Done; return; }
            Vector3 face = coach.Body.Chest + new Vector3(0, 0.3f, 0);
            bool scenes = beat == Beat.Scenes;
            foreach (var s in seats) One(s, dt, into, scenes ? (Vector3?)null : face);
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
            else if (Moment == "pre")
            {
                // Heads go to the music, or turn to the next stall.
                look = s.Job % 3 == 1 ? b.Chest + b.Forward * 1.2f + new Vector3(b.Forward.Z, 0, -b.Forward.X) * (s.Job % 2 == 0 ? 1.1f : -1.1f) + new Vector3(0, 0.2f, 0)
                    : b.Chest + b.Forward * 1.5f + new Vector3(0, -0.35f + 0.16f * MathF.Sin(all * 9.8f + s.Job), 0);
            }
            b.LookAt = look;
            if (s == holds && beat != Beat.Hands) Hold(b, Rest(b), Smooth((all - ballAt - 0.1f) / 0.4f));

            if (beat == Beat.Hands) { Together(s, b, w, dt); return; }
            if (s.Up < 0)
            {
                float lean = s.Lean;
                if (beat == Beat.Scenes && Moment == "pre" && s == star && !s.Hands.Busy(all))
                {
                    // Laces: both hands down at one shoe, pulling them tight.
                    float pull = 0.05f * MathF.Max(0, MathF.Sin(all * 5));
                    Vector3 f = b.Forward, r = new Vector3(f.Z, 0, -f.X), foot = new Vector3(s.Stall.Seat.X, 0, s.Stall.Seat.Y) + f * 0.5f + r * 0.17f + new Vector3(0, 0.24f + pull, 0);
                    b.Reach(!b.Lefty, foot + r * (0.06f + pull), 1);
                    b.Reach(b.Lefty, foot - r * (0.06f + pull), 1);
                    b.LookAt = foot;
                }
                // Hard breathing at the half.
                if (Moment == "half") lean += 0.035f * MathF.Sin(all * 2.6f + s.Job);
                b.Sit(s.Stall.Seat, s.Stall.Yaw, 0.46f, lean, all, dt);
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
            else if (beat == Beat.Scenes && Moment == "pre" && (s == pair.a || s == pair.b)) Dap(s, b);
            else if (beat == Beat.Scenes && Moment == "half" && w.There) { s.Up = -1; b.Sit(s.Stall.Seat, s.Stall.Yaw, 0.46f, s.Lean, all, dt); return; }
            else if (w.There && !s.Hands.Busy(all) && (s != holds || all < ballAt)) Gesturer.Rest(b, all, s.Job);
            w.Update(b, all, dt, lift: lift);
        }

        /// <summary>Slap, back of the hand, up top, and a shoulder.</summary>
        void Dap(Seat s, Performer b)
        {
            var o = (s == pair.a ? pair.b : pair.a).Who.Body;
            float t = clock - 0.9f;
            if (t < 0) { b.LookAt = o.Chest + new Vector3(0, 0.3f, 0); return; }
            Vector3 mid = (b.Chest + o.Chest) / 2, at = mid + new Vector3(0, t < 0.5f ? -0.12f : t < 1.0f ? 0.02f : 0.62f * Smooth((t - 1.0f) / 0.35f), 0);
            float apart = t < 1.0f ? 0.16f * MathF.Abs(MathF.Cos(t * MathF.PI * 2)) : 0.1f * (1 - Smooth((t - 1.1f) / 0.25f));
            bool right = t < 0.5f || t > 1.0f;
            b.Shape(right != b.Lefty, HandShape.Flat);
            b.Reach(right != b.Lefty, at - b.Forward * (apart + 0.03f), Math.Min(1, t / 0.2f) * (1 - Smooth((t - 1.9f) / 0.4f)));
            b.LookAt = o.Chest + new Vector3(0, 0.25f, 0);
        }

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

        /// <summary>Everybody up and in, a count of three, and out through the door.</summary>
        void Together(Seat s, Performer b, Walker w, float dt)
        {
            // The near side is the coach's.
            float g = ((s.Job + 0.5f) / seats.Count * 2 - 1) * 2.35f, radius = 0.95f + 0.5f * (s.Job % 2);
            Vector2 dir = new Vector2(MathF.Sin(g), MathF.Cos(g)), mid = new Vector2(0, 0.35f);
            if (clock < 3.7f)
            {
                w.Goal = mid + dir * radius;
                w.Face = MathF.Atan2(-dir.X, -dir.Y);
                w.Top = 2.3f;
                float near = 1 - Smooth((Vector2.Distance(w.At, w.Goal) - 0.25f) / 0.5f), up = clock > 3.0f ? 0.5f * Smooth((clock - 3.0f) / 0.25f) : 0.04f * MathF.Sin(clock * 9);
                b.Reach(true, new Vector3(mid.X + dir.X * 0.12f, 1.4f + up, mid.Y + dir.Y * 0.12f), near);
                b.LookAt = new Vector3(mid.X, 1.45f + up, mid.Y);
            }
            else
            {
                Vector2 door = LockerRoom.Door + new Vector2(0, -1);
                if (w.Goal != door) { w.Via.Clear(); w.Via.Add(new Vector2(LockerRoom.Door.X - 0.15f, -1.7f)); w.Goal = door; }
                w.Top = 1.9f - 0.05f * s.Job;
                b.LookAt = null;
            }
            w.Update(b, all, dt);
        }

        void Coach(float dt, List<Actor> into)
        {
            var c = coach.Walk;
            if (beat == Beat.Talk && all > coachMove)
            {
                speaker = rng.NextDouble() < 0.7 ? seats[rng.Next(Math.Min(6, seats.Count))] : null;
                coachHands.Do(speaker == null ? Gesture.Palms : rng.NextDouble() < 0.5 ? Gesture.Point : Gesture.Hands, all, 1.6f, speaker?.Who.Body.Chest ?? new Vector3(0, 1, 2));
                // A step or two along the carpet between thoughts.
                c.Goal = Stand + new Vector2(0.45f * ((float)rng.NextDouble() * 2 - 1), 0.12f * (float)rng.NextDouble());
                c.Top = 0.9f;
                coachMove = all + 3 + 2.2f * (float)rng.NextDouble();
            }
            var b = coach.Body;
            b.LookAt = speaker != null ? speaker.Who.Body.Chest + new Vector3(0, 0.3f, 0) : new Vector3(0.6f * MathF.Sin(all * 0.4f), 1.1f, 2.4f);
            if (beat == Beat.Talk) c.Face = speaker != null ? MathF.Atan2(speaker.Who.Walk.At.X - c.At.X, speaker.Who.Walk.At.Y - c.At.Y) * 0.65f : 0;
            if (beat == Beat.Hands)
            {
                c.Goal = new Vector2(0, clock < 3.7f ? -0.55f : -0.9f);
                float near = Smooth((clock - 0.6f) / 0.6f) * (1 - Smooth((clock - 3.7f) / 0.4f));
                b.Reach(true, new Vector3(0, 1.4f + (clock > 3.0f ? 0.5f * Smooth((clock - 3.0f) / 0.25f) : 0), 0.22f), near);
                if (clock > 4 && !coachHands.Busy(all)) coachHands.Do(Gesture.Clap, all, 1.6f);
                b.LookAt = new Vector3(0, 1.4f, 0.6f);
                if (clock > 4) coachHands.Apply(b, all);
            }
            else
            {
                coachHands.Apply(b, all);
                if (all < ballAt + 0.05f) Hold(b, b.Chest + b.Forward * 0.36f - new Vector3(0, 0.2f, 0), Smooth((all - ballAt + 0.7f) / 0.3f));
                if (!coachHands.Busy(all) && c.Speed.Length() < 0.4f && ballAt < all - 3) Gesturer.Rest(b, all, 3);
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
            if (t > fly - 0.05f && !holds.Hands.Busy(all) && beat != Beat.Hands) to.Grasp(at, 0.121f, true, true, 0);
            if (beat == Beat.Hands) at = to.Chest + to.Forward * 0.2f - new Vector3(0, 0.25f, 0);
            Cutscenes.Globe(show.Props, at, 0.121f, new Vector3(0.62f, 0.2f, 0.05f));
        }

        /// <summary>Behind the coach's shoulder, turning with whoever is being spoken to. It never cuts away.</summary>
        void Frame(float dt, Eye eye)
        {
            Vector3 him = coach.Body.World;
            float lean = speaker != null && beat == Beat.Talk ? Math.Max(-1, Math.Min(1, speaker.Stall.Seat.X / 3.2f)) : 0;
            Vector3 stand = new Vector3(him.X * 0.75f + 0.55f - lean * 0.3f, 1.93f, Math.Max(-2.95f, him.Z - 1.95f));
            if (beat == Beat.Leave) stand = eye.At;
            // The talk card covers the foot of the picture, so everyone sits a little high in it.
            Vector3 look = new Vector3(lean * 0.95f - 0.08f, beat == Beat.Hands ? 1.15f : 0.82f, 2.2f);
            eye.Ease(stand, look, 60, 2.2f, dt, !framed);
            framed = true;
        }
    }
}
