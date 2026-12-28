using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// How players come off the bench, greet each other and show off before the tip. All of it is recorded from real people;
    /// this picks who does what and says where each recording is any use. Only what a professional would do in front of
    /// a full house is on the list: the recordings also hold skips and party dances, and those looked silly.
    /// </summary>
    public static class Greetings
    {
        static readonly string[] runs = { "RunSprint", "RunProud", "RunCool", "RunJoy2", "RunHappy", "RunLeap" };
        static readonly string[] greets = { "HighFive", "FiveRunning", "Shake", "LowFive", "FiveAround", "ShakeWalkUp", "SlapBack" };
        static readonly string[] dances = { "Flex", "ArmsWide", "Archer", "Shadowbox", "ChestBeat", "DanceTwist", "JumpTwist", "PartyCharleston", "PartyHappy", "PartyJoy", "PartyLindy" };

        /// <summary>What the man called up as number `turn` does. A club has its own order, so nobody repeats the one before him.</summary>
        public static (string run, string greet, string dance) Of(int club, int turn) =>
            (runs[(club % runs.Length + turn) % runs.Length], greets[(club / 7 % greets.Length + turn * 2) % greets.Length], dances[(club / 3 % dances.Length + turn) % dances.Length]);

        /// <summary>
        /// Everybody who was recorded running stops at the end of the room and turns round. This is how long he runs before that,
        /// and how far it takes him.
        /// </summary>
        public static float Usable(MotionLibrary lib, string run, float scale, out float far)
        {
            float seconds = lib.Seconds(run), t = seconds * 0.4f;
            while (t < seconds)
            {
                lib.Where(run, t, Vector2.Zero, 0, 1, false, out float turned);
                if (MathF.Abs(turned) > 0.45f) break;
                t += 0.05f;
            }
            // He slows down before he turns.
            t -= 0.15f;
            far = lib.Where(run, t, Vector2.Zero, 0, scale, false, out _).Y;
            return t;
        }

        /// <summary>A hand measured from the chest: right, up and ahead, whichever hand he shoots with.</summary>
        public static void Hand(Performer p, bool right, float x, float y, float z, float w = 1) => p.ReachFrom(right != p.Lefty, new Vector3(p.Lefty ? -x : x, y, z), w);
        public static void Shape(Performer p, bool right, HandShape s) => p.Shape(right != p.Lefty, s);
    }
}
