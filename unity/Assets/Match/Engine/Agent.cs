using System;
using System.Collections.Generic;

namespace Bm.Match
{
    /// <summary>What a body is doing on top of running, standing or dribbling. The renderer has a clip or pose for each.</summary>
    public enum Act
    {
        None, Pass, LobPass, Catch,
        JumpShot, StepbackShot, Fade, Hook, Layup, Euro, Floater, Reverse, DunkOne, DunkTwo, AlleyOop, FreeThrow,
        Crossover, BetweenLegs, BehindBack, Spin, Hesitation, Stepback, PostBack,
        Contest, Block, Reach, Rebound, Tip, Screen, BoxOut, Stumble, Fall, Celebrate, Frustrated, Point,
        InOut
    }

    [Serializable]
    public class BoxLine
    {
        public string id;
        public string teamId;
        public float min;
        public int pts, fgm, fga, tpm, tpa, ftm, fta, oreb, dreb, ast, stl, blk, to, pf, pm;
    }

    /// <summary>One player in the match: the ratings that never change, the body on the floor, and the night they are having.</summary>
    public sealed class Agent
    {
        public readonly PlayerSpec Spec;
        public readonly Side Team;
        public readonly BoxLine Box;
        public readonly float HeightFt;
        readonly Dictionary<string, int> badges = new Dictionary<string, int>();

        public Vec2 Pos, Vel, Target, Look, Leap;
        /// <summary>The push of the legs right now, in feet per second squared.</summary>
        public Vec2 Thrust;
        public float Heading, Turning, Effort = 0.6f, Height;
        public float StepPhase, PlantLoad, StanceWeight;
        public Act Act;
        public float ActTime, ActLength;
        /// <summary>How long he will celebrate once he is off the rim again.</summary>
        public float Cheers;
        /// <summary>The man he screens or holds off the glass.</summary>
        public Agent On;
        /// <summary>How much of a rebound is the jump; the rest is the landing.</summary>
        public float Air;
        public bool Stance;
        /// <summary>Which way this pass or finish is done, by its place in <see cref="Moves"/>.</summary>
        public int How;
        /// <summary>The hand the ball is in: 1 the shooting hand, -1 the other.</summary>
        public int Hand = 1;
        /// <summary>Moves still to come in this combination, and when idle hands next do something.</summary>
        public readonly Queue<Act> Combo = new Queue<Act>();
        public float FlickAt, ShadedFor;
        public bool PullUp;
        /// <summary>What he has made of each move tonight.</summary>
        public readonly MoveLog Moves = new MoveLog();

        public float Energy, Confidence, HoldUntil;
        public bool FouledOut;
        public float Vision;
        /// <summary>Dunks he went up for with a man in the way tonight, and those that went in on top of him.</summary>
        public int PosterTries, Posters;
        public string Brief = "";
        public bool BriefFits;

        // What this player believes and intends right now.
        public float DecideAt, StunUntil, Hunch, HunchUntil, LookUntil, HelpUntil, CutUntil, ScreenUntil;
        public Vec2 Seen;
        // Movement without the ball, and the handler's own.
        public float Hustle, IdleFor, Patience = 0.8f, ProbeUntil, ProbeEffort, TouchUntil, ShoveUntil, WorkedAt;
        public Vec2 Probe, Push;
        public Vec2 Spot;
        public Agent Man;

        public Agent(PlayerSpec spec, Side team)
        {
            Spec = spec;
            Team = team;
            Box = new BoxLine { id = spec.id, teamId = team.Spec.id };
            HeightFt = spec.heightCm / 30.48f;
            Energy = M.Clamp(spec.energy, 45, 100);
            Vision = spec.vision;
            Confidence = M.Clamp(spec.confidence, 20, 80);
            if (spec.badges != null) foreach (var b in spec.badges) badges[b.id] = b.tier;
        }

        public string Last => Spec.last;
        public string Archetype =>
            Spec.archetype == "Shot Creator" || Spec.archetype == "3&D Wing" || Spec.archetype == "Rim Runner"
            || Spec.archetype == "Floor General" || Spec.archetype == "Two-Way Anchor"
            ? Spec.archetype
            : !string.IsNullOrEmpty(Spec.archetypeFamily) ? Spec.archetypeFamily : Spec.archetype;
        public Ratings Rt => Spec.ratings;
        public StyleSpec Style => Spec.style ?? plain;
        static readonly StyleSpec plain = new StyleSpec();
        public int Badge(string id) => badges.TryGetValue(id, out int tier) ? tier : 0;
        /// <summary>
        /// A badge's pull on play, in tiers. Past a handful, each extra badge makes a player more varied
        /// rather than simply better, so a star with eight Golds is not unstoppable.
        /// </summary>
        public float Perk(string id)
        {
            int tier = Badge(id);
            if (tier == 0) return 0;
            if (perkShare == 0)
            {
                int sum = 0;
                foreach (int t in badges.Values) sum += t;
                perkShare = sum <= 5 ? 1 : (5 + (sum - 5) * 0.15f) / sum;
            }
            return tier * perkShare;
        }
        float perkShare;

        public bool Big => Spec.pos == "C" || Spec.pos == "PF";
        public bool Busy => Act != Act.None && ActTime < ActLength;
        public bool OnFloor => Team.IndexOnFloor(this) >= 0;

        /// <summary>What the coach's word is worth to him in a drill, in rating points. Always nothing in a match.</summary>
        public float Coached;

        /// <summary>Tired legs, form on the night and a takeover all move the rating the player performs at.</summary>
        public float Skill(float rating)
        {
            float tired = Energy >= 70 ? 0 : (70 - Energy) * 0.32f;
            return M.R(rating - tired + (Confidence - 50) * 0.05f + Spec.takeover + Coached);
        }

        public float TopSpeed => (16.5f + 10.5f * M.R(Rt.speed)) * (0.8f + 0.2f * M.Clamp01(Energy / 75f));
        public float Accel => 17f + 15f * M.R(Rt.agility);
        /// <summary>How high the fingertips get on a full jump, in feet.</summary>
        public float Reach => HeightFt * 1.33f + 1.7f + 1.5f * M.R(Rt.vertical);
        /// <summary>How much a defence has to respect this player's jumper, 0 to 1.</summary>
        public float Gravity => M.Clamp01((Skill(Rt.three) - 0.3f) * 1.6f + Badge("limitless_range") * 0.05f + Badge("deadeye") * 0.03f);
        public float Playmaking => (Rt.handle * 0.45f + Rt.pass * 0.3f + Rt.vision * 0.25f)
            + (Archetype == "Floor General" ? 9 : Archetype == "Shot Creator" ? 4 : Archetype == "Rim Runner" ? -8 : 0);

        /// <summary>Takes back the step that this same turn still adds, for an act that has to match the ball to the instant.</summary>
        public void FromNow(float step) => ActTime = -step;
        public void Do(Act act, float length) { Act = act; ActTime = 0; ActLength = length; How = 0; On = null; }
        public void Do(Act act, float length, Agent on) { Do(act, length); On = on; }
    }

    /// <summary>One team's match state.</summary>
    public sealed class Side
    {
        public readonly TeamSpec Spec;
        public readonly int Index;
        public readonly Dictionary<string, Agent> Players = new Dictionary<string, Agent>();
        public readonly List<Agent> Roster = new List<Agent>();
        public readonly Agent[] Five = new Agent[5];
        public readonly Tactics Tactics;
        public readonly List<int> ByQuarter = new List<int>();
        public readonly List<SubOrder> Queue = new List<SubOrder>();
        public readonly Dictionary<string, string> Matchups = new Dictionary<string, string>();
        public readonly Dictionary<string, int> ShoutsUsed = new Dictionary<string, int>();

        public bool Ai;
        public int Score, Fouls, Timeouts = 7, Run;
        /// <summary>Seconds of game clock a trip of theirs has lasted lately.</summary>
        public float TripLength = MatchSim.UsualTrip;
        public float Momentum, EffortBoost, Calm, EffectUntil, ShoutReadyAt, LastTimeoutAt = -999;
        public string FocusId = "", DoubleId = "", PlayType = "auto", PlayTargetId = "";
        public bool KeepPlay;

        public Side(TeamSpec spec, int index)
        {
            Spec = spec;
            Index = index;
            Tactics = spec.tactics ?? new Tactics();
            foreach (var p in spec.players)
            {
                var a = new Agent(p, this);
                Players[p.id] = a;
                Roster.Add(a);
            }
            for (int i = 0; i < 5; i++) Five[i] = Players[spec.starters[i]];
        }

        public int IndexOnFloor(Agent a) => Array.IndexOf(Five, a);
        public Agent Find(string id) => !string.IsNullOrEmpty(id) && Players.TryGetValue(id, out var a) ? a : null;
        public Agent FindOnFloor(string id) { var a = Find(id); return a != null && a.OnFloor ? a : null; }
    }

    public struct SubOrder { public string outId, inId; }
}
