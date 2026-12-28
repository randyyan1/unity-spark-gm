using System;
using System.Linq;

namespace Bm.Match
{
    // What the four without the ball do while the fifth has it. Nobody waits on a spot: they cut and are replaced, screen
    // for each other, trade places, drift with a drive, and take a handoff. The man with the ball works his defender.
    public sealed partial class MatchSim
    {
        float flowAt, tripAt;
        string tripHow = "";
        Agent offScreener, offRunner, handTo;
        int offStage;
        float offSince, handSince;

        void ResetFlow()
        {
            flowAt = Time + rng.Range(0.3f, 0.9f);
            offScreener = offRunner = handTo = null;
            foreach (var a in all) { a.Hustle = 0; a.IdleFor = 0; a.ProbeUntil = 0; }
        }

        /// <summary>Seconds a player likes to keep a ball he has no quick answer with. Creators work; big men move it on.</summary>
        float TouchTime(Agent a)
        {
            float t = 2.2f + 1.8f * M.R(a.Rt.handle) + (a.Archetype == "Shot Creator" ? 0.8f : a.Archetype == "Floor General" ? 0.6f : a.Archetype == "3&D Wing" ? -0.5f : 0);
            if (a.Big && a.Rt.handle < 65) t = 1.3f;
            return t * (1 - (a.Team.Tactics.pace - 100) * 0.012f) * rng.Range(0.75f, 1.25f);
        }

        /// <summary>Send a player to a new place on the floor, at a given effort until he gets there.</summary>
        static void Go(Agent a, Vec2 spot, float hustle) { a.Spot = spot; a.Hustle = hustle; a.IdleFor = 0; }

        bool Free(Agent a) => a != Ball.Holder && !(Ball.State == BallState.Pass && Ball.To == a) && Time >= a.CutUntil && Time >= a.ScreenUntil
            && !Parked(a) && a != offScreener && a != offRunner && a != handTo && InFrontcourt(a.Pos, Offense) && !a.Busy
            && !(play == "pnr" && a == screener && playStage < 2) && !(play == "three" && (a == playMan || a == screener) && playStage < 3) && !(play == "post" && a == playMan);

        /// <summary>One new action for the four off the ball, every second or so.</summary>
        void Flow(float step)
        {
            var side = Sides[Offense];
            var h = Ball.Holder ?? Ball.To;
            if (h == null || !InFrontcourt(h.Pos, Offense) || play == "") return;
            foreach (var a in side.Five) a.IdleFor = a.Vel.Length < 2.5f ? a.IdleFor + step : 0;
            OffBallScreen();
            Handoff();
            KeepRoom(side, h);
            bool clearOut = play == "iso" || play == "post";
            // Nobody stands still for long, whatever else is going on.
            foreach (var a in side.Five)
                if (Free(a) && drive == null && a.IdleFor > a.Patience)
                {
                    a.Patience = rng.Range(0.5f, 1.5f) * (clearOut ? 1.5f : 1);
                    Shake(a, h);
                }
            if (Time < flowAt || drive != null) return;
            flowAt = Time + rng.Range(1.5f, 2.8f) * (clearOut ? 2 : 1) * (1 - (side.Tactics.pace - 100) * 0.015f);
            var free = side.Five.Where(Free).ToList();
            if (free.Count < 2 || MathF.Min(ShotClock, Clock) < 4) return;
            float cut = 1, pin = 0.8f, swap = 0.3f, hand = 0.55f;
            switch (side.Tactics.offense)
            {
                case "Motion 2K": cut = 1.6f; pin = 1.5f; break;
                case "5-Out Pace": cut = 1.2f; hand = 1.1f; pin = 0.5f; break;
                case "Horns Flare": pin = 1.9f; hand = 0.7f; break;
                case "Triangle Split": cut = 1.8f; swap = 1.1f; break;
                case "Pick & Roll Spread": cut = 0.6f; pin = 0.6f; swap = 1; break;
            }
            if (clearOut) hand = pin = 0;
            if (LaneTaken(null)) cut = 0;
            if (offScreener != null || play == "three" && playStage < 3) pin = 0;
            if (handTo != null || play == "pnr" && playStage < 2 || Time - caughtAt < 0.6f || Ball.State != BallState.Held || h.Rt.handle < 45) hand = 0;
            if (cut + pin + swap + hand <= 0) return;
            float roll = rng.Next() * (cut + pin + swap + hand);
            if ((roll -= cut) < 0)
            {
                // Cut to the rim; a team-mate fills the place left behind, and the cutter runs out to his.
                var a = Pick(free, p => M.R(p.Rt.offball) + 0.5f * M.R(p.Rt.speed) + (p == lastPasser ? 0.7f : 0) - (RimDistance(p) < 13 ? 2 : 0) + rng.Next() * 0.7f);
                var b = Pick(free.Where(p => p != a), p => -Vec2.Distance(p.Spot, a.Spot) * 0.05f - (RimDistance(p) < 13 ? 1 : 0) + rng.Next() * 0.5f);
                if (RimDistance(a) < 13) return;
                Vec2 left = a.Spot;
                StartCut(a, 0);
                Go(a, b.Spot, 0.8f);
                Go(b, left, 0.75f);
            }
            else if ((roll -= pin) < 0)
            {
                // A screen away from the ball frees a shooter.
                offRunner = Pick(free, p => p.Gravity + 0.3f * M.R(p.Rt.offball) - (RimDistance(p) < 13 ? 1 : 0) + rng.Next() * 0.5f);
                offScreener = Pick(free.Where(p => p != offRunner), p => M.R(p.Rt.strength) + (p.Big ? 0.5f : 0) - Vec2.Distance(p.Pos, offRunner.Pos) * 0.02f + rng.Next() * 0.3f);
                offStage = 0;
                offSince = Time;
            }
            else if ((roll -= swap) < 0)
            {
                // Trade places, one high and one low.
                var a = free[(int)(rng.Next() * (free.Count - 0.01f))];
                var b = Pick(free.Where(p => p != a), p => -Vec2.Distance(p.Pos, a.Pos) + rng.Next() * 8);
                Vec2 s = a.Spot;
                Go(a, b.Spot, 0.7f);
                Go(b, s, 0.8f);
            }
            else
            {
                handTo = Pick(free, p => M.R(p.Rt.speedBall) + 0.4f * M.R(p.Rt.handle) - (p.Big ? 0.8f : 0) - Vec2.Distance(p.Pos, h.Pos) * 0.03f + rng.Next() * 0.4f);
                handSince = Time;
                if (handTo.Big || Vec2.Distance(handTo.Pos, h.Pos) > 26) handTo = null;
            }
        }

        static readonly Vec2[] openSpots = Spots(40.5f, 22.6f, 40.5f, -22.6f, 25, 18.5f, 25, -18.5f, 17.5f, 9.5f, 17.5f, -9.5f, 33, 21.5f, 33, -21.5f, 40.5f, 12, 40.5f, -12, 31, 0);
        const int Inside = 8;
        float roomAt;

        /// <summary>Spacing. Whoever ends up in the same part of the floor as the ball or a team-mate slides to the emptiest place near by.</summary>
        void KeepRoom(Side side, Agent h)
        {
            if (Time < roomAt) return;
            roomAt = Time + 0.2f;
            float dir = Dir(Offense);
            Vec2 ball = new Vec2(h.Pos.x * dir, h.Pos.z * dir);
            float Room(Agent a, Vec2 at) => side.Five.Where(m => m != a).Min(m => Vec2.Distance(m == h ? ball : m.Spot, at));
            Agent tight = null;
            float least = 16.5f;
            foreach (var a in side.Five)
            {
                if (!Free(a) || drive != null && RimDistance(a) < 15) continue;
                float r = Room(a, a.Spot) + (a == screener && play == "pnr" ? 4 : 0);
                if (r < least) { least = r; tight = a; }
            }
            if (tight == null) return;
            float best = least + 1;
            Vec2 to = tight.Spot;
            for (int i = 0; i < openSpots.Length; i++)
            {
                Vec2 at = openSpots[i];
                float score = MathF.Min(Room(tight, at), 19) - 0.12f * Vec2.Distance(at, tight.Pos * dir) + (i < 2 ? 2.5f : 0) + (i >= Inside ? 3 - 8 * tight.Gravity : 3 * tight.Gravity) + rng.Next();
                if (score > best) { best = score; to = at; }
            }
            Go(tight, to, 0.85f);
        }

        /// <summary>On his way somewhere he goes round a team-mate rather than past his shoulder.</summary>
        Vec2 Round(Agent a, Vec2 to)
        {
            Vec2 way = to - a.Pos, push = default;
            float far = way.Length;
            if (far < 3) return to;
            way = way.Normal;
            foreach (var m in a.Team.Five)
            {
                if (m == a) continue;
                Vec2 off = a.Pos - (m.Pos + m.Vel * 0.3f);
                float d = off.Length;
                if (d > 13 || d < 0.1f || Vec2.Dot(off, way) > 2) continue;
                // To whichever side of him the way already leads.
                Vec2 side = way.Side;
                float lean = Vec2.Dot(off, side) >= 0 ? 1 : -1;
                push += side * lean * ((13 - d) / 13);
            }
            if (push.Length < 0.05f) return to;
            Vec2 at = a.Pos + (way + push * 1.3f).Normal * MathF.Min(far, 9);
            return new Vec2(M.Clamp(at.x, -45.5f, 45.5f), M.Clamp(at.z, -23.5f, 23.5f));
        }

        /// <summary>One at a time under the basket: is a team-mate already cutting, driving or standing there?</summary>
        bool LaneTaken(Agent but) => drive != null || Sides[Offense].Five.Any(m => m != but && (Time < m.CutUntil || RimDistance(m) < 11));

        /// <summary>A cut is over once he has got to the rim and no pass is coming: he clears out along the baseline.</summary>
        void EndCuts()
        {
            foreach (var a in Sides[Offense].Five)
                if (Time < a.CutUntil && a != Ball.Holder && Ball.To != a && RimDistance(a) < 4.5f) { a.CutUntil = Time; a.Hustle = 0.85f; }
        }

        /// <summary>A small move to stay alive: along the arc, or from one block to the other, to where the passer can see him.</summary>
        void Shake(Agent a, Agent h)
        {
            float dir = Dir(Offense);
            Vec2 at = new Vec2(a.Spot.x, a.Spot.z), from = new Vec2(at.x - RimX, at.z);
            if (from.Length < 15)
            {
                float z = h.Pos.z * dir;
                bool flash = rng.Chance(0.3f);
                Go(a, flash ? new Vec2(30, (at.z >= 0 ? 1 : -1) * 8) : new Vec2(39.5f, (z >= 0 ? -1 : 1) * rng.Range(10, 13)), 0.7f);
                return;
            }
            float angle = MathF.Atan2(from.z, -from.x), turn = rng.Range(0.08f, 0.2f) * (rng.Chance(0.5f) ? 1 : -1);
            // Away from the nearest team-mate, so the floor stays spread.
            var close = Sides[Offense].Five.Where(m => m != a).OrderBy(m => Vec2.Distance(m.Spot, a.Spot)).First();
            float his = MathF.Atan2(close.Spot.z, RimX - close.Spot.x);
            if (MathF.Abs(his - angle) < 0.6f) turn = MathF.Abs(turn) * (his > angle ? -1 : 1);
            angle = M.Clamp(angle + turn, -1.5f, 1.5f);
            float r = 24.6f;
            var next = new Vec2(RimX - MathF.Cos(angle) * r, M.Clamp(MathF.Sin(angle) * r, -22.7f, 22.7f));
            next.x = M.Clamp(next.x, 15, 41);
            Go(a, next, 0.62f);
        }

        void OffBallScreen()
        {
            if (offScreener == null) return;
            var s = offScreener;
            var r = offRunner;
            var d = Guarding(r);
            if (d == null || Time - offSince > 3.5f || s == Ball.Holder || r == Ball.Holder || drive != null || !s.OnFloor || !r.OnFloor) { offScreener = offRunner = null; return; }
            float dir = Dir(Offense);
            if (offStage == 0)
            {
                Vec2 to = d.Pos + (Ball.Floor - d.Pos).Normal * 2.2f;
                s.Spot = new Vec2(to.x * dir, to.z * dir);
                s.Hustle = 0.85f;
                // The shooter sets his man up with a step the other way.
                if (Vec2.Distance(s.Pos, to) > 3) return;
                offStage = 1;
                s.Do(Act.Screen, 0.9f, Nearest(s.Pos, Sides[1 - Offense]));
                s.ScreenUntil = Time + 0.9f;
                ScreenContact(d, s, false);
                Vec2 place = r.Spot;
                float z = Ball.Z * dir;
                bool high = place.x > 32;
                Go(r, high ? new Vec2(23.5f, (place.z >= 0 ? 1 : -1) * 16.5f) : new Vec2(40.5f, (z >= 0 ? -1 : 1) * 22.6f), 1);
                r.DecideAt = Time;
                handBack = place;
            }
            else if (Time > s.ScreenUntil)
            {
                // The screener opens up to the ball, or steps out if he can shoot.
                if (s.Gravity < 0.45f && rng.Chance(0.6f)) { s.CutUntil = Time + 1.1f; Go(s, new Vec2(36, (handBack.z >= 0 ? 1 : -1) * 8), 0.8f); }
                else Go(s, handBack, 0.75f);
                offScreener = offRunner = null;
            }
        }
        Vec2 handBack;

        void Handoff()
        {
            if (handTo == null) return;
            var h = Ball.Holder;
            var r = handTo;
            if (h == null || h == r || pendingShot != null || drive != null || Time - handSince > 2.6f || !r.OnFloor || Phase != Phase.Live) { handTo = null; return; }
            // They come together, the taker running past the shoulder.
            Vec2 meet = Vec2.Lerp(h.Pos, r.Pos, 0.4f);
            h.Probe = meet;
            h.ProbeUntil = Time + 0.3f;
            r.Target = meet;
            r.Hustle = 1;
            if (Vec2.Distance(h.Pos, r.Pos) > 4.2f) return;
            var d = Guarding(r);
            Vec2 rim = Rim(Offense);
            handTo = null;
            if (d != null) ScreenContact(d, h, true);
            Vec2 left = h.Spot;
            ThrowPass(h, r, true);
            lastPasser = h;
            h.Do(Act.Screen, 0.55f, Guarding(r));
            h.ScreenUntil = Time + 0.55f;
            h.CutUntil = 0;
            Go(h, h.Big ? new Vec2(37, (left.z >= 0 ? 1 : -1) * 8) : r.Spot, 0.8f);
            turnCorner = r;
            turnVia = Vec2.Lerp(h.Pos, rim, 0.3f) + (r.Vel.Length > 1 ? r.Vel.Normal * 4 : new Vec2(0, 0));
        }
        Agent turnCorner;
        Vec2 turnVia;

        /// <summary>The handler never just stands with it: he slides along the arc on the bounce, changes hands, and looks for a gap.</summary>
        Vec2 ProbeSpot(Agent h)
        {
            if (Time > h.ProbeUntil || Vec2.Distance(h.Pos, h.Probe) < 1.5f)
            {
                float dir = Dir(Offense), z = h.Pos.z * dir, x = h.Pos.x * dir;
                // Both ways are looked at; the one with fewer team-mates in it wins, and he would rather keep going than turn back.
                float nx = 0, nz = 0, best = -1e9f;
                for (int way = -1; way <= 1; way += 2)
                {
                    float tx = M.Clamp(x + rng.Range(-2.5f, 3), 15, MathF.Max(24, MathF.Min(x, 36))), tz = M.Clamp(z + way * rng.Range(4, 9), -21, 21);
                    float room = MathF.Min(16, h.Team.Five.Where(m => m != h && m != screener).Min(m => MathF.Min(Vec2.Distance(m.Spot, new Vec2(tx, tz)), Vec2.Distance(m.Pos * dir, new Vec2(tx, tz)))));
                    float score = room + 0.3f * way * h.Vel.z * dir + rng.Range(0, 4) - (way * z > 14 ? 8 : 0);
                    if (score > best) { best = score; nx = tx; nz = tz; }
                }
                h.Probe = At(Offense, nx, nz);
                h.ProbeUntil = Time + rng.Range(0.8f, 1.5f);
                h.ProbeEffort = rng.Range(0.46f, 0.72f);
            }
            return h.Probe;
        }

        /// <summary>Getting up the floor: two wide, one down the middle, the rebounder last. Defenders run to the paint first.</summary>
        void RunLane(Agent a, Agent guard)
        {
            float dir = Dir(Offense), age = Time - tripAt;
            bool fast = tripHow == "rebound" || tripHow == "steal";
            float wing = MathF.Abs(a.Spot.z) > 10 ? 21.5f : 6;
            float z = (a.Spot.z >= 0 ? 1 : -1) * wing, x = a.Pos.x * dir;
            var h = Ball.Holder;
            if (fast && age < 1.6f && a == guard && h != null && h != guard)
            {
                // The outlet: to the side the board came down on, near the line.
                a.Target = new Vec2(-dir * 27, (h.Pos.z >= 0 ? 1 : -1) * 17);
                a.Effort = 0.9f;
                a.Look = Ball.Floor;
                return;
            }
            a.Target = At(Offense, MathF.Min(MathF.Max(x + 14, 6), a.Spot.x), M.Lerp(a.Pos.z * dir, z, 0.75f));
            float motor = M.R(a.Rt.motor), quick = M.R(a.Rt.speed);
            a.Effort = fast ? (a == lastBoarder ? 0.55f : a.Big ? 0.62f + 0.2f * motor : 0.8f + 0.2f * quick) : (a.Big ? 0.5f : 0.6f) + 0.15f * motor;
        }
        Agent lastBoarder;
    }
}
