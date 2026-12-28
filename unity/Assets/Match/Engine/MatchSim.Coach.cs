using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    /// <summary>What a coaching command came back with, ready to show.</summary>
    [Serializable]
    public class Reply { public bool ok; public string message = ""; public Reaction[] reactions = new Reaction[0]; }
    [Serializable]
    public class Reaction { public string playerId, name, mood; public int delta; }

    // Both benches: substitutions, timeouts, tactics, shouts and team talks.
    public sealed partial class MatchSim
    {
        static readonly string[] order = { "PG", "SG", "SF", "PF", "C" };
        static readonly string[] shoutNames = { "encourage", "demand", "calm", "praise", "focus", "push", "share", "fire" };
        static readonly string[] talkNames = { "calm", "fire", "praise", "focus" };

        Side Mine => Sides[UserSide];

        void Decide(string type, string detail, bool auto = false)
        {
            if (UserSide < 0) return;
            Decisions.Add(new Decision { q = Q, clock = ClockText(Clock), margin = Margin(UserSide), type = type, detail = detail, auto = auto });
        }

        static void OrderLineup(Side s) => Array.Sort(s.Five, (a, b) =>
        {
            int d = Array.IndexOf(order, a.Spec.pos) - Array.IndexOf(order, b.Spec.pos);
            return d != 0 ? d : a.HeightFt.CompareTo(b.HeightFt);
        });

        IEnumerable<Agent> Bench(Side s) => s.Roster.Where(a => !a.OnFloor && !a.FouledOut);

        void CoachesAtStoppage(bool canSub)
        {
            foreach (var s in Sides)
            {
                if (s.Ai || AutoCoach) Assistant(s);
                foreach (var gone in s.Five.Where(a => a.FouledOut).ToList())
                {
                    s.Queue.RemoveAll(q => q.outId == gone.Spec.id);
                    var taken = new HashSet<string>(s.Queue.Select(q => q.inId));
                    // With nobody left on the bench the player stays on, as the real rule allows.
                    var sub = Bench(s).Where(a => !taken.Contains(a.Spec.id)).OrderByDescending(a => a.Spec.overall + (a.Spec.pos == gone.Spec.pos ? 6 : 0)).FirstOrDefault();
                    if (sub != null) s.Queue.Add(new SubOrder { outId = gone.Spec.id, inId = sub.Spec.id });
                }
                if (!canSub && !s.Five.Any(a => a.FouledOut)) continue;
                var byHand = new HashSet<string>(s.Queue.Select(q => q.inId));
                if (s.Ai || AutoSubs || AutoCoach) PlanRotation(s);
                ApplySubs(s, byHand);
            }
        }

        void ApplySubs(Side s, HashSet<string> byHand)
        {
            var done = new List<string>();
            foreach (var q in s.Queue)
            {
                Agent off = s.Find(q.outId), on = s.Find(q.inId);
                int slot = off == null ? -1 : s.IndexOnFloor(off);
                if (slot < 0 || on == null || on.FouledOut || on.OnFloor || off == Ball.Holder) continue;
                s.Five[slot] = on;
                on.Pos = new Vec2(s.Index == 0 ? -4 : 4, -HalfZ - 1);
                on.Vel = new Vec2(0, 0);
                on.Act = Act.None;
                if (ftShooter == off) ftShooter = on;
                done.Add($"{on.Last} for {off.Last}");
                if (s.Index == UserSide && !byHand.Contains(on.Spec.id)) Decide("sub", SubDetail(off, on), true);
            }
            s.Queue.Clear();
            if (done.Count == 0) return;
            OrderLineup(s);
            RefreshFloor();
            spotsSet = false;
            AssignDefence();
            Log("sub", $"{s.Spec.shortName} sub: {string.Join(", ", done)}.", s);
        }

        static string SubDetail(Agent off, Agent on) => $"{{\"outId\":\"{off.Spec.id}\",\"inId\":\"{on.Spec.id}\"}}";

        /// <summary>Rests tired players, protects foul trouble, and closes with the best five.</summary>
        void PlanRotation(Side s)
        {
            float gone = Elapsed;
            int gap = Math.Abs(Margin(0));
            bool closing = Q >= 4 && Clock < 330 && gap <= 14, garbage = Q == 4 && Clock < 300 && gap >= 22;
            float share = MathF.Max(0.12f, gone / (4 * Quarter));
            float Value(Agent a)
            {
                float owed = a.Spec.targetMin * share - a.Box.min;
                float trouble = a.Box.pf >= Math.Min(5, Q + 1) && !closing ? 14 : 0;
                float tired = MathF.Max(0, 74 - a.Energy) * (closing ? 0.25f : 0.9f);
                if (garbage) return -a.Spec.overall - tired;
                return a.Spec.overall * (closing ? 1.6f : 0.7f) + M.Clamp(owed * 3.2f, -16, 16) * (closing ? 0.15f : 1) - trouble - tired;
            }
            // The coach's own changes stand for a few minutes before the assistant may touch them.
            var held = new HashSet<string>(s.Queue.SelectMany(q => new[] { q.outId, q.inId }));
            foreach (var a in s.Roster) if (a.HoldUntil > gone) held.Add(a.Spec.id);
            var outs = s.Five.Where(a => !held.Contains(a.Spec.id)).OrderBy(Value).ToList();
            var ins = Bench(s).Where(a => !held.Contains(a.Spec.id) && (a.Spec.targetMin > 0 || garbage)).OrderByDescending(Value).ToList();
            foreach (var off in outs)
            {
                var use = ins.FirstOrDefault(a => a.Big == off.Big && Value(a) > Value(off) + 7) ?? ins.FirstOrDefault(a => Value(a) > Value(off) + 16);
                if (use == null) continue;
                s.Queue.Add(new SubOrder { outId = off.Spec.id, inId = use.Spec.id });
                ins.Remove(use);
            }
        }

        public void ZoneTotals(int side, string zoneName, out int made, out int taken)
        {
            made = taken = 0;
            foreach (var s in Shots) if (s.side == side && s.zone == zoneName) { taken++; if (s.made) made++; }
        }

        /// <summary>
        /// Coaches stop a run before it gets away, rest tired legs, and keep one or two back for a close finish.
        /// Better coaches see a run coming sooner.
        /// </summary>
        bool WantsTimeout(Side s)
        {
            if (Phase != Phase.Dead || s.Timeouts <= 0) return false;
            float since = Elapsed - MathF.Max(s.LastTimeoutAt, Sides[1 - s.Index].LastTimeoutAt);
            if (since < 80 || Clock > Quarter - 60) return false;
            bool late = Q >= 4 && Clock < 150, close = Math.Abs(Margin(0)) <= 8;
            if (late) return close && rng.Chance(Margin(s.Index) < 0 ? 0.45f : 0.12f);
            // Two stay in hand for the last few minutes.
            if (s.Timeouts <= (Q < 4 ? 2 : 1)) return false;
            // Early on it takes a real run to stop the game.
            int run = Sides[1 - s.Index].Run, enough = Q < 4 ? 8 : 5;
            if (run >= enough) return rng.Chance(0.45f + (run - enough) * 0.15f + (s.Spec.coach - 75) * 0.008f);
            return s.Five.Average(a => a.Energy) < 74 && rng.Chance(0.14f);
        }

        void Assistant(Side s)
        {
            var other = Sides[1 - s.Index];
            var t = s.Tactics;
            int behind = -Margin(s.Index);
            bool user = s.Index == UserSide;
            if (WantsTimeout(s)) { TakeTimeout(s, true); return; }
            if (!rng.Chance(0.04f + s.Spec.coach * 0.0006f)) return;
            void Switch(string shell, string why)
            {
                t.defense = shell;
                if (user) Decide("defense", $"\"{shell}\"", true);
                Log("tactic", $"{s.Spec.shortName} {why}", s);
            }
            if (Q >= 4 && Clock < 360 && behind >= 9 && t.defense != "Full-Court Press")
            {
                t.threeVolume = "High";
                t.pace = MathF.Min(110, t.pace + 6);
                Switch("Full-Court Press", "switch to a full-court press.");
            }
            else if (t.defense == "Full-Court Press" && (behind < 3 || s.Fouls >= Bonus)) Switch("Drop Coverage", "call off the press.");
            else if (spec.plan != null && !user)
            {
                // A good bench sees sooner that the other side has the answer, and changes first. A poor one rides it out.
                string shell = BestDefence(s, other.Tactics.offense), set = BestOffence(s, other.Tactics.defense);
                bool sees = rng.Chance(M.Clamp((s.Spec.coach - 60) / 45f, 0.1f, 0.9f));
                if (sees && shell != t.defense && Counter(other.Tactics.offense, t.defense) > 0.25f) Switch(shell, $"change the defence to {shell}.");
                else if (sees && set != t.offense && Counter(t.offense, other.Tactics.defense) < -0.25f)
                {
                    t.offense = set;
                    spotsSet = false;
                    Log("tactic", $"{s.Spec.shortName} go to {set}.", s);
                }
            }
            else
            {
                ZoneTotals(other.Index, "three", out int m3, out int a3);
                ZoneTotals(other.Index, "rim", out int mr, out int ar);
                if (a3 >= 12 && m3 > a3 * 0.44f && t.defense != "Switch Everything") Switch("Switch Everything", "start switching to take away the three.");
                else if (ar >= 14 && mr > ar * 0.7f && t.defense != "2-3 Zone") Switch("2-3 Zone", "drop into a 2-3 zone to protect the rim.");
            }
            var hot = other.Five.OrderByDescending(a => a.Box.pts).First();
            s.DoubleId = hot.Box.pts >= 24 && hot.Box.fgm > hot.Box.fga * 0.52f ? hot.Spec.id : "";
        }

        void TakeTimeout(Side s, bool auto)
        {
            var other = Sides[1 - s.Index];
            s.Timeouts--;
            s.LastTimeoutAt = Elapsed;
            other.Momentum *= 0.35f;
            s.Momentum = MathF.Max(s.Momentum, 0);
            other.Run = 0;
            foreach (var side in Sides)
                foreach (var a in side.Roster) a.Energy = M.Clamp(a.Energy + (a.OnFloor ? 5 : 4), 0, 100);
            foreach (var a in s.Five) a.Confidence = M.Clamp(a.Confidence + 3, 5, 95);
            Log("timeout", $"Timeout {s.Spec.name}. {s.Timeouts} left.", s);
            if (s.Index == UserSide) Decide("timeout", $"{{\"left\":{s.Timeouts}}}", auto);
            BreakKind = "timeout";
            BreakSide = s.Index;
            SetPhase(Phase.Break);
        }

        public int BreakSide = -1;
        public bool TimeoutAsked { get; private set; }

        // ---- the coach's commands ----------------------------------------------

        static Reply No(string why) => new Reply { ok = false, message = why };
        static Reply Yes(string what = "") => new Reply { ok = true, message = what };

        /// <summary>Stops play for a timeout if the rules allow it now: with the ball, or whenever play is dead.</summary>
        public Reply CallTimeout()
        {
            if (Phase == Phase.Over) return No("The game is over.");
            if (Mine.Timeouts <= 0) return No("No timeouts left.");
            if (Phase == Phase.Break) return No("Play has already stopped.");
            bool dead = Phase == Phase.Dead;
            bool holding = Phase == Phase.Live && Offense == UserSide && Ball.State == BallState.Held && pendingShot == null;
            if (!dead && !holding) { TimeoutAsked = !TimeoutAsked; return Yes(TimeoutAsked ? "Timeout as soon as we have the ball." : "Timeout called off."); }
            GrantTimeout();
            return Yes($"Timeout. {Mine.Timeouts} left.");
        }

        void GrantTimeout()
        {
            TimeoutAsked = false;
            Ball.State = BallState.Dead;
            Ball.Holder = null;
            drive = null;
            TakeTimeout(Mine, false);
        }

        /// <summary>Called by the driver each tick, so an asked-for timeout lands the moment it is legal.</summary>
        public void ServeTimeout()
        {
            if (TimeoutAsked && Mine.Timeouts > 0 && (Phase == Phase.Dead || Phase == Phase.Live && Offense == UserSide && Ball.State == BallState.Held && pendingShot == null)) GrantTimeout();
        }

        public Reply QueueSub(string outId, string inId)
        {
            Agent off = Mine.Find(outId), on = Mine.Find(inId);
            if (off == null || on == null || !off.OnFloor || on.OnFloor) return No("Pick one player on the floor and one on the bench.");
            if (on.FouledOut) return No($"{on.Spec.name} has fouled out.");
            Mine.Queue.RemoveAll(q => q.outId == outId || q.inId == inId);
            Mine.Queue.Add(new SubOrder { outId = outId, inId = inId });
            off.HoldUntil = on.HoldUntil = Elapsed + 300;
            Decide("sub", SubDetail(off, on));
            return Yes($"{on.Last} checks in for {off.Last} at the next stoppage.");
        }

        public void CancelSub(string outId) => Mine.Queue.RemoveAll(q => q.outId == outId);

        public void SetTactic(string field, string value)
        {
            var t = Mine.Tactics;
            switch (field)
            {
                case "offense": if (t.offense == value) return; t.offense = value; spotsSet = false; break;
                case "defense": if (t.defense == value) return; t.defense = value; break;
                case "pace":
                    float p = float.TryParse(value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float v) ? M.Clamp(v, 90, 112) : 100;
                    if (t.pace == p) return;
                    t.pace = p;
                    Decide("pace", ((int)p).ToString());
                    return;
                case "threeVolume": if (t.threeVolume == value) return; t.threeVolume = value; break;
                case "defIntensity": if (t.defIntensity == value) return; t.defIntensity = value; break;
                case "crashBoards": if (t.crashBoards == value) return; t.crashBoards = value; break;
                case "philosophy": t.philosophy = value; return;
                case "shot": case "ball": case "look": case "star": case "risk":
                    if (!int.TryParse(value, out int way)) return;
                    way = Math.Max(-1, Math.Min(1, way));
                    if (field == "shot") t.shot = way;
                    else if (field == "ball") t.ball = way;
                    else if (field == "look") t.look = way;
                    else if (field == "star") t.star = way;
                    else t.risk = way;
                    return;
                default: return;
            }
            bool own = field == "offense" || field == "defense";
            Decide(own ? field : "plan", own ? $"\"{value}\"" : $"{{\"{field}\":\"{value}\"}}");
        }

        public void SetPlay(string type, string playerId, bool keep)
        {
            var s = Mine;
            s.PlayType = type;
            s.PlayTargetId = playerId ?? "";
            s.KeepPlay = keep;
            if (type == "auto") return;
            // Called with the ball already in the half court: run it now.
            if (Phase == Phase.Live && Offense == UserSide && drive == null && pendingShot == null) { play = ""; spotsSet = false; }
            string who = string.IsNullOrEmpty(playerId) ? "null" : $"\"{playerId}\"";
            Decide("play", $"{{\"type\":\"{type}\",\"playerId\":{who},\"keep\":{(keep ? "true" : "false")}}}");
        }

        public void SetFocus(string id) { Mine.FocusId = id ?? ""; Decide("plan", $"{{\"focus\":{Quote(id)}}}"); }
        public void SetDouble(string id) { Mine.DoubleId = id ?? ""; Decide("double", $"{{\"playerId\":{Quote(id)}}}"); }
        static string Quote(string id) => string.IsNullOrEmpty(id) ? "null" : $"\"{id}\"";

        public void SetMatchup(string offId, string defId)
        {
            var map = Mine.Matchups;
            foreach (var k in map.Where(kv => kv.Value == defId).Select(kv => kv.Key).ToList()) map.Remove(k);
            if (string.IsNullOrEmpty(defId)) map.Remove(offId); else map[offId] = defId;
            if (Offense != UserSide) AssignDefence();
            Decide("matchup", $"{{\"offId\":\"{offId}\",\"defId\":{Quote(defId)}}}");
        }

        public Reply Shout(string type)
        {
            var s = Mine;
            if (Array.IndexOf(shoutNames, type) < 0) return No("Unknown instruction.");
            float wait = s.ShoutReadyAt - Elapsed;
            if (wait > 0) return No($"They just heard from you. Try again in {(int)MathF.Ceiling(wait / 60)} min of game time.");
            s.ShoutReadyAt = Elapsed + 150;
            int diff = Margin(UserSide);
            // The same words lose their pull each time they are used.
            s.ShoutsUsed.TryGetValue(type, out int used);
            float pull = MathF.Pow(0.65f, used);
            s.ShoutsUsed[type] = used + 1;
            void Lift(Func<Agent, float> by) { foreach (var a in s.Five) a.Confidence = M.Clamp(a.Confidence + by(a), 5, 95); }
            string message;
            if (type == "encourage")
            {
                Lift(a => (a.Confidence < 50 ? 8 : 2) * pull);
                message = "The group lifts its head.";
            }
            else if (type == "demand")
            {
                bool harsh = diff > 8;
                SetEffect(s, harsh ? 0.3f * pull : pull, 0, 180);
                Lift(a => harsh ? -4 : 1);
                message = harsh ? "They think you are being harsh with this lead." : "They pick up the effort.";
            }
            else if (type == "calm")
            {
                SetEffect(s, 0, pull, 180);
                message = "They settle down and value the ball.";
            }
            else if (type == "focus")
            {
                SetEffect(s, 0.4f * pull, 0.65f * pull, 180);
                message = "Rotations tighten immediately.";
            }
            else if (type == "push")
            {
                bool tired = s.Five.Average(a => a.Energy) < 62;
                SetEffect(s, (tired ? 0.35f : 0.85f) * pull, 0, 160);
                message = tired ? "Heavy legs struggle to push tempo." : "They explode out in transition.";
            }
            else if (type == "share")
            {
                SetEffect(s, 0.1f * pull, 0.75f * pull, 180);
                Lift(a => 2.5f * pull);
                message = "Ball movement picks up immediately.";
            }
            else if (type == "fire")
            {
                bool risky = diff > 10;
                SetEffect(s, (risky ? 0.25f : 1.15f) * pull, risky ? -0.2f : 0, 180);
                Lift(a => risky ? -3 : 6 * pull);
                s.Momentum = M.Clamp(s.Momentum + (risky ? -4 : 10 * pull), -100, 100);
                message = risky ? "They look overheated." : "The sideline erupts with intensity!";
            }
            else
            {
                bool earned = s.Run >= 5 || diff > 0;
                Lift(a => earned ? 5 * pull : -2);
                message = earned ? "They feed off the praise." : "It rings hollow with the way this is going.";
            }
            if (pull < 0.3f) message = "They have heard it all before tonight.";
            string label = type == "demand" ? "Demand More" : type == "calm" ? "Calm Down" : type == "praise" ? "Praise" : type == "focus" ? "Lock In" : type == "push" ? "Push Pace" : type == "share" ? "Move the Ball" : type == "fire" ? "Fire Them Up" : "Encourage";
            Decide("shout", $"{{\"type\":\"{type}\"}}");
            Log("shout", $"{label}: {message}", s);
            return Yes(message);
        }

        void SetEffect(Side s, float effort, float calm, float seconds) { s.EffortBoost = effort; s.Calm = calm; s.EffectUntil = Elapsed + seconds; }

        /// <summary>Before the game, between quarters and at the half. The same words land differently on different people.</summary>
        public Reply TeamTalk(string type)
        {
            var s = Mine;
            if (Array.IndexOf(talkNames, type) < 0) return No("");
            int diff = Margin(UserSide);
            var list = new List<Reaction>();
            foreach (var a in s.Roster.Where(p => p.Spec.targetMin > 0))
            {
                float d;
                if (type == "calm") d = diff < -12 ? 1 : 3;
                else if (type == "fire") d = (diff <= -6 ? 7 : diff >= 8 ? -6 : 1) + (a.Rt.swagger >= 80 ? 2 : a.Rt.clutch < 60 ? -3 : 0);
                else if (type == "praise") d = diff >= 5 ? 5 : diff <= -6 ? -4 : 2;
                else d = a.Rt.motor >= 80 ? 2 : 1;
                int delta = (int)MathF.Round(d + rng.Range(-2, 2));
                a.Confidence = M.Clamp(a.Confidence + delta, 5, 95);
                MoraleDelta.TryGetValue(a.Spec.id, out int m);
                MoraleDelta[a.Spec.id] = Math.Max(-3, Math.Min(3, m + Math.Sign(delta)));
                list.Add(new Reaction { playerId = a.Spec.id, name = a.Spec.name, delta = delta, mood = delta >= 4 ? "Fired up" : delta >= 1 ? "Focused" : delta >= -1 ? "Unmoved" : "Deflated" });
            }
            if (type == "fire") SetEffect(s, 0.5f, 0, 240);
            if (type == "focus") SetEffect(s, 0.7f, 0.4f, 240);
            if (type == "calm") SetEffect(s, 0, 0.7f, 240);
            Decide("talk", $"{{\"type\":\"{type}\"}}");
            return new Reply { ok = true, reactions = list.ToArray() };
        }

        /// <summary>
        /// What was said in the locker room, already weighed on the coach's screen: how much each player took from it, and
        /// how hard and how calmly the team starts because of it.
        /// </summary>
        public Reply Lift(IEnumerable<(string id, int delta)> took, float effort, float calm, float seconds)
        {
            var s = Mine;
            var list = new List<Reaction>();
            foreach (var (id, delta) in took)
            {
                var a = s.Find(id);
                if (a == null) continue;
                a.Confidence = M.Clamp(a.Confidence + delta, 5, 95);
                MoraleDelta.TryGetValue(id, out int m);
                MoraleDelta[id] = Math.Max(-3, Math.Min(3, m + Math.Sign(delta)));
                list.Add(new Reaction { playerId = id, name = a.Spec.name, delta = delta, mood = delta >= 4 ? "Fired up" : delta >= 1 ? "Focused" : delta >= -1 ? "Unmoved" : "Deflated" });
            }
            if (seconds > 0) SetEffect(s, effort, calm, seconds);
            return new Reply { ok = true, reactions = list.ToArray() };
        }
    }
}
