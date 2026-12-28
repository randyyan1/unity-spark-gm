using System;

namespace Bm.Match
{
    // Dunking on somebody: who goes for it with a man in the way, how often it works, and what it does to both of them.
    public sealed partial class MatchSim
    {
        /// <summary>From this much defence on, a dunk is on somebody and not just past him.</summary>
        const float InTheWay = 0.5f;

        static bool Dunk(Act a) => a == Act.DunkOne || a == Act.DunkTwo || a == Act.AlleyOop;

        /// <summary>What he has to finish over a man: the dunk itself first, then the legs, the length and the weight. 0 to about 1.</summary>
        static float Power(Agent a) =>
            0.45f * a.Skill(a.Rt.dunk) + 0.25f * M.R(a.Rt.vertical) + 0.15f * M.R(a.Rt.strength) + 0.15f * M.Clamp01((a.HeightFt - 6) / 1) + 0.04f * a.Perk("posterizer");

        /// <summary>How much of a wall the man at the rim is, on the same scale.</summary>
        static float Wall(Agent d) =>
            0.4f * d.Skill(d.Rt.block) + 0.25f * d.Skill(d.Rt.interiorD) + 0.2f * M.Clamp01((d.HeightFt - 6) / 1) + 0.15f * M.R(d.Rt.strength) + 0.04f * d.Perk("anchor_rim");

        /// <summary>Some players look for it, others lay it in.</summary>
        static float PosterTaste(string archetype)
        {
            switch (archetype)
            {
                case "Rim Runner": return 1.5f;
                case "Two-Way Anchor": return 1.05f;
                case "Shot Creator": return 1.3f;
                case "3&D Wing": return 1f;
                case "Floor General": return 0.4f;
                default: return 0.8f;
            }
        }

        /// <summary>How often the most willing dunker finds the nerve. Sets how many posters a night has.</summary>
        const float PosterRate = 0.05f;

        /// <summary>
        /// Whether he goes up over the man in his way this trip. Asked more than once while he weighs his shot, so the answer
        /// stays the same all trip.
        /// </summary>
        bool WantsPoster(Agent a, Agent by, float contest)
        {
            if (by == null || contest < InTheWay || a.Rt.dunk < 70 || a.HeightFt < 6.1f || a.Energy < 45) return false;
            float will = M.Clamp01((Power(a) - 0.5f) * 2.4f) * PosterTaste(a.Archetype) * (0.55f + 0.7f * M.R(a.Rt.swagger)) * (1 + 0.3f * a.Perk("posterizer"));
            // A shot blocker makes him think twice; a smaller man on his heels does not.
            will *= M.Clamp(1.1f + (Power(a) - Wall(by)) * 1.4f, 0.25f, 1.5f);
            float mood = Whim(a) * 7.31f;
            return mood - MathF.Floor(mood) < will * PosterRate;
        }

        /// <summary>What a man in the way takes off the odds of a dunk: about a third for an even match, less for a small one, much more for a real wall.</summary>
        static float PosterCost(Agent a, Agent by, float contest) =>
            by == null || contest < InTheWay ? (0.34f - a.Perk("posterizer") * 0.03f) * contest : M.Clamp(0.4f + (Wall(by) - Power(a)) * 0.6f, 0.12f, 0.75f) * contest;

        Agent InFront(Agent a, Vec2 from) { Contest(a, from, true, out var by); return by; }

        /// <summary>The man in the way goes up with him, between him and the rim.</summary>
        void MeetAtRim(ShotPlan p)
        {
            if (!Dunk(p.Act) || p.Act == Act.AlleyOop) return;
            var a = p.Shooter;
            float contest = Contest(a, a.Pos, true, out var by);
            if (by == null || contest < InTheWay || Vec2.Distance(by.Pos, a.Pos) > 5.5f || by.Act == Act.Fall || by.Act == Act.Stumble) return;
            p.Under = by;
            a.PosterTries++;
            a.On = by;
            by.Do(by.Skill(by.Rt.block) > 0.45f ? Act.Block : Act.Contest, 0.85f, a);
            Vec2 rim = Rim(a.Team.Index), way = (a.Pos - rim).Normal;
            by.Target = rim + way * 3.3f + way.Side * (Vec2.Dot(by.Pos - a.Pos, way.Side) >= 0 ? 0.7f : -0.7f);
            by.Look = a.Pos;
        }

        /// <summary>It went in on top of him: down he goes, or back, and everybody lets him know.</summary>
        void Posterized(ShotPlan p)
        {
            Agent a = p.Shooter, by = p.Under;
            a.Posters++;
            float force = 0.3f + (Power(a) - M.R(by.Rt.strength)) * 0.7f + 0.06f * a.Perk("posterizer");
            Vec2 off = (by.Pos - a.Pos).Normal;
            if (rng.Chance(M.Clamp(force, 0.08f, 0.6f))) by.Do(Act.Fall, 2.2f, a);
            else by.Do(Act.Stumble, 0.9f, a);
            by.Push = off * 6;
            by.ShoveUntil = Time + 0.25f;
            by.Confidence = M.Clamp(by.Confidence - 4, 5, 95);
            a.Confidence = M.Clamp(a.Confidence + 3, 5, 95);
            a.Team.Momentum = M.Clamp(a.Team.Momentum + 4, -100, 100);
            foreach (var m in a.Team.Five) if (m != a && !m.Busy && rng.Chance(0.5f)) m.Do(Act.Celebrate, 1.3f);
        }
    }
}
