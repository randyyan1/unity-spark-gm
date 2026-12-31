using System;

namespace Bm.Match
{
    // Plain data the front office sends in. Field names match the JSON, so both
    // Unity's JsonUtility and System.Text.Json can read it.

    [Serializable]
    public class MatchSpec
    {
        public int seed;
        public int userSide;
        public bool autoSubs = true;
        public string label = "";
        public TeamSpec[] teams;
        public OccasionSpec occasion = new OccasionSpec();   // left out, a plain regular-season night
        public PlanSpec plan;
        public TacticRules rules;           // left out, the coached engine uses TacticRules.BuiltIn
        public PracticeSpec practice;       // left out, or without drills, it is a match
        public FilmSpec film;               // the same for a film session
    }

    /// <summary>One named order from src/data/tacticRules.js. Unused fields stay at the balanced default.</summary>
    [Serializable]
    public class TacticRuleRow
    {
        public string name = "Balanced";
        public float mix, shot, rate = 0.28f, extraVariance;
        public int crashers = 2;
        public float oreb = 1, boxOut = 1, leak, retreat = 0.6f;
        public float make, to, foul, drain = 1, foulMult = 1, tight, hot = 1;
    }

    /// <summary>The shared tactic table. Unity is the coached engine; these defaults match src/data/tacticRules.js.</summary>
    [Serializable]
    public class TacticRules
    {
        public TacticRuleRow[] threeVolume;
        public TacticRuleRow[] crashBoards;
        public TacticRuleRow[] defIntensity;

        public bool Ready =>
            threeVolume != null && threeVolume.Length > 0 &&
            crashBoards != null && crashBoards.Length > 0 &&
            defIntensity != null && defIntensity.Length > 0;

        public static TacticRules BuiltIn() => new TacticRules
        {
            threeVolume = new[]
            {
                new TacticRuleRow { name = "Low", mix = -0.11f, shot = -0.11f, rate = 0.22f },
                new TacticRuleRow { name = "Balanced", mix = 0, shot = 0, rate = 0.28f },
                new TacticRuleRow { name = "High", mix = 0.09f, shot = 0.09f, rate = 0.42f, extraVariance = 1 }
            },
            crashBoards = new[]
            {
                new TacticRuleRow { name = "Get Back", crashers = 1, oreb = 0.84f, boxOut = 1, leak = -0.1f, retreat = 0.95f },
                new TacticRuleRow { name = "Balanced", crashers = 2, oreb = 1, boxOut = 1, leak = 0, retreat = 0.6f },
                new TacticRuleRow { name = "Crash", crashers = 3, oreb = 1.22f, boxOut = 0.9f, leak = 0.14f, retreat = 0.6f }
            },
            defIntensity = new[]
            {
                new TacticRuleRow { name = "Conservative", make = 0.01f, to = -0.008f, foul = -0.035f, drain = 0.88f, foulMult = 0.78f, tight = 0.9f, hot = 0.7f },
                new TacticRuleRow { name = "Balanced", make = 0, to = 0, foul = 0, drain = 1, foulMult = 1, tight = 0, hot = 1 },
                new TacticRuleRow { name = "Aggressive", make = -0.014f, to = 0.012f, foul = 0.055f, drain = 1.2f, foulMult = 1.3f, tight = -0.8f, hot = 1.35f }
            }
        };

        static TacticRuleRow Find(TacticRuleRow[] rows, string name)
        {
            if (rows != null)
            {
                foreach (var row in rows) if (row != null && row.name == name) return row;
                foreach (var row in rows) if (row != null && row.name == "Balanced") return row;
            }
            return new TacticRuleRow();
        }

        public TacticRuleRow Three(string name) => Find(threeVolume, name);
        public TacticRuleRow Crash(string name) => Find(crashBoards, name);
        public TacticRuleRow Intensity(string name) => Find(defIntensity, name);
    }

    /// <summary>A film session instead of a match: your side first, the side on film second.</summary>
    [Serializable]
    public class FilmSpec { public ClipSpec[] clips = new ClipSpec[0]; }

    /// <summary>One clip: what has to happen in it, and what is on the screen while the coach talks about it.</summary>
    [Serializable]
    public class ClipSpec
    {
        /// <summary>Who has the ball: 0 is your side, 1 the side on film.</summary>
        public int side;
        /// <summary>score, stop or board (a second chance): what the trip should end with.</summary>
        public string want = "score";
        public string playerId = "";        // whoever has to be the one who scores
        public string play = "auto";        // the play that is called for him
        public string title = "", big = ""; // written on the screen when there is no board
        public BoardSpec board;
    }

    /// <summary>A play on half a court, in feet: 50 wide with the rim at 25, 5.25. Places are pairs of numbers.</summary>
    [Serializable]
    public class BoardSpec
    {
        public float[] at = new float[0], against = new float[0];
        public RunSpec[] runs = new RunSpec[0];
        public int[] pass = new int[0];     // from whom, to whom
    }

    [Serializable]
    public class RunSpec { public int man; public float[] path = new float[0]; }

    /// <summary>What every set asks for and how each offence fares against each defence. The tables live in src/data/planData.js.</summary>
    [Serializable]
    public class PlanSpec
    {
        // How much each part weighs: the squad's fit, set against set, and how well everybody knows it.
        public float fit = 0.8f, misfit = 0.25f, fitScale = 4, counter = 0.4f, know = 0.35f;
        public SetSpec[] offense, defense;
        public float[] counters;            // a row for each offence, a column for each defence, already faded when one squad is far better
    }

    [Serializable]
    public class SetSpec
    {
        public string name;
        public string[] team, best;         // ratings that count for all five, and for the one who is best at them
        public float[] teamWeight, bestWeight;
        public float centre;                // what the league's average five scores
        public float level;                 // evens out what the way it moves gives or costs in the match
    }

    /// <summary>What kind of night it is, so the crowd can behave like that night. The engine ignores it.</summary>
    [Serializable]
    public class OccasionSpec
    {
        public string kind = "regular";     // preseason, regular, opener, cup, playin, playoffs, finals
        public string round = "";           // "First round", "Conference finals", "NBA Finals"
        public int game;                    // game number in a series, 0 outside the playoffs
        public int homeWins, awayWins;      // series score before tonight
        public bool rivalry;
        public string rival = "";           // short name the crowd chants about, "LAKERS"
        public int homeStreak;              // wins in a row at the start of tonight, negative for losses
        public int capacity = 19000;        // seats in the building
        public string giveaway = "";        // shirt handed out on every seat, as a colour; empty for none
        public string towel = "";           // towel colour on every seat; empty for none
        public string chant = "";           // what the building shouts on a run, "LET'S GO CELTICS"
        public WatchSpec[] watch = new WatchSpec[0];
    }

    /// <summary>A home player who could make history tonight.</summary>
    [Serializable]
    public class WatchSpec
    {
        public string playerId;
        public int careerHigh;              // most points he has scored in one game
        public int teamRecord;              // the club's single-game points record
        public int careerPoints;            // career points before tonight
        public int milestone;               // the round number he is chasing (10000, 20000...), 0 for none
    }

    [Serializable]
    public class TeamSpec
    {
        public string id;
        public string name;
        public string shortName;
        public string group;                // half of a squad at practice, on its shirts and the scoreboard; left out in a match
        public string primary = "#1f5fae";
        public string secondary = "#ffffff";
        public float coach = 78;
        public float chemistry;
        public float balance;               // whether the squad covers every job on the floor, as a part of the plan's worth
        public Tactics tactics = new Tactics();
        public string[] starters;
        public PlayerSpec[] players;
        public float[] knownOffense, knownDefense;      // how well the squad knows each set, in the order of the plan's tables
        public LookSpec coachLook;          // left out, one is made up
        public StaffSpec[] staff;           // your own people, the assistant first; left out for everyone else

        /// <summary>What stands on the chest: the club, or the group at practice.</summary>
        public string Chest => string.IsNullOrEmpty(group) ? shortName : group;
    }

    [Serializable]
    public class StaffSpec
    {
        public string name;
        public string role;
        public float heightCm = 184;
        public LookSpec look;
    }

    [Serializable]
    public class Tactics
    {
        public string offense = "Motion 2K";
        public string defense = "Drop Coverage";
        public float pace = 100;
        public string threeVolume = "Balanced";
        public string defIntensity = "Balanced";
        public string crashBoards = "Balanced";
        /// <summary>How the players decide, -1 to 1: patient, share the ball, pull up, lean on the stars, gamble on defence.</summary>
        public string philosophy = "";
        public int shot, ball, look, star, risk;
        public string[] playbook = new string[0];
    }

    [Serializable]
    public class PlayerSpec
    {
        public string id;
        public string name;
        public string last;
        public int number;
        public string pos = "SF";
        public string archetype = "Shot Creator";
        public string archetypeFamily = "";
        public float heightCm = 200;
        public float overall = 75;
        public bool rookie;
        public float energy = 92;
        public float confidence = 50;
        public float targetMin;
        public float takeover;
        public float vision = 55;           // how well they read what this coach wants
        public Ratings ratings = new Ratings();
        public BadgeSpec[] badges = new BadgeSpec[0];
        public LookSpec look = new LookSpec();
        public StyleSpec style = new StyleSpec();
    }

    /// <summary>The front office's 2K-style ratings, 25 to 99.</summary>
    [Serializable]
    public class Ratings
    {
        public float close = 70, layup = 70, dunk = 60, standDunk = 50, post = 60;
        public float mid = 70, three = 70, ft = 75;
        public float pass = 70, handle = 70, speedBall = 70, vision = 70, shotIq = 70, offball = 70;
        public float interiorD = 65, perimD = 70, steal = 60, block = 55, help = 70;
        public float orb = 50, drb = 65;
        public float speed = 75, agility = 75, strength = 65, vertical = 70, stamina = 85;
        public float clutch = 70, swagger = 60, motor = 75;
    }

    /// <summary>
    /// How this player goes about it: how often he uses each move, in the order of <see cref="Moves"/>, and what he looks like
    /// doing it. Left out, he plays like anybody.
    /// </summary>
    [Serializable]
    public class StyleSpec
    {
        public string handle = "smooth";    // smooth, shifty, strong, rhythm, tall
        public string form = "classic";     // classic, high, compact, push, drift
        public float[] dribble = new float[0], shot = new float[0], finish = new float[0], pass = new float[0];
    }

    [Serializable]
    public class BadgeSpec
    {
        public string id;
        public int tier;
    }

    /// <summary>What a player wears besides his kit. GM.core.lookOf decides it.</summary>
    [Serializable]
    public class ShoeSpec
    {
        public string model = "";           // see src/data/shoeData.js; empty for the plain pair
        public int look;                    // which picture: people_shoe_0 to 5, a brand each
        public string cut = "mid";          // low, mid, high
        public string[] colours = new string[0];        // upper, accents, sole: white, black, team, second, gum or #rrggbb
        public string sock = "white";       // white, black, team
    }

    [Serializable]
    public class GearSpec
    {
        public string band = "none";        // none, terry, slim, tied
        public string armL = "none", armR = "none";     // none, full, half, forearm, pad
        public string wristL = "none", wristR = "none"; // none, band
        public string legL = "none", legR = "none";     // none, tights, capri, calf, knee, kneepad
        public string tint = "white", legTint = "black";    // white, black, team
    }

    /// <summary>How the player looks. The engine ignores it and passes it to the renderer.</summary>
    [Serializable]
    public class LookSpec
    {
        public string skin = "#8d5a3b";
        public string hair = "#14100e";
        public string hairstyle = "buzz";
        public bool headband;
        public bool beard;
        public bool sleeve;
        public bool lefty;
        public GearSpec gear;
        public ShoeSpec shoe;

        // The rest comes from GM.core.lookOf, which ages with the player. Without shapes the plain bodies are used.
        public string beardStyle = "";      // none, stubble, goatee, short, full
        public float beardAmount, beardGrey, grey, hairline, old, lines;
        public bool tight;                  // tight curls
        public float cut = 1;               // how clearly his muscles and tendons show
        public float fuzz;                  // hair on the forearms and shins
        public string iris = "brown";
        public int brows;
        public string[] shapes = new string[0];
        public float[] amounts = new float[0];

        // What a coach has on, the same as in the menus. Players leave it empty.
        public string outfit = "";          // suit, shirt, zip
        public string cloth = "", shirt = "", tie = "", trousers = "", shoes = "";
        public bool open;                   // a suit without a tie
        public string glasses = "";         // none, round, square
        public float heightCm;              // coach height from editor (0 = fallback)
    }
}
