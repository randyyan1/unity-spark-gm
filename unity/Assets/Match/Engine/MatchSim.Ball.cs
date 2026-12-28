using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    // Passing, shooting, blocks and rebounds: everything the ball does.
    public sealed partial class MatchSim
    {
        sealed class ShotPlan
        {
            public Agent Shooter;
            public Act Act;
            public string Zone;
            public float ReleaseAt, Chance;
            public float Contest;
            public int How;
            public bool Three, Made, Fouled, OffCatch, Settled;
            public Agent Fouler, Blocker, Contester;
            /// <summary>The man he dunks on.</summary>
            public Agent Under;
        }

        ShotPlan pendingShot, flying, rejected;

        /// <summary>The shooter being blocked right now and the man doing it, or null.</summary>
        public (Agent shooter, Agent by)? Rejection => rejected != null && Time < rejected.ReleaseAt + 0.6f ? (rejected.Shooter, rejected.Blocker) : ((Agent, Agent)?)null;

        // ---- how good is a shot ------------------------------------------------

        /// <summary>How well a shot from here is defended, 0 to 1, by whoever is close, facing it and long enough to bother it.</summary>
        float Contest(Agent shooter, Vec2 from, bool atRim, out Agent by)
        {
            by = null;
            float best = 0, sum = 0;
            Vec2 rim = Rim(shooter.Team.Index);
            Vec2 toRim = (rim - from).Normal;
            foreach (var d in Sides[1 - shooter.Team.Index].Five)
            {
                Vec2 v = d.Pos - from;
                float dist = v.Length;
                float length = (d.Reach - shooter.HeightFt * 1.33f - 2.2f) * 0.35f;
                float range = (atRim ? 5.4f : 6.2f) + length;
                float c = M.Clamp01(1 - (dist - 2.1f) / (range - 2.1f));
                if (c <= 0) continue;
                float front = Vec2.Dot(v * (1 / MathF.Max(dist, 0.1f)), toRim);
                c *= 0.72f + 0.28f * M.Clamp01(front + 0.3f);
                float rating = atRim ? d.Skill(d.Rt.interiorD) + d.Perk("anchor_rim") * 0.05f : d.Skill(d.Rt.perimD) + d.Perk("challenger") * 0.05f;
                c *= 0.52f + 0.52f * rating;
                // A gambler reaches for the ball first and gets a hand up late.
                c *= 1 - 0.05f * d.Team.Tactics.risk;
                if (Time < d.StunUntil) c *= 0.55f;
                if (c > best) { best = c; by = d; }
                sum += c;
            }
            return M.Clamp01(best + (sum - best) * 0.35f);
        }

        float Nerve(Agent a)
        {
            bool clutch = Q >= 4 && Clock < 180 && Math.Abs(Margin(0)) <= 8;
            return clutch ? (a.Rt.clutch - 70) * 0.0022f : 0;
        }

        /// <summary>The chance this player makes this kind of shot from here against this much defence.</summary>
        float MakeChance(Agent a, Act act, Vec2 from, float contest)
        {
            float dist = Vec2.Distance(from, Rim(a.Team.Index));
            float p;
            float deadeye = a.Perk("deadeye");
            switch (act)
            {
                case Act.DunkOne: case Act.DunkTwo: case Act.AlleyOop:
                    p = (0.82f + 0.14f * a.Skill(act == Act.DunkTwo ? MathF.Max(a.Rt.standDunk, a.Rt.dunk) : a.Rt.dunk)) * (1 - PosterCost(a, contest > 0 ? InFront(a, from) : null, contest));
                    break;
                case Act.Layup: case Act.Euro: case Act.Reverse:
                    p = (0.535f + 0.37f * a.Skill(a.Rt.layup) + (act == Act.Euro ? 0.02f : 0)) * (1 - (0.47f - 0.035f * a.Perk("acrobat")) * contest);
                    break;
                case Act.Hook:
                    p = (0.35f + 0.34f * a.Skill((a.Rt.post + a.Rt.close) / 2)) * (1 - 0.33f * contest);
                    break;
                case Act.Floater:
                    p = (0.31f + 0.32f * a.Skill(a.Rt.close)) * (1 - 0.3f * contest);
                    break;
                default:
                    if (IsThree(from, a.Team.Index))
                    {
                        p = (0.230f + 0.33f * a.Skill(a.Rt.three)) * (1 - (0.48f - deadeye * 0.03f) * contest);
                        float deep = dist - 25.5f;
                        if (deep > 0) p *= MathF.Max(0.1f, 1 - deep * (0.05f - a.Perk("limitless_range") * 0.009f));
                    }
                    else
                    {
                        p = (0.242f + 0.32f * a.Skill(a.Rt.mid)) * (1 - (0.42f - deadeye * 0.03f) * contest);
                        p += MathF.Max(0, 12 - dist) * 0.012f;
                    }
                    if (act == Act.StepbackShot || act == Act.Fade) p *= 0.88f + 0.1f * a.Skill(a.Rt.shotIq);
                    break;
            }
            // Shots on the move are harder, and good footwork takes some of that away.
            if (act == Act.JumpShot) p *= 1 - M.Clamp01((a.Vel.Length - 5) / 16f) * (0.3f - 0.18f * a.Skill(a.Rt.shotIq));
            var us = a.Team;
            var them = Sides[1 - us.Index];
            p += (us.Spec.chemistry - them.Spec.chemistry) * 0.0025f + M.Clamp(us.Momentum - them.Momentum, -100, 100) * 0.00012f;
            // Comfortable leads breed soft minutes, and the side behind plays with an edge.
            p -= M.Clamp(us.Score - them.Score, -26, 26) * 0.0016f;
            p += us.Index == 0 ? 0.008f : -0.008f;
            p += (Effort(us) - Effort(them)) * 0.012f + Nerve(a);
            p += PlanShot(us, them) + BriefShot(a, dist < 9 ? 0 : IsThree(from, us.Index) ? 2 : 1) - BriefStop(Guarding(a)) * contest;
            p += BadgeShot(a, act, act == Act.JumpShot || act == Act.StepbackShot || act == Act.Fade, Ball.Holder == a ? movesSinceCatch == 0 && Time - caughtAt < 1.5f : true);
            p += StyleShot(a, act, contest);
            return M.Clamp(p, 0.03f, 0.97f);
        }

        float Effort(Side s) => Elapsed < s.EffectUntil ? s.EffortBoost : 0;
        float Calm(Side s) => Elapsed < s.EffectUntil ? s.Calm : 0;

        /// <summary>The finish or jumper this player would go to from here.</summary>
        Act ChooseShot(Agent a, float contest, out bool atRim)
        {
            float dist = RimDistance(a);
            bool moving = a.Vel.Length > 7;
            atRim = dist < 9;
            if (dist < 6.5f)
            {
                bool rise = a.Rt.dunk >= 72 && a.HeightFt > 6 && a.Energy > 35;
                float urge = M.R(a.Rt.dunk) * (1.1f - contest) + a.Perk("posterizer") * 0.1f + (a.Archetype == "Rim Runner" ? 0.15f : 0);
                if (moving && rise && (contest < InTheWay ? urge > 0.56f : WantsPoster(a, InFront(a, a.Pos), contest))) return a.Rt.dunk > 74 && Whim(a) > TwoHanded(a) * 0.6f ? Act.DunkOne : Act.DunkTwo;
                if (!moving && dist < 4.2f && a.HeightFt > 6.4f && M.R(a.Rt.standDunk) * (1.15f - contest) > 0.6f) return Act.DunkTwo;
                if (!moving && a.Big && a.Rt.post > 62 && (play == "post" && a == playMan || dist > 4 && Whim(a) < 2 * Moves.Share(a.Style, Moves.Shot, 4))) return Act.Hook;
                if (a.Rt.handle > 60 && contest > 0.25f && Whim(a) < 2.5f * Moves.Share(a.Style, Moves.Finish, Moves.Euro)) return Act.Euro;
                return MathF.Abs((a.Pos - Rim(a.Team.Index)).z) > 4 && rngFlip(a) ? Act.Reverse : Act.Layup;
            }
            if (dist < 12 && a.Big && !moving && a.Rt.post > a.Rt.mid - 6 && (play == "post" && a == playMan || Whim(a) < 2 * Moves.Share(a.Style, Moves.Shot, 4))) return Act.Hook;
            if (dist < 14 && moving) return Act.Floater;
            atRim = false;
            if (contest > 0.42f && dist < 22 && a.Rt.mid > 74) return Act.Fade;
            return Act.JumpShot;
        }
        static bool rngFlip(Agent a) => ((int)(a.Pos.x * 7) & 1) == 0;

        // ---- shooting ----------------------------------------------------------

        void StartShot(Agent a, Act act)
        {
            float quick = act == Act.JumpShot ? 0.56f - 0.14f * M.R(a.Rt.three) : act == Act.StepbackShot || act == Act.Fade ? 0.62f : 0.5f;
            quick += Tempo(a, act);
            a.Combo.Clear();
            a.PullUp = false;
            var p = new ShotPlan { Shooter = a, Act = act, ReleaseAt = Time + quick };
            float d = RimDistance(a);
            p.Three = d > 14 && IsThree(a.Pos, a.Team.Index);
            p.Zone = p.Three ? "three" : d < 9 ? "rim" : "mid";
            a.Do(act, quick + 0.5f);
            a.FromNow(Turn);
            if (d < 14 && !Jumper(act) && act != Act.Hook) a.How = p.How = PickFinish(a, act, Contest(a, a.Pos, true, out _) < 0.2f);
            a.Look = Rim(a.Team.Index);
            a.Stance = false;
            // Drives carry the finisher the last steps to the rim. Jumpers go up from where they stand.
            if (d < 14 && act != Act.Hook) { a.Target = a.Pos + (Rim(a.Team.Index) - a.Pos).Normal * MathF.Max(0, d - 1.8f); a.Effort = 0.85f; }
            else a.Target = a.Pos;
            pendingShot = p;
            drive = null;
            MeetAtRim(p);
            // Whoever is close goes up with the shooter.
            foreach (var def in Sides[1 - a.Team.Index].Five)
                if (Vec2.Distance(def.Pos, a.Pos) < 6.5f && !def.Busy)
                    def.Do(d < 9 && def.Skill(def.Rt.block) > 0.45f ? Act.Block : Act.Contest, 0.85f);
        }

        /// <summary>
        /// Decides the shot a moment before the ball leaves the hand, so that a blocker is already in the air to meet it.
        /// </summary>
        void SettleShot(ShotPlan p)
        {
            p.Settled = true;
            var a = p.Shooter;
            // A pass only earns an assist if the scorer went more or less straight up with it.
            assistLive = assistLive && Time - caughtAt < 2.4f && movesSinceCatch <= 1;
            bool atRim = p.Zone == "rim";
            float contest = Contest(a, a.Pos, atRim, out var by);
            p.Contester = by;
            p.Contest = contest;
            p.OffCatch = movesSinceCatch == 0 && Time - caughtAt < 1.8f;
            p.Chance = MakeChance(a, p.Act, a.Pos, contest);
            var def = Sides[1 - a.Team.Index];
            bool dunk = Dunk(p.Act);

            if (by != null && contest > 0.12f)
            {
                float foul = (atRim ? 0.175f : p.Zone == "mid" ? 0.05f : 0.014f) * (0.45f + contest);
                foul *= 1.35f - 0.55f * by.Skill(by.Rt.interiorD);
                foul *= 0.85f + 0.3f * M.R(a.Rt.strength);
                foul *= IntensityFoul(def.Tactics.defIntensity) * (1 - 0.12f * Calm(def));
                if (by.Box.pf >= 4) foul *= 0.75f;
                p.Fouled = rng.Chance(M.Clamp(foul, 0, 0.45f));
                p.Fouler = by;
            }
            p.Made = rng.Chance(p.Fouled ? p.Chance * 0.62f : p.Chance);
            if (!p.Made && !p.Fouled && !p.Three)
            {
                foreach (var d in def.Five)
                {
                    float near = Vec2.Distance(d.Pos, a.Pos);
                    if (near > 5.5f) continue;
                    float reach = M.Clamp01((d.Reach - a.HeightFt * 1.33f - 0.8f) / 4f);
                    float c = (atRim ? 0.53f : 0.16f) * d.Skill(d.Rt.block) * d.Skill(d.Rt.block) * (0.4f + reach) * (1.25f - near / 5.5f) * (1 + d.Perk("anchor_rim") * 0.12f);
                    if (dunk) c *= 0.5f;
                    if (!rng.Chance(c)) continue;
                    p.Blocker = d;
                    d.Do(Act.Block, 0.8f);
                    rejected = p;
                    break;
                }
            }
        }

        void ReleaseShot()
        {
            var p = pendingShot;
            pendingShot = null;
            if (!p.Settled) SettleShot(p);
            var a = p.Shooter;
            bool dunk = Dunk(p.Act);
            flying = p;
            lastShooter = a;
            Vec2 rim = Rim(a.Team.Index);
            float dist = RimDistance(a), late = M.Clamp(Time - p.ReleaseAt, 0, Turn);     // it left between two turns, at the top of the jump
            if (p.Blocker != null)
            {
                Ball.Y = a.HeightFt + 2;
                Ball.Fly(BallState.Shot, late, new Ball.Leg(M.Lerp(a.Pos.x, rim.x, 0.2f), a.HeightFt + 3, M.Lerp(a.Pos.z, rim.z, 0.2f), 0.14f));
                return;
            }
            Ball.Y = a.HeightFt * 1.2f + a.Height;
            if (dunk && p.Made) { Ball.Fly(BallState.Shot, late, new Ball.Leg(rim.x, 10.1f, rim.z, 0.16f, Hit.Net)); return; }
            bool bank = dist < 9 && !dunk && p.Act != Act.Floater && MathF.Abs(a.Pos.z) > 0.8f && rng.Chance(0.6f);
            Ball.Fly(BallState.Shot, late, ToRim(rim, dist, dunk ? 0.16f : dist < 9 ? Ball.Hang(1.5f) : Ball.Hang(2.6f + dist * 0.17f), p.Made, bank));
        }

        /// <summary>
        /// The way in, or the way out: clean, off the glass, or round the rim first. Only the look of it is decided
        /// here. Whether it drops was settled at the release.
        /// </summary>
        Ball.Leg[] ToRim(Vec2 rim, float dist, float seconds, bool made, bool bank)
        {
            const float iron = 0.62f, on = 10.42f;
            var path = new List<Ball.Leg>();
            float back = MathF.Sign(rim.x);
            var drop = new Ball.Leg(rim.x, 10, rim.z, 0.14f, Hit.Net);
            if (bank)
            {
                // Aim for the top corner of the square, then down to the hoop.
                float z = MathF.Sign(Ball.Z) * rng.Range(0.35f, 0.8f);
                path.Add(new Ball.Leg(rim.x + back * 0.86f, rng.Range(11f, 11.5f), z, seconds * 0.8f, Hit.Glass));
                path.Add(made ? new Ball.Leg(rim.x, 10, 0, 0.24f, Hit.Net) : new Ball.Leg(rim.x - back * iron, on, -z * 0.4f, 0.22f, Hit.Rim));
                return path.ToArray();
            }
            if (made && !rng.Chance(dist < 9 ? 0.3f : 0.24f)) return new[] { new Ball.Leg(rim.x, 10, rim.z, seconds, Hit.Net) };
            // Nothing but air: short, or a touch wide. Only from far out or with a hand in the face.
            if (!made && dist > 12 && flying != null && rng.Chance(0.008f + 0.045f * flying.Contest * (flying.Three ? 1 : 0.6f)))
            {
                path.Add(new Ball.Leg(rim.x - back * rng.Range(1.3f, 2.1f), 9.9f, rng.Range(-0.8f, 0.8f), seconds));
                return path.ToArray();
            }
            // Too hard and flat: off the glass and down on the front of the rim.
            if (dist > 16 && rng.Chance(made ? 0.12f : 0.1f))
            {
                path.Add(new Ball.Leg(rim.x + back * 0.86f, rng.Range(10.8f, 11.7f), rng.Range(-0.7f, 0.7f), seconds * 0.98f, Hit.Glass));
                path.Add(new Ball.Leg(rim.x - back * iron * 0.95f, on, rng.Range(-0.3f, 0.3f), rng.Range(0.2f, 0.27f), Hit.Rim));
                if (made) { path.Add(new Ball.Leg(rim.x + back * iron, on, rng.Range(-0.1f, 0.1f), rng.Range(0.2f, 0.3f), Hit.Rim)); path.Add(drop); }
                return path.ToArray();
            }
            // Long or short first, wide less often, since a shot is easier to aim than to weigh.
            float ang = (rng.Chance(0.55f) ? 0 : MathF.PI) + rng.Gauss() * 0.7f;
            Vec2 Edge(float g) => rim + new Vec2(back * MathF.Cos(g), MathF.Sin(g)) * iron;
            Vec2 hit = Edge(ang);
            path.Add(new Ball.Leg(hit.x, on, hit.z, seconds, Hit.Rim));
            if (rng.Chance(0.09f))
            {
                // Round the rim, slower and slower, and in or out.
                float way = rng.Chance(0.5f) ? 1 : -1, turn = rng.Range(2.6f, 5.2f);
                int steps = (int)(turn / 0.55f);
                for (int i = 1; i <= steps; i++)
                {
                    hit = Edge(ang + way * turn * i / steps);
                    path.Add(new Ball.Leg(hit.x, on - 0.05f, hit.z, 0.075f + 0.05f * i / steps, i == steps ? Hit.Rim : Hit.Nothing));
                }
                if (made) path.Add(drop);
                return path.ToArray();
            }
            // Every bounce on the iron is lower than the one before.
            int rattles = made ? rng.Chance(0.3f) ? 2 : 1 : rng.Chance(0.35f) ? rng.Chance(0.3f) ? 2 : 1 : 0;
            float hop = rng.Range(0.26f, 0.46f);
            for (int i = 0; i < rattles; i++, hop *= 0.68f)
            {
                ang += MathF.PI + rng.Range(-0.7f, 0.7f);
                hit = Edge(ang);
                path.Add(new Ball.Leg(hit.x, on, hit.z, hop, Hit.Rim));
            }
            if (made) path.Add(drop);
            return path.ToArray();
        }

        void ShotArrives()
        {
            var p = flying;
            flying = null;
            var a = p.Shooter;
            var side = a.Team;
            string kind = p.Three ? "three" : Dunk(p.Act) ? "dunk"
                : p.Act == Act.Floater ? "floater" : p.Act == Act.Hook ? "hook" : p.Zone == "rim" ? "layup"
                : p.Act == Act.Fade ? "fadeaway" : p.Act == Act.StepbackShot ? "step-back" : "jumper";
            bool counts = p.Made || !p.Fouled;
            if (Jumper(p.Act) || p.Act == Act.Hook) a.Moves.Note(Moves.Shot, ShotKind(p.Act, p.OffCatch), p.Made || p.Fouled);
            else a.Moves.Note(Moves.Finish, p.How, p.Made || p.Fouled);
            if (counts)
            {
                a.Box.fga++;
                if (p.Three) a.Box.tpa++;
                float d = Dir(side.Index);
                Shots.Add(new ShotMark { side = side.Index, q = Q, playerId = a.Spec.id, zone = p.Zone, made = p.Made, chance = p.Chance, x = shotFrom.x * d, z = shotFrom.z * d });
            }
            if (p.Made)
            {
                int pts = p.Three ? 3 : 2;
                a.Box.fgm++;
                if (p.Three) a.Box.tpm++;
                Score(a, pts);
                a.Confidence = M.Clamp(a.Confidence + (p.Three ? 5 : 3) * (1 + 0.25f * a.Perk("microwave")), 5, 95);
                if (a.Confidence > 80) Show(a, "microwave");
                bool assisted = lastPasser != null && lastPasser != a && lastPasser.Team == side && assistLive;
                if (assisted) lastPasser.Box.ast++;
                string text = p.Under != null ? $"{a.Spec.name} dunks on {p.Under.Last}" : kind == "dunk" ? $"{a.Spec.name} throws it down" : p.Three ? $"{a.Spec.name} hits the three" : $"{a.Spec.name} scores on a {kind}";
                if (assisted) text += $", from {lastPasser.Last}";
                Log("score", $"{text}. {Sides[0].Spec.shortName} {Sides[0].Score}-{Sides[1].Score} {Sides[1].Spec.shortName}.", side, a, pts);
                CreditBadge(p, kind == "dunk", assisted);
                if (Clock <= 0) Mark("Buzzer beater");
                if (kind == "dunk") { if (p.Under != null) Posterized(p); Mark(p.Under != null ? "Poster" : "Dunk"); }
                if (p.Fouled) Mark("And one");
                if (p.Three && (side.Run >= 6 || p.Chance < 0.3f)) Mark("Big three");
                if (calledPlay) Mark("Called play");
                if (p.Three || kind == "dunk" || p.Fouled) if (rng.Chance((p.Under != null ? 0.6f : 0.4f) + a.Rt.swagger * 0.005f)) { if (Dunk(a.Act)) a.Cheers = 1.3f; else a.Do(Act.Celebrate, 1.3f); }
                if (assisted && a.Act != Act.Celebrate && !Dunk(a.Act) && rng.Chance(0.35f)) a.Do(Act.Point, 1.2f);
                if (p.Fouled && rng.Chance(0.5f)) Gripe(p.Fouler);
            }
            else if (counts)
            {
                a.Confidence = M.Clamp(a.Confidence - 2, 5, 95);
                side.Momentum = M.Clamp(side.Momentum - 3, -100, 100);
                if (p.Blocker != null)
                {
                    p.Blocker.Box.blk++;
                    p.Blocker.Team.Momentum = M.Clamp(p.Blocker.Team.Momentum + 7, -100, 100);
                    Show(p.Blocker, "anchor_rim");
                    Mark("Block");
                    Log("miss", $"{p.Blocker.Spec.name} blocks {a.Last}.", side, a);
                }
                else
                {
                    Log("miss", $"{a.Spec.name} misses the {kind}.", side, a);
                    if (p.Contest > 0.6f && p.Zone != "rim" && p.Contester != null) Show(p.Contester, "challenger");
                    if (ClutchTime) Show(a, "disappears_late", true);
                }
            }
            if (p.Fouled) { CallFoul(p.Fouler, a, p.Made ? 1 : p.Three ? 3 : 2, p.Made); return; }
            if (Clock <= 0) { Ball.State = BallState.Dead; EndPeriod(); return; }
            if (p.Made) { Restart("baseline", 1 - side.Index, Baseline(side.Index)); return; }
            if (p.Blocker != null) Swat(a); else Bounce(a, Vec2.Distance(shotFrom, Rim(side.Index)), false);
        }

        // ---- rebounds ----------------------------------------------------------

        Vec2 landing;
        bool ftBoard;
        Agent boarder;                                  // who comes down with it, settled as the first man leaves the floor
        /// <summary>The man who comes down with a loose ball, once that is settled.</summary>
        public Agent Boarder => boarder;
        readonly List<Agent> jumpers = new List<Agent>();

        /// <summary>A miss comes off the rim. Long shots make long rebounds, usually to the far side.</summary>
        void Bounce(Agent shooter, float shotDistance, bool freeThrow)
        {
            ftBoard = freeThrow;
            boarder = null;
            jumpers.Clear();
            Vec2 rim = Rim(shooter.Team.Index);
            float back = -Dir(shooter.Team.Index);
            float far = freeThrow ? rng.Range(2.5f, 6) : MathF.Max(1.5f, 3.2f + shotDistance * 0.17f + rng.Gauss() * 2.6f);
            float side = freeThrow ? 0 : -MathF.Sign(shotFrom.z) * MathF.Min(0.9f, MathF.Abs(shotFrom.z) / 18f);
            float ang = side * 0.8f + rng.Gauss() * 0.75f;
            landing = rim + new Vec2(back * MathF.Cos(ang), MathF.Sin(ang)) * far;
            landing.x = M.Clamp(landing.x, -46, 46);
            var last = Ball.Path.Legs[Ball.Path.Legs.Length - 1];
            if (last.On == Hit.Nothing)
            {
                // It touched nothing, so it goes on the way it was going, down to the floor.
                float n = last.Seconds, vx = (last.X - Ball.Path.X) / n, vz = (last.Z - Ball.Path.Z) / n, down = Ball.Gravity / 2 * n - (last.Y - Ball.Path.Y) / n;
                float t = (-down + MathF.Sqrt(down * down + 2 * Ball.Gravity * (Ball.Y - 0.4f))) / Ball.Gravity;
                Vec2 hits = new Vec2(M.Clamp(Ball.X + vx * t, -46.4f, 46.4f), Ball.Z + vz * t);
                var up = Up(hits, down + Ball.Gravity * t, 4.2f);
                landing = hits + new Vec2(vx, vz) * (up.Seconds * 0.6f);
                landing.x = up.X = M.Clamp(landing.x, -46.4f, 46.4f);
                up.Z = landing.z;
                Ball.Fly(BallState.Loose, Ball.Late, new Ball.Leg(hits.x, 0.4f, hits.z, t, Hit.Floor), up);
                return;
            }
            // Some come off hard and flat, others go straight up.
            float air = 0.74f + far * 0.025f + rng.Range(-0.12f, 0.12f);
            // Where nobody can get to in time, it comes down on the floor and is picked up off the bounce.
            float open = 99;
            foreach (var a in all) if (!Parked(a)) open = MathF.Min(open, Vec2.Distance(a.Pos, landing) - 13 * air);
            if (open > 0 || !freeThrow && rng.Chance(0.1f))
            {
                Vec2 on = Vec2.Lerp(rim, landing, 0.8f);
                float fall = MathF.Max(0.55f, air - 0.05f), hard = FallSpeed(Ball.Y - 0.4f, fall);
                Ball.Fly(BallState.Loose, Ball.Late, new Ball.Leg(on.x, 0.4f, on.z, fall, Hit.Floor), Up(landing, hard, 4.2f));
            }
            else Ball.Fly(BallState.Loose, Ball.Late, new Ball.Leg(landing.x, rng.Range(9.0f, 9.7f), landing.z, air));
        }

        /// <summary>How fast a ball is coming down when it reaches the floor, this far below and this long after.</summary>
        static float FallSpeed(float high, float seconds) => high / seconds + Ball.Gravity / 2 * seconds;

        /// <summary>Off the floor to a pair of hands, keeping the share of its speed that a court gives back: on the way up, or on the way down again if it is high enough.</summary>
        static Ball.Leg Up(Vec2 to, float hard, float high)
        {
            float up = hard * Ball.Bounce, room = up * up / (2 * Ball.Gravity);
            high = MathF.Min(high, 0.4f + room * 0.92f);
            float t = (up + MathF.Sqrt(MathF.Max(0, up * up - 2 * Ball.Gravity * (high - 0.4f)))) / Ball.Gravity;
            return new Ball.Leg(to.x, high, to.z, t);
        }

        /// <summary>A blocked shot is knocked flat and quick, back the way it came or off to a side.</summary>
        void Swat(Agent shooter)
        {
            ftBoard = false;
            boarder = null;
            jumpers.Clear();
            Vec2 rim = Rim(shooter.Team.Index), from = new Vec2(Ball.X, Ball.Z);
            float back = -Dir(shooter.Team.Index), ang = rng.Gauss() * 0.8f;
            landing = from + new Vec2(back * MathF.Cos(ang), MathF.Sin(ang)) * rng.Range(4, 9);
            landing = new Vec2(M.Clamp(landing.x, -46, 46), M.Clamp(landing.z, -24, 24));
            // Slapped down onto the floor, and up off it into somebody's hands.
            Vec2 on = Vec2.Lerp(from, landing, 0.62f);
            float fall = rng.Range(0.34f, 0.46f), up = FallSpeed(Ball.Y - 0.4f, fall) * Ball.Bounce;
            float t = (up - MathF.Sqrt(MathF.Max(0, up * up - 2 * Ball.Gravity * 3.4f))) / Ball.Gravity;
            Ball.Fly(BallState.Loose, Ball.Late, new Ball.Leg(on.x, 0.4f, on.z, fall, Hit.Floor), new Ball.Leg(landing.x, 3.8f, landing.z, t));
        }

        void CrashOrRetreat()
        {
            var off = Sides[Offense];
            var def = Sides[1 - Offense];
            Vec2 rim = Rim(Offense);
            Vec2 to = Ball.State == BallState.Loose ? landing : rim + new Vec2(-Dir(Offense) * 5, 0);
            int crashers = off.Tactics.crashBoards == "Crash" ? 3 : off.Tactics.crashBoards == "Get Back" ? 1 : 2;
            var byBoard = off.Five.OrderByDescending(a => a.Rt.orb + (a.Brief == "crash" ? 18 : 0) + a.Rt.motor * 0.2f - Vec2.Distance(a.Pos, to) * 2.2f).ToList();
            for (int i = 0; i < 5; i++)
            {
                var a = byBoard[i];
                a.Stance = false;
                a.Look = Ball.Floor;
                if (a.Busy && a.Act != Act.Rebound) continue;
                if (i < crashers && Vec2.Distance(a.Pos, to) < 22) { a.Target = i == 0 || a == boarder ? to : Beside(a, to, 3); a.Effort = 0.75f + 0.25f * M.R(a.Rt.motor); }
                else { a.Target = At(Offense, -8 - i * 3, (i - 2) * 6); a.Effort = off.Tactics.crashBoards == "Get Back" ? 0.95f : 0.6f; }
            }
            var nearest = def.Five.OrderBy(d => Vec2.Distance(d.Pos, to) - 2 * M.R(d.Rt.drb)).Take(2).ToList();
            foreach (var d in def.Five)
            {
                d.Look = Ball.Floor;
                d.Stance = false;
                if (d.Busy && d.Act != Act.BoxOut) continue;
                Agent man = d.Man ?? Nearest(d.Pos, off);
                bool box = Vec2.Distance(man.Pos, to) < 16 && Vec2.Distance(d.Pos, to) < 14 && (Ball.State == BallState.Shot || !nearest.Contains(d) && d != boarder);
                if (!box && d.Act == Act.BoxOut) d.Do(Act.None, 0);
                if (box)
                {
                    Vec2 seal = man.Pos + (to - man.Pos).Normal * 2.4f;
                    d.Target = seal;
                    // Held until the ball is in somebody's hands, or he has to go for it himself.
                    if (Vec2.Distance(d.Pos, seal) < 2.5f && d.Act == Act.None) d.Do(Act.BoxOut, 3, man);
                }
                else if (Ball.State == BallState.Loose && !nearest.Contains(d) && d != boarder) d.Target = Beside(d, to, 4.5f);
                else if (d != boarder) d.Target = Beside(d, to, 3.2f);
                else d.Target = to;
                d.Effort = 0.85f;
            }
            Spread();
            // Right under it there is no way to face but up; he keeps the rim in front of him.
            if (Ball.State == BallState.Loose) foreach (var a in all) if (Vec2.Distance(a.Pos, landing) < 3.5f) a.Look = rim;
            if (Ball.State == BallState.Loose && Ball.Length - Ball.Time < 0.42f)
            {
                boarder = boarder ?? PickBoarder();
                // A ball off the floor is picked up, not jumped for.
                if (jumpers.Count == 0 && Ball.ToY > 6)
                {
                    // Two or three go up for it. The rest hold their man off or start back.
                    jumpers.Add(boarder);
                    jumpers.AddRange(all.Where(a => a != boarder && Vec2.Distance(a.Pos, landing) < 5).OrderBy(a => Vec2.Distance(a.Pos, landing) - 2 * M.R(a.Rt.vertical)).Take(rng.Chance(0.4f) ? 2 : 1));
                }
                // Never all at once: the others leave the floor a beat later.
                for (int i = 0; i < jumpers.Count; i++)
                {
                    var a = jumpers[i];
                    if (Ball.Length - Ball.Time < 0.42f - 0.11f * i && Vec2.Distance(a.Pos, landing) < 8 && a.Act != Act.Rebound && a.Act != Act.Celebrate)
                    {
                        // So that he is at the top of it when the ball gets there, going through the spot and not up beside it.
                        float left = Ball.Length - Ball.Time;
                        a.Air = (left + 0.12f + 0.05f * i) / 0.55f;
                        // The landing takes about a third of a second before he can run again.
                        a.Do(Act.Rebound, a.Air + 0.3f);
                        a.Leap = ((i == 0 ? landing : Beside(a, landing, 2.1f)) - a.Pos) * (1 / MathF.Max(0.15f, left));
                        if (a.Leap.Length > 11) a.Leap = a.Leap.Normal * 11;
                    }
                }
            }
        }

        /// <summary>A spot near the ball on the side the player is already on.</summary>
        /// <summary>Everyone going to the glass finds a spot of their own. Rivals lean on each other, team-mates never share a patch of floor.</summary>
        void Spread()
        {
            for (int i = 0; i < all.Length; i++)
                for (int j = i + 1; j < all.Length; j++)
                {
                    Agent a = all[i], b = all[j];
                    float room = a.Team == b.Team ? 5.5f : 2.6f;
                    Vec2 gap = b.Target - a.Target;
                    float d = gap.Length;
                    if (d >= room) continue;
                    // From the same spot they part along the line they arrive on.
                    if (d < 0.2f) gap = b.Pos - a.Pos;
                    if (gap.Length < 0.1f) gap = new Vec2(0, 1);
                    Vec2 push = gap.Normal * (room - d);
                    if (a == boarder) b.Target += push;
                    else if (b == boarder) a.Target -= push;
                    else if (a.Team == b.Team) { a.Target -= push * 0.5f; b.Target += push * 0.5f; }
                    // The man boxing out keeps his ground; the one behind him goes round.
                    else if (a.Team.Index == Offense) a.Target -= push;
                    else b.Target += push;
                }
        }

        static Vec2 Beside(Agent a, Vec2 ball, float gap)
        {
            Vec2 off = a.Pos - ball;
            return off.Length < 0.1f ? ball : ball + off.Normal * MathF.Min(gap, off.Length);
        }

        Agent PickBoarder()
        {
            Agent win = null;
            float total = 0;
            var weight = new float[10];
            for (int pass = 0; pass < 2 && total <= 0; pass++)
                for (int i = 0; i < 10; i++)
                {
                    var a = all[i];
                    if (Parked(a)) continue;
                    bool offence = a.Team.Index == Offense;
                    float range = pass == 0 ? 7.5f : 60;
                    float d = Vec2.Distance(a.Pos, landing);
                    if (d > range) continue;
                    float skill = a.Skill(offence ? a.Rt.orb : a.Rt.drb) + a.Perk("rebound_chaser") * 0.06f;
                    float w = MathF.Pow(1.05f - d / (range + 1), 2) * MathF.Pow(0.25f + skill, 2) * MathF.Pow(M.Clamp(a.Reach / 11.5f, 0.7f, 1.4f), 3);
                    if (offence) w *= ftBoard ? 0.33f : 0.38f;
                    weight[i] = w;
                    total += w;
                }
            float roll = rng.Next() * total;
            for (int i = 0; i < 10 && win == null; i++) { roll -= weight[i]; if (roll <= 0 && weight[i] > 0) win = all[i]; }
            return win ?? all[0];
        }

        void LooseBallWon()
        {
            Agent win = boarder ?? PickBoarder();
            bool offensive = win.Team.Index == Offense;
            if (offensive || win.Box.oreb + win.Box.dreb >= 7) Show(win, "rebound_chaser");
            if (offensive)
            {
                win.Box.oreb++;
                Log("oreb", $"{win.Spec.name} keeps it alive on the glass.", win.Team, win);
                ShotClock = MathF.Min(14, Clock);
                lastPasser = null;
                AssignDefence();
                ResetPlay();
                TakeBall(win);
                secondChance = Time + 1.6f;
            }
            else
            {
                win.Box.dreb++;
                GainPossession(win, "rebound");
            }
        }

        // ---- passing -----------------------------------------------------------

        /// <summary>
        /// The chance a defender gets to this pass, from how close they are to its line and how early.
        /// Good passers thread it; long arms and quick hands take it away.
        /// </summary>
        float PassRisk(Agent from, Agent to, Vec2 lead, out Agent thief)
        {
            thief = null;
            float len = Vec2.Distance(from.Pos, lead);
            float worst = 0, sum = 0;
            foreach (var d in Sides[1 - from.Team.Index].Five)
            {
                float off = Vec2.ToSegment(d.Pos, from.Pos, lead, out float along);
                if (along < 0.12f) continue;
                float arms = 1.6f + (d.HeightFt - 6) * 0.5f + along * len * 0.05f;
                float c = M.Clamp01(1 - (off - arms * 0.5f) / (arms * 1.3f));
                if (c <= 0) continue;
                c *= 0.003f + 0.028f * d.Skill(d.Rt.steal) * (0.55f + 0.45f * along);
                if (c > worst) { worst = c; thief = d; }
                sum += c;
            }
            float touch = 1.3f - 0.85f * from.Skill(from.Rt.pass) - from.Perk("dime_dropper") * 0.05f;
            float risk = (worst + (sum - worst) * 0.4f) * touch + MathF.Max(0, len - 24) * 0.0025f * touch;
            return M.Clamp01(risk * (1 - 0.12f * Calm(from.Team)));
        }

        void ThrowPass(Agent from, Agent to, bool safe = false, bool lob = false)
        {
            float speed = 38 + 14 * M.R(from.Rt.pass);
            float t = Vec2.Distance(from.Pos, to.Pos) / speed;
            Vec2 lead = to.Pos + to.Vel * (t * 0.9f);
            lead = new Vec2(M.Clamp(lead.x, -46, 46), M.Clamp(lead.z, -24.3f, 24.3f));
            float risk = PassRisk(from, to, lead, out var thief);
            if (safe) risk *= 0.35f;
            float dist = Vec2.Distance(from.Pos, lead);
            Ball.Y = 5;
            Ball.From = from;
            Ball.To = to;
            Ball.Lob = lob;
            Ball.Thief = !lob && thief != null && rng.Chance(risk) ? thief : null;
            wild = Ball.Thief == null && !safe && rng.Chance((0.004f + dist * 0.00025f) * (1.5f - from.Skill(from.Rt.pass)) * (1 - 0.15f * Calm(from.Team)));
            from.Combo.Clear();
            from.PullUp = false;
            from.Do(lob ? Act.LobPass : Act.Pass, 0.45f);
            from.FromNow(Turn);
            from.How = lob ? Moves.Over : PickPass(from, lead, safe);
            from.Look = lead;
            if (Ball.Thief != null)
            {
                Vec2.ToSegment(Ball.Thief.Pos, from.Pos, lead, out float along);
                Vec2 cut = from.Pos + (lead - from.Pos) * along;
                // He jumps the lane, and the throw was never better than where his hands can be by then.
                float wait = dist * along / speed, off = Vec2.Distance(Ball.Thief.Pos, cut), there = 2.6f + 13 * wait;
                if (off > there) cut += (Ball.Thief.Pos - cut).Normal * (off - there);
                Ball.Thief.Do(Act.Reach, 0.5f);
                Ball.Fly(BallState.Pass, cut.x, 5, cut.z, dist * along / speed);
            }
            else if (lob) Ball.Fly(BallState.Pass, lead.x, 10.6f, lead.z, 0.8f);
            else if (dist > 7 && dist < 24 && !safe && risk > 0.012f && rng.Chance(M.Clamp(0.2f + Moves.Share(from.Style, Moves.Pass, Moves.Bounce) * 1.4f, 0, 0.9f)))
            {
                from.How = Moves.Bounce;
                // Past a waiting hand, the ball goes under it.
                Vec2 floor = Vec2.Lerp(from.Pos, lead, 0.62f);
                Ball.Fly(BallState.Pass, new Ball.Leg(floor.x, 0.4f, floor.z, dist * 0.6f / speed, Hit.Floor), new Ball.Leg(lead.x, 3.4f, lead.z, dist * 0.45f / speed));
            }
            else Ball.Fly(BallState.Pass, lead.x, 4.6f, lead.z, dist / speed);
            from.Moves.Note(Moves.Pass, from.How, Ball.Thief == null && !wild);
            lastPasser = safe ? null : from;
            assistLive = false;
            drive = null;
            to.Target = lead;
            to.Effort = 1;
        }

        bool wild, assistLive;
        Vec2 shotFrom;

        void PassArrives()
        {
            var from = Ball.From;
            var to = Ball.To;
            if (Ball.Thief != null)
            {
                var thief = Ball.Thief;
                Ball.Thief = null;
                Turnover(from, thief, $"{thief.Spec.name} picks off {from.Last}.");
                Show(thief, "pick_pocket");
                GainPossession(thief, "steal");
                return;
            }
            if (wild)
            {
                wild = false;
                Turnover(from, null, $"{from.Spec.name} throws it away.");
                Restart("side", 1 - Offense, ClampToSide(Ball.Floor));
                return;
            }
            TakeBall(to);
            assistLive = true;
            if (Ball.Lob && RimDistance(to) < 6)
            {
                shotFrom = to.Pos;
                StartShot(to, Act.AlleyOop);
                pendingShot.ReleaseAt = Time + 0.15f;
                return;
            }
            to.Do(Act.Catch, 0.2f);
        }
    }
}
