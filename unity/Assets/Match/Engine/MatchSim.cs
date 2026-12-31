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
        readonly TacticRules rules;
        readonly Agent[] all = new Agent[10];
        int tipWinner;

        internal TacticRules Rules => rules;

        public MatchSim(MatchSpec spec)
        {
            // Unity fills in a plan with nothing in it when the game sent none.
            if (spec.plan != null && (spec.plan.offense == null || spec.plan.defense == null)) spec.plan = null;
            this.spec = spec;
            rules = spec.rules != null && spec.rules.Ready ? spec.rules : TacticRules.BuiltIn();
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
        public bool Dribbling => Ball.State == BallState.Held && pendingShot == null && Phase == Phase.Live && !dribbleDead
            && (dribbleStarted || drive != null || movesSinceCatch > 0
                || (Ball.Holder != null && (Ball.Holder.Vel.Length > 1.0f || Vec2.Distance(Ball.Holder.Pos, catchPos) > 1.8f)));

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
                float work = defending ? ShellDrain(side.Tactics.defense) * rules.Intensity(side.Tactics.defIntensity).drain : 1;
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

        static float WrapPi(float a) { while (a > MathF.PI) a -= 2 * MathF.PI; while (a < -MathF.PI) a += 2 * MathF.PI; return a; }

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
                float want = dist < 0.08f
                    ? 0f
                    : MathF.Min(
                        top,
                        MathF.Min(MathF.Sqrt(2f * accel * 0.72f * dist), dist * keen * 0.68f)
                            * (dist < 0.40f ? M.Clamp01((dist - 0.08f) / 0.32f) : 1f));
                // Grounded stance cadence and body-frame directional speed/force envelope.
                a.StanceWeight += ((a.Stance ? 1f : 0f) - a.StanceWeight) * M.Clamp01(dt * 9f);
                float speed = a.Vel.Length;
                bool up = a.Act == Act.Rebound && a.ActTime < a.Air * 0.85f;
                if (!up && !Dunk(a.Act)) a.StepPhase = (a.StepPhase + dt * (1.7f + 0.11f * speed)) % 2f;
                float contact = speed < 2.5f ? 1f : 0.90f + 0.10f * MathF.Abs(MathF.Sin(a.StepPhase * MathF.PI));
                Vec2 fwd = new Vec2(MathF.Cos(a.Heading), MathF.Sin(a.Heading)), side = fwd.Side;
                Vec2 wishDir = dist > 1e-3f ? to * (1f / dist) : fwd;
                float align = Vec2.Dot(wishDir, fwd);
                float runCap = 0.81f + 0.19f * align;
                float stanceCap = 0.85f + 0.09f * MathF.Abs(align) + 0.06f * MathF.Max(0f, align);
                float dirCap = M.Lerp(runCap, stanceCap, a.StanceWeight);
                Vec2 wantVel = wishDir * (want * dirCap);
                Vec2 dv = wantVel - a.Vel;
                // Decompose thrust along momentum to enforce hardwood friction-circle turning radius R_min = v^2 / a_perp.
                Vec2 velDir = speed > 0.25f ? a.Vel * (1f / speed) : fwd;
                Vec2 rawPush = dv * keen;
                float alongV = Vec2.Dot(rawPush, velDir);
                Vec2 perpV = rawPush - velDir * alongV;
                float cut = speed > 6.0f && want > 1f ? M.Clamp01((-Vec2.Dot(wishDir, velDir) + 0.2f) / 0.95f) * M.Clamp01((speed - 6.0f) / 12f) : 0f;
                float wantPlant = M.Clamp01(cut + (speed > 5f && alongV < -accel * 0.4f ? 0.45f : 0f));
                a.PlantLoad += (wantPlant - a.PlantLoad) * M.Clamp01(dt * (wantPlant > a.PlantLoad ? 18f : 8f));
                // Shoe-court lateral grip limits centripetal acceleration at high speed; sharp cuts commit braking force first.
                float latGrip = accel * (0.92f + 0.22f * M.R(a.Rt.agility)) * contact * (1f + 0.12f * a.StanceWeight);
                float perpLen = perpV.Length;
                if (perpLen > latGrip && perpLen > 1e-4f) perpV *= latGrip / perpLen;
                if (cut > 0.01f)
                {
                    float minBrake = -accel * (0.24f + 0.22f * a.PlantLoad) * cut;
                    if (alongV > minBrake) alongV = minBrake;
                }
                rawPush = velDir * alongV + perpV;
                float pf = Vec2.Dot(rawPush, fwd), ps = Vec2.Dot(rawPush, side);
                bool braking = speed > 1.5f && alongV < 0f;
                float brakeMult = braking ? 1.40f + 0.16f * a.PlantLoad + 0.20f * M.R(a.Rt.agility) : 1f;
                float capF = accel * (pf >= 0f || braking ? brakeMult : 0.72f) * contact;
                float capS = accel * M.Lerp(0.78f, 1.04f, a.StanceWeight) * (braking ? 1.18f : 1f) * contact;
                float norm = MathF.Sqrt((pf / capF) * (pf / capF) + (ps / capS) * (ps / capS));
                if (norm > 1f) { pf /= norm; ps /= norm; }
                Vec2 push = fwd * pf + side * ps;
                float rate = braking || a.PlantLoad > 0.25f ? 21f : 15f;
                a.Thrust = Vec2.Lerp(a.Thrust, push, M.Clamp01(dt * rate));
                a.Vel += a.Thrust * dt;
                // Off the floor nobody can push or stop: he goes the way he jumped, and comes down with less of it.
                if (up)
                {
                    a.Thrust = default;
                    a.Vel = Vec2.Lerp(a.Vel, a.ActTime < a.Air * 0.55f ? a.Leap : a.Leap * 0.35f, M.Clamp01(dt * 8));
                }
                if (Dunk(a.Act)) Soar(a, dt);
                if (Time < a.ShoveUntil) a.Vel = Vec2.Lerp(a.Vel, a.Push, M.Clamp01(dt * 9));
                a.Pos += a.Vel * dt;
                float newSpeed = a.Vel.Length;
                Vec2 lookD = a.Look - a.Pos;
                lookD = lookD.SqrLength > 1e-4f ? lookD.Normal : fwd;
                Vec2 moveD = newSpeed > 0.5f ? a.Vel * (1f / newSpeed) : lookD;
                float S01(float x) { x = M.Clamp01(x); return x * x * (3f - 2f * x); }
                float runBlend = S01((newSpeed - 4.5f) / 5.5f) * (1f - a.StanceWeight * (1f - 0.5f * S01((newSpeed - 14f) / 6f)));
                // Shortest-arc angular blend eliminates zero-vector 180-degree heading flips when backpedaling.
                float lookYaw = MathF.Atan2(lookD.z, lookD.x);
                float moveYaw = MathF.Atan2(moveD.z, moveD.x);
                float face = WrapPi(lookYaw + WrapPi(moveYaw - lookYaw) * runBlend);
                float turn = WrapPi(face - a.Heading);
                // Second-order rotational inertia tied to stance, plant load, speed, and foot contact.
                float omegaMax = up ? 2.4f : (7.8f + 2.2f * a.PlantLoad + 1.4f * M.R(a.Rt.agility)) / (1f + 0.024f * MathF.Max(0f, newSpeed - 8f));
                float kTurn = up ? 14f : (38f + 18f * M.R(a.Rt.agility) + 16f * a.PlantLoad) * contact;
                float cTurn = 1.85f * MathF.Sqrt(kTurn);
                float alphaMax = up ? 14f : (56f + 20f * M.R(a.Rt.agility)) * contact;
                float alpha = M.Clamp(kTurn * turn - cTurn * a.Turning, -alphaMax, alphaMax);
                a.Turning = M.Clamp(a.Turning + alpha * dt, -omegaMax, omegaMax);
                a.Heading = WrapPi(a.Heading + a.Turning * dt);
            }
            // In play, the lines are a wall for everyone but the man throwing it in.
            foreach (var a in all)
                if (Phase == Phase.Live && !(a == inbounder && a.ActTime < 0.4f && a.Act == Act.Pass))
                {
                    if (MathF.Abs(a.Pos.x) > HalfX - 0.4f && a != inbounder) a.Pos.x = MathF.Sign(a.Pos.x) * (HalfX - 0.4f);
                    if (MathF.Abs(a.Pos.z) > HalfZ - 0.4f && a != inbounder) a.Pos.z = MathF.Sign(a.Pos.z) * (HalfZ - 0.4f);
                    if (a == inbounder && MathF.Abs(a.Pos.x) < HalfX - 0.5f && MathF.Abs(a.Pos.z) < HalfZ - 0.5f) inbounder = null;
                }
            // Bodies cannot share a spot. Includes paired body-up hip-riding and screen-wall fight-through physics.
            for (int i = 0; i < 10; i++)
                for (int j = i + 1; j < 10; j++)
                {
                    Agent a = all[i], b = all[j];
                    Vec2 d = a.Pos - b.Pos;
                    float gap = d.Length;
                    bool opponents = a.Team != b.Team;
                    bool screenPair = opponents && (a.Act == Act.Screen || b.Act == Act.Screen);
                    bool bodyUpPair = opponents && !screenPair && (a == Ball.Holder || b == Ball.Holder) && a.Height < 0.4f && b.Height < 0.4f;
                    // In the air they brush past closer than on the floor; body-ups & screens engage slightly earlier.
                    float body = a.Height > 0.8f || b.Height > 0.8f ? 2f : screenPair ? 2.95f : bodyUpPair ? 2.85f : 2.5f;
                    if (gap >= body) continue;
                    Vec2 n = gap > 0.01f ? d * (1 / gap) : new Vec2(1, 0);
                    Vec2 tang = new Vec2(-n.z, n.x);
                    float sa = Mass(a), sb = Mass(b);
                    // They lean on each other and give way over a few steps, never in one jump.
                    float push = (body - gap) * M.Clamp01(dt * (gap < 1.7f ? 16 : 7));
                    a.Pos += n * (push * sb / (sa + sb));
                    b.Pos -= n * (push * sa / (sa + sb));

                    // Paired Screen Wall: stop chest penetration and channel the defender around the screener's shoulder.
                    if (screenPair)
                    {
                        Agent screenerA = a.Act == Act.Screen ? a : b;
                        Agent defA = screenerA == a ? b : a;
                        Vec2 toDef = screenerA == a ? n * -1f : n;
                        float intoScreen = -Vec2.Dot(defA.Vel, toDef);
                        if (intoScreen > 0)
                        {
                            // Absorb head-on impact and redirect smoothly around the screener's outer edge
                            float sideSign = Vec2.Dot(defA.Vel, tang) >= 0 ? 1f : -1f;
                            defA.Vel += toDef * (intoScreen * M.Clamp01(dt * 14f));
                            defA.Vel += tang * (sideSign * intoScreen * M.Clamp01(dt * 4.5f));
                        }
                    }
                    // Paired Body-Up / Hip-Ride: defender channels ball-handler laterally with strength/perimD resistance.
                    else if (bodyUpPair)
                    {
                        Agent bh = a == Ball.Holder ? a : b;
                        Agent df = bh == a ? b : a;
                        if (df.Stance || df.StanceWeight > 0.35f)
                        {
                            float defEdge = M.Clamp(0.55f + 0.35f * (M.R(df.Rt.strength) + M.R(df.Rt.perimD) - M.R(bh.Rt.strength) - M.R(bh.Rt.handle)), 0.25f, 1.15f);
                            Vec2 toBh = bh == a ? n : n * -1f;
                            float driveInto = -Vec2.Dot(bh.Vel, toBh);
                            if (driveInto > 0)
                            {
                                // Slow head-on bulldozing and channel the ball-handler along the hip-ride tangent
                                float damp = driveInto * M.Clamp01(dt * 8.5f * defEdge);
                                bh.Vel += toBh * damp;
                                df.Vel -= toBh * (damp * 0.45f);
                            }
                            // Subtle tangential hip-ride friction so defender stays glued to the driver's hip
                            float slipT = Vec2.Dot(bh.Vel - df.Vel, tang);
                            float ride = slipT * M.Clamp01(dt * 3.8f * defEdge);
                            bh.Vel -= tang * (ride * 0.42f);
                            df.Vel += tang * (ride * 0.58f);
                        }
                    }

                    // Running into somebody costs you your speed inelastically; off-center shear twists both torsos slightly.
                    float closing = Vec2.Dot(b.Vel - a.Vel, n);
                    if (closing <= 0) continue;
                    float lost = closing * M.Clamp01(dt * 9.5f);
                    a.Vel += n * (lost * sb / (sa + sb));
                    b.Vel -= n * (lost * sa / (sa + sb));
                    if (!screenPair && closing > 0.5f)
                    {
                        float shear = Vec2.Dot(b.Vel - a.Vel, tang);
                        float torque = M.Clamp(shear * 0.14f, -1.6f, 1.6f) * M.Clamp01(dt * 6f);
                        a.Turning = M.Clamp(a.Turning + torque * (sb / (sa + sb)), -9f, 9f);
                        b.Turning = M.Clamp(b.Turning - torque * (sa / (sa + sb)), -9f, 9f);
                    }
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
