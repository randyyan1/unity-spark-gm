using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// The timeout. Five on stools facing the coach, everyone else in a ring behind them, the whole building beyond.
    /// The main view is from behind the coach's back, with the players looking up at them. Whoever asks something gets a close-up.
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
        float clock, shotAt, coachMove;
        int shot;
        Place speaker;

        public Vector2 Centre;
        public bool Active => beat != Beat.Done;
        public bool Talking => beat == Beat.Talk;
        public Vector3 BoardAt, BoardUp = Vector3.UnitZ, BoardFace = Vector3.UnitY;
        public readonly Shape Stools = new Shape();

        public Huddle(MatchSim sim, Actor coach, Func<Agent, Actor> actorOf) { this.sim = sim; this.coach = coach; this.actorOf = actorOf; }

        public void Begin(Skeleton body)
        {
            var side = sim.Sides[Math.Max(0, sim.UserSide)];
            Centre = new Vector2(side.Index == 0 ? -7.6f : 7.6f, -4.7f);
            beat = Beat.Gather;
            clock = 0;
            shot = -1;
            shotAt = 0;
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
            c.At = c.Goal - new Vector2(0.6f, 2.4f);
            c.Yaw = c.Face = 0;
            c.Top = 1.8f;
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
            coachHands.Do(g, clock, 1.8f, speaker != null ? speaker.Who.Body.Chest : new Vector3(Centre.X, 1, Centre.Y + 2));
            coachMove = clock + 3;
            if (shot == 0 || shot == 3) { shot = 2; shotAt = clock; }
        }

        Place asking;
        /// <summary>A player speaks up: the camera finds them and the coach turns.</summary>
        public void Ask(string playerId)
        {
            asking = places.FirstOrDefault(x => x.Who.Player.Spec.id == playerId);
            if (asking == null || beat == Beat.Break || beat == Beat.Done) return;
            asking.Hands.Do(Gesture.Hands, clock + 0.3f, 1.7f);
            speaker = asking;
            coachMove = clock + 9;
            if (beat == Beat.Talk) { shot = 5; shotAt = clock; }
        }

        /// <summary>The coach answers, over the shoulder, and the player takes it in.</summary>
        public void Answer(string playerId, bool suits)
        {
            var p = places.FirstOrDefault(x => x.Who.Player.Spec.id == playerId);
            asking = null;
            if (p == null || beat != Beat.Talk) return;
            Speak(Gesture.Point, playerId);
            p.Nod = clock + 0.7f;
            p.NodSize = suits ? 1 : 0.5f;
            if (suits) p.Hands.Do(Gesture.Clap, clock + 1.1f, 1.1f);
            shot = 2;
            shotAt = clock;
        }

        public void End() { if (beat == Beat.Gather || beat == Beat.Talk) { beat = Beat.Break; clock = 0; } }
        public void Skip() => beat = Beat.Done;

        public void Update(float dt, List<Actor> into, Eye eye)
        {
            clock += dt;
            if (beat == Beat.Gather && clock > 3.4f) { beat = Beat.Talk; shot = asking != null ? 5 : 2; shotAt = clock; }
            if (beat == Beat.Break && clock > 2.3f) beat = Beat.Done;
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
            c.Goal = Centre + (beat == Beat.Break ? new Vector2(Centre.X < 0 ? -0.4f : 0.4f, -0.6f) : new Vector2(0, -0.55f));
            if (beat == Beat.Talk && clock > coachMove)
            {
                // Works round the group, player by player, with the odd look at the board.
                speaker = rng.NextDouble() < 0.75 ? places[rng.Next(Math.Min(5, places.Count))] : null;
                coachHands.Do(speaker == null ? Gesture.Palms : rng.NextDouble() < 0.6 ? Gesture.Point : Gesture.Hands, clock, 1.6f, speaker?.Who.Body.Chest ?? middle);
                coachMove = clock + 2.6f + 2 * (float)rng.NextDouble();
            }
            coach.Body.LookAt = speaker != null ? speaker.Who.Body.Chest + new Vector3(0, 0.35f, 0) : middle + new Vector3(0, -0.1f, 1.4f);
            if (speaker != null) c.Face = MathF.Atan2(speaker.At.X - c.At.X, speaker.At.Y - c.At.Y) * 0.6f;
            if (beat == Beat.Break) coach.Body.Reach(true, new Vector3(Centre.X, 1.35f + (clock > 1.5f ? 0.5f : 0), Centre.Y - 0.1f), 1);
            else coachHands.Apply(coach.Body, clock);
            // The board stays in the off hand.
            Vector3 f = coach.Body.Forward, r = new Vector3(f.Z, 0, -f.X);
            Vector3 hold = coach.Body.Chest + f * 0.34f - r * 0.2f - new Vector3(0, 0.2f, 0);
            coach.Body.Reach(false, hold, 0.95f);
            c.Update(coach.Body, clock, dt);
            BoardFace = Vector3.Normalize(new Vector3(0, 1, 0) + f * 0.6f);
            BoardUp = Vector3.Normalize(Vector3.Cross(Vector3.Cross(BoardFace, f), BoardFace));
            BoardAt = coach.Body.Left + f * 0.12f + r * 0.06f + new Vector3(0, 0.05f, 0);
            // From the coach's own eyes there is no coach in the way.
            if (shot != 1 && shot != 5 || beat == Beat.Break) into.Add(coach);
            Frame(dt, eye, middle);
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

        void Frame(float dt, Eye eye, Vector3 mid)
        {
            float s = Centre.X < 0 ? 1 : -1;
            if (beat == Beat.Gather)
            {
                // Low across the floor as they come together, scoreboard and far stand behind.
                float t = Math.Min(1, clock / 3.4f);
                t = t * t * (3 - 2 * t);
                eye.Set(new Vector3(Centre.X + s * (4.6f - 1.9f * t), 1.15f + 0.4f * t, Centre.Y - 4.6f + 0.9f * t), mid + new Vector3(0, 0.55f - 0.2f * t, 0.6f), 46 - 5 * t, shot != 0);
                shot = 0;
                return;
            }
            if (beat == Beat.Break)
            {
                // From the open corner of the ring, with the coach stepping to the other side of it.
                eye.Set(new Vector3(Centre.X + s * 2.0f, 0.6f, Centre.Y - 1.75f), mid + new Vector3(0, 0.5f, 0.35f), 58, shot != 9);
                shot = 9;
                return;
            }
            // The talk card covers the foot of the picture, so everyone sits a little high in it.
            float held = clock - shotAt;
            bool cut = false;
            if (held > (shot == 2 ? 13 : shot == 5 ? 60 : 6)) { shot = shot != 2 ? 2 : (turns = (turns + 1) % 3) == 0 ? 1 : turns + 2; shotAt = clock; held = 0; }
            if (shot != lastShot) { cut = true; lastShot = shot; }
            if (shot == 1)
            {
                // Inside the ring. Eyes drift from face to face and settle on whoever is being spoken to.
                float pan = MathF.Sin(held * 0.33f) * 0.55f;
                Vector3 look = speaker != null ? speaker.Who.Body.Chest + new Vector3(0, 0.38f, 0) : mid + new Vector3(MathF.Sin(pan) * 2, 0.02f, MathF.Cos(pan) * 2);
                eye.Ease(new Vector3(Centre.X + 0.05f * MathF.Sin(held * 0.9f), 1.36f + 0.02f * MathF.Sin(held * 1.3f), Centre.Y - 0.95f), look - new Vector3(0, 0.2f, 0), 58, 2.2f, dt, cut);
            }
            else if (shot == 2)
            {
                // Over the coach's back: the suit fills the middle of the foreground, the faces look up past it.
                Vector3 to = speaker != null ? new Vector3((speaker.At.X - Centre.X) * 0.22f, 0, 0) : Vector3.Zero;
                eye.Ease(new Vector3(coach.Body.World.X + s * (0.42f - held * 0.012f), 1.9f, coach.Body.World.Z - 1.75f - held * 0.02f), mid + to + new Vector3(-s * 0.05f, -0.12f, 1.3f), 54, 2.5f, dt, cut);
            }
            else if (shot == 5 && asking != null)
            {
                // From beside the coach, close on whoever has something to say.
                Vector3 face = asking.Who.Body.Chest + new Vector3(0, 0.3f, 0);
                Vector2 way = Vector2.Normalize(Centre - new Vector2(0, 0.5f) - asking.At), off = new Vector2(way.Y, -way.X);
                Vector3 stand = new Vector3(asking.At.X + way.X * 1.85f + off.X * 0.4f * s, face.Y + 0.1f, asking.At.Y + way.Y * 1.85f + off.Y * 0.4f * s);
                eye.Ease(stand, face - new Vector3(0, 0.26f, 0), 38, 3, dt, cut);
            }
            else if (shot == 3)
            {
                float a = 0.5f + held * 0.05f;
                eye.Set(new Vector3(Centre.X + s * 6.5f * MathF.Sin(a), 2.7f + held * 0.12f, Centre.Y - 6.5f * MathF.Cos(a)), mid + new Vector3(0, -0.1f, 0.8f), 40, cut);
            }
            else
            {
                // Past a player's shoulder, looking back at the coach.
                eye.Set(new Vector3(Centre.X - s * (1.5f - held * 0.03f), 1.62f, Centre.Y + 2.15f), new Vector3(coach.Body.World.X, 1.24f, coach.Body.World.Z), 36, cut);
            }
        }
        int lastShot, turns;
    }
}
