using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    // How the other five react: matchups, gaps, help, coverages, hands.
    public sealed partial class MatchSim
    {
        static readonly Vec2[] zone = Spots(24, 7, 24, -7, 33, 14, 33, -14, 38, 0);

        static float ShellDrain(string d) => d == "Full-Court Press" ? 1.35f : d == "2-3 Zone" ? 0.88f : d == "Switch Everything" ? 1.05f : 1;
        static float IntensityDrain(string i) => i == "Aggressive" ? 1.2f : i == "Conservative" ? 0.88f : 1;
        static float IntensityFoul(string i) => i == "Aggressive" ? 1.3f : i == "Conservative" ? 0.78f : 1;

        Agent Nearest(Vec2 p, Side s) => s.Five.OrderBy(a => Vec2.Distance(a.Pos, p)).First();
        Agent Guarding(Agent a)
        {
            foreach (var d in Sides[1 - a.Team.Index].Five) if (d.Man == a) return d;
            return null;
        }

        /// <summary>The coach's matchups first, then size and position, then who is closest.</summary>
        void AssignDefence()
        {
            var off = Sides[Offense];
            var def = Sides[1 - Offense];
            var free = def.Five.ToList();
            var open = new List<Agent>();
            foreach (var d in def.Five) d.Man = null;
            foreach (var o in off.Five)
            {
                var want = def.Matchups.TryGetValue(o.Spec.id, out var id) ? def.FindOnFloor(id) : null;
                if (want != null && free.Remove(want)) want.Man = o;
                else open.Add(o);
            }
            foreach (var o in open)
            {
                int slot = off.IndexOnFloor(o);
                var d = free.OrderBy(x => MathF.Abs(def.IndexOnFloor(x) - slot) * 3 + MathF.Abs(x.HeightFt - o.HeightFt) * 3).First();
                free.Remove(d);
                d.Man = o;
            }
        }

        void ThinkDefence()
        {
            var off = Sides[Offense];
            var def = Sides[1 - Offense];
            var t = def.Tactics;
            Vec2 rim = Rim(Offense), ball = Ball.Floor;
            float dir = Dir(Offense);
            bool ballBack = !InFrontcourt(ball, Offense);
            bool press = t.defense == "Full-Court Press";
            bool zoned = t.defense == "2-3 Zone";
            float tight = t.defIntensity == "Aggressive" ? -0.8f : t.defIntensity == "Conservative" ? 0.9f : 0;
            var h = Ball.Holder ?? (Ball.State == BallState.Pass ? Ball.To : null);
            Agent onBall = zoned && h != null && !ballBack ? def.Five.OrderBy(d => Vec2.Distance(d.Pos, h.Pos) + (d.Big ? 3 : 0)).First() : h != null ? Guarding(h) : null;

            // In a zone whoever the ball comes to has it, and the others share out the rest again.
            if (zoned && !ballBack && onBall != null && (onBall.Man != h || Time > shareAt)) SharePatches(off, def, h, onBall);
            CallHelp(def, h, onBall, rim);
            var doubler = h != null && def.DoubleId == h.Spec.id && RimDistance(h) < 28
                ? def.Five.Where(d => d != onBall && d.Man != null).OrderBy(d => Vec2.Distance(d.Pos, h.Pos) + d.Man.Gravity * 8).FirstOrDefault() : null;

            // A cutter who has shaken his man is picked up by whoever is nearest the rim, which leaves someone open.
            Agent loose = null, tag = null;
            if (!ballBack && h != null)
                foreach (var o in off.Five)
                    if (o != h && Time < o.CutUntil && RimDistance(o) < 17 && (Guarding(o) == null || Vec2.Distance(Guarding(o).Pos, o.Pos) > 4.5f)) { loose = o; break; }
            if (loose != null) tag = def.Five.Where(d => d != onBall && d.Man != loose && d.Man != null && Time > d.StunUntil).OrderBy(d => Vec2.Distance(d.Pos, rim) + (d.Man.Gravity * 5)).FirstOrDefault();

            foreach (var d in def.Five)
            {
                var man = d.Man;
                if (man == null) continue;
                // Eyes lag behind the play. Quick, sharp defenders lag less.
                float sharp = 4.4f + 5.5f * (d.Skill(d.Rt.perimD) * 0.6f + d.Skill(d.Rt.agility) * 0.4f);
                d.Seen = Vec2.Lerp(d.Seen, man.Pos + man.Vel * 0.12f, M.Clamp01(sharp * 0.1f));
                if (d.Busy && (d.Act == Act.Block || d.Act == Act.Fall)) continue;
                d.Look = ball;
                d.Stance = InFrontcourt(d.Pos, Offense) || press;
                d.Effort = 0.88f + 0.12f * M.R(d.Rt.motor);

                if (d == Ball.Thief && Ball.State == BallState.Pass) { d.Target = new Vec2(Ball.ToX, Ball.ToZ); d.Effort = 1; d.Stance = false; continue; }
                if (d == doubler) { d.Target = h.Pos + (rim - h.Pos).Normal.Side * 2.2f; d.Effort = 1; continue; }
                if (Time < d.HelpUntil && h != null) { d.Target = Vec2.Lerp(h.Pos, rim, 0.45f); d.Effort = 1; continue; }

                if (d == tag) { d.Target = Vec2.Lerp(loose.Pos + loose.Vel * 0.25f, rim, 0.45f); d.Effort = 1; d.Stance = false; continue; }

                if (ballBack && !press)
                {
                    // Get back, picking up the ball near halfway.
                    Vec2 home = d == onBall ? Vec2.Lerp(ball, rim, 0.3f) : Vec2.Lerp(At(Offense, man.Spot.x, man.Spot.z), rim, 0.35f);
                    // First the paint, then his man: nobody jogs back shoulder to shoulder with the player he guards.
                    if (d != onBall && Time - tripAt < 3.2f) home = At(Offense, 35, man.Spot.z * 0.3f);
                    if (home.x * dir < 4) home.x = 4 * dir;
                    d.Target = home;
                    d.Stance = false;
                    d.Effort = d.Pos.x * dir < ball.x * dir + 6 ? 1 : 0.6f + 0.15f * M.R(d.Rt.motor);
                    continue;
                }
                if (d == onBall)
                {
                    float gap = 5.2f - man.Gravity * 2.1f + tight + ToldGap;
                    if (RimDistance(man) > 30) gap = press ? 4 : 7;
                    if (RimDistance(man) < 14) gap = 2.4f;
                    Vec2 to = (rim - d.Seen).Normal;
                    d.Target = d.Seen + to * gap;
                    if (t.defense == "Ice Side P&R" && play == "pnr" && playStage == 0) d.Target += new Vec2(0, screenSide * 1.4f);
                    if (drive != null) { d.Target = Vec2.Lerp(man.Pos + man.Vel * 0.25f, rim, 0.25f); d.Effort = 1; }
                    // A late closeout: arrive under control rather than fly past.
                    if (Vec2.Distance(d.Pos, man.Pos) > 8) { d.Effort = 1; d.Stance = false; }
                    continue;
                }
                bool rollMan = play == "pnr" && man == screener && playStage >= 0 && h == playMan;
                if (rollMan && t.defense != "Switch Everything" && playStage < 2)
                {
                    float depth = t.defIntensity == "Aggressive" ? 0.35f : t.defense == "Drop Coverage" ? 0.62f : 0.48f;
                    d.Target = Vec2.Lerp(ball, rim, depth);
                    continue;
                }
                // Off the ball: between man and rim, shaded to the ball. The further the ball and the worse the shooter, the more help.
                float away = Vec2.Distance(man.Pos, ball);
                float sag = M.Clamp((away - 8) / 28f, 0.08f, 0.62f) * (1.15f - 0.75f * man.Gravity) * (0.75f + 0.45f * d.Skill(d.Rt.help));
                sag -= tight * -0.05f;
                sag *= d.Brief == "clamp" ? 0.6f : d.Brief == "anchor" ? 1.25f : 1;
                if (press && ballBack) sag = 0.08f;
                sag = M.Clamp(sag, 0.05f, 0.7f);
                Vec2 help = Vec2.Lerp(rim, ball, 0.25f);
                d.Target = Vec2.Lerp(d.Seen + (rim - d.Seen).Normal * 2.6f, help, sag);
                if (zoned && RimDistance(man) > 12)
                {
                    // Hold a patch of floor more than a man: strong inside, a step late to shooters.
                    var patch = zone[def.IndexOnFloor(d)];
                    d.Target = Vec2.Lerp(d.Target, At(Offense, patch.x, patch.z), 0.24f);
                }
                if (Time < man.CutUntil) { d.Target = Vec2.Lerp(man.Pos + man.Vel * 0.2f, rim, 0.3f); d.Effort = 1; }
                if (Ball.State == BallState.Pass && Ball.To == man) { d.Target = Vec2.Lerp(new Vec2(Ball.ToX, Ball.ToZ), rim, 0.12f); d.Effort = 1; d.Stance = false; }
            }
        }

        float shareAt;

        /// <summary>Splits the four without the ball between the zone defenders by whose patch they are in: guards up top, the biggest man in the middle.</summary>
        void SharePatches(Side off, Side def, Agent h, Agent onBall)
        {
            shareAt = Time + 0.8f;
            onBall.Man = h;
            var free = def.Five.Where(d => d != onBall).ToList();
            foreach (var a in off.Five.Where(a => a != h).OrderBy(RimDistance))
            {
                var d = free.OrderBy(x => { var z = zone[def.IndexOnFloor(x)]; return Vec2.Distance(a.Pos, At(Offense, z.x, z.z)) + Vec2.Distance(a.Pos, x.Pos); }).First();
                free.Remove(d);
                d.Man = a;
            }
        }

        /// <summary>When the ball gets past its man, the best placed team-mate steps up, if they read it in time.</summary>
        void CallHelp(Side def, Agent h, Agent onBall, Vec2 rim)
        {
            if (h == null || drive == null || Ball.State != BallState.Held) return;
            float mine = RimDistance(h);
            if (mine > 24) return;
            bool beaten = onBall == null || Time < onBall.StunUntil || Vec2.Distance(onBall.Pos, rim) > mine + 0.4f;
            if (!beaten || def.Five.Any(d => Time < d.HelpUntil)) return;
            Vec2 stop = Vec2.Lerp(h.Pos, rim, 0.5f);
            Agent best = null;
            float bestCost = 1e9f;
            foreach (var d in def.Five)
            {
                if (d == onBall || Time < d.StunUntil) continue;
                float cost = Vec2.Distance(d.Pos, stop) + (d.Man != null ? d.Man.Gravity * 7 : 0) - d.Skill(d.Rt.interiorD) * 6 - (d.Archetype == "Two-Way Anchor" ? 3 : 0);
                if (cost < bestCost) { bestCost = cost; best = d; }
            }
            if (best == null || Vec2.Distance(best.Pos, stop) > 17) return;
            // Checked about ten times a second, so this is how quickly the help arrives.
            if (rng.Chance(0.09f + 0.4f * best.Skill(best.Rt.help))) best.HelpUntil = Time + 1.3f;
        }

        /// <summary>Hands and bodies around the ball: strips, reach-ins, charges, and fouling to stop the clock.</summary>
        void OnBallEvents(float dt)
        {
            if (pendingShot != null) return;
            var h = Ball.Holder;
            var def = Sides[1 - Offense];
            var man = Nearest(h.Pos, def);
            float gap = Vec2.Distance(man.Pos, h.Pos);
            int behind = -Margin(def.Index);
            if (Q >= 4 && Clock < 45 && Clock > 3 && behind > 0 && behind <= 9 && ShotClock > 4)
            {
                man.Target = h.Pos;
                man.Effort = 1;
                if (gap < 4 && Clock < behind * 6 + 22) { man.Do(Act.Reach, 0.5f); CallFoul(man, h, 0, false, true); }
                return;
            }
            if (gap > 4.2f || dist0(h) > 60) return;
            bool driving = drive != null;
            float press = def.Tactics.defense == "Full-Court Press" ? 1.7f : 1;
            float hot = def.Tactics.defIntensity == "Aggressive" ? 1.35f : def.Tactics.defIntensity == "Conservative" ? 0.7f : 1;
            hot *= 1 + 0.35f * def.Tactics.risk;
            float poke = (driving ? 0.062f : 0.022f) * press * hot * (0.25f + 1.2f * man.Skill(man.Rt.steal)) * (1 + 0.18f * man.Perk("pick_pocket")) * (1.5f - 1.1f * h.Skill(h.Rt.handle)) * (1 - 0.15f * Calm(h.Team)) * (1 + 0.1f * Effort(def));
            if (rng.Chance(poke * dt * 0.2f)) { Strip(h, man); return; }
            if (driving && rng.Chance(0.02f * dt * (1.5f - h.Skill(h.Rt.handle))))
            {
                Turnover(h, null, $"{h.Spec.name} loses the handle.");
                Restart("side", 1 - Offense, ClampToSide(Ball.Floor));
                return;
            }
            if (driving && rng.Chance(0.014f * dt * (0.5f + man.Skill(man.Rt.help))))
            {
                h.Box.pf++;
                Log("foul", $"Charge on {h.Spec.name}. {man.Last} stood in.", h.Team, h);
                if (h.Box.pf >= FoulLimit) { h.FouledOut = true; Log("foulout", $"{h.Spec.name} fouls out.", h.Team, h); }
                man.Do(Act.Fall, 2.2f);
                Turnover(h, null, $"{h.Last} turns it over on the charge.");
                Restart("side", 1 - Offense, ClampToSide(Ball.Floor));
                return;
            }
            float reach = (driving ? 0.045f : 0.006f) * IntensityFoul(def.Tactics.defIntensity) * BriefReach(man) * press * (1 + 0.2f * def.Tactics.risk) * (1.4f - 0.7f * man.Skill(man.Rt.perimD)) * (1 - 0.15f * Calm(def));
            if (man.Box.pf >= 4) reach *= 0.7f;
            reach *= 1 + 0.7f * man.Perk("reaches_in");
            if (rng.Chance(reach * dt)) { Show(man, "reaches_in", true); man.Do(Act.Reach, 0.5f); CallFoul(man, h, 0, false); }
        }

        static float dist0(Agent a) => a.Pos.Length;
    }
}
