using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    /// <summary>A practice instead of a match: the squad split in two sides, and the drills to run. Left out, it is a match.</summary>
    [Serializable]
    public class PracticeSpec { public DrillSpec[] drills = new DrillSpec[0]; }

    [Serializable]
    public class DrillSpec
    {
        public string id = "";
        /// <summary>shooting, sprints, ones, offense, defense or scrimmage. The first two have no ball in play and never reach the engine.</summary>
        public string kind = "";
        public int reps = 6;                // shots each, runs, or trips down the floor
        public float seconds = 150;         // how long a scrimmage lasts
    }

    /// <summary>How one trip in a drill ended.</summary>
    public struct Rep { public int Side, Points; public Agent By, On; public bool Lost, Fouled; public string Call; }

    // Drills: the same ten players and the same thinking, with a coach deciding when a trip is over. The offence keeps
    // the ball until it scores or loses it, then everybody goes again. Nobody shoots free throws in practice.
    public sealed partial class MatchSim
    {
        /// <summary>The drill being run, or null in a match.</summary>
        public DrillSpec Drill { get; private set; }
        public readonly List<Rep> Reps = new List<Rep>();
        Agent one, other;                   // the pair in a one on one
        int scoreBefore, lostBefore;
        string[] shells;

        bool Pairs => Drill != null && Drill.kind == "ones";
        bool Parked(Agent a) => one != null && a != one && a != other;
        /// <summary>The first side attacks when the offence is being drilled and defends when the defence is. One on one they take turns.</summary>
        int Attacking => Drill.kind == "offense" ? 0 : Drill.kind == "defense" ? 1 : Reps.Count % 2;

        // ---- the coach's word ---------------------------------------------------------

        /// <summary>
        /// What the coach has told them to do, from now until something else is said: a play for the offence, a coverage for
        /// the defence, or how to guard one on one ("crowd", "gap" or "low"). "auto" is nothing.
        /// </summary>
        public string Told { get; private set; } = "auto";
        int told;                           // trips it has held for
        readonly Dictionary<Agent, float> taught = new Dictionary<Agent, float>();
        float ToldGap => !Pairs || Told == "auto" ? 0 : Told == "crowd" ? -1.8f : Told == "gap" ? 1.6f : 0.4f;

        /// <summary>The two of the coming one on one, whoever has the ball first.</summary>
        public Agent One => one;
        public Agent Other => other;

        /// <summary>What he hurts people with: his shot, his first step, or his back to the basket.</summary>
        public static string Weapon(Agent a) => a.Big && a.Rt.post >= a.Rt.three && a.Rt.post >= a.Rt.speedBall ? "low" : a.Rt.three >= a.Rt.speedBall ? "crowd" : "gap";

        /// <summary>The coach calls something in a drill. They hear it at once.</summary>
        public void Tell(string what, string playerId = "")
        {
            if (Drill == null) return;
            what = string.IsNullOrEmpty(what) ? "auto" : what;
            if (Drill.kind == "defense") Sides[0].Tactics.defense = what == "auto" ? shells[0] : what;
            else if (!Pairs)
            {
                var s = Sides[0];
                s.PlayType = what;
                s.PlayTargetId = playerId ?? "";
                s.KeepPlay = true;
                // With the ball already in the half court: run it now.
                if (Phase == Phase.Live && Offense == 0 && drive == null && pendingShot == null) { play = ""; spotsSet = false; }
            }
            if (what != Told) told = 0;
            Told = what;
            Coach();
        }

        /// <summary>One player was taken aside. It stays with him for the rest of the drill, for better or worse.</summary>
        public void Teach(string id, bool well)
        {
            foreach (var s in Sides) if (s.Find(id) is Agent a) { taught[a] = well ? 7 : -3; a.Confidence = M.Clamp(a.Confidence + (well ? 10 : -8), 5, 95); }
            Coach();
        }

        /// <summary>
        /// What the word is worth. A new call catches them out for two trips; the same one over and over is read by the
        /// others. One on one it depends on whether it takes away what the man with the ball does best.
        /// </summary>
        void Coach()
        {
            float ours = 0, theirs = 0;
            if (Told != "auto" && !Pairs && Drill.kind != "scrimmage") { ours = told < 2 ? 9 : 0; theirs = Math.Max(0, Math.Min(12, (told - 2) * 4)); }
            foreach (var s in Sides)
                foreach (var a in s.Roster) a.Coached = (s.Index == 0 ? ours : theirs) + (taught.TryGetValue(a, out float t) ? t : 0);
            if (one == null || Told == "auto") return;
            bool right = Told == Weapon(one);
            other.Coached += right ? 14 : -7;
            one.Coached += right ? -10 : 3;
        }

        /// <summary>Starts a drill with these five a side.</summary>
        public void BeginDrill(DrillSpec d, IList<Agent> first, IList<Agent> second)
        {
            Drill = d;
            bool film = d.id == "film";
            AutoSubs = AutoCoach = false;
            Reps.Clear();
            one = other = null;
            shells = shells ?? Sides.Select(s => s.Tactics.defense).ToArray();
            Told = "auto";
            told = 0;
            taught.Clear();
            foreach (var s in Sides)
            {
                foreach (var a in s.Roster) a.Coached = 0;
                s.PlayType = film ? s.PlayType : "auto";
                for (int i = 0; i < 5; i++) s.Five[i] = (s.Index == 0 ? first : second)[i];
                OrderLineup(s);
                s.Ai = false;
                s.Score = s.Fouls = s.Run = 0;
                s.Momentum = s.ShoutReadyAt = s.EffectUntil = 0;
                s.Queue.Clear();
                s.ByQuarter.Clear();
                // A zone has no man to beat one on one.
                s.Tactics.defense = Pairs ? "Drop Coverage" : shells[s.Index];
                foreach (var a in s.Roster) { a.Box.pf = 0; a.FouledOut = false; a.Act = Act.None; a.Height = 0; a.Vel = a.Thrust = new Vec2(0, 0); a.Turning = a.StepPhase = a.PlantLoad = a.StanceWeight = 0; a.StunUntil = 0; }
            }
            RefreshFloor();
            Q = 1;
            BreakKind = "";
            Clock = d.kind == "scrimmage" ? MathF.Max(20, d.seconds) : Quarter;
            TimeoutAsked = false;
            pendingShot = null;
            ftShooter = inbounder = null;
            if (d.kind == "scrimmage")
            {
                tipWinner = rng.Chance(0.5f) ? 0 : 1;
                Offense = tipWinner;
                Ball.State = BallState.Dead;
                Ball.Holder = null;
                Ball.X = Ball.Z = 0;
                foreach (var s in Sides)
                    for (int i = 0; i < 5; i++)
                    {
                        float side = -Dir(s.Index);
                        s.Five[i].Pos = s.Five[i].Target = i == 4 ? new Vec2(side * 1.6f, 0) : new Vec2(side * (7 + i % 2 * 3), (i - 1.5f) * 7);
                    }
                SetPhase(Phase.Tip);
                return;
            }
            NextRep();
            // The first time everybody is already where they belong.
            PlaceOffence(0.6f);
            Park();
            foreach (var a in Sides[Offense].Five) a.Pos = a.Target;
            foreach (var a in Sides[1 - Offense].Five)
            {
                if (!Parked(a)) a.Pos = Vec2.Lerp(a.Man.Pos, Rim(Offense), 0.25f);
                else a.Pos = a.Target;
                a.Seen = a.Man.Pos;
            }
            Ball.X = Ball.Z = 0;
            Ball.Y = 3.6f;
        }

        void NextRep()
        {
            Offense = Attacking;
            one = other = null;
            restart = "check";
            clockRuns = false;
            Ball.State = BallState.Dead;
            Ball.Holder = null;
            pendingShot = null;
            StartTrip("check");
            Highlight = "";
            lastShooter = null;
            scoreBefore = Sides[Offense].Score;
            lostBefore = Sides[Offense].Roster.Sum(a => a.Box.to);
            if (Pairs)
            {
                one = Sides[Offense].Five[Reps.Count / 2 % 5];
                other = Guarding(one);
                ShotClock = 12;
                // Every pair is another question, so what was said about the last one is forgotten.
                Told = "auto";
            }
            Coach();
            SetPhase(Phase.Dead);
        }

        /// <summary>Called whenever the ball is about to change hands. Says whether that ended the trip instead.</summary>
        bool EndsRep(int offense)
        {
            if (Drill == null || Drill.kind == "scrimmage" || offense == Offense) return false;
            FinishRep(false);
            return true;
        }

        void FinishRep(bool fouled)
        {
            var side = Sides[Offense];
            bool lost = side.Roster.Sum(a => a.Box.to) > lostBefore;
            var by = one ?? (lastShooter != null && lastShooter.Team == side ? lastShooter : Handler(side));
            Reps.Add(new Rep { Side = Offense, Points = side.Score - scoreBefore, By = by, On = other ?? Guarding(by), Lost = lost, Fouled = fouled, Call = Told });
            if (Told != "auto") told++;
            if (Reps.Count >= Drill.reps) EndDrill(); else NextRep();
        }

        /// <summary>The coach's whistle, or the last trip.</summary>
        public void EndDrill()
        {
            Ball.State = BallState.Dead;
            Ball.Holder = null;
            pendingShot = null;
            drive = null;
            BreakKind = "drill";
            foreach (var s in Sides) { s.PlayType = "auto"; foreach (var a in s.Roster) a.Coached = 0; }
            SetPhase(Phase.Break);
        }

        /// <summary>A shooting foul in practice: the basket or the trip counts, and they play on.</summary>
        void PlayOn(Agent shooter, bool scored)
        {
            if (Drill.kind != "scrimmage") { FinishRep(true); return; }
            int side = shooter.Team.Index;
            if (scored) Restart("baseline", 1 - side, Baseline(side)); else Restart("side", side, ClampToSide(Ball.Floor), true);
        }

        /// <summary>How long they stand before a trip starts. Longer one on one when somebody is there to tell the defender something.</summary>
        public float Setting = 1.8f;

        /// <summary>Between trips the ball goes back to the top, and nobody starts before both sides are set.</summary>
        void StepCheck(float dt)
        {
            var guard = one ?? Handler(Sides[Offense]);
            PlaceOffence(0.65f);
            ThinkDefence();
            // A big man works from the block, everybody else from the top.
            bool post = one != null && one.Big && one.Rt.post > 62;
            guard.Target = post ? At(Offense, 32.5f, 9) : At(Offense, 17, 0);
            guard.Effort = 0.6f;
            guard.Look = Rim(Offense);
            guard.Stance = false;
            if (one != null) { other.Target = Vec2.Lerp(guard.Target, Rim(Offense), post ? 0.22f : 0.18f); other.Effort = 0.6f; other.Look = guard.Pos; }
            Ball.X = M.Lerp(Ball.X, guard.Pos.x, M.Clamp01(dt * 6));
            Ball.Z = M.Lerp(Ball.Z, guard.Pos.z, M.Clamp01(dt * 6));
            Ball.Y = M.Lerp(Ball.Y, 3.8f, M.Clamp01(dt * 6));
            bool set = Vec2.Distance(guard.Pos, guard.Target) < 2 && (other == null || Vec2.Distance(other.Pos, other.Target) < 2.5f)
                && all.All(a => !Parked(a) || Vec2.Distance(a.Pos, a.Target) < 6);
            if (PhaseTime < Setting || !set && PhaseTime < 7) return;
            SetPhase(Phase.Live);
            TakeBall(guard);
        }

        static readonly Vec2[] watching = Spots(2, 20.5f, 5.5f, 22.5f, 9.5f, 22.8f, 13.5f, 22.8f);

        /// <summary>One on one, the other eight stay parked on their assigned side of one fixed half-court instead of switching ends.</summary>
        void Park()
        {
            if (one == null) return;
            int[] n = { 0, 0 };
            foreach (var a in all)
            {
                if (!Parked(a)) continue;
                var at = watching[n[a.Team.Index]++ % 4];
                a.Target = At(0, at.x, a.Team.Index == 0 ? at.z : -at.z);
                a.Look = Ball.Floor;
                a.Effort = 0.6f;
                a.Stance = false;
                a.CutUntil = a.HelpUntil = a.ScreenUntil = 0;
            }
        }
    }
}
