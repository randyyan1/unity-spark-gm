using System;
using System.Collections.Generic;

namespace Bm.Match
{
    [Serializable]
    public class BadgeMoment { public float time; public string playerId, badge; public bool flaw; }

    // Badges are traits: each one changes a decision or an outcome, and says so when it settled a play.
    public sealed partial class MatchSim
    {
        public readonly List<BadgeMoment> BadgeMoments = new List<BadgeMoment>();
        readonly Dictionary<Agent, float> lastShown = new Dictionary<Agent, float>();

        static readonly Dictionary<string, string> badgeNames = new Dictionary<string, string>
        {
            ["limitless_range"] = "Limitless Range", ["deadeye"] = "Deadeye", ["ankle_breaker"] = "Ankle Breaker", ["dime_dropper"] = "Dime Dropper",
            ["posterizer"] = "Posterizer", ["challenger"] = "Challenger", ["anchor_rim"] = "Paint Protector", ["rebound_chaser"] = "Rebound Chaser",
            ["catch_shoot"] = "Catch and Shoot", ["ice_veins"] = "Ice in Veins", ["clutch_shooter"] = "Clutch Shooter", ["acrobat"] = "Acrobat",
            ["post_technician"] = "Post Technician", ["putback_boss"] = "Putback Boss", ["floor_general"] = "Floor General", ["break_starter"] = "Break Starter",
            ["pick_pocket"] = "Pick Pocket", ["clamps"] = "Clamps", ["brick_wall"] = "Brick Wall", ["microwave"] = "Microwave", ["iron_man"] = "Iron Man",
            ["vocal_leader"] = "Vocal Leader", ["quick_trigger"] = "Quick Trigger", ["ball_stopper"] = "Ball Stopper", ["reaches_in"] = "Reaches In",
            ["disappears_late"] = "Disappears Late"
        };

        /// <summary>Marks a play as settled by a badge, for the name over the player and the commentary. Quiet if they had one in the last minute, or anyone did moments ago, so a name still means something.</summary>
        void Show(Agent a, string badge, bool flaw = false)
        {
            if (a.Badge(badge) == 0 || lastShown.TryGetValue(a, out float t) && Time - t < 60 || BadgeMoments.Count > 0 && Time - BadgeMoments[BadgeMoments.Count - 1].time < 36) return;
            lastShown[a] = Time;
            BadgeMoments.Add(new BadgeMoment { time = Time, playerId = a.Spec.id, badge = badge, flaw = flaw });
            Log("badge", BadgeLine(a, badge), a.Team, a);
        }

        /// <summary>What the badge did, in words, for the play-by-play.</summary>
        static string BadgeLine(Agent a, string badge)
        {
            string name = BadgeName(badge);
            switch (badge)
            {
                case "pick_pocket": return $"{a.Last}'s {name} badge won the ball.";
                case "clamps": return $"{a.Last}'s {name} badge shut down the drive.";
                case "brick_wall": return $"{a.Last}'s {name} badge freed the ball handler.";
                case "ankle_breaker": return $"{a.Last}'s {name} badge shook the defender.";
                case "break_starter": return $"{a.Last}'s {name} badge started the break.";
                case "quick_trigger": return $"{a.Last} shot too soon. That is the {name} flaw.";
                case "disappears_late": return $"{a.Last} went quiet with the game on the line. That is the {name} flaw.";
                case "reaches_in": return $"{a.Last} reached and got caught. That is the {name} flaw.";
                default: return $"{a.Last}'s {name} badge made the difference.";
            }
        }

        public static string BadgeName(string id) => badgeNames.TryGetValue(id, out var name) ? name : id;

        bool ClutchTime => Q >= 4 && Clock < 300 && Math.Abs(Margin(0)) <= 8;

        /// <summary>What a shooter's badges, and their leader's, add to this shot.</summary>
        float BadgeShot(Agent a, Act act, bool jumper, bool offCatch)
        {
            float p = 0;
            if (jumper && offCatch) p += 0.013f * a.Perk("catch_shoot");
            if (ClutchTime) p += 0.012f * a.Perk("clutch_shooter") - 0.035f * a.Perk("disappears_late");
            if (!jumper && Time < secondChance + 0.6f) p += 0.022f * a.Perk("putback_boss");
            if (act == Act.Hook) p += 0.014f * a.Perk("post_technician");
            foreach (var m in a.Team.Five) if (m != a) p += 0.004f * m.Perk("floor_general");
            // Stars carry many badges at Gold; together they tilt a shot, they never decide it alone.
            return M.Clamp(p, -0.06f, 0.06f);
        }

        /// <summary>After a basket, names the badge that had the most to do with it.</summary>
        void CreditBadge(ShotPlan p, bool dunk, bool assisted)
        {
            var a = p.Shooter;
            bool tough = p.Contest > 0.35f, jumper = p.Zone != "rim";
            if (dunk && tough) Show(a, "posterizer");
            if (ClutchTime) Show(a, "clutch_shooter");
            if (p.Three && Vec2.Distance(shotFrom, Rim(a.Team.Index)) > 26.5f) Show(a, "limitless_range");
            if (jumper && tough) Show(a, "deadeye");
            if (jumper && p.OffCatch) Show(a, "catch_shoot");
            if (!jumper && !dunk && tough) Show(a, "acrobat");
            if (!jumper && Time < secondChance + 1.2f) Show(a, "putback_boss");
            if (p.Act == Act.Hook) Show(a, "post_technician");
            if (assisted && rng.Chance(0.4f)) Show(lastPasser, "dime_dropper");
        }
    }
}
