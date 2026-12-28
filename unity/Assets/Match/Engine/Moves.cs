using System.Collections.Generic;

namespace Bm.Match
{
    /// <summary>Everything a player can do with the ball, in the order of src/data/moveData.js.</summary>
    public static class Moves
    {
        public const int Dribble = 0, Shot = 1, Finish = 2, Pass = 3;
        public static readonly string[] Kinds = { "dribble", "shot", "finish", "pass" };
        public static readonly string[][] Ids =
        {
            new[] { "cross", "legs", "behind", "inout", "hesi", "spin", "stepback" },
            new[] { "catch", "pullup", "stepback", "fade", "hook" },
            new[] { "layup", "roll", "scoop", "euro", "floater", "power", "one", "two", "hawk", "windmill", "cradle" },
            new[] { "chest", "whip", "bounce", "behind", "nolook", "over" }
        };
        public const int Legs = 1, Behind = 2, Hesi = 4, Spin = 5, Stepback = 6;
        public const int Roll = 1, Scoop = 2, Euro = 3, Floater = 4, Power = 5, OneHand = 6, TwoHand = 7, Hawk = 8, Windmill = 9, Cradle = 10, FinishCount = 11;
        public const int Whip = 1, Bounce = 2, BackPass = 3, NoLook = 4, Over = 5, PassCount = 6;

        // What anybody does, for a player without a style of his own.
        static readonly float[][] plain =
        {
            new[] { 0.36f, 0.16f, 0.06f, 0.1f, 0.2f, 0.1f, 0.02f },
            new[] { 0.4f, 0.3f, 0.1f, 0.1f, 0.1f },
            new[] { 0.3f, 0.12f, 0.05f, 0.08f, 0.08f, 0.1f, 0.12f, 0.12f, 0.02f, 0, 0.01f },
            new[] { 0.5f, 0.15f, 0.2f, 0, 0.02f, 0.13f }
        };

        /// <summary>How often this player goes to a move, as a share of all the moves of its kind.</summary>
        public static float Share(StyleSpec s, int kind, int move)
        {
            var own = kind == Dribble ? s.dribble : kind == Shot ? s.shot : kind == Finish ? s.finish : s.pass;
            return (own != null && own.Length == Ids[kind].Length ? own : plain[kind])[move];
        }
    }

    /// <summary>How often each move was tried and how often it worked, for players to learn from.</summary>
    public sealed class MoveLog
    {
        readonly int[][] tried = new int[4][], worked = new int[4][];

        public MoveLog() { for (int k = 0; k < 4; k++) { tried[k] = new int[Moves.Ids[k].Length]; worked[k] = new int[Moves.Ids[k].Length]; } }

        public void Note(int kind, int move, bool good) { tried[kind][move]++; if (good) worked[kind][move]++; }
        public int Tried(int kind, int move) => tried[kind][move];
        public int Worked(int kind, int move) => worked[kind][move];
        public int Total(int kind) { int n = 0; foreach (int t in tried[kind]) n += t; return n; }
    }
}
