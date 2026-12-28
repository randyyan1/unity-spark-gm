using System;
using System.Collections.Generic;
using System.Linq;

namespace Bm.Match
{
    // What tactics are worth: the set against the five who run it, against what the other bench runs, and how well
    // everybody knows it. The same sum as src/core/gamePlan.js, from the tables the front office sends.
    public sealed partial class MatchSim
    {
        const float ChancePerEdge = 0.034f;
        readonly float[] attack = new float[2], guard = new float[2];
        float planAt = -1;

        static float Rate(Ratings r, string key)
        {
            switch (key)
            {
                case "close": return r.close;
                case "layup": return r.layup;
                case "dunk": return r.dunk;
                case "standDunk": return r.standDunk;
                case "post": return r.post;
                case "mid": return r.mid;
                case "three": return r.three;
                case "pass": return r.pass;
                case "handle": return r.handle;
                case "speedBall": return r.speedBall;
                case "vision": return r.vision;
                case "shotIq": return r.shotIq;
                case "offball": return r.offball;
                case "interiorD": return r.interiorD;
                case "perimD": return r.perimD;
                case "steal": return r.steal;
                case "block": return r.block;
                case "help": return r.help;
                case "orb": return r.orb;
                case "drb": return r.drb;
                case "speed": return r.speed;
                case "agility": return r.agility;
                case "strength": return r.strength;
                case "vertical": return r.vertical;
                case "stamina": return r.stamina;
                default: return 70;
            }
        }

        static float Suits(SetSpec set, Agent[] five)
        {
            float sum = -set.centre;
            for (int i = 0; i < set.team.Length; i++) sum += set.teamWeight[i] * five.Average(a => Rate(a.Rt, set.team[i]));
            for (int i = 0; i < set.best.Length; i++) sum += set.bestWeight[i] * five.Max(a => Rate(a.Rt, set.best[i]));
            return sum;
        }

        /// <summary>How well a set suits the five on the floor compared with the other sets, -1 to 1.</summary>
        float Fit(SetSpec[] sets, string name, Agent[] five)
        {
            if (sets == null || sets.Length == 0) return 0;
            float mean = 0, mine = 0;
            foreach (var s in sets)
            {
                float v = Suits(s, five);
                mean += v / sets.Length;
                if (s.name == name) mine = v;
            }
            return M.Clamp((mine - mean) / spec.plan.fitScale, -1, 1);
        }

        /// <summary>What that fit is worth. The wrong set costs less than the right one gives, so any of them can win a night.</summary>
        float Suit(SetSpec[] sets, string name, Agent[] five)
        {
            float fit = Fit(sets, name, five);
            return spec.plan.fit * (fit < 0 ? fit * spec.plan.misfit : fit);
        }

        static float Level(SetSpec[] sets, string name)
        {
            int i = Array.FindIndex(sets, s => s.name == name);
            return i < 0 ? 0 : sets[i].level;
        }

        float Counter(string offense, string defense)
        {
            if (spec.plan == null) return 0;
            int i = Array.FindIndex(spec.plan.offense, s => s.name == offense), j = Array.FindIndex(spec.plan.defense, s => s.name == defense);
            return i < 0 || j < 0 ? 0 : spec.plan.counters[i * spec.plan.defense.Length + j];
        }

        static float Known(SetSpec[] sets, float[] known, string name)
        {
            int i = Array.FindIndex(sets, s => s.name == name);
            return i >= 0 && known != null && i < known.Length ? known[i] : 25;
        }

        float Edge(Side s, SetSpec[] sets, float[] known, string name, float counter) =>
            Suit(sets, name, s.Five) + Level(sets, name) + s.Spec.balance + spec.plan.counter * counter + spec.plan.know * ((Known(sets, known, name) + s.Five.Average(a => a.Vision)) / 2 - 55) / 45 + (s.Spec.coach - 78) * 0.012f;

        /// <summary>What the plans add to the chance of every shot this side takes.</summary>
        float PlanShot(Side off, Side def)
        {
            if (spec.plan == null) return 0;
            // Sets, lineups and answers change a few times a minute at most.
            if (planAt < 0 || Time - planAt > 2 || Time < planAt)
            {
                planAt = Time;
                foreach (var s in Sides)
                {
                    attack[s.Index] = Edge(s, spec.plan.offense, s.Spec.knownOffense, s.Tactics.offense, Counter(s.Tactics.offense, Sides[1 - s.Index].Tactics.defense));
                    guard[s.Index] = Edge(s, spec.plan.defense, s.Spec.knownDefense, s.Tactics.defense, 0);
                }
            }
            return (attack[off.Index] - guard[def.Index]) * ChancePerEdge;
        }

        /// <summary>The best answer to what the other side runs, for the five on the floor now.</summary>
        string BestDefence(Side s, string against) => spec.plan == null ? s.Tactics.defense
            : spec.plan.defense.OrderByDescending(d => Suit(spec.plan.defense, d.name, s.Five) - spec.plan.counter * Counter(against, d.name) + 0.0025f * Known(spec.plan.defense, s.Spec.knownDefense, d.name)).First().name;

        string BestOffence(Side s, string against) => spec.plan == null ? s.Tactics.offense
            : spec.plan.offense.OrderByDescending(o => Suit(spec.plan.offense, o.name, s.Five) + spec.plan.counter * Counter(o.name, against) + 0.0025f * Known(spec.plan.offense, s.Spec.knownOffense, o.name)).First().name;

        /// <summary>
        /// An answer given in the huddle. The player does more of what they were told, does it better when it suits them,
        /// and knows the coach's mind a little better from then on.
        /// </summary>
        public void Brief(string playerId, string kind, bool fits, float gain)
        {
            var a = Mine.Find(playerId);
            if (a == null) return;
            a.Brief = kind ?? "";
            a.BriefFits = fits;
            a.Vision = M.Clamp(a.Vision + gain, 5, 100);
            if (kind == "shoot") a.Confidence = M.Clamp(a.Confidence + (fits ? 8 : 3), 5, 95);
            planAt = -1;
            Decide("answer", $"{{\"playerId\":{Quote(playerId)},\"kind\":\"{a.Brief}\"}}");
        }

        /// <summary>How the coach's words change what a player goes looking for. Zones: 0 rim, 1 mid-range, 2 three.</summary>
        static float BriefTaste(Agent a, int zone)
        {
            switch (a.Brief)
            {
                case "shoot": return 0.1f;
                case "attack": return zone == 0 ? 0.12f : -0.05f;
                case "space": return zone == 2 ? 0.09f : -0.02f;
                case "feed": return -0.09f;
                case "rest": return -0.12f;
                default: return 0;
            }
        }

        static float BriefShot(Agent a, int zone) =>
            BriefTaste(a, zone) > 0 ? a.BriefFits ? 0.02f : -0.01f : 0;

        /// <summary>What a defender told how to guard takes off a shot.</summary>
        static float BriefStop(Agent d) => d == null ? 0 : d.Brief == "clamp" || d.Brief == "anchor" ? d.BriefFits ? 0.02f : 0.005f : d.Brief == "safe" ? -0.008f : 0;
        static float BriefReach(Agent d) => d.Brief == "safe" ? 0.45f : d.Brief == "clamp" ? 1.2f : 1;
    }
}
