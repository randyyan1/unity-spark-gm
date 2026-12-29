using System;
using System.Numerics;

namespace Bm.Match
{
    // Which recording goes with what the match says he does, and how high and how long he plays it.
    public sealed partial class Performer
    {
        // Every shooter has one jumper of his own and keeps it; everything else changes from play to play.
        static readonly string[] jumpers = { "JumpShot", "SuitJumpShot", "SuitThree", "VideoJumpShot" }, pullups = { "VideoPullUp", "CrossPullup", "DribblePullup" },
            quicks = { "SuitThree", "JumpShot" }, highs = { "SuitJumpShot", "JumpShot", "VideoJumpShot" },
            pushes = { "SetShot", "SuitSetShot" }, frees = { "FreeThrow", "SuitFreeThrow" };
        static readonly string[] layups = { "Layup", "SuitLayup", "VideoLayup", "VideoDriveLayup" }, euros = { "VideoEuroStep", "SuitLayup", "VideoDriveLayup" }, reverses = { "VideoReverseLayup", "VideoDriveLayup", "Layup" },
            floaters = { "VideoRunningHook", "SuitLayup" },
            ones = { "VideoOneHandDunk", "SuitDunk1", "VideoDunk", "SuitLeap" },
            dunks = { "VideoDunk", "SuitDunk1", "SuitDunk2", "TwoFootJump" },
            lobs = { "VideoTipIn", "VideoOneHandDunk", "SuitDunk2", "SuitDunk1", "SuitLeap" };
        static readonly string[] catches = { "CatchFace", "CatchTurn", "CatchStep" }, fakes = { "Fake", "FakeBreakR", "FakeBreakL", "FakeDriveL" };
        static readonly string[] blocks = { "SuitBlock1", "SuitBlock2", "SuitBlock3" }, contests = { "Contest1", "Contest2", "Contest3" }, swipes = { "Swipe1", "Swipe2", "SwipeLow" },
            boards = { "Rebound1", "Rebound2", "Rebound3", "Rebound4" }, tips = { "VideoTipIn", "TipUp" };
        static readonly string[] chestPasses = { "ChestPass", "SuitChestPass", "SuitRunPass" }, overs = { "OverheadPass", "SuitInbound" };

        // The ball from one hand to the other, recorded from right to left, with the event on the floor.
        static readonly string[] crosses = { "SuitCross1", "SuitCross2", "SuitCross3", "SuitCross4", "SuitCross5", "SuitCross6" }, legs = { "SuitLegs1", "SuitLegs2", "SuitLegs3", "SuitLegs4", "SuitLegs5" },
            behinds = { "SuitBehind" }, spins = { "SpinLeft", "SuitSpin1", "SuitSpin2" };

        /// <summary>Part of a longer recording: where it starts, in seconds.</summary>
        readonly struct Mood
        {
            public readonly string Name;
            public readonly float From;
            public Mood(string name, float from) { Name = name; From = from; }
        }
        static readonly Mood[] cheers =
        {
            new Mood("SuitCheer", 0.6f), new Mood("ArmsWide", 1.7f), new Mood("ArmsWide", 3.3f), new Mood("Flex", 1.1f), new Mood("Flex", 2.1f), new Mood("Clap", 0.3f), new Mood("ClapFast", 0), new Mood("Point", 0.2f)
        };
        static readonly Mood[] sulks = { new Mood("Upset", 0.1f), new Mood("HeadDown", 0.1f), new Mood("Shrug", 0), new Mood("HeadDown", 0.5f) };
        static readonly Mood[] protests = { new Mood("Argue1", 0), new Mood("Argue2", 0.9f), new Mood("What", 0.2f), new Mood("Protest", 0), new Mood("Shrug", 0) };
        /// <summary>For Act.Frustrated: annoyed with himself, or with the call.</summary>
        public const int WithHimself = 0, WithTheCall = 1;

        static Clip Pick(MotionLibrary lib, string name, bool mirror) => lib.Named(mirror ? name + "~" : name);
        static int Of(float start, int count) => (int)((uint)(int)(start * 10) * 2654435761u % (uint)count);
        /// <summary>One of several recordings of the same move: a different one from play to play, the same one all through a play.</summary>
        static Clip Pick(MotionLibrary lib, string[] names, float start, bool mirror)
        {
            int idx = Of(start, names.Length);
            for (int k = 0; k < names.Length; k++)
            {
                string n = names[(idx + k) % names.Length];
                if (lib.Has(mirror ? n + "~" : n)) return Pick(lib, n, mirror);
            }
            return Pick(lib, names[0], mirror);
        }
        string Own(string[] names) => names[(int)((uint)(Build + 1) * 2654435761u % 1009u % (uint)names.Length)];

        /// <summary>Times a recording so that he is at the top of the jump as the ball goes down through the rim.</summary>
        static Clip AtRim(Clip c, float release, out float moment)
        {
            moment = release + 0.12f;
            if (c == null) return null;
            int top = Math.Max(0, Math.Min(c.Length - 1, (int)c.Event));
            for (int f = Math.Max(0, top - 20); f < Math.Min(c.Length, top + 21); f++) if (c.Hips[f].Y > c.Hips[top].Y) top = f;
            moment = release + 0.11f + (c.Event - top) / (float)MotionLibrary.Fps;
            return c;
        }

        /// <summary>He is in the air no longer than a jump of the height he takes here lasts.</summary>
        Clip Flown(Clip c, ref float before, ref float after)
        {
            if (c == null || leapt <= 0) return c;
            rate = Math.Max(0.95f, Math.Min(1.3f, MathF.Sqrt(Peak(c) * Scale / leapt)));
            before = 0.72f / rate;
            after = 0.62f / rate;
            return c;
        }

        float rate = 1, hop;
        /// <summary>The captured clip for an action, and the moment in it that must land on the match's own clock.</summary>
        Clip ClipFor(Cue c, out float moment, out float before, out float after, out bool upperOnly)
        {
            rate = 1;
            hop = 0;
            float s = c.ActStart, release = c.ActStart + Math.Max(0.05f, c.ActLength - 0.5f);
            upperOnly = false;
            before = 0.5f;
            after = 0.45f;
            moment = release;
            switch (c.Act)
            {
                case Act.JumpShot: case Act.StepbackShot: case Act.Fade:
                    // A quick release runs the same captured shot faster, a slow one lingers in it.
                    rate = c.Form == "compact" ? 1.3f : c.Form == "drift" ? 1.08f : c.Form == "high" ? 0.92f : c.Form == "push" ? 0.88f : 1;
                    var own = ran && c.Form != "push" && library.Has("VideoPullUp")
                        ? Pick(library, pullups, s, Lefty)
                        : Pick(library, Own(c.Form == "push" ? pushes : c.Form == "compact" ? quicks : c.Form == "high" ? highs : jumpers), Lefty);
                    // He is in the air no longer than the height of this jump takes, and gathers for it before he goes.
                    if (leapt > 0) rate *= Math.Max(0.95f, Math.Min(1.3f, MathF.Sqrt(Peak(own) * Scale / leapt)));
                    before = Math.Min((own.Event - 1) / (float)MotionLibrary.Fps, ran ? 0.5f : 0.8f) / rate;
                    after = Math.Min((own.Length - 2 - own.Event) / (float)MotionLibrary.Fps, 0.85f) / rate;
                    return own;
                case Act.Hook: before = 0.62f; return Flown(Pick(library, "VideoHook", Lefty), ref before, ref after);
                case Act.FreeThrow: moment = s + 0.6f; before = 0.7f; after = 0.9f; return Pick(library, Own(frees), Lefty);
                case Act.Layup when c.How == Moves.Power: before = 0.6f; return Flown(Pick(library, "VideoPowerLayup", Lefty), ref before, ref after);
                case Act.Layup: before = 0.6f; return Flown(Pick(library, layups, s, Lefty), ref before, ref after);
                case Act.Euro: before = 0.6f; return Flown(Pick(library, euros, s, Lefty), ref before, ref after);
                case Act.Reverse: before = 0.6f; return Flown(Pick(library, reverses, s, Lefty), ref before, ref after);
                case Act.Floater: before = 0.6f; return Flown(Pick(library, floaters, s, Lefty), ref before, ref after);
                case Act.DunkOne:
                    before = 0.7f;
                    // Route dunk styles to real aerial dunk clips instead of layups.
                    string oneClip = c.How == Moves.Hawk ? (library.Has("VideoTomahawk") ? "VideoTomahawk" : library.Has("SuitDunk1") ? "SuitDunk1" : null)
                        : c.How == Moves.Windmill ? (library.Has("VideoWindmill") ? "VideoWindmill" : library.Has("SuitLeap") ? "SuitLeap" : null)
                        : c.How == Moves.Cradle && library.Has("VideoDunk") ? "VideoDunk"
                        : null;
                    return AtRim(oneClip != null ? Pick(library, oneClip, Lefty) : Pick(library, ones, s, Lefty), release, out moment);
                case Act.DunkTwo: before = 0.72f; return AtRim(Pick(library, dunks, s, Lefty), release, out moment);
                case Act.AlleyOop: before = 0.55f; after = 0.65f; return AtRim(Pick(library, lobs, s, Lefty), s + 0.08f, out moment);
                case Act.Catch:
                    if (!library.Has("CatchFace")) { moment = s; return null; }
                    moment = s + Math.Min(0.35f, c.ActLength * 0.55f);
                    before = 0.35f; after = 0.32f;
                    upperOnly = ran;
                    return Pick(library, ran ? "CatchStep" : catches[Of(s, catches.Length)], Lefty);
                case Act.Hesitation:
                    if (!library.Has("Fake")) { moment = s; return null; }
                    moment = s + c.ActLength * 0.45f; before = 0.3f; after = 0.35f; upperOnly = ran;
                    return Pick(library, fakes, s, Lefty != (c.Hand > 0));
                case Act.Block: moment = c.Meet > 0 ? c.Meet : s + c.ActLength * 0.55f; before = 0.4f; after = 0.65f; return Pick(library, blocks, s, Lefty);
                case Act.Contest:
                    moment = c.Meet > 0 ? c.Meet : s + c.ActLength * 0.5f; before = 0.4f; after = 0.45f; upperOnly = ran && c.Meet <= 0;
                    return Pick(library, contests, s, Lefty);
                case Act.Reach:
                    moment = s + c.ActLength * 0.5f; before = 0.45f; after = 0.45f; upperOnly = ran;
                    return Pick(library, swipes, s, Lefty);
                case Act.Rebound:
                    // Down into the knees first, as high as the ball needs and no longer in the air than that takes, and both feet under him before he goes.
                    var up = Pick(library, boards, s, Lefty);
                    if (leapt > 0) rate = Math.Max(0.9f, Math.Min(1.35f, MathF.Sqrt(Peak(up) * Scale / leapt)));
                    moment = s + c.ActLength * 0.55f; before = 0.62f / rate; after = 0.8f / rate;
                    return up;
                case Act.Tip: moment = s + c.ActLength * 0.55f; before = 0.4f; after = 0.5f; return Pick(library, tips, s, Lefty);
                case Act.Pass when c.How == Moves.BackPass: moment = s; before = 0.3f; after = 0.3f; upperOnly = true; return Pick(library, "SuitBackPass", Lefty);
                case Act.Pass when c.How == Moves.Whip: moment = s; return null;
                case Act.LobPass: case Act.Pass when c.How == Moves.Over: moment = s; before = 0.3f; after = 0.25f; upperOnly = true; return Pick(library, overs, s, Lefty);
                case Act.Pass: moment = s; before = 0.28f; after = 0.22f; upperOnly = true; return Pick(library, chestPasses, s, Lefty);
                case Act.Spin: moment = s + 0.3f; before = 0.35f; after = 0.45f; return Pick(library, spins, s, Lefty != (c.Hand > 0));
                case Act.Crossover: case Act.BetweenLegs: case Act.BehindBack:
                    // The ball leaves the hand of the recording and lands when the match's ball does. On the run his legs keep running.
                    rate = Math.Max(1, Math.Min(1.4f, 0.58f / Math.Max(0.1f, c.ActLength)));
                    moment = s + c.ActLength * Stage.FloorAt(c.Act); before = 0.42f / rate; after = 0.46f / rate; upperOnly = ran;
                    return Pick(library, c.Act == Act.Crossover ? crosses : c.Act == Act.BetweenLegs ? legs : behinds, s, Lefty != (c.Hand > 0));
                case Act.Stepback: moment = s + 0.16f; before = 0.2f; after = 0.3f; hop = 0.12f; rate = 1.5f; return Pick(library, "HopBack", Lefty);
                case Act.Fall:
                    // He sits down hard and lies there a moment, then rolls over and pushes himself up. With little time he is quicker about it.
                    float stay = Math.Max(0.8f, c.ActLength - 1.25f), pace = c.ActLength < 1.8f ? 1.9f : 1.5f;
                    if (c.Now < s + stay) { rate = 1.15f; moment = s + 0.5f; before = 0.5f; after = stay - 0.5f; return Pick(library, "FallBack", Lefty); }
                    rate = pace; moment = s + stay + 1 / pace; before = 1 / pace; after = 1.05f / pace;
                    return Pick(library, "GetUp", Lefty);
                case Act.Stumble:
                    moment = s + 0.32f; before = 0.32f; after = Math.Max(0.5f, c.ActLength - 0.2f);
                    return Pick(library, ran ? "StumbleAhead" : "StumbleBack", Lefty);
                case Act.Celebrate: return Feel(c, cheers, out moment, out before, out after, out upperOnly);
                case Act.Frustrated: return Feel(c, c.How == WithTheCall ? protests : sulks, out moment, out before, out after, out upperOnly);
                case Act.Point:
                    moment = s + 0.45f; before = 0.45f; after = Math.Max(0.4f, c.ActLength - 0.4f); upperOnly = ran;
                    return Pick(library, "Point", Lefty);
                default: moment = s; return null;
            }
        }

        /// <summary>What he thinks of it: with his whole body when he stands, with arms and shoulders when he is on his way back.</summary>
        Clip Feel(Cue c, Mood[] moods, out float moment, out float before, out float after, out bool upperOnly)
        {
            var m = moods[Of(c.ActStart, moods.Length)];
            var clip = Pick(library, m.Name, Lefty);
            moment = c.ActStart + (float)clip.Event / MotionLibrary.Fps - m.From;
            before = moment - c.ActStart + 0.02f;
            after = Math.Min(c.ActStart + c.ActLength + 0.2f, moment + (clip.Length - 2f - clip.Event) / MotionLibrary.Fps) - moment;
            upperOnly = ran;
            return clip;
        }

        /// <summary>
        /// How high the hips have to rise in this jump, in metres. The recording is played that high instead of as high as the
        /// man in it jumped. Asked for every frame while he is on his way up, and kept until he is down.
        /// </summary>
        public float Leap;
        float leapt, begun = -99;
        bool ran, aloft;
        Cue kept;

        /// <summary>
        /// The recording that plays now. The match lets go of a man when his act is over; the body still has to come down,
        /// take the landing in the knees or get up from the floor, unless he has to be somewhere else in a hurry.
        /// </summary>
        Clip Acting(ref Cue c, out float into, out float before, out float after, out bool upper)
        {
            float speed = c.Speed.Length();
            if (c.Act != Act.None && c.ActStart != begun)
            {
                bool same = c.Act == kept.Act && Math.Abs(c.ActStart - begun) < 0.05f;
                begun = c.ActStart;
                if (!same) { ran = speed > 1.8f; leapt = 0; }
            }
            if (Leap > 0) leapt = Leap;
            Leap = 0;
            var clip = ClipFor(c, out float moment, out before, out after, out upper);
            into = c.Now - moment;
            if (clip != null && into > -before && into < after)
            {
                if (!upper) kept = c;
                return clip;
            }
            if (kept.Act == Act.None || kept.Act == c.Act && kept.ActStart == c.ActStart) return null;
            var last = c;
            last.Act = kept.Act; last.How = kept.How; last.ActStart = kept.ActStart; last.ActLength = kept.ActLength; last.Hand = kept.Hand; last.Meet = kept.Meet;
            bool was = ran;
            ran = false;
            clip = ClipFor(last, out moment, out before, out after, out upper);
            ran = was;
            into = c.Now - moment;
            if (clip != null && !upper && into > -before && into < after && (aloft || last.Act == Act.Fall || speed < 1.6f && Vector2.Distance(c.Ahead2, c.At) < 0.7f)) { c = last; return clip; }
            kept = default;
            aloft = false;
            return null;
        }

        /// <summary>How much of a move with the ball comes from a recording, 0 to 1: the rest is made up for him.</summary>
        public float Recorded { get; private set; }

        /// <summary>The recording his body follows, for tests.</summary>
        public string Showing => source?.Name;

        /// <summary>How far the hips rise in a recorded jump, for a man of the base height.</summary>
        float Peak(Clip c)
        {
            if (c.Top < 0)
            {
                c.Top = 0;
                for (int f = Math.Max(0, c.Event - 15); f < Math.Min(c.Length, c.Event + 15); f++) c.Top = Math.Max(c.Top, c.Hips[f].Y - rest[0].Y);
            }
            return c.Top;
        }

        /// <summary>How far into a recorded jump he is down again, and how much deeper the knees should give there than they did in the recording.</summary>
        static void Lands(Clip c, float stands)
        {
            int f = c.Event;
            while (f < c.Length - 1 && c.Hips[f].Y > stands + 0.02f) f++;
            float low = 9;
            for (int k = f; k < Math.Min(c.Length, f + 9); k++) low = Math.Min(low, c.Hips[k].Y);
            c.Down = f;
            c.Stiff = Math.Max(0, Math.Min(0.13f, 0.14f - (stands - low)));
        }

        void Rise(Clip c, float want, float f)
        {
            // Not everybody who was recorded took the landing in his knees.
            if (want > 0.2f)
            {
                if (c.Down < 0) Lands(c, rest[0].Y);
                float since = (f - c.Down) / MotionLibrary.Fps;
                Pose.Hips.Y -= c.Stiff * (since < 0.12f ? Smooth((since + 0.05f) / 0.17f) : 1 - Smooth((since - 0.12f) / 0.34f));
            }
            float over = Pose.Hips.Y - rest[0].Y, peak = Peak(c);
            aloft = over > 0.08f;
            if (want > 0 && over > 0 && peak > 0.05f) Pose.Hips.Y = rest[0].Y + over * want / Scale / peak;
        }
    }
}
