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
        public PlanSpec plan;
    }

    /// <summary>What every set asks for and how each offence fares against each defence. The tables live in src/data/planData.js.</summary>
    [Serializable]
    public class PlanSpec
    {
        public SetSpec[] offense, defense;
        public float[] counters;            // a row for each offence, a column for each defence
    }

    [Serializable]
    public class SetSpec
    {
        public string name;
        public string[] team, best;         // ratings that count for all five, and for the one who is best at them
        public float[] teamWeight, bestWeight;
        public float centre;                // what the league's average five scores
    }

    [Serializable]
    public class TeamSpec
    {
        public string id;
        public string name;
        public string shortName;
        public string primary = "#1f5fae";
        public string secondary = "#ffffff";
        public float coach = 78;
        public float chemistry;
        public Tactics tactics = new Tactics();
        public string[] starters;
        public PlayerSpec[] players;
        public float[] knownOffense, knownDefense;      // how well the squad knows each set, in the order of the plan's tables
        public LookSpec coachLook;          // left out, one is made up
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

    [Serializable]
    public class BadgeSpec
    {
        public string id;
        public int tier;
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

        // The rest comes from GM.core.lookOf, which ages with the player. Without shapes the plain bodies are used.
        public string beardStyle = "";      // none, stubble, goatee, short, full
        public float beardAmount, beardGrey, grey, hairline, old, lines;
        public bool tight;                  // tight curls
        public string iris = "brown";
        public int brows;
        public string[] shapes = new string[0];
        public float[] amounts = new float[0];
    }
}
