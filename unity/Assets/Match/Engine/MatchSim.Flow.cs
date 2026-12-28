using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    // Possessions, restarts, free throws, fouls and periods.
    public sealed partial class MatchSim
    {
        string restart = "side";
        Vec2 restartSpot;
        Agent inbounder;
        float restartWait;
        bool clockRuns;

        Agent ftShooter;
        int ftLeft, ftTotal, ftMade, ftResult = -1;
        float ftNext;

        Agent lastPasser, lastShooter;
        float caughtAt;
        int movesSinceCatch;
        Vec2 catchPos;
        bool dribbleStarted, dribbleDead;
        float walkNoDribble;
        int tripSide = -1;
        float tripFrom;

        Agent Handler(Side s) => s.Five.OrderByDescending(a => a.Playmaking).First();

        /// <summary>A side takes over the ball. Everyone rethinks from scratch.</summary>
        void StartTrip(string how)
        {
            Trip++;
            if (tripSide >= 0 && (Q < 4 || Clock > 120)) Sides[tripSide].TripLength = M.Lerp(Sides[tripSide].TripLength, M.Clamp(Elapsed - tripFrom, 3, 26), 0.14f);
            tripSide = Offense;
            tripFrom = Elapsed;
            tripAt = Time;
            tripHow = how;
            Highlight = how == "tip" ? "Tip-off" : "";
            if (Q >= 4 && Clock < 150 && Math.Abs(Margin(0)) <= 8) Highlight = "Clutch time";
            ShotClock = MathF.Min(24, Clock);
            lastPasser = null;
            ResetPlay();
            AssignDefence();
            foreach (var a in all) { a.HelpUntil = a.CutUntil = a.ScreenUntil = 0; a.DecideAt = Time + rng.Range(0, 0.25f); a.Seen = a.Pos; }
            foreach (var s in Sides) s.Momentum *= 0.965f;
        }

        void GainPossession(Agent a, string how)
        {
            if (EndsRep(a.Team.Index)) return;
            Offense = a.Team.Index;
            StartTrip(how);
            lastBoarder = how == "rebound" ? a : null;
            TakeBall(a);
        }

        /// <summary>The shot is settled: nobody has to be held off the glass any more.</summary>
        void LetGo() { foreach (var d in all) if (d.Act == Act.BoxOut) d.Do(Act.None, 0); }

        void TakeBall(Agent a)
        {
            Ball.State = BallState.Held;
            Ball.Holder = a;
            LetGo();
            caughtAt = Time;
            catchPos = a.Pos;
            movesSinceCatch = 0;
            dribbleStarted = false;
            dribbleDead = false;
            walkNoDribble = 0;
            drive = null;
            a.TouchUntil = Time + TouchTime(a);
            a.ProbeUntil = 0;
            a.Combo.Clear();
            a.Hand = 1;
            a.PullUp = false;
            a.ShadedFor = 0;
            a.FlickAt = Time + 0.9f;
            a.DecideAt = Time + 0.12f + 0.25f * (1 - M.R(a.Rt.shotIq));
            if (a == turnCorner) StartDrive(a, turnVia);
            turnCorner = null;
        }

        void StepLive(float dt)
        {
            RunClock(dt);
            if (Ball.State == BallState.Held || Ball.State == BallState.Pass) ShotClock = MathF.Max(0, ShotClock - dt);
            switch (Ball.State)
            {
                case BallState.Held:
                    ThinkOffence();
                    if (Phase == Phase.Live && Ball.State == BallState.Held) OnBallEvents(dt);
                    break;
                case BallState.Pass:
                    ThinkOffBall();
                    if (Ball.Advance(dt)) PassArrives();
                    break;
                case BallState.Shot:
                    if (Ball.Advance(dt)) ShotArrives();
                    break;
                case BallState.Loose:
                    if (Ball.Advance(dt)) LooseBallWon();
                    break;
            }
            if (Phase != Phase.Live) return;
            if (Ball.State == BallState.Held && Ball.Holder != null && pendingShot == null)
            {
                var h = Ball.Holder;
                bool gather = h.Act == Act.Stepback || h.Act == Act.Catch || h.Act == Act.Layup || h.Act == Act.Euro
                    || h.Act == Act.Reverse || h.Act == Act.Floater || h.Act == Act.DunkOne || h.Act == Act.DunkTwo
                    || h.Act == Act.AlleyOop || h.Act == Act.JumpShot || h.Act == Act.StepbackShot || h.Act == Act.Fade
                    || h.Act == Act.Hook || h.Act == Act.FreeThrow;
                if (Dribbling)
                {
                    dribbleStarted = true;
                    walkNoDribble = 0;
                }
                else if (!gather)
                {
                    walkNoDribble += h.Vel.Length * dt;
                    if ((dribbleDead && walkNoDribble > 2.6f) || walkNoDribble > 4.6f)
                    {
                        Turnover(h, null, $"{h.Spec.name} is called for traveling.");
                        Restart("side", 1 - Offense, ClampToSide(h.Pos));
                        return;
                    }
                }
            }
            ThinkDefence();
            if (Ball.State == BallState.Shot || Ball.State == BallState.Loose) { CrashOrRetreat(); return; }
            if (Clock <= 0) { EndPeriod(); return; }
            if (ShotClock <= 0 && Ball.State == BallState.Held && pendingShot == null)
            {
                var h = Ball.Holder;
                Turnover(h, null, $"Shot-clock violation on {Sides[Offense].Spec.shortName}.");
                Restart("side", 1 - Offense, ClampToSide(Ball.Floor));
            }
        }

        // ---- restarts --------------------------------------------------------

        Vec2 ClampToSide(Vec2 near) => new Vec2(M.Clamp(near.x, -38, 38), near.z >= 0 ? HalfZ + 1 : -HalfZ - 1);

        /// <summary>Stops play and hands the ball to a side out of bounds.</summary>
        void Restart(string kind, int offense, Vec2 spot, bool sameTrip = false)
        {
            if (EndsRep(offense)) return;
            bool stoppage = kind != "baseline";
            Offense = offense;
            restart = kind;
            Ball.State = BallState.Dead;
            Ball.Holder = null;
            pendingShot = null;
            drive = null;
            if (!sameTrip) StartTrip(kind);
            else { ResetPlay(); AssignDefence(); ShotClock = MathF.Min(MathF.Max(ShotClock, 14), MathF.Max(Clock, 0.1f)); }
            clockRuns = kind == "baseline" && !(Q >= 4 && Clock < 120) && !(Q < 4 && Clock < 60);
            restartSpot = spot;
            restartWait = stoppage ? 2.6f : 1.1f;
            SetPhase(Phase.Dead);
            CoachesAtStoppage(stoppage);
            var five = Sides[offense].Five;
            var guard = Handler(Sides[offense]);
            inbounder = five.Where(a => a != guard).OrderBy(a => Vec2.Distance(a.Pos, spot) - (a.Big ? 6 : 0)).First();
            if (Phase == Phase.Dead && Clock <= 0) EndPeriod();
        }

        void StepDead(float dt)
        {
            if (restart == "check") { StepCheck(dt); return; }
            if (clockRuns)
            {
                RunClock(dt);
                if (Clock <= 0) { EndPeriod(); return; }
            }
            var off = Sides[Offense];
            var guard = Handler(off);
            if (guard == inbounder) guard = off.Five.First(a => a != inbounder);
            PlaceOffence(0.6f);
            ThinkDefence();
            inbounder.Target = restartSpot;
            inbounder.Effort = 0.75f;
            inbounder.Look = new Vec2(0, 0);
            float d = Dir(Offense);
            Vec2 receive = restart == "baseline"
                ? new Vec2(restartSpot.x + d * 13, restartSpot.z * 0.4f)
                : new Vec2(M.Clamp(restartSpot.x + d * -2, -44, 44), restartSpot.z * 0.55f);
            guard.Target = receive;
            guard.Effort = 0.8f;
            guard.Look = restartSpot;
            Ball.X = M.Lerp(Ball.X, inbounder.Pos.x, M.Clamp01(dt * 7));
            Ball.Z = M.Lerp(Ball.Z, inbounder.Pos.z, M.Clamp01(dt * 7));
            Ball.Y = M.Lerp(Ball.Y, 4.6f, M.Clamp01(dt * 7));
            bool set = Vec2.Distance(inbounder.Pos, restartSpot) < 2.2f && Vec2.Distance(guard.Pos, receive) < 6;
            if (PhaseTime < restartWait || (!set && PhaseTime < 6.5f)) return;
            SetPhase(Phase.Live);
            Ball.State = BallState.Held;
            Ball.Holder = inbounder;
            CarryBall();
            ThrowPass(inbounder, guard, true);
        }

        // ---- fouls -----------------------------------------------------------

        void CallFoul(Agent fouler, Agent on, int shots, bool andOne, bool onPurpose = false)
        {
            var def = fouler.Team;
            fouler.Box.pf++;
            def.Fouls++;
            Log("foul", onPurpose ? $"{fouler.Last} fouls {on.Last} on purpose." : $"Foul on {fouler.Spec.name} ({fouler.Box.pf} PF).", def, fouler);
            if (fouler.Box.pf >= FoulLimit)
            {
                fouler.FouledOut = true;
                Log("foulout", $"{fouler.Spec.name} fouls out.", def, fouler);
            }
            if (!andOne && !onPurpose && rng.Chance(0.45f)) Gripe(fouler);
            if (shots == 0 && def.Fouls >= Bonus) shots = 2;
            if (shots > 0 && Drill != null) PlayOn(on, andOne);
            else if (shots > 0) StartFreeThrows(on, shots);
            else Restart("side", Offense, ClampToSide(Ball.Floor), true);
        }

        /// <summary>He did not touch him. Ask anyone.</summary>
        static void Gripe(Agent fouler)
        {
            if (fouler == null || fouler.Busy) return;
            fouler.Do(Act.Frustrated, 1.6f);
            fouler.How = 1;
        }

        void StartFreeThrows(Agent shooter, int count)
        {
            Ball.State = BallState.Dead;
            Ball.Holder = null;
            pendingShot = null;
            drive = null;
            ftShooter = shooter;
            ftLeft = ftTotal = count;
            ftMade = 0;
            ftResult = -1;
            ftNext = 2.6f;
            SetPhase(Phase.FreeThrows);
            CoachesAtStoppage(true);
            Offense = shooter.Team.Index;
            if (!shooter.OnFloor) ftShooter = Sides[Offense].Five.OrderByDescending(a => a.Rt.ft).First();
        }

        static readonly Vec2[] laneOff = { new Vec2(34.6f, 8.4f), new Vec2(34.6f, -8.4f) };
        static readonly Vec2[] laneDef = { new Vec2(38.4f, 8.4f), new Vec2(38.4f, -8.4f), new Vec2(31.4f, 8.4f) };

        void StepFreeThrows(float dt)
        {
            var off = Sides[Offense];
            var def = Sides[1 - Offense];
            Vec2 line = At(Offense, 28.2f, 0), rim = Rim(Offense);
            var offBigs = off.Five.Where(a => a != ftShooter).OrderByDescending(a => a.HeightFt).ToList();
            var defBigs = def.Five.OrderByDescending(a => a.HeightFt).ToList();
            ftShooter.Target = line;
            for (int i = 0; i < 4; i++) offBigs[i].Target = i < 2 ? At(Offense, laneOff[i].x, laneOff[i].z) : At(Offense, 14, i == 2 ? 9 : -9);
            for (int i = 0; i < 5; i++) defBigs[i].Target = i < 3 ? At(Offense, laneDef[i].x, laneDef[i].z) : At(Offense, 18, i == 3 ? 5 : -5);
            foreach (var a in all) { a.Look = rim; a.Effort = 0.6f; a.Stance = false; }

            if (Ball.State == BallState.Shot)
            {
                if (!Ball.Advance(dt)) return;
                bool made = ftResult == 1;
                ftShooter.Box.fta++;
                if (made) { ftShooter.Box.ftm++; ftMade++; Score(ftShooter, 1); }
                ftLeft--;
                Ball.State = BallState.Dead;
                if (ftLeft > 0) { ftNext = PhaseTime + 1.9f; return; }
                Log("ft", $"{ftShooter.Last} makes {ftMade} of {ftTotal} at the line.", off, ftShooter, ftMade);
                if (Clock <= 0) { EndPeriod(); return; }
                if (made) { Restart("baseline", 1 - Offense, Baseline(Offense)); return; }
                SetPhase(Phase.Live);
                Bounce(ftShooter, 5, true);
                return;
            }

            bool set = Vec2.Distance(ftShooter.Pos, line) < 1f;
            Ball.X = M.Lerp(Ball.X, ftShooter.Pos.x + Dir(Offense) * 1.1f, M.Clamp01(dt * 6));
            Ball.Z = M.Lerp(Ball.Z, ftShooter.Pos.z, M.Clamp01(dt * 6));
            Ball.Y = M.Lerp(Ball.Y, ftShooter.Act == Act.FreeThrow ? ftShooter.HeightFt + 1.2f : 3.6f, M.Clamp01(dt * 8));
            if (PhaseTime < ftNext || (!set && PhaseTime < 7)) return;
            if (ftShooter.Act != Act.FreeThrow) { ftShooter.Do(Act.FreeThrow, 1.1f); return; }
            if (ftShooter.ActTime < 0.6f) return;
            float r = ftShooter.Skill(ftShooter.Rt.ft) + Nerve(ftShooter) * 0.5f;
            float nerve = ClutchTime ? 0.02f * ftShooter.Perk("ice_veins") - 0.05f * ftShooter.Perk("disappears_late") : 0;
            ftResult = rng.Chance(M.Clamp(0.42f + 0.55f * r + nerve, 0.38f, 0.97f)) ? 1 : 0;
            if (ClutchTime && ftResult == 1) Show(ftShooter, "ice_veins");
            Ball.Fly(BallState.Shot, ToRim(rim, 13.6f, Ball.Hang(5), ftResult == 1, false));
        }

        // ---- score, turnovers, periods ---------------------------------------

        Vec2 Baseline(int scoredBy) => new Vec2(Dir(scoredBy) * (HalfX + 1.2f), Ball.Z >= 0 ? 6 : -6);

        void Score(Agent a, int pts)
        {
            var side = a.Team;
            var other = Sides[1 - side.Index];
            while (side.ByQuarter.Count < Q) side.ByQuarter.Add(0);
            while (other.ByQuarter.Count < Q) other.ByQuarter.Add(0);
            LetGo();
            side.Score += pts;
            side.ByQuarter[Q - 1] += pts;
            a.Box.pts += pts;
            foreach (var p in side.Five) p.Box.pm += pts;
            foreach (var p in other.Five) p.Box.pm -= pts;
            side.Run += pts;
            other.Run = 0;
            if (side.Run >= 6 && side.Run - pts < 6)
                foreach (var lead in other.Five)
                {
                    float tier = lead.Perk("vocal_leader");
                    if (tier == 0) continue;
                    foreach (var p in other.Five) p.Confidence = M.Clamp(p.Confidence + 2 * tier, 5, 95);
                    Show(lead, "vocal_leader");
                    break;
                }
            side.Momentum = M.Clamp(side.Momentum + pts * 4, -100, 100);
            other.Momentum = M.Clamp(other.Momentum - pts * 3, -100, 100);
        }

        void Turnover(Agent loser, Agent thief, string text)
        {
            loser.Box.to++;
            loser.Confidence = M.Clamp(loser.Confidence - 3, 5, 95);
            loser.Team.Momentum = M.Clamp(loser.Team.Momentum - 6, -100, 100);
            var other = Sides[1 - loser.Team.Index];
            other.Momentum = M.Clamp(other.Momentum + 6, -100, 100);
            if (thief != null)
            {
                thief.Box.stl++;
                thief.Confidence = M.Clamp(thief.Confidence + 3, 5, 95);
                Mark("Steal");
            }
            else if (rng.Chance(0.6f)) loser.Do(Act.Frustrated, 1.6f);
            Log("turnover", text, loser.Team, loser);
        }

        void EndPeriod()
        {
            if (Ball.State == BallState.Shot) return;
            Clock = 0;
            if (Drill != null) { EndDrill(); return; }
            bool tied = Sides[0].Score == Sides[1].Score;
            foreach (var s in Sides) while (s.ByQuarter.Count < Q) s.ByQuarter.Add(0);
            if (Q >= 4 && !tied)
            {
                SetPhase(Phase.Over);
                Log("final", $"Final: {Sides[0].Spec.shortName} {Sides[0].Score} – {Sides[1].Score} {Sides[1].Spec.shortName}");
                return;
            }
            bool half = Q == 2;
            Log("period", half ? $"Halftime. {Sides[0].Spec.shortName} {Sides[0].Score}, {Sides[1].Spec.shortName} {Sides[1].Score}." : $"End of {(Q <= 4 ? "Q" + Q : "OT")}.");
            foreach (var s in Sides)
            {
                foreach (var a in s.Roster) a.Energy = M.Clamp(a.Energy + (half ? 16 : 5), 0, 99);
                s.Fouls = 0;
                s.Momentum *= 0.5f;
                s.Run = 0;
            }
            BreakKind = half ? "half" : "quarter";
            Ball.State = BallState.Dead;
            Ball.Holder = null;
            pendingShot = null;
            SetPhase(Phase.Break);
        }

        /// <summary>Ends a break or timeout and puts the teams back on the floor.</summary>
        public void Resume()
        {
            if (Phase != Phase.Break) return;
            string kind = BreakKind;
            BreakKind = "";
            if (kind == "timeout")
            {
                Restart("side", Offense, ClampToSide(Ball.Floor), true);
                return;
            }
            Q++;
            Clock = Q <= 4 ? Quarter : Overtime;
            if (Q > 4)
            {
                CoachesAtStoppage(true);
                foreach (var s in Sides)
                    for (int i = 0; i < 5; i++)
                    {
                        float d = -Dir(s.Index);
                        s.Five[i].Pos = i == 4 ? new Vec2(d * 1.6f, 0) : new Vec2(d * (7 + i % 2 * 3), (i - 1.5f) * 7);
                    }
                SetPhase(Phase.Tip);
                return;
            }
            // The tip winner starts the first and fourth, the other side the second and third.
            Restart("side", Q == 4 ? tipWinner : 1 - tipWinner, new Vec2(0, HalfZ + 1));
        }
    }
}
