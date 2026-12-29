using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    // How the side with the ball thinks: spacing, plays, and the ball handler's choices.
    public sealed partial class MatchSim
    {
        sealed class Drive { public Agent By; public float Start, Stuck; public Vec2 Via; public bool Turned; }

        // Five spots per offence, first one for the ball handler, attacking +x.
        static readonly Dictionary<string, Vec2[]> formations = new Dictionary<string, Vec2[]>
        {
            ["5-Out Pace"] = Spots(18, 0, 25, 18, 25, -18, 40.5f, 22.6f, 40.5f, -22.6f),
            ["Motion 2K"] = Spots(18, 3, 25, -18, 26, 18, 40.5f, 22.6f, 37, -9.5f),
            ["Horns Flare"] = Spots(16, 0, 40.5f, 22.6f, 40.5f, -22.6f, 27, 8, 27, -8),
            ["Triangle Split"] = Spots(18, 6, 25, -17, 40.5f, 22.6f, 26, 18, 36, 9),
            ["Pick & Roll Spread"] = Spots(17, 0, 25, 18.5f, 40.5f, -22.6f, 40.5f, 22.6f, 25, -5)
        };
        static readonly Vec2[] isoSpots = Spots(20, 13, 26, -18, 40.5f, -22.6f, 40.5f, 22.6f, 37, -9);
        // Shot appetite by offence: rim, mid, three.
        static readonly Dictionary<string, float[]> setTaste = new Dictionary<string, float[]>
        {
            ["5-Out Pace"] = new[] { 0f, -0.05f, 0.035f }, ["Motion 2K"] = new[] { 0.02f, 0f, 0f },
            ["Horns Flare"] = new[] { 0f, 0.01f, 0.03f }, ["Triangle Split"] = new[] { 0f, 0.07f, -0.04f },
            ["Pick & Roll Spread"] = new[] { 0.03f, -0.03f, 0.02f }
        };

        static Vec2[] Spots(params float[] v)
        {
            var s = new Vec2[v.Length / 2];
            for (int i = 0; i < s.Length; i++) s[i] = new Vec2(v[i * 2], v[i * 2 + 1]);
            return s;
        }

        Drive drive;
        string play = "";
        Agent playMan, screener, screener2;
        int playStage;
        float playSince, secondChance, screenSide = 1;
        bool calledPlay, spotsSet;

        static bool IsBallScreen(string p) => p == "pnr" || p == "spain_pnr" || p == "horns_twist" || p == "double_drag" || p == "pick_pop" || p == "ghost_screen";
        static bool IsOffBallScreen(string p) => p == "three" || p == "elevator" || p == "hammer" || p == "floppy" || p == "stagger_away" || p == "flare_slip";
        static bool IsPostPlay(string p) => p == "post" || p == "high_low" || p == "duck_in" || p == "elbow_get";
        static bool IsIsoPlay(string p) => p == "iso" || p == "mismatch_hunt";
        static bool IsCutPlay(string p) => p == "cut" || p == "princeton_chin";
        static bool IsDhoPlay(string p) => p == "chicago" || p == "zoom_dho" || p == "split_cuts" || p == "drive_kick";

        // No two trips feel the same: what a five is looking for shifts a little each time down.
        readonly float[] tripTaste = new float[3];

        void ResetPlay()
        {
            for (int i = 0; i < 3; i++) tripTaste[i] = rng.Gauss() * 0.15f;
            play = "";
            playMan = screener = screener2 = null;
            playStage = 0;
            calledPlay = false;
            spotsSet = false;
            drive = null;
            dribbleStarted = false;
            dribbleDead = false;
            walkNoDribble = 0;
            ResetFlow();
        }

        static T Pick<T>(IEnumerable<T> items, Func<T, float> score) => items.OrderByDescending(score).First();

        // ---- spacing -----------------------------------------------------------

        /// <summary>Who stands where depends on what they are: shooters space, rim runners sit in the dunker spot, playmakers run it.</summary>
        float SpotFit(Agent a, Vec2 spot, int index)
        {
            float fromRim = Vec2.Distance(spot, new Vec2(RimX, 0));
            bool corner = MathF.Abs(spot.z) > 21 && spot.x > 34, inside = fromRim < 14;
            float g = a.Gravity;
            float fit = index == 0 ? a.Playmaking / 25f : inside ? 1.6f - g * 1.4f + (a.Big ? 0.8f : 0) : g * 1.5f;
            switch (a.Archetype)
            {
                case "3&D Wing": fit += corner ? 0.8f : inside ? -0.6f : 0.2f; break;
                case "Rim Runner": fit += inside ? 1 : corner ? -0.4f : fromRim < 19 ? 0.4f : -0.3f; break;
                case "Two-Way Anchor": fit += inside ? 0.7f : fromRim < 20 ? 0.6f : -0.2f; break;
                case "Shot Creator": fit += corner ? -0.4f : inside ? -0.5f : 0.4f; break;
                case "Floor General": fit += index == 0 ? 0.8f : corner ? -0.2f : 0; break;
            }
            return fit;
        }

        void PlaceOffence(float effort)
        {
            var side = Sides[Offense];
            if (!spotsSet)
            {
                var spots = IsIsoPlay(play) ? isoSpots : play == "drive_kick" ? formations["5-Out Pace"] : formations.TryGetValue(side.Tactics.offense, out var f) ? f : formations["Motion 2K"];
                var free = side.Five.ToList();
                // Mirrored at random, so the same set does not always lean the same way, and nobody crosses the floor for his place without a reason.
                float mirror = rng.Chance(0.5f) ? 1 : -1, dir = Dir(Offense);
                for (int i = 0; i < 5; i++)
                {
                    int slot = i;
                    var a = i == 0 && (IsIsoPlay(play) || play == "drive_kick") && playMan != null ? playMan : Pick(free, p => SpotFit(p, spots[slot], slot) - 0.012f * MathF.Abs(p.Pos.z * dir - spots[slot].z * mirror));
                    free.Remove(a);
                    a.Spot = new Vec2(spots[i].x, spots[i].z * mirror);
                }
                spotsSet = true;
            }
            Vec2 rim = Rim(Offense);
            var guard = Handler(side);
            foreach (var a in side.Five)
            {
                if (a == Ball.Holder) continue;
                a.Stance = false;
                a.Look = Ball.Floor;
                if (Ball.State == BallState.Pass && Ball.To == a) { a.Effort = 1; continue; }
                if (Time < a.CutUntil) { a.Target = rim + new Vec2(-Dir(Offense) * 1.5f, MathF.Sign(a.Pos.z) * 2.5f); a.Effort = 1; continue; }
                if (Time < a.ScreenUntil) continue;
                if (Phase == Phase.Live && a.Pos.x * Dir(Offense) < 4 && a != inbounder) { RunLane(a, guard); continue; }
                a.Target = At(Offense, a.Spot.x, a.Spot.z);
                bool there = Vec2.Distance(a.Pos, a.Target) < 2;
                if (!there && a != offScreener && a != offRunner && a != screener && a != screener2) a.Target = Round(a, a.Target);
                if (there) a.Hustle = 0;
                a.Effort = MathF.Max(MathF.Max(effort, a.Hustle), InFrontcourt(a.Pos, Offense) ? 0.5f : 0.55f + 0.3f * M.R(a.Rt.motor));
            }
        }

        // ---- plays -------------------------------------------------------------

        void CallPlay()
        {
            var s = Sides[Offense];
            playSince = Time;
            playStage = 0;
            calledPlay = s.PlayType != "auto";
            playMan = screener = screener2 = null;
            if (one != null) { playMan = one; play = one.Big && one.Rt.post > 62 ? "post" : "iso"; calledPlay = false; return; }
            if (calledPlay)
            {
                play = s.PlayType;
                playMan = s.FindOnFloor(s.PlayTargetId);
                if (!s.KeepPlay) { s.PlayType = "auto"; s.PlayTargetId = ""; }
            }
            else
            {
                // The five on the floor shape the menu: a roller invites pick and rolls, a scorer invites isolations.
                var w = new Dictionary<string, float> { ["motion"] = 1.3f, ["pnr"] = 0.8f, ["iso"] = 0.05f, ["post"] = 0.05f, ["three"] = 0.35f, ["cut"] = 0.3f };
                foreach (var a in s.Five)
                {
                    if (a.Archetype == "Rim Runner") w["pnr"] += 0.5f;
                    if (a.Archetype == "Floor General") { w["pnr"] += 0.4f; w["cut"] += 0.15f; }
                    if (a.Archetype == "Shot Creator") w["iso"] += 0.12f + M.R(a.Rt.handle) * 0.15f;
                    if (a.Archetype == "3&D Wing") w["three"] += 0.2f;
                    if (a.Big && a.Rt.post > 74) w["post"] += (a.Rt.post - 74) * 0.03f;
                }
                switch (s.Tactics.offense)
                {
                    case "Pick & Roll Spread": w["pnr"] *= 3; break;
                    case "Triangle Split": w["post"] = w["post"] * 2 + 0.6f; w["cut"] *= 2; break;
                    case "Horns Flare": w["three"] *= 2.2f; w["pnr"] *= 1.4f; break;
                    case "Motion 2K": w["motion"] *= 1.6f; w["cut"] *= 1.6f; break;
                    case "5-Out Pace": w["motion"] *= 1.4f; w["three"] *= 1.4f; w["post"] *= 0.3f; break;
                }
                if (s.Tactics.playbook != null && s.Tactics.playbook.Length > 0)
                {
                    foreach (var pb in s.Tactics.playbook)
                    {
                        if (string.IsNullOrEmpty(pb) || pb == "auto") continue;
                        w[pb] = (w.TryGetValue(pb, out float cur) ? cur : 0f) + 0.7f;
                    }
                }
                float roll = rng.Next() * w.Values.Sum();
                foreach (var kv in w) { roll -= kv.Value; play = kv.Key; if (roll <= 0) break; }
            }
            var h = Ball.Holder;
            if (IsBallScreen(play))
            {
                var lead = playMan != null && !playMan.Big ? playMan : null;
                screener = playMan != null && playMan.Big && play != "ghost_screen" ? playMan
                    : Pick(s.Five.Where(a => a != h && a != lead), a =>
                        play == "ghost_screen" ? a.Gravity * 1.3f + M.R(a.Rt.speed) * 0.4f + rng.Next() * 0.3f
                        : play == "pick_pop" ? a.Gravity * 1.1f + (a.Big ? 0.6f : 0) + M.R(a.Rt.strength) * 0.5f + rng.Next() * 0.25f
                        : (a.Big ? 1 : 0) + M.R(a.Rt.strength) + (a.Archetype == "Rim Runner" ? 0.8f : 0) + (a.Archetype == "Two-Way Anchor" ? 0.4f : 0) + rng.Next() * 0.3f);
                playMan = lead ?? (h != screener ? h : Handler(s));
                if (playMan == screener) playMan = s.Five.First(a => a != screener);
                if (play == "spain_pnr" || play == "horns_twist" || play == "double_drag")
                {
                    var others = s.Five.Where(a => a != playMan && a != screener).ToList();
                    if (others.Count > 0)
                        screener2 = Pick(others, a => play == "spain_pnr" ? a.Gravity * 1.4f + M.R(a.Rt.offball) * 0.4f : (a.Big ? 0.8f : 0) + M.R(a.Rt.strength));
                }
            }
            else if (IsIsoPlay(play))
            {
                playMan = playMan ?? Pick(s.Five, a => M.R(a.Rt.handle) + M.R(a.Rt.mid) * 0.7f + (a.Archetype == "Shot Creator" ? 0.5f : 0) + Mismatch(a) + rng.Next() * 0.3f);
                if (play == "mismatch_hunt")
                    screener = s.Five.Where(a => a != playMan).OrderBy(a => M.R(a.Rt.handle)).FirstOrDefault();
                spotsSet = false;
            }
            else if (IsPostPlay(play))
            {
                playMan = playMan ?? Pick(s.Five, a => M.R(a.Rt.post) + (a.Big ? 0.4f : 0) + Mismatch(a) + rng.Next() * 0.2f);
                float side = playMan.Spot.z >= 0 ? 1 : -1;
                playMan.Spot = play == "elbow_get" ? new Vec2(28f, 7.5f * side) : new Vec2(35.5f, 8.5f * side);
                if (play == "high_low" || play == "duck_in")
                {
                    var others = s.Five.Where(a => a != h && a != playMan).ToList();
                    if (others.Count > 0)
                        screener = Pick(others, a => (a.Big ? 1 : 0) + M.R(a.Rt.pass) * 0.6f);
                    if (play == "duck_in")
                        screener2 = s.Five.Where(a => a != h && a != playMan && a != screener).OrderByDescending(a => M.R(a.Rt.strength)).FirstOrDefault();
                }
            }
            else if (IsOffBallScreen(play))
            {
                playMan = playMan ?? Pick(s.Five.Where(a => a != h), a => a.Gravity * 1.5f + (a.Archetype == "3&D Wing" ? 0.3f : 0) + rng.Next() * 0.35f);
                screener = Pick(s.Five.Where(a => a != h && a != playMan), a => (a.Big ? 1 : 0) + M.R(a.Rt.strength));
                if (play == "elevator" || play == "floppy" || play == "stagger_away")
                    screener2 = s.Five.Where(a => a != h && a != playMan && a != screener).OrderByDescending(a => (a.Big ? 1 : 0) + M.R(a.Rt.strength)).FirstOrDefault();
            }
            else if (IsDhoPlay(play))
            {
                if (play == "drive_kick")
                {
                    playMan = playMan ?? (h ?? Handler(s));
                    spotsSet = false;
                }
                else
                {
                    playMan = playMan ?? Pick(s.Five.Where(a => a != h), a => M.R(a.Rt.offball) + a.Gravity * 0.9f + rng.Next() * 0.3f);
                    screener = Pick(s.Five.Where(a => a != h && a != playMan), a => (a.Big ? 1 : 0) + M.R(a.Rt.pass) * 0.6f);
                    screener2 = s.Five.Where(a => a != h && a != playMan && a != screener).OrderByDescending(a => M.R(a.Rt.strength) + M.R(a.Rt.offball)).FirstOrDefault();
                }
            }
            else if (IsCutPlay(play))
            {
                playMan = playMan ?? Pick(s.Five.Where(a => a != h), a => M.R(a.Rt.offball) + M.R(a.Rt.speed) * 0.5f + rng.Next() * 0.6f);
                if (play == "princeton_chin")
                    screener = s.Five.Where(a => a != h && a != playMan).OrderByDescending(a => (a.Big ? 0.6f : 0) + M.R(a.Rt.pass)).FirstOrDefault();
            }
        }

        /// <summary>How much this player has over whoever is guarding them, roughly -1 to 1.</summary>
        float Mismatch(Agent a)
        {
            var d = Guarding(a);
            if (d == null) return 0.5f;
            float size = (a.HeightFt - d.HeightFt) * 0.35f + (M.R(a.Rt.strength) - M.R(d.Rt.strength)) * 0.4f;
            float quick = M.R(a.Rt.speedBall) - M.R(d.Rt.perimD);
            return M.Clamp(a.Big ? size : quick * 0.7f + size * 0.2f, -1, 1);
        }

        void RunPlay()
        {
            var h = Ball.Holder;
            if (play == "" && h != null && InFrontcourt(h.Pos, Offense) && h.Pos.x * Dir(Offense) > 12 && Time > secondChance) CallPlay();
            if (h == null) return;
            float age = Time - playSince;
            if (play != "" && play != "motion" && age > 9) { play = "motion"; screener = screener2 = null; }
            // One action flows into the next.
            bool spent = play == "motion" ? age > 5
                : IsBallScreen(play) ? playStage >= 2 && age > 2.6f
                : IsOffBallScreen(play) ? playStage >= 2 && age > 3f
                : IsDhoPlay(play) ? playStage >= 2 && age > 2.8f
                : IsCutPlay(play) && playStage == 1 && age > 3f;
            if (spent && drive == null && !calledPlay && Ball.State == BallState.Held && ShotClock > 5) { CallPlay(); age = 0; }

            if (IsBallScreen(play) && screener != null && h == playMan && h != screener)
            {
                var d = Guarding(h);
                if (playStage == 0 && d != null)
                {
                    screenSide = screener.Pos.z >= h.Pos.z ? 1 : -1;
                    Vec2 spot = d.Pos + new Vec2(-Dir(Offense) * 0.3f, screenSide * 2.3f);
                    screener.Target = spot;
                    screener.Effort = 0.88f;
                    screener.ScreenUntil = Time + 0.3f;
                    if (play == "horns_twist" && screener2 != null)
                    {
                        screener2.Spot = new Vec2(27, -7.5f * screenSide * Dir(Offense));
                    }
                    else if (play == "double_drag" && screener2 != null)
                    {
                        screener2.Spot = new Vec2(23, -3.5f * screenSide * Dir(Offense));
                    }
                    else if (play == "spain_pnr" && screener2 != null)
                    {
                        screener2.Spot = new Vec2(31.5f, 0);
                    }
                    if (Vec2.Distance(screener.Pos, spot) < 1.8f && Vec2.Distance(h.Pos, d.Pos) < 8)
                    {
                        playStage = 1;
                        playSince = Time;
                        float hold = play == "ghost_screen" ? 0.35f : 0.95f;
                        screener.Do(Act.Screen, hold, Guarding(playMan));
                        screener.ScreenUntil = Time + hold;
                        if (play != "ghost_screen") ScreenContact(d, screener, true);
                        StartDrive(h, screener.Pos + new Vec2(Dir(Offense) * 1.5f, screenSide * 3.2f));
                    }
                }
                else if (playStage == 1 && Time > screener.ScreenUntil)
                {
                    playStage = 2;
                    bool pop = play == "pick_pop" || play == "ghost_screen"
                        || (play != "spain_pnr" && screener.Rt.three > 76 && screener.Archetype != "Rim Runner" && rng.Chance(screener.Gravity));
                    if (pop) screener.Spot = new Vec2(20.5f, 13f * screenSide * Dir(Offense));
                    else { screener.CutUntil = Time + 2.2f; screener.Spot = new Vec2(37.5f, screenSide * 6 * Dir(Offense)); }

                    if (screener2 != null)
                    {
                        if (play == "spain_pnr")
                        {
                            var rollerDef = Guarding(screener);
                            screener2.Do(Act.Screen, 0.85f, rollerDef);
                            screener2.ScreenUntil = Time + 0.85f;
                            if (rollerDef != null) ScreenContact(rollerDef, screener2, false);
                            screener2.Spot = new Vec2(19.5f, -4f * screenSide * Dir(Offense));
                        }
                        else if (play == "horns_twist" || play == "double_drag")
                        {
                            float flip = play == "horns_twist" ? -screenSide : screenSide;
                            screener2.Do(Act.Screen, 0.8f, d);
                            screener2.ScreenUntil = Time + 0.8f;
                            if (d != null) ScreenContact(d, screener2, true);
                            screener2.Spot = new Vec2(play == "double_drag" ? 21f : 23f, flip * 12f * Dir(Offense));
                        }
                    }
                }
            }
            if (IsOffBallScreen(play) && screener != null && playMan != null && playMan != h)
            {
                float z = MathF.Sign(playMan.Spot.z == 0 ? 1 : playMan.Spot.z);
                if (playStage == 0)
                {
                    if (play == "elevator" && screener2 != null)
                    {
                        screener.Spot = new Vec2(27.5f, 3.3f);
                        screener2.Spot = new Vec2(27.5f, -3.3f);
                        playMan.Spot = new Vec2(18.5f, 0);
                    }
                    else if (play == "hammer")
                    {
                        StartDrive(h, At(Offense, 34, 15 * z));
                        screener.Spot = new Vec2(36.5f, -15f * z);
                        playMan.Spot = new Vec2(40.2f, -22.2f * z);
                    }
                    else if (play == "floppy" || play == "stagger_away")
                    {
                        screener.Spot = new Vec2(31f, 12f * z);
                        if (screener2 != null) screener2.Spot = new Vec2(play == "floppy" ? 31f : 29f, play == "floppy" ? -12f * z : 16f * z);
                        playMan.Spot = new Vec2(23.5f, 18.5f * z);
                    }
                    else
                    {
                        // three, flare_slip
                        screener.Spot = new Vec2(play == "flare_slip" ? 28f : 31f, 13f * z);
                        playMan.Spot = new Vec2(24f, 18.5f * z);
                    }
                    playStage = 1;
                }
                else if (playStage == 1 && (Vec2.Distance(playMan.Pos, screener.Pos) < 7.5f || age > 2.2f))
                {
                    playStage = 2;
                    var d = Guarding(playMan);
                    screener.Do(Act.Screen, 0.9f, d);
                    screener.ScreenUntil = Time + 0.9f;
                    if (d != null) ScreenContact(d, screener, false);
                    if (screener2 != null && (play == "elevator" || play == "stagger_away" || play == "floppy"))
                    {
                        screener2.Do(Act.Screen, 0.9f, d);
                        screener2.ScreenUntil = Time + 0.9f;
                        if (d != null) ScreenContact(d, screener2, false);
                    }
                    if (play == "flare_slip")
                    {
                        screener.CutUntil = Time + 1.9f;
                        screener.Spot = new Vec2(38f, 3f * z);
                    }
                }
            }
            if (IsDhoPlay(play) && playMan != null)
            {
                if (play == "drive_kick")
                {
                    if (playStage == 0 && h == playMan)
                    {
                        playStage = 1;
                        StartDrive(h, At(Offense, 33, rng.Chance(0.5f) ? 4 : -4));
                    }
                }
                else if (screener != null && playMan != h)
                {
                    float z = MathF.Sign(playMan.Spot.z == 0 ? 1 : playMan.Spot.z);
                    if (playStage == 0)
                    {
                        screener.Spot = play == "split_cuts" ? new Vec2(34.5f, 8.5f * z) : new Vec2(25f, 14f * z);
                        if (screener2 != null) screener2.Spot = new Vec2(play == "split_cuts" ? 28.5f : 31f, 11.5f * z);
                        playMan.Spot = new Vec2(23f, 17f * z);
                        playStage = 1;
                    }
                    else if (playStage == 1 && (Vec2.Distance(playMan.Pos, screener.Pos) < 8 || age > 2.2f))
                    {
                        playStage = 2;
                        if (screener2 != null)
                        {
                            var d = Guarding(playMan);
                            screener2.Do(Act.Screen, 0.85f, d);
                            screener2.ScreenUntil = Time + 0.85f;
                            if (d != null) ScreenContact(d, screener2, false);
                        }
                        if (play == "split_cuts") StartCut(playMan, 0.2f);
                    }
                }
            }
            if ((play == "high_low" || play == "duck_in") && playMan != null && playStage == 0 && age > 0.6f)
            {
                float z = MathF.Sign(playMan.Spot.z == 0 ? 1 : playMan.Spot.z);
                playMan.Spot = new Vec2(37f, 4.5f * z);
                if (screener != null && play == "high_low") screener.Spot = new Vec2(26.5f, 3.5f * z);
                if (screener2 != null && play == "duck_in")
                {
                    var d = Guarding(playMan);
                    screener2.Do(Act.Screen, 0.9f, d);
                    screener2.ScreenUntil = Time + 0.9f;
                    if (d != null) ScreenContact(d, screener2, false);
                }
                playStage = 1;
            }
            if (play == "mismatch_hunt" && screener != null && h == playMan && playStage == 0)
            {
                var d = Guarding(h);
                if (d != null)
                {
                    screener.Target = d.Pos + new Vec2(-Dir(Offense) * 0.2f, 2.0f);
                    screener.Effort = 0.85f;
                    if (Vec2.Distance(screener.Pos, d.Pos) < 3.5f || age > 2.2f)
                    {
                        playStage = 1;
                        screener.Do(Act.Screen, 0.7f, d);
                        screener.ScreenUntil = Time + 0.7f;
                        ScreenContact(d, screener, true);
                        screener.Spot = new Vec2(26f, -18f * Dir(Offense));
                    }
                }
            }
            if (IsCutPlay(play) && playMan != null && playMan != h && playStage == 0 && age > 0.8f)
            {
                playStage = 1;
                if (play == "princeton_chin" && screener != null) screener.Spot = new Vec2(26.5f, 2.5f);
                StartCut(playMan, play == "princeton_chin" ? 0.28f : 0.15f);
            }
        }

        /// <summary>A defender meets a screen. Strong screens hold longer; nimble, switched-on defenders slip them.</summary>
        void ScreenContact(Agent d, Agent by, bool onBall)
        {
            var def = d.Team.Tactics.defense;
            if (def == "2-3 Zone") return;
            bool swap = def == "Switch Everything" || (def != "Drop Coverage" && def != "Ice Side P&R" && rng.Chance(0.25f));
            if (swap)
            {
                var other = Guarding(by);
                if (other != null) { Agent man = d.Man; d.Man = other.Man; other.Man = man; }
                d.StunUntil = MathF.Max(d.StunUntil, Time + 0.12f);
                return;
            }
            float hold = 0.5f + 0.09f * by.Perk("brick_wall") + 0.6f * by.Skill(by.Rt.strength) - 0.5f * d.Skill(d.Rt.agility) - 0.2f * d.Skill(d.Rt.perimD) + rng.Gauss() * 0.14f;
            if (onBall && def == "Ice Side P&R") hold -= 0.2f;
            if (!onBall) hold *= 0.62f;
            if (hold > 0.7f) Show(by, "brick_wall");
            d.StunUntil = MathF.Max(d.StunUntil, Time + M.Clamp(hold, 0.05f, 1.1f));
        }

        void StartCut(Agent a, float bonus)
        {
            a.CutUntil = Time + 1.7f;
            var d = Guarding(a);
            if (d == null || d.Team.Tactics.defense == "2-3 Zone") return;
            // Tight and pressing defences get back-cut. A sagging or switched-on defender sees it coming.
            float tight = d.Team.Tactics.defIntensity == "Aggressive" || d.Team.Tactics.defense == "Full-Court Press" ? 0.2f : 0;
            float edge = a.Skill(a.Rt.offball) - d.Skill(d.Rt.help) + tight + bonus + rng.Gauss() * 0.22f;
            if (edge > 0.25f) d.StunUntil = MathF.Max(d.StunUntil, Time + M.Clamp(edge * 0.8f, 0, 0.6f));
        }

        /// <summary>The four without the ball read it: cut behind a ball watcher, slide to space when a team-mate drives.</summary>
        void ThinkOffBall()
        {
            EndCuts();
            PlaceOffence(0.5f);
            Flow(0.1f);
            foreach (var a in Sides[Offense].Five)
            {
                if (a == Ball.Holder || Time < a.DecideAt || Time < a.CutUntil || Time < a.ScreenUntil) continue;
                a.DecideAt = Time + 0.25f + rng.Range(0, 0.1f);
                if (!InFrontcourt(a.Pos, Offense) || (Ball.State == BallState.Pass && Ball.To == a)) continue;
                if (drive != null && drive.By != a)
                {
                    // Purposeful drive-and-kick spacing: bigs/rim-runners slide into the weak-side dunker spot,
                    // while perimeter shooters relocate along the arc into clean passing windows.
                    if ((a.Big || a.Archetype == "Rim Runner") && a.Gravity <= 0.35f)
                    {
                        float weakSide = drive.By.Pos.z >= 0 ? -9.5f : 9.5f;
                        a.Spot = At(Offense, 39.5f, weakSide);
                    }
                    else if (a.Gravity > 0.35f && rng.Chance(0.32f + 0.42f * M.R(a.Rt.offball)))
                    {
                        float away = drive.By.Pos.z >= a.Pos.z ? -3.4f : 3.4f;
                        a.Spot = new Vec2(a.Spot.x, M.Clamp(a.Spot.z + away, -22.8f, 22.8f));
                    }
                    continue;
                }
                bool busy = (IsBallScreen(play) && (a == screener || a == screener2))
                    || (IsOffBallScreen(play) && (a == playMan || a == screener || a == screener2))
                    || (IsDhoPlay(play) && (a == playMan || a == screener || a == screener2))
                    || (IsPostPlay(play) && (a == playMan || a == screener || a == screener2))
                    || IsIsoPlay(play);
                if (busy || play == "") continue;
                float want = 0.011f + 0.032f * M.R(a.Rt.offball) + (a.Archetype == "Rim Runner" ? 0.018f : 0) - a.Gravity * 0.010f;
                if (play == "motion") want *= 1.5f;
                float lane = Sides[1 - Offense].Five.Count(d => Vec2.Distance(d.Pos, Rim(Offense)) < 9);
                if (RimDistance(a) > 12 && !LaneTaken(a) && rng.Chance(want / (0.7f + lane * 0.5f))) StartCut(a, 0);
            }
        }

        // ---- the ball handler -------------------------------------------------

        void ThinkOffence()
        {
            var h = Ball.Holder;
            if (pendingShot != null)
            {
                ThinkOffBall();
                if (!pendingShot.Settled && !pendingShot.Three && Time >= pendingShot.ReleaseAt - 0.25f) SettleShot(pendingShot);
                if (Time >= pendingShot.ReleaseAt || Clock < 0.12f) { shotFrom = h.Pos; ReleaseShot(); }
                return;
            }
            RunPlay();
            ThinkOffBall();
            Steer(h);
            if (Time >= h.DecideAt) Decide(h);
        }

        void Steer(Agent h)
        {
            Vec2 rim = Rim(Offense);
            h.Stance = false;
            h.Look = rim;
            if (Dribbling) dribbleStarted = true;
            if (dribbleDead)
            {
                h.Target = h.Pos;
                h.Effort = 0.2f;
                h.Vel *= 0.25f;
                if (h.Vel.Length < 0.8f) h.Vel = new Vec2(0, 0);
                return;
            }
            if (drive != null && drive.By == h)
            {
                if (!drive.Turned && Vec2.Distance(h.Pos, drive.Via) < 3.5f) drive.Turned = true;
                h.Target = drive.Turned ? rim + (h.Pos - rim).Normal * 1.5f : drive.Via;
                h.Effort = 1;
                drive.Stuck = h.Vel.Length < 5 && Time - drive.Start > 0.4f ? drive.Stuck + 0.1f : 0;
                return;
            }
            var side = Sides[Offense];
            if (!InFrontcourt(h.Pos, Offense) || h.Pos.x * Dir(Offense) < 14)
            {
                bool run = CountBack() <= 2;
                h.Target = run ? rim : At(Offense, MathF.Max(h.Spot.x, 18), h.Spot.x > 30 ? 0 : h.Spot.z);
                h.Effort = run ? 1 : M.Clamp(0.7f + (side.Tactics.pace - 100) * 0.02f, 0.45f, 0.95f);
                if (Milking(Offense)) h.Effort = 0.35f;
                return;
            }
            if (IsPostPlay(play) && h == playMan) { h.Target = h.Pos; h.Effort = 0.5f; return; }
            if (secondChance > Time) { h.Target = h.Pos; return; }
            // A caught ball is held a beat, then worked off the dribble.
            if (Time - caughtAt < 0.45f && movesSinceCatch == 0 && Time > h.ProbeUntil && !dribbleStarted)
            {
                h.Target = h.Pos;
                h.Effort = 0.2f;
                h.Vel *= 0.25f;
                if (h.Vel.Length < 0.8f) h.Vel = new Vec2(0, 0);
                return;
            }
            if (handTo != null) { h.Target = h.Probe; h.Effort = 0.55f; return; }
            h.Target = ProbeSpot(h);
            h.Effort = h.ProbeEffort;
            h.Spot = new Vec2(h.Pos.x * Dir(Offense), h.Pos.z * Dir(Offense));
        }

        /// <summary>Defenders between the ball and the rim.</summary>
        int CountBack()
        {
            float line = Ball.X * Dir(Offense);
            return Sides[1 - Offense].Five.Count(d => d.Pos.x * Dir(Offense) > line - 1);
        }

        bool Milking(int side) => Q >= 4 && Clock < 120 && Margin(side) > 0 && Margin(side) < 16;
        bool Hurrying(int side) => Q >= 4 && Clock < 60 && Margin(side) < -3;

        /// <summary>What the possession is still worth if nobody shoots now. It falls as the shot clock runs.</summary>
        const float PatientWorth = 1.54f;

        const float Rhythm = 0.06f;

        /// <summary>Seconds in an ordinary trip at a pace of 100.</summary>
        public const float UsualTrip = 14.7f;

        float WorthWaiting()
        {
            float sc = MathF.Min(ShotClock, Clock);
            float v = sc > 17 ? PatientWorth : sc > 7 ? M.Lerp(1.12f, PatientWorth, (sc - 7) / 10f) : sc > 2.5f ? M.Lerp(0.72f, 1.12f, (sc - 2.5f) / 4.5f) : sc > 1 ? 0.42f : 0.05f;
            var s = Sides[Offense];
            if (sc > 7)
            {
                v += s.Tactics.shot * 0.06f - (s.Tactics.pace - 100) * 0.007f;
                // A side that gets a look every time down starts to wait for a better one, and a side that gets none takes what is there.
                float usual = UsualTrip * (1 - (s.Tactics.pace - 100) * 0.006f + s.Tactics.shot * 0.06f);
                v += M.Clamp((usual - s.TripLength) * Rhythm, -0.2f, 0.2f);
                if (Milking(Offense)) v += 0.25f;
                if (Hurrying(Offense)) v -= 0.3f;
            }
            return v;
        }

        /// <summary>Points this shot is expected to bring, as this player sees it. Taste, not only maths: archetype, set and orders all lean on it.</summary>
        float ShotValue(Agent a, Act act, Vec2 from, float contest, bool atRim, bool offCatch)
        {
            bool three = RimDistance(a) > 14 && IsThree(from, a.Team.Index);
            float ev = MakeChance(a, act, from, contest) * (three ? 3 : 2);
            if (atRim) ev += 0.16f * (0.3f + contest) * (0.8f + M.R(a.Rt.strength) * 0.4f);
            int zone = three ? 2 : atRim ? 0 : 1;
            var t = a.Team.Tactics;
            if (setTaste.TryGetValue(t.offense, out var taste)) ev += taste[zone];
            // Past forty threes in a hundred shots, defenders stop leaving the arc.
            if (three)
            {
                float shots = 0, threes = 0;
                foreach (var m in a.Team.Roster) { shots += m.Box.fga; threes += m.Box.tpa; }
                if (shots > 15) ev -= MathF.Max(0, threes / shots - 0.40f) * 0.8f;
            }
            if (three) ev += t.threeVolume == "High" ? 0.09f : t.threeVolume == "Low" ? -0.11f : 0;
            // The maths undersells a clean pull-up: it is the shot defences leave, so good shooters take it in rhythm.
            if (zone == 1) ev += 0.06f + 0.14f * M.R(a.Rt.mid) + (drive != null && drive.By == a ? 0.1f : 0) - contest * 0.1f;
            if (zone == 2) ev -= 0.13f;
            if (!atRim && !offCatch) ev += t.look * 0.06f;
            ev -= Hogging(a);
            ev += tripTaste[zone] + BriefTaste(a, zone) + ShotTaste(a, act, offCatch);
            switch (a.Archetype)
            {
                case "Shot Creator": ev += zone == 1 ? 0.12f : 0.02f; break;
                case "3&D Wing": ev += three && offCatch ? 0.07f : zone == 1 ? -0.07f : 0; break;
                case "Rim Runner": ev += zone == 0 ? 0.08f : -0.12f; break;
                case "Floor General": ev += zone == 1 ? 0.03f : -0.03f; break;
                case "Two-Way Anchor": ev += zone == 0 ? 0.04f : -0.03f; break;
            }
            // Stars and hot hands take more on themselves.
            ev += (a.Spec.overall - 80) * 0.0045f * (1 + 0.8f * t.star) + (a.Confidence - 50) * 0.0012f;
            if (a.Team.FocusId == a.Spec.id) ev += 0.1f;
            if (playMan == a && play != "motion" && play != "") ev += calledPlay ? 0.13f : 0.05f;
            if (three && a.Rt.three < 65) ev -= (65 - a.Rt.three) * 0.018f;
            return ev;
        }

        /// <summary>Take too many and the defence leans on it, and team-mates want the ball. Those who have had few get a little more.</summary>
        static float Hogging(Agent a)
        {
            float team = 0;
            foreach (var p in a.Team.Five) team += p.Box.fga + 0.44f * p.Box.fta;
            if (team < 8) return 0;
            float fair = 0.21f + (a.Spec.overall - 80) * 0.004f * (1 + 0.8f * a.Team.Tactics.star), over = (a.Box.fga + 0.44f * a.Box.fta) / team - fair;
            return over > 0 ? MathF.Min(over * 2.6f, 0.5f) : MathF.Max(over * 0.5f, -0.07f);
        }

        float ReceiverValue(Agent from, Agent to, float waiting, bool settled, out bool lob)
        {
            lob = false;
            float dist = RimDistance(to);
            float contest = Contest(to, to.Pos, dist < 9, out _);
            // A defender arrives while the ball is in the air, so the look closes a little.
            contest = M.Clamp01(contest + 0.06f + 0.004f * Vec2.Distance(from.Pos, to.Pos));
            var act = ChooseShot(to, contest, out bool atRim);
            float v = ShotValue(to, act, to.Pos, contest, atRim, true) * 0.97f;
            if (dist < 7 && to.Rt.dunk > 68 && to.HeightFt > 6.4f && Time < to.CutUntil && Whim(to) < 0.08f + 0.18f * from.Skill(from.Rt.pass))
            {
                float up = (MakeChance(to, Act.AlleyOop, to.Pos, contest * 0.7f) * 2 - 0.05f) * (0.72f + 0.2f * from.Skill(from.Rt.pass));
                if (up > v) { v = up; lob = true; }
            }
            // Even without a shot, a better ball handler or a post-up is worth giving the ball to.
            float keep = waiting - 0.07f + (to.Playmaking - from.Playmaking) * 0.0035f;
            if (IsPostPlay(play) && to == playMan && RimDistance(to) < 14) keep = waiting + 0.12f;
            if (IsIsoPlay(play) && to == playMan) keep = waiting + 0.15f;
            if (IsBallScreen(play) && to == playMan && playStage == 0) keep = waiting + 0.1f;
            // The ball is only moved on for its own sake once he has had a real go himself.
            if (!settled) return v;
            return MathF.Max(v, keep);
        }

        void Decide(Agent h)
        {
            var side = h.Team;
            float iq = h.Skill(h.Rt.shotIq), see = h.Skill(h.Rt.vision);
            h.DecideAt = Time + 0.2f + 0.1f * (1 - iq) + rng.Range(0, 0.05f);
            // A player's read of the moment lasts a second or two; it is not rolled afresh every glance.
            if (Time > h.HunchUntil) { h.Hunch = rng.Gauss(); h.HunchUntil = Time + rng.Range(1, 2.2f); }
            float sc = MathF.Min(ShotClock, Clock);
            bool driving = drive != null && drive.By == h;
            float dist = RimDistance(h);
            float waiting = WorthWaiting();

            if (h.PullUp)
            {
                h.PullUp = false;
                if (dist < 30 && ShotValue(h, Act.StepbackShot, h.Pos, Contest(h, h.Pos, false, out _), false, false) > waiting - 0.12f) { StartShot(h, Act.StepbackShot); return; }
            }
            if (dist > 47 && sc < 1.2f && Clock < 1.2f) { StartShot(h, Act.JumpShot); return; }
            if (dist > 34 && !driving) { Advance(h); return; }

            // 1. My own shot.
            float contest = Contest(h, h.Pos, dist < 9, out var near);
            var act = ChooseShot(h, contest, out bool atRim);
            bool offCatch = Time - caughtAt < 0.9f && movesSinceCatch == 0;
            float shot = ShotValue(h, act, h.Pos, contest, atRim, offCatch);
            if (!offCatch && !atRim && !driving) shot -= 0.05f;
            shot += h.Hunch * (0.03f + 0.12f * (1 - iq));
            bool eager = h.Perk("quick_trigger") > 0 && sc > 12 && !atRim;
            if (eager) shot += 0.12f;

            // 2. Every team-mate, as well as this player can see them.
            Agent open = null;
            float best = -9;
            bool lob = false, settled = Time > h.TouchUntil || driving && drive.Stuck > 0.3f;
            foreach (var m in side.Five)
            {
                if (m == h || Parked(m) || !InFrontcourt(m.Pos, Offense) || (m.Act == Act.Screen)) continue;
                float value = ReceiverValue(h, m, waiting, settled, out bool up);
                float risk = PassRisk(h, m, m.Pos + m.Vel * 0.3f, out _);
                float ev = value * (1 - risk) - risk * 1.6f - (settled ? 0 : value > waiting + 0.15f ? 0.02f : 0.15f) + rng.Gauss() * (0.03f + 0.13f * (1 - see));
                if (m == lastPasser && Time - caughtAt < 1.2f) ev -= 0.12f;
                if (side.FocusId == m.Spec.id) ev += 0.05f;
                ev += side.Tactics.ball * 0.025f - 0.07f * h.Perk("ball_stopper");
                if (ev > best) { best = ev; open = m; lob = up; }
            }

            // 3. Put it on the floor.
            float attack = driving ? DriveWorth(h, near, dist) : StartWorth(h, near, waiting) + h.Hunch * (0.04f + 0.08f * (1 - iq));

            if (sc < 1.6f && dist < 34) { StartShot(h, act); return; }
            float keepGoing = driving ? attack : waiting;
            if (driving && dist < 5.5f) keepGoing = -1;
            if (driving && drive.Stuck > 0.5f) keepGoing = waiting - 0.12f;

            if (shot >= keepGoing && shot >= best && (driving || shot >= attack))
            {
                if (eager && shot - 0.12f < keepGoing) Show(h, "quick_trigger", true);
                StartShot(h, act);
                return;
            }
            if (open != null && best > keepGoing + (driving ? 0.02f : 0.07f) && (driving || best > attack)) { ThrowPass(h, open, false, lob); return; }
            if (driving)
            {
                if (dist < 5.5f)
                {
                    if (shot > waiting - 0.35f || open == null) StartShot(h, act);
                    else if (best > waiting - 0.15f) ThrowPass(h, open, false, lob);
                    else { drive = null; dribbleDead = true; }
                }
                else if (drive.Stuck > 0.5f || Time - drive.Start > 3) { drive = null; dribbleDead = true; }
                return;
            }
            if (dribbleDead)
            {
                if (open != null && best > shot - 0.15f) { ThrowPass(h, open, false, lob); return; }
                if (shot > waiting - 0.3f || sc < 4.5f) { StartShot(h, act); return; }
                if (open != null) { ThrowPass(h, open, false, lob); return; }
                return;
            }
            if (IsPostPlay(play) && h == playMan && dist < 15) { BackDown(h, near); return; }
            bool screenComing = IsBallScreen(play) && playStage == 0 && h == playMan && Time - playSince < 3.5f;
            if (attack > waiting && !screenComing) { Attack(h, near); return; }
            if (!screenComing && near != null && Time > h.WorkedAt + 1.5f && rng.Chance(0.06f + 0.12f * M.R(h.Rt.handle) + (IsIsoPlay(play) && h == playMan ? 0.25f : 0))) DribbleMove(h, near, false);
        }

        void Advance(Agent h)
        {
            var side = h.Team;
            var guard = Handler(side);
            // Hit ahead: a runner past the defence is worth a long pass if this player can throw it.
            foreach (var m in side.Five)
            {
                if (m == h || (m.Pos.x - h.Pos.x) * Dir(Offense) < 8 || !InFrontcourt(m.Pos, Offense)) continue;
                var d = Nearest(m.Pos, Sides[1 - Offense]);
                float gap = Vec2.Distance(d.Pos, m.Pos);
                bool behind = (m.Pos.x - d.Pos.x) * Dir(Offense) > 0;
                if (gap > 7 && (behind || RimDistance(m) < 12) && PassRisk(h, m, m.Pos, out _) < 0.12f + 0.02f * h.Perk("break_starter") && rng.Chance(0.2f + 0.6f * h.Skill(h.Rt.vision) + 0.12f * h.Perk("break_starter")))
                { Show(h, "break_starter"); ThrowPass(h, m); return; }
            }
            if (h != guard && guard.Playmaking > h.Playmaking + 6 && Vec2.Distance(guard.Pos, h.Pos) < 32 && PassRisk(h, guard, guard.Pos, out _) < 0.1f && rng.Chance(0.5f))
                ThrowPass(h, guard, true);
        }

        // ---- dribble, drive, post --------------------------------------------

        void StartDrive(Agent h, Vec2 via)
        {
            drive = new Drive { By = h, Start = Time, Via = via };
            movesSinceCatch++;
            h.DecideAt = Time + 0.45f;
        }

        /// <summary>What going at this defender now looks like it is worth.</summary>
        float StartWorth(Agent h, Agent near, float waiting)
        {
            float dist = RimDistance(h);
            if (dist < 6) return -1;
            var man = Guarding(h) ?? near;
            Vec2 rim = Rim(Offense);
            float edge = h.Skill(h.Rt.speedBall) * 0.6f + h.Skill(h.Rt.handle) * 0.4f;
            if (man != null)
            {
                float gap = Vec2.Distance(man.Pos, h.Pos);
                edge -= man.Skill(man.Rt.perimD) * 0.6f + man.Skill(man.Rt.agility) * 0.4f;
                if (Time < man.StunUntil) edge += 0.5f;
                if (gap > 6) edge -= 0.1f;
                // A defender rushing at you is easy to go past.
                if (Vec2.Dot(man.Vel, (h.Pos - man.Pos).Normal) > 7) edge += 0.3f;
            }
            else edge += 0.6f;
            float crowd = 0;
            foreach (var d in Sides[1 - Offense].Five)
            {
                if (d == man) continue;
                float off = Vec2.ToSegment(d.Pos, h.Pos, rim, out _);
                crowd += M.Clamp01(1 - off / 7f) * (0.5f + 0.6f * d.Skill(d.Rt.interiorD));
            }
            var act = h.Rt.dunk > 80 ? Act.DunkTwo : Act.Layup;
            float finish = MakeChance(h, act, rim + new Vec2(-Dir(Offense) * 3, 0), M.Clamp01(0.5f - edge * 0.45f + crowd * 0.28f));
            float v = finish * 2 * 0.82f - 0.04f + tripTaste[0] + edge * 0.34f - crowd * 0.12f;
            if (h.Archetype == "Shot Creator") v += 0.05f;
            if (h.Archetype == "3&D Wing") v -= 0.04f;
            if (IsIsoPlay(play) && h == playMan) v += 0.12f;
            if (h.Big && h.Rt.handle < 60) v -= 0.18f;
            v -= h.Team.Tactics.look * 0.05f + h.Team.Tactics.ball * 0.02f;
            return v - Hogging(h);
        }

        /// <summary>Mid-drive: is it still on?</summary>
        float DriveWorth(Agent h, Agent near, float dist)
        {
            Vec2 rim = Rim(Offense);
            float wall = 0;
            foreach (var d in Sides[1 - Offense].Five)
            {
                float off = Vec2.ToSegment(d.Pos, h.Pos, rim, out float along);
                if (along < 0.05f) continue;
                wall += M.Clamp01(1 - off / 5f) * (0.6f + 0.6f * d.Skill(d.Rt.interiorD));
            }
            float finish = MakeChance(h, h.Rt.dunk > 80 ? Act.DunkTwo : Act.Layup, rim, M.Clamp01(0.1f + wall * 0.45f));
            return finish * 2 * 0.92f + 0.06f - wall * 0.14f;
        }

        void Attack(Agent h, Agent near)
        {
            var man = Guarding(h) ?? near;
            if (man != null && Vec2.Distance(man.Pos, h.Pos) < 7 && Time > man.StunUntil && h.Rt.handle > 55) DribbleMove(h, man, true);
            Vec2 rim = Rim(Offense), dir = (rim - h.Pos).Normal;
            float side = rng.Chance(0.5f) ? 1 : -1;
            if (man != null) side = Vec2.Dot(man.Pos - h.Pos, dir.Side) > 0 ? -1 : 1;
            if (Ball.Holder == h && Phase == Phase.Live) StartDrive(h, h.Pos + dir * 5 + dir.Side * (side * 4));
        }

        /// <summary>One on one. Handle and burst against feet and hands: it can shake the defender, or get picked.</summary>
        void DribbleMove(Agent h, Agent man, bool thenGo)
        {
            float dist = Vec2.Distance(h.Pos, man.Pos);
            float flair = M.R(h.Rt.handle);
            Act act = PickMove(h, man, thenGo);
            Work(h, act);
            movesSinceCatch++;
            if (dist > 7) return;
            float edge = h.Skill(h.Rt.handle) * 0.65f + h.Skill(h.Rt.agility) * 0.3f + h.Perk("ankle_breaker") * 0.05f
                - man.Skill(man.Rt.perimD) * 0.65f - man.Skill(man.Rt.agility) * 0.3f - man.Perk("clamps") * 0.06f + rng.Gauss() * 0.2f;
            h.Moves.Note(Moves.Dribble, Array.IndexOf(moves, act), edge > 0.05f);
            if (edge < -0.25f && thenGo) Show(man, "clamps");
            if (edge > 0.5f)
            {
                bool drop = edge > 0.72f && rng.Chance(0.3f + h.Perk("ankle_breaker") * 0.15f);
                man.Do(drop ? Act.Fall : Act.Stumble, drop ? 2.2f : 0.8f);
                man.StunUntil = Time + (drop ? 2.2f : 0.85f);
                Show(h, "ankle_breaker");
                if (drop) { Mark("Ankle breaker"); Log("move", $"{h.Spec.name} puts {man.Last} on the floor.", h.Team, h); }
            }
            else if (edge > 0.05f) man.StunUntil = Time + 0.2f + edge * 0.6f;
            else if (edge < -0.42f && rng.Chance(0.1f * (0.4f + man.Skill(man.Rt.steal)))) { Strip(h, man); return; }
            else if (edge < -0.5f && h.Rt.handle < 74 && rng.Chance(0.035f)) { Turnover(h, null, $"{h.Spec.name} is called for traveling."); Restart("side", 1 - Offense, ClampToSide(h.Pos)); return; }
            // Creating room for a jumper instead of going by.
            float pull = M.Clamp(Moves.Share(h.Style, Moves.Dribble, Moves.Stepback) * 1.8f, 0, 0.5f);
            if (!thenGo && Phase == Phase.Live && h.Rt.mid > 74 && flair > 0.55f && edge > -0.1f && rng.Chance(pull) && RimDistance(h) < 27 && ShotClock < 17)
            {
                Vec2 away = (h.Pos - man.Pos).Normal;
                h.Combo.Clear();
                h.Moves.Note(Moves.Dribble, Moves.Stepback, edge > 0.15f);
                h.Do(Act.Stepback, 0.36f);
                h.Push = away * 11;
                h.ShoveUntil = Time + 0.3f;
                h.Probe = h.Pos + away * 4;
                h.ProbeUntil = Time + 0.6f;
                h.DecideAt = Time + 0.34f;
                h.PullUp = true;
                dribbleDead = true;
                man.StunUntil = MathF.Max(man.StunUntil, Time + 0.45f);
            }
            else if (!thenGo && edge < 0.5f && Phase == Phase.Live) Chain(h, man);
        }

        void BackDown(Agent h, Agent near)
        {
            var man = Guarding(h) ?? near;
            dribbleStarted = true;
            dribbleDead = false;
            movesSinceCatch++;
            h.Do(Act.PostBack, 0.5f);
            h.DecideAt = Time + 0.45f;
            if (man == null) return;
            float edge = h.Perk("post_technician") * 0.05f + h.Skill(h.Rt.post) * 0.6f + M.R(h.Rt.strength) * 0.4f - man.Skill(man.Rt.interiorD) * 0.6f - M.R(man.Rt.strength) * 0.4f + rng.Gauss() * 0.2f;
            Vec2 to = (Rim(Offense) - h.Pos).Normal;
            float gain = M.Clamp(1 + edge * 2.5f, 0, 2.6f);
            h.Push = man.Push = to * (gain / 0.42f);
            h.ShoveUntil = man.ShoveUntil = Time + 0.42f;
            if (edge > 0.22f) man.StunUntil = Time + 0.35f + edge * 0.6f;
            if (edge < -0.4f && rng.Chance(0.16f * man.Skill(man.Rt.steal))) Strip(h, man);
            else if (edge < -0.5f && h.Rt.handle < 74 && rng.Chance(0.035f)) { Turnover(h, null, $"{h.Spec.name} is called for traveling."); Restart("side", 1 - Offense, ClampToSide(h.Pos)); }
        }

        void Strip(Agent h, Agent man)
        {
            man.Do(Act.Reach, 0.5f);
            Turnover(h, man, $"{man.Spec.name} strips {h.Last}.");
            Show(man, "pick_pocket");
            GainPossession(man, "steal");
        }
    }
}
