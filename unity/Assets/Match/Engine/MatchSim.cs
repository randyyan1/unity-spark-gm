using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    public enum Phase { Tip, Live, Dead, FreeThrows, Break, Over }

    [Serializable]
    public class MatchEvent
    {
        public int q, hScore, aScore, pts;
        public string clock, type, text, teamId = "", playerId = "";
    }

    [Serializable]
    public class ShotMark { public int side, q; public string playerId, zone; public bool made; public float x, z, chance; }

    [Serializable]
    public class Decision { public int q, margin; public string clock, type, detail; public bool auto; }

    /// <summary>
    /// The match engine. Ten players share a court in continuous time. Each one looks at the floor about
    /// four times a second, judges it through their own ratings, archetype, badges and tiredness, and picks
    /// what to do next. Nothing decides a possession in advance: shots, steals and boards come out of where
    /// people are and how good they are. Feet and seconds throughout; it knows nothing about rendering.
    /// </summary>
    public sealed partial class MatchSim
    {
        public const float RimX = 41.75f, HalfX = 47f, HalfZ = 25f;
        const float Quarter = 720, Overtime = 300;
        const int Bonus = 5, FoulLimit = 6;

        public readonly Side[] Sides;
        public readonly int UserSide;
        public readonly Ball Ball = new Ball();
        public readonly List<MatchEvent> Events = new List<MatchEvent>();
        public readonly List<ShotMark> Shots = new List<ShotMark>();
        public readonly List<Decision> Decisions = new List<Decision>();
        public readonly Dictionary<string, int> MoraleDelta = new Dictionary<string, int>();

        public Phase Phase = Phase.Tip;
        public float PhaseTime, Time;
        public int Q = 1;
        public float Clock = Quarter, ShotClock = 24;
        public int Offense;
        public bool AutoSubs, AutoCoach;
        /// <summary>Why play has stopped: quarter, half or timeout.</summary>
        public string BreakKind = "";
        /// <summary>Goes up each time the ball changes hands or play restarts, so a viewer can split the game into trips.</summary>
        public int Trip;
        public string Highlight = "";
        /// <summary>The last play worth a replay, and how many there have been. A basket starts a new trip at once, which clears the highlight but not this.</summary>
        public string Moment = "";
        public int Moments;
        float momentAt = -1;

        readonly Rng rng;
        readonly MatchSpec spec;
        readonly Agent[] all = new Agent[10];
        int tipWinner;

        public MatchSim(MatchSpec spec)
        {
            // Unity fills in a plan with nothing in it when the game sent none.
            if (spec.plan != null && (spec.plan.offense == null || spec.plan.defense == null)) spec.plan = null;
            this.spec = spec;
            rng = new Rng(spec.seed);
            Sides = new[] { new Side(spec.teams[0], 0), new Side(spec.teams[1], 1) };
            UserSide = spec.userSide;
            AutoSubs = spec.autoSubs;
            for (int i = 0; i < 2; i++) Sides[i].Ai = i != UserSide;
            foreach (var s in Sides) OrderLineup(s);
            RefreshFloor();
            tipWinner = rng.Chance(0.5f + (TipReach(0) - TipReach(1)) * 0.12f) ? 0 : 1;
            Offense = tipWinner;
            foreach (var s in Sides)
                for (int i = 0; i < 5; i++)
                {
                    float d = -Dir(s.Index);
                    s.Five[i].Pos = i == 4 ? new Vec2(d * 1.6f, 0) : new Vec2(d * (7 + i % 2 * 3), (i - 1.5f) * 7);
                    s.Five[i].Target = s.Five[i].Pos;
                    // Whoever starts was chosen to: the assistant leaves both fives alone for the first four minutes.
                    s.Five[i].HoldUntil = 240;
                }
            Ball.X = Ball.Z = 0;
            Log("tip", $"{Sides[0].Spec.name} and {Sides[1].Spec.name} are ready to tip off.");
        }

        float TipReach(int side) => Sides[side].Five.Max(a => a.Reach);

        // ---- court helpers ---------------------------------------------------

        /// <summary>Home attacks +x in the first half and -x after it.</summary>
        public float Dir(int side) => (side == 0 ? 1 : -1) * (Q <= 2 ? 1 : -1);
        public Vec2 Rim(int attacking) => new Vec2(Dir(attacking) * RimX, 0);
        Vec2 At(int attacking, float x, float z) { float d = Dir(attacking); return new Vec2(x * d, z * d); }
        float RimDistance(Agent a) => Vec2.Distance(a.Pos, Rim(a.Team.Index));
        static bool BeyondArc(Vec2 fromRim) => MathF.Abs(fromRim.z) >= 22 ? true : fromRim.Length >= 23.75f;
        bool IsThree(Vec2 pos, int attacking)
        {
            Vec2 r = pos - Rim(attacking);
            return BeyondArc(r) && MathF.Abs(pos.x) > 0;
        }
        bool InFrontcourt(Vec2 p, int attacking) => p.x * Dir(attacking) > 0.5f;

        public float Elapsed => Q <= 4 ? (Q - 1) * Quarter + (Quarter - Clock) : 4 * Quarter + (Q - 5) * Overtime + (Overtime - Clock);
        public int Margin(int side) => Sides[side].Score - Sides[1 - side].Score;
        public IReadOnlyList<Agent> Floor => all;
        public Agent LastShooter => lastShooter;
        /// <summary>A caught ball stays in the hands until the player puts it on the floor.</summary>
        public bool Dribbling => Ball.State == BallState.Held && pendingShot == null && Phase == Phase.Live
            && !(play == "post" && Ball.Holder == playMan) && (drive != null || movesSinceCatch > 0 || Time - caughtAt > 0.55f && Ball.Holder.Vel.Length > 3);

        void RefreshFloor()
        {
            for (int i = 0; i < 5; i++) { all[i] = Sides[0].Five[i]; all[i + 5] = Sides[1].Five[i]; }
        }

        public static string ClockText(float sec)
        {
            int s = Math.Max(0, (int)MathF.Ceiling(sec));
            return $"{s / 60:00}:{s % 60:00}";
        }

        void Log(string type, string text, Side team = null, Agent player = null, int pts = 0)
        {
            Events.Add(new MatchEvent
            {
                q = Q, clock = ClockText(Clock), type = type, text = text, hScore = Sides[0].Score, aScore = Sides[1].Score,
                teamId = team?.Spec.id ?? "", playerId = player?.Spec.id ?? "", pts = pts
            });
        }

        void Mark(string highlight)
        {
            if (Highlight == "") Highlight = highlight;
            if (highlight == "Called play" || momentAt == Time) return;
            Moment = highlight;
            momentAt = Time;
            Moments++;
        }

        // ---- main loop -------------------------------------------------------

        /// <summary>The length of one turn of the match.</summary>
        const float Turn = 0.1f;

        public void Step(float dt)
        {
            if (Phase == Phase.Over || Phase == Phase.Break) return;
            Time += dt;
            PhaseTime += dt;
            switch (Phase)
            {
                case Phase.Tip: StepTip(); break;
                case Phase.Live: StepLive(dt); break;
                case Phase.Dead: StepDead(dt); break;
                case Phase.FreeThrows: StepFreeThrows(dt); break;
            }
            if (Phase == Phase.Live) KeepHandle(dt);
            MoveEveryone(dt);
            CarryBall();
        }

        /// <summary>Plays the rest of the match with nobody watching.</summary>
        public void SimToEnd()
        {
            for (int guard = 0; Phase != Phase.Over && guard < 200000; guard++)
            {
                if (Phase == Phase.Break) Resume();
                Step(0.1f);
            }
        }

        void SetPhase(Phase p) { Phase = p; PhaseTime = 0; }

        void RunClock(float dt)
        {
            Clock = MathF.Max(0, Clock - dt);
            foreach (var side in Sides)
            {
                bool defending = side.Index != Offense;
                float work = defending ? ShellDrain(side.Tactics.defense) * IntensityDrain(side.Tactics.defIntensity) : 1;
                work *= 1 + (side.Tactics.pace - 100) * 0.012f;
                if (Elapsed < side.EffectUntil) work *= 1 + side.EffortBoost * 0.25f;
                foreach (var a in side.Roster)
                {
                    if (a.OnFloor)
                    {
                        float run = 0.55f + 0.75f * a.Vel.Length / 17f;
                        a.Energy = M.Clamp(a.Energy - dt * 0.047f * work * run * (1.4f - a.Rt.stamina * 0.0055f) * (1 - 0.07f * a.Perk("iron_man")) * (a.Brief == "rest" ? 0.6f : a.Brief == "push" ? 1.25f : 1), 5, 100);
                        a.Box.min += dt / 60;
                    }
                    else a.Energy = M.Clamp(a.Energy + dt * 0.03f, 0, 99);
                }
            }
        }

        void StepTip()
        {
            var a = Sides[0].Five[4];
            var b = Sides[1].Five[4];
            foreach (var p in all) { p.Target = p.Pos; p.Look = new Vec2(0, 0); p.Stance = true; }
            Ball.State = BallState.Dead;
            Ball.X = Ball.Z = 0;
            float t = PhaseTime;
            Ball.Y = t < 1.2f ? 5 : 5 + 7.5f * MathF.Sin(M.Clamp01((t - 1.2f) / 1.5f) * 3.14f * 0.62f);
            if (t >= 1.75f && a.Act != Act.Tip) { a.Do(Act.Tip, 0.9f); b.Do(Act.Tip, 0.9f); }
            if (t < 2.15f) return;
            Offense = Q == 1 ? tipWinner : (rng.Chance(0.5f) ? 0 : 1);
            var to = Handler(Sides[Offense]);
            StartTrip("tip");
            SetPhase(Phase.Live);
            Ball.From = Sides[Offense].Five[4];
            Ball.To = to;
            Ball.Thief = null;
            Ball.Lob = false;
            Ball.Y = 10.5f;
            Ball.Fly(BallState.Pass, to.Pos.x, 4.5f, to.Pos.z, 0.6f);
        }

        // ---- bodies ----------------------------------------------------------

        /// <summary>Up to this effort he only pushes this share of what his legs can do.</summary>
        static float Unhurried = 0.6f, Gentle = 0.3f;

        void MoveEveryone(float dt)
        {
            Park();
            foreach (var a in all)
            {
                if (a.Act != Act.None)
                {
                    a.ActTime += dt;
                    if (a.ActTime >= a.ActLength) { a.Act = Act.None; a.Height = 0; NextMove(a); if (a.Cheers > 0 && a.Act == Act.None) a.Do(Act.Celebrate, a.Cheers); a.Cheers = 0; }
                }
                a.Height = JumpHeight(a);
                float top = a.TopSpeed * M.Clamp(a.Effort, 0.15f, 1);
                if (Ball.Holder == a)
                {
                    top *= 0.80f + 0.17f * M.R(a.Rt.speedBall);
                    var on = Guarding(a);
                    if (on != null && Vec2.Distance(on.Pos, a.Pos) < 4) top *= 1 - 0.035f * on.Perk("clamps");
                }
                else if (a.Stance) top *= 0.86f + 0.12f * M.R(a.Rt.perimD);
                bool rooted = a.Act == Act.JumpShot || a.Act == Act.FreeThrow || a.Act == Act.Hook || a.Act == Act.Fall || a.Act == Act.Tip;
                if (Time < a.StunUntil) top *= 0.28f;
                if (a.Act == Act.Screen || rooted) top = 0;
                if (a.Act == Act.Rebound && a.ActTime > a.Air * 0.85f) top *= 0.35f;
                if (a.Act == Act.Pass || a.Act == Act.Catch || a.Act == Act.Contest) top *= 0.6f;
                Vec2 to = a.Target - a.Pos;
                float dist = to.Length;
                // Nobody runs flat out at every step. How hard he pushes goes by how much of a hurry he is in, and he builds up to a pace
                // and eases off it instead of jumping from one to the other.
                float hurry = M.Clamp01((a.Effort - Unhurried) / (1 - Unhurried)), accel = a.Accel * (Gentle + (1 - Gentle) * hurry * hurry) * 0.85f, keen = 2.2f + 2.6f * hurry;
                if (a.Stance) { accel = MathF.Max(accel, a.Accel * 0.55f); keen = MathF.Max(keen, 3.6f); }
                float want = dist < 0.35f ? 0 : MathF.Min(MathF.Min(top, MathF.Sqrt(2 * accel * 0.7f * dist)), dist * keen * 0.6f);
                Vec2 dv = to.Normal * want - a.Vel;
                // Weight: legs push harder to stop than to start, and no push arrives all at once.
                float max = accel * (want < a.Vel.Length ? 1.35f : 1);
                Vec2 push = dv * keen;
                if (push.Length > max) push *= max / push.Length;
                a.Thrust = Vec2.Lerp(a.Thrust, push, M.Clamp01(dt * 15));
                a.Vel += a.Thrust * dt;
                // Off the floor nobody can push or stop: he goes the way he jumped, and comes down with less of it.
                bool up = a.Act == Act.Rebound && a.ActTime < a.Air * 0.85f;
                if (up)
                {
                    a.Thrust = default;
                    a.Vel = Vec2.Lerp(a.Vel, a.ActTime < a.Air * 0.55f ? a.Leap : a.Leap * 0.35f, M.Clamp01(dt * 8));
                }
                if (Dunk(a.Act)) Soar(a, dt);
                if (Time < a.ShoveUntil) a.Vel = Vec2.Lerp(a.Vel, a.Push, M.Clamp01(dt * 9));
                a.Pos += a.Vel * dt;
                float face = a.Vel.Length > 7 && !a.Stance ? MathF.Atan2(a.Vel.z, a.Vel.x) : MathF.Atan2(a.Look.z - a.Pos.z, a.Look.x - a.Pos.x);
                float turn = face - a.Heading;
                while (turn > MathF.PI) turn -= 2 * MathF.PI;
                while (turn < -MathF.PI) turn += 2 * MathF.PI;
                float quick = up ? 2.5f : 8;
                // Hips and shoulders come round, quicker the further they have to go; the last of it is slow.
                turn = M.Clamp(turn * (up ? 6 : 7.5f), -quick, quick);
                a.Turning += M.Clamp(turn - a.Turning, -70 * dt, 70 * dt);
                a.Heading += a.Turning * dt;
            }
            // In play, the lines are a wall for everyone but the man throwing it in.
            foreach (var a in all)
                if (Phase == Phase.Live && !(a == inbounder && a.ActTime < 0.4f && a.Act == Act.Pass))
                {
                    if (MathF.Abs(a.Pos.x) > HalfX - 0.4f && a != inbounder) a.Pos.x = MathF.Sign(a.Pos.x) * (HalfX - 0.4f);
                    if (MathF.Abs(a.Pos.z) > HalfZ - 0.4f && a != inbounder) a.Pos.z = MathF.Sign(a.Pos.z) * (HalfZ - 0.4f);
                    if (a == inbounder && MathF.Abs(a.Pos.x) < HalfX - 0.5f && MathF.Abs(a.Pos.z) < HalfZ - 0.5f) inbounder = null;
                }
            // Bodies cannot share a spot. The stronger, more planted one gives less ground.
            for (int i = 0; i < 10; i++)
                for (int j = i + 1; j < 10; j++)
                {
                    Agent a = all[i], b = all[j];
                    Vec2 d = a.Pos - b.Pos;
                    float gap = d.Length;
                    // In the air they brush past closer than on the floor, but never through each other.
                    float body = a.Height > 0.8f || b.Height > 0.8f ? 2 : 2.5f;
                    if (gap >= body) continue;
                    Vec2 n = gap > 0.01f ? d * (1 / gap) : new Vec2(1, 0);
                    float sa = Mass(a), sb = Mass(b);
                    // They lean on each other and give way over a few steps, never in one jump.
                    float push = (body - gap) * M.Clamp01(dt * (gap < 1.7f ? 16 : 7));
                    a.Pos += n * (push * sb / (sa + sb));
                    b.Pos -= n * (push * sa / (sa + sb));
                    // Running into somebody costs you your speed. It does not carry you through them.
                    float closing = Vec2.Dot(b.Vel - a.Vel, n);
                    if (closing <= 0) continue;
                    float lost = closing * M.Clamp01(dt * 7);
                    a.Vel += n * (lost * sb / (sa + sb));
                    b.Vel -= n * (lost * sa / (sa + sb));
                }
        }

        /// <summary>A dunker jumps to the rim, not near it: he is under it when the ball goes down, and hangs there.</summary>
        void Soar(Agent a, float dt)
        {
            float left = (a.Act == Act.AlleyOop ? 0.29f : a.ActLength - 0.36f) - a.ActTime;
            a.Thrust = default;
            if (left <= 0) { a.Vel *= MathF.Exp(-dt * 9); return; }
            Vec2 rim = Rim(a.Team.Index), way = a.Pos - rim;
            Vec2 to = rim + (way.Length > 0.1f ? way.Normal : new Vec2(-MathF.Sign(rim.x), 0)) * 0.75f - a.Pos;
            Vec2 want = to * (1 / MathF.Max(left, 0.1f));
            if (want.Length > 18) want *= 18 / want.Length;
            a.Vel = Vec2.Lerp(a.Vel, want, M.Clamp01(dt * 9));
        }

        static float Mass(Agent a) => (0.5f + M.R(a.Rt.strength)) * (a.Act == Act.Screen ? 5 : a.Act == Act.BoxOut ? 1.7f : 1);

        static float JumpHeight(Agent a)
        {
            float peak;
            switch (a.Act)
            {
                case Act.JumpShot: case Act.StepbackShot: case Act.Fade: peak = 1.3f; break;
                case Act.Hook: case Act.Floater: peak = 1.4f; break;
                case Act.Layup: case Act.Euro: case Act.Reverse: peak = 2.1f; break;
                case Act.DunkOne: case Act.DunkTwo: case Act.AlleyOop: peak = 2.9f; break;
                case Act.Block: case Act.Rebound: case Act.Tip: peak = 2.3f; break;
                case Act.Contest: peak = 0.8f; break;
                default: return 0;
            }
            peak *= 0.75f + 0.5f * M.R(a.Rt.vertical);
            float t = M.Clamp01((a.ActTime / (a.Act == Act.Rebound ? a.Air : a.ActLength) - 0.25f) / 0.6f);
            return peak * 4 * t * (1 - t);
        }

        void CarryBall()
        {
            if (Ball.State != BallState.Held || Ball.Holder == null) return;
            var h = Ball.Holder;
            float side = h.Spec.look != null && h.Spec.look.lefty ? 1 : -1;
            var fwd = new Vec2(MathF.Cos(h.Heading), MathF.Sin(h.Heading));
            Vec2 at = h.Pos + fwd * 1.3f + fwd.Side * (0.8f * side * h.Hand);
            Ball.X = at.x;
            Ball.Z = at.z;
            Ball.Y = h.Busy ? h.HeightFt * 0.85f + h.Height : 3.2f;
        }
    }
}
