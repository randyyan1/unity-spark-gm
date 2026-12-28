using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The timeout. Five on stools facing the coach, everyone else in a ring behind them, the whole building beyond.
    /// The picture cuts between a few still cameras: over the coach's shoulder, the coach's face, the players'.
    /// </summary>
    public sealed class Huddle
    {
        enum Beat { Gather, Talk, Break, Done }
        sealed class Place { public Actor Who; public Vector2 At; public float Yaw, Lean; public bool Seated; public Gesturer Hands = new Gesturer(); public float Nod = -9, NodSize; public int Stance; }

        readonly MatchSim sim;
        readonly Func<Agent, Actor> actorOf;
        readonly Actor coach;
        readonly List<Place> places = new List<Place>();
        readonly Random rng = new Random(11);
        readonly Gesturer coachHands = new Gesturer();
        Beat beat = Beat.Done;
        float clock, coachMove;
        Place speaker;
        readonly List<Actor> crowd = new List<Actor>();

        public Vector2 Centre;
        public bool Active => beat != Beat.Done;
        public bool Talking => beat == Beat.Talk;
        public Vector3 BoardAt, BoardUp = Vector3.UnitZ, BoardFace = Vector3.UnitY;
        public readonly Shape Stools = new Shape();

        readonly Cuts cuts;
        public Huddle(MatchSim sim, Actor coach, Func<Agent, Actor> actorOf)
        {
            this.sim = sim;
            this.coach = coach;
            this.actorOf = actorOf;
            cuts = new Cuts(() => coach.Body, () => speaker?.Who.Body, n => places[n * 2 % Math.Min(5, places.Count)].Who.Body, Shoulder, at => at.Z > -8.2f);
        }
        /// <summary>Which picture is on.</summary>
        public string Picture => cuts.On;

        public void Begin(Skeleton body)
        {
            var side = sim.Sides[Math.Max(0, sim.UserSide)];
            Centre = new Vector2(side.Index == 0 ? -7.6f : 7.6f, -4.7f);
            beat = Beat.Gather;
            clock = 0;
            cuts.Begin();
            coachMove = 1.5f;
            speaker = null;
            places.Clear();
            Stools.Clear();
            void Add(Agent a, float angle, float radius, bool seated)
            {
                var actor = actorOf(a);
                Vector2 dir = new Vector2(MathF.Sin(angle), MathF.Cos(angle)), at = Centre + dir * radius;
                var p = new Place { Who = actor, At = at, Yaw = MathF.Atan2(-dir.X, -dir.Y), Seated = seated, Lean = 0.45f + 0.35f * (float)rng.NextDouble() };
                if (actor.Walk == null) actor.Walk = new Walker();
                var w = actor.Walk;
                // They come in from where play left them, or off the bench, but never from the far end.
                Vector3 was = actor.Body.World;
                Vector2 from = new Vector2(was.X, was.Z);
                if (from == Vector2.Zero || Vector2.Distance(from, at) > 7) from = at + Vector2.Normalize(from - at + new Vector2(0.01f, 0.2f)) * (4.5f + 2 * (float)rng.NextDouble());
                w.At = from;
                w.Speed = Vector2.Zero;
                w.Yaw = MathF.Atan2(at.X - from.X, at.Y - from.Y);
                w.Goal = at;
                Route(w, from, at, angle, seated);
                w.Face = p.Yaw;
                w.Top = 2.6f + 0.8f * (float)rng.NextDouble();
                actor.Body.Restart();
                p.Stance = places.Count;
                places.Add(p);
                if (seated) Arena.Chair(Stools, new Vector3(at.X, 0, at.Y), p.Yaw, new Vector3(0.03f, 0.03f, 0.035f));
            }
            for (int i = 0; i < 5; i++) Add(side.Five[i], (i - 2) * 0.60f, 1.62f, true);
            var rest = side.Roster.Where(a => !a.OnFloor).Take(9).ToList();
            for (int i = 0; i < rest.Count; i++) Add(rest[i], (i - (rest.Count - 1) / 2f) * 0.43f, 2.55f + 0.16f * (i % 2), false);
            var c = coach.Walk;
            c.Via.Clear();
            c.Goal = Centre - new Vector2(0, 0.55f);
            // He walks in from wherever he was standing, with the camera at his shoulder all the way.
            Vector2 way = c.At - c.Goal;
            if (way.Length() > 4.5f) c.At = c.Goal + way * (4.5f / way.Length());
            c.Speed = Vector2.Zero;
            c.Face = 0;
            c.Top = 1.9f;
        }

        /// <summary>Round the chairs, never through them. A player with a chair comes in by the gap beside it and sits down from the front.</summary>
        void Route(Walker w, Vector2 from, Vector2 at, float angle, bool seated)
        {
            const float Clear = 2.15f;
            w.Via.Clear();
            Vector2 Ring(float a, float radius) => Centre + new Vector2(MathF.Sin(a), MathF.Cos(a)) * radius;
            Vector2 off = from - Centre;
            float was = MathF.Atan2(off.X, off.Y);
            if (seated && Math.Abs(was) > 1.6f)
            {
                // From the open side, past the coach.
                w.Via.Add(Ring(MathF.Sign(was) * 1.9f, 1.25f));
                w.Via.Add(Ring(angle, 0.95f));
                return;
            }
            float gap = angle + (was < angle ? -0.3f : 0.3f);
            Vector2 door = seated ? Ring(gap, Clear) : at, line = door - from;
            float near = Math.Max(0, Math.Min(1, Vector2.Dot(Centre - from, line) / Math.Max(0.01f, line.LengthSquared())));
            if (Vector2.Distance(from + line * near, Centre) < Clear - 0.15f)
            {
                float turn = Walker.Turn(was, seated ? gap : angle);
                int steps = (int)(Math.Abs(turn) / 0.5f);
                for (int i = 1; i <= steps; i++) w.Via.Add(Ring(was + turn * i / (steps + 1), Clear + 0.1f));
            }
            if (!seated) return;
            w.Via.Add(door);
            w.Via.Add(Ring(gap, 1.1f));
        }

        /// <summary>The team talk lands: everyone shows how they took it.</summary>
        public void React(IEnumerable<Reaction> list)
        {
            foreach (var r in list)
            {
                var p = places.FirstOrDefault(x => x.Who.Player.Spec.id == r.playerId);
                if (p == null) continue;
                p.Nod = clock + 0.3f + 0.7f * (float)rng.NextDouble();
                p.NodSize = r.delta >= 1 ? 1 : r.delta <= -2 ? -1 : 0.3f;
                if (r.delta >= 4) p.Hands.Do(p.Seated ? Gesture.Fists : Gesture.Clap, p.Nod, 1.8f);
                else if (r.delta >= 1 && rng.NextDouble() < 0.5) p.Hands.Do(Gesture.Clap, p.Nod, 1.3f);
                p.Lean = r.delta <= -2 ? 0.95f : r.delta >= 4 ? 0.3f : p.Lean;
            }
        }

        public void Speak(Gesture g, string playerId = null)
        {
            if (beat != Beat.Talk) return;
            speaker = places.FirstOrDefault(x => x.Who.Player.Spec.id == playerId);
            cuts.To("face", 3.6f);
            coachHands.Do(g, clock, 1.8f, speaker != null ? speaker.Who.Body.Chest : new Vector3(Centre.X, 1, Centre.Y + 2));
            coachMove = clock + 3;
        }

        /// <summary>A player speaks up: the coach turns to them, and the view turns with the coach.</summary>
        public void Ask(string playerId)
        {
            var asking = places.FirstOrDefault(x => x.Who.Player.Spec.id == playerId);
            if (asking == null || beat == Beat.Break || beat == Beat.Done) return;
            asking.Hands.Do(Gesture.Hands, clock + 0.3f, 1.7f);
            speaker = asking;
            coachMove = clock + 9;
            if (beat == Beat.Talk) cuts.To("single", 4);
        }

        /// <summary>The coach answers, over the shoulder, and the player takes it in.</summary>
        public void Answer(string playerId, bool suits)
        {
            var p = places.FirstOrDefault(x => x.Who.Player.Spec.id == playerId);
            if (p == null || beat != Beat.Talk) return;
            Speak(Gesture.Point, playerId);
            p.Nod = clock + 0.7f;
            p.NodSize = suits ? 1 : 0.5f;
            if (suits) p.Hands.Do(Gesture.Clap, clock + 1.1f, 1.1f);
        }

        public void End() { if (beat == Beat.Gather || beat == Beat.Talk) { beat = Beat.Break; clock = 0; } }
        public void Skip() => beat = Beat.Done;

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            if (beat == Beat.Gather && clock > 3.4f) { beat = Beat.Talk; cuts.To(speaker != null ? "single" : "face", 4); }
            if (beat == Beat.Break && clock > 4.4f) beat = Beat.Done;
            Vector3 middle = new Vector3(Centre.X, 1.15f, Centre.Y);
            Vector3 coachHead = coach.Body.Chest + new Vector3(0, 0.3f, 0);
            foreach (var p in places)
            {
                var body = p.Who.Body;
                var w = p.Who.Walk;
                bool in_ = beat == Beat.Break;
                p.Hands.Apply(body, clock);
                float nod = clock - p.Nod;
                Vector3 look = nod > 0 && nod < 1.4f && p.NodSize != 0 ? coachHead + new Vector3(0, p.NodSize < 0 ? -1.3f : 0.4f * MathF.Sin(nod * 11) * p.NodSize, 0) : coachHead;
                if (p.Lean > 0.75f && MathF.Sin(clock * 0.6f + p.At.X * 5) > 0) look = middle + new Vector3(0, -0.9f, 0);      // staring at the floor, getting breath back
                body.LookAt = look;
                if (in_)
                {
                    // Hands in, count of three, out.
                    float t = clock;
                    Vector2 dir = Vector2.Normalize(p.At - Centre);
                    if (t > 2.3f)
                    {
                        // Out: the five back onto the floor, the rest to the bench round the outside.
                        bool on = p.Who.Player.OnFloor;
                        Vector2 away = on ? p.At + new Vector2(dir.X * 1.2f - MathF.Sign(Centre.X) * 1.5f, 4.5f) : new Vector2(Centre.X + (dir.X < 0 ? -3.4f : 3.4f), -7.4f);
                        if (w.Goal != away) { w.Goal = away; w.Via.Clear(); if (on) w.Via.Add(Centre + new Vector2(dir.X < 0 ? -0.35f : 0.35f, 1.1f)); else w.Via.Add(Centre + new Vector2(dir.X < 0 ? -3.0f : 3.0f, 0.4f)); }
                        w.Top = on ? 2.6f : 1.7f;
                        body.LookAt = null;
                        w.Update(body, clock, dt);
                        p.Who.Near = true;
                        into.Add(p.Who);
                        continue;
                    }
                    w.Goal = Centre + dir * (p.Seated ? 0.85f : 2.1f);
                    w.Top = 1.9f;
                    w.Face = MathF.Atan2(-dir.X, -dir.Y);
                    float up = t > 1.5f ? 0.55f * Math.Min(1, (t - 1.5f) / 0.25f) : 0.05f * MathF.Sin(t * 9);
                    body.Reach(true, new Vector3(Centre.X + dir.X * 0.1f, 1.35f + up, Centre.Y + dir.Y * 0.1f), Math.Min(1, t / 0.5f));
                    w.Update(body, clock, dt);
                }
                else if (p.Seated && w.There && clock > 0.4f) body.Sit(p.At, p.Yaw, Arena.SeatHeight, p.Lean, clock, dt);
                else
                {
                    if (w.There && !p.Hands.Busy(clock)) Stand(p, body);
                    w.Update(body, clock, dt);
                }
                p.Who.Near = true;
                into.Add(p.Who);
            }
            var c = coach.Walk;
            // Held here, because on the way in the sideline still has its own idea of where the coach belongs.
            c.Goal = Centre + (beat == Beat.Break ? new Vector2(Centre.X < 0 ? -0.35f : 0.35f, -0.6f) : new Vector2(0, -0.55f));
            if (beat == Beat.Talk && clock > coachMove)
            {
                // Works round the group, player by player, with the odd look at the board.
                speaker = rng.NextDouble() < 0.75 ? places[rng.Next(Math.Min(5, places.Count))] : null;
                coachHands.Do(speaker == null ? Gesture.Palms : rng.NextDouble() < 0.6 ? Gesture.Point : Gesture.Hands, clock, 1.6f, speaker?.Who.Body.Chest ?? middle);
                coachMove = clock + 2.6f + 2 * (float)rng.NextDouble();
            }
            coach.Body.LookAt = speaker != null ? speaker.Who.Body.Chest + new Vector3(0, 0.35f, 0) : middle + new Vector3(0, -0.1f, 1.4f);
            if (speaker != null) c.Face = MathF.Atan2(speaker.At.X - c.At.X, speaker.At.Y - c.At.Y) * 0.6f;
            if (beat == Beat.Break && clock < 2.2f) coach.Body.Reach(true, new Vector3(Centre.X, 1.35f + 0.5f * Math.Max(0, Math.Min(1, (clock - 1.5f) / 0.25f)), Centre.Y - 0.1f), Math.Min(1, clock / 0.5f));
            else if (beat == Beat.Break) { if (!coachHands.Busy(clock)) coachHands.Do(Gesture.Clap, clock, 2); coachHands.Apply(coach.Body, clock); }
            else
            {
                // The free hand goes with the words between the pointing.
                if (beat == Beat.Talk && !coachHands.Busy(clock)) Gesturer.Speak(coach.Body, 0.4f);
                coachHands.Apply(coach.Body, clock);
            }
            // The board stays in the off hand.
            Vector3 f = coach.Body.Forward, r = new Vector3(f.Z, 0, -f.X);
            Vector3 hold = coach.Body.Chest + f * 0.34f - r * 0.2f - new Vector3(0, 0.2f, 0);
            coach.Body.Reach(false, hold, 0.95f);
            c.Update(coach.Body, clock, dt);
            BoardFace = Vector3.Normalize(new Vector3(0, 1, 0) + f * 0.6f);
            BoardUp = Vector3.Normalize(Vector3.Cross(Vector3.Cross(BoardFace, f), BoardFace));
            BoardAt = coach.Body.Left + f * 0.12f + r * 0.06f + new Vector3(0, 0.05f, 0);
            into.Add(coach);
            crowd.Clear();
            foreach (var p in places) crowd.Add(p.Who);
            crowd.Add(coach);
            Frame(dt, eye);
        }

        /// <summary>How people really stand round a huddle: hands on hips or behind the back, a hand on the next man's shoulder.</summary>
        void Stand(Place p, Performer b)
        {
            Vector3 f = b.Forward, r = new Vector3(f.Z, 0, -f.X), waist = b.World + new Vector3(0, 0.99f * b.Scale, 0);
            void Hand(bool right, Vector3 to, float w = 1) => b.Reach(right != b.Lefty, to, w);
            switch (p.Stance % 4)
            {
                case 0:
                    Hand(true, waist + r * 0.2f + f * 0.07f);
                    Hand(false, waist - r * 0.2f + f * 0.07f);
                    break;
                case 1:
                    // Behind the back.
                    Hand(true, waist - f * 0.17f + r * 0.03f);
                    Hand(false, waist - f * 0.19f - r * 0.03f + new Vector3(0, 0.03f, 0));
                    break;
                case 2:
                    // On the shoulder of whoever is sitting in front, if they are close enough.
                    var near = places.Where(x => x.Seated).OrderBy(x => Vector2.Distance(x.At, p.At)).First().Who.Body;
                    Vector3 shoulder = near.Chest + new Vector3(0, 0.13f, 0);
                    bool side = Vector3.Dot(shoulder - b.World, r) > 0;
                    if (Vector3.Distance(shoulder, b.Chest) < 1.0f) Hand(side, shoulder - f * 0.08f);
                    else Hand(side, waist + r * (side ? 0.2f : -0.2f) + f * 0.07f);
                    Hand(!side, waist + r * (side ? -0.2f : 0.2f) + f * 0.07f);
                    break;
                default:
                    // One hand on a hip, the other pulling at the collar.
                    Hand(p.Stance % 8 < 4, waist + r * (p.Stance % 8 < 4 ? 0.2f : -0.2f) + f * 0.07f);
                    Hand(p.Stance % 8 >= 4, b.Chest + f * 0.13f + r * (p.Stance % 8 >= 4 ? 0.05f : -0.05f) + new Vector3(0, 0.13f, 0));
                    break;
            }
        }

        /// <summary>
        /// Third person over the coach's shoulder while they come together and break up. In between, one still picture after
        /// another, and always the one who talks.
        /// </summary>
        void Frame(float dt, Eye eye)
        {
            if (beat != Beat.Talk && cuts.On != "wide") cuts.To("wide", 9);
            cuts.Update(dt, eye, crowd);
        }

        Cuts.View Shoulder()
        {
            float s = Centre.X < 0 ? 1 : -1;
            Vector3 him = coach.Body.World;
            // Level with the bench at the furthest, so no chair or head comes between.
            Vector3 stand = new Vector3(him.X + s * 0.5f, 1.98f, Math.Max(-7.9f, him.Z - 1.85f));
            // The talk card covers the foot of the picture, so everyone sits a little high in it.
            return new Cuts.View(stand, new Vector3(Centre.X - s * 0.05f, beat == Beat.Break ? 1.17f : 1.03f, Centre.Y + 1.3f), 54);
        }
    }
}
