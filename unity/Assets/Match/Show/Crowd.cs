using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>How the building behaves this moment. Values run 0 to 1 unless they say otherwise. Shaders and speakers read them.</summary>
    public struct Mood
    {
        public float Stand;     // share of fans on their feet, whatever the excitement
        public float Towels;    // share holding a towel up
        public float Spin;      // 0 towels held still, 1 waved side to side, 2 helicoptered over the head
        public float Empty;     // share of seats empty: not in yet, or gone home
        public float Phones;    // share with a phone light on
        public float Lights;    // house lights over the stands: 1 full, about 0.1 for the lights-out intros
        public float Spots;     // spotlights sweeping the stands
        public float Noise;     // how loud the building is
        public float Chant;     // how strongly a chant is going, in time with the beat
        public float Boo;
        public float Distract;  // the end where an away shooter is at the line, -1 or 1; 0 for none

        public static Mood Lerp(Mood a, Mood b, float k, float slow)
        {
            float L(float x, float y, float s = 1) => x + (y - x) * Math.Min(1, k * s);
            return new Mood
            {
                Stand = L(a.Stand, b.Stand, 1.6f), Towels = L(a.Towels, b.Towels, 1.4f), Spin = L(a.Spin, b.Spin, 2f), Empty = L(a.Empty, b.Empty, slow),
                Phones = L(a.Phones, b.Phones), Lights = L(a.Lights, b.Lights, 2.5f), Spots = L(a.Spots, b.Spots, 2.5f), Noise = L(a.Noise, b.Noise, 1.3f),
                Chant = L(a.Chant, b.Chant), Boo = L(a.Boo, b.Boo), Distract = b.Distract
            };
        }
    }

    /// <summary>
    /// The home crowd as a set of contexts, like a real NBA building. The night sets the base (a regular Tuesday, opening night,
    /// a rivalry, the playoffs with matching shirts and a towel on every seat, the Finals). Before the tip the crowd follows the
    /// intro: doors open, anthem, visitors booed, lights out and phones up for the home starters, everyone standing for the tip.
    /// During the game it reads the score and the clock: runs, defence chants, free-throw distraction behind the basket, clutch
    /// time with every towel spinning, comebacks, record watch and the standing ovation, blowouts that send people to the exits.
    /// Plain C#, so the checks run without Unity.
    /// </summary>
    public sealed class Crowd
    {
        public static readonly string[] PregameSteps = { "arrival", "welcome", "anthem", "visitors", "callout", "starter", "tip" };

        public readonly OccasionSpec Occasion;
        public Mood Now, Target;
        public readonly Vector3 Shirt, Towel;   // the giveaway shirt and towel
        public readonly float Uniform;          // share of the crowd wearing the giveaway shirt
        public readonly float TowelShare;       // share who have a towel at all
        public string Scene { get; private set; } = "arrival";
        public string Label { get; private set; } = "Doors open";
        public string ChantText { get; private set; } = "";
        /// <summary>Points each home player has tonight, as the crowd has seen them.</summary>
        public int PointsOf(string id) => homePoints.TryGetValue(id ?? "", out int p) ? p : 0;
        public readonly List<string> Contexts = new List<string>();
        public readonly bool Playoffs, Finals, Elimination, Closeout;

        readonly string homeChant;
        readonly float baseNoise;
        readonly Dictionary<string, WatchSpec> watch = new Dictionary<string, WatchSpec>();
        readonly HashSet<string> celebrated = new HashSet<string>();
        readonly Dictionary<string, int> homePoints = new Dictionary<string, int>();
        float sceneTime, ovation, eruption, leaving, lastHomeScoreClock = 99;
        int homeRun, awayRun, lastHome, lastAway, worstDeficit, lastHomeScoreQ;
        string ovationFor = "", watching = "";
        bool live;

        public Crowd(MatchSpec spec)
        {
            Occasion = spec.occasion ?? new OccasionSpec();
            var home = spec.teams[0];
            string kind = (Occasion.kind ?? "regular").ToLowerInvariant();
            Finals = kind == "finals";
            Playoffs = Finals || kind == "playoffs";
            Elimination = Playoffs && Occasion.awayWins >= 3;
            Closeout = Playoffs && Occasion.homeWins >= 3;
            bool opener = kind == "opener", playin = kind == "playin", cup = kind == "cup", pre = kind == "preseason";

            baseNoise = pre ? 0.22f : Finals ? 0.66f : Playoffs ? 0.56f + 0.02f * Math.Min(Occasion.game, 7) : playin ? 0.5f : opener ? 0.46f : cup ? 0.42f : 0.32f;
            if (Occasion.rivalry) baseNoise += 0.07f;
            if (Occasion.homeStreak >= 5) baseNoise += 0.05f;
            if (Occasion.homeStreak <= -5) baseNoise -= 0.06f;
            if (Elimination || Closeout) baseNoise += 0.05f;

            Vector3 primary = Shape.Rgb(home.primary), secondary = Shape.Rgb(home.secondary);
            bool giveaway = !string.IsNullOrEmpty(Occasion.giveaway);
            Shirt = giveaway ? Shape.Rgb(Occasion.giveaway) : primary;
            Towel = !string.IsNullOrEmpty(Occasion.towel) ? Shape.Rgb(Occasion.towel) : Shape.Light(primary) > 0.6f ? primary : secondary;
            // Playoff nights hand a shirt and a towel to every seat, so the whole bowl turns one colour.
            Uniform = !giveaway ? 0 : Finals ? 0.96f : Playoffs ? 0.92f : playin ? 0.8f : opener ? 0.72f : 0.5f;
            TowelShare = !string.IsNullOrEmpty(Occasion.towel) || Playoffs ? 0.95f : playin ? 0.6f : 0.12f;
            string nick = (home.name ?? "").Trim();
            int space = nick.LastIndexOf(' ');
            homeChant = !string.IsNullOrEmpty(Occasion.chant) ? Occasion.chant : "LET'S GO " + (space >= 0 ? nick.Substring(space + 1) : nick).ToUpperInvariant();
            foreach (var w in Occasion.watch ?? new WatchSpec[0]) if (!string.IsNullOrEmpty(w.playerId)) watch[w.playerId] = w;
            Now = Target = Aim(0, 12 * 60, 0, 0, Phase.Tip, 0, 0, false, false, false);
            Now.Empty = 0.45f;
            if (kind == "practice") Now = Target;
        }

        // ---- what the app and the show tell the crowd -------------------------------------

        /// <summary>A step of the pregame show: arrival, welcome, anthem, visitors, callout, starter or tip.</summary>
        public void Pregame(string step)
        {
            step = (step ?? "").ToLowerInvariant();
            if (Array.IndexOf(PregameSteps, step) < 0 || live) return;
            if (step == "starter" && Scene == "starter") { eruption = Math.Max(eruption, 0.5f); return; }
            Scene = step;
            sceneTime = 0;
        }

        /// <summary>The ball is up: the pregame is over whatever step it was on.</summary>
        public void Tip()
        {
            if (live || Scene == "tip") return;
            Scene = "tip";
            sceneTime = 0;
        }

        /// <summary>A basket worth made points. Side 0 is the home team.</summary>
        public void Scored(int side, int made, string playerId, int q, float clock)
        {
            if (side < 0 || made <= 0) return;
            if (!live) { live = true; Scene = "live"; }
            if (side == 0)
            {
                homeRun += made;
                awayRun = 0;
                lastHomeScoreClock = clock;
                lastHomeScoreQ = q;
                eruption = Math.Max(eruption, made >= 3 ? 0.6f : 0.35f);
                if (!string.IsNullOrEmpty(playerId))
                {
                    homePoints.TryGetValue(playerId, out int before);
                    homePoints[playerId] = before + made;
                    Milestones(playerId, before, before + made);
                }
            }
            else
            {
                awayRun += made;
                homeRun = 0;
            }
        }

        void Milestones(string id, int before, int after)
        {
            if (string.IsNullOrEmpty(id)) return;
            void Hit(string key, int mark)
            {
                if (mark <= 0 || before >= mark || after < mark || !celebrated.Add(id + key)) return;
                ovation = 11;
                ovationFor = key;
            }
            if (watch.TryGetValue(id, out var w))
            {
                if (w.careerHigh >= 20) Hit("career high", w.careerHigh + 1);
                if (w.teamRecord >= 40) Hit("franchise record", w.teamRecord + 1);
                if (w.milestone > 0) Hit($"{w.milestone:N0} career points", w.milestone - w.careerPoints);
            }
            Hit("40 points", 40);
            Hit("50 points", 50);
            Hit("60 points", 60);
        }

        /// <summary>The next mark a home player is close to, for the record-watch chant.</summary>
        static int NextMark(WatchSpec w, int points)
        {
            int best = int.MaxValue;
            void Try(int m) { if (m > points && m < best) best = m; }
            if (w != null)
            {
                if (w.careerHigh >= 20) Try(w.careerHigh + 1);
                if (w.teamRecord >= 40) Try(w.teamRecord + 1);
                if (w.milestone > 0) Try(w.milestone - w.careerPoints);
            }
            Try(40); Try(50); Try(60);
            return best;
        }

        // ---- every frame --------------------------------------------------------------------

        /// <summary>Moves the crowd toward what this moment calls for. attackEnd is the basket the offence shoots at (+1 or -1).</summary>
        public void Update(float real, int q, float clock, int home, int away, Phase phase, int offense, float attackEnd, bool started, bool atBreak, bool over)
        {
            sceneTime += real;
            ovation = Math.Max(0, ovation - real);
            eruption = Math.Max(0, eruption - real * 0.4f);
            if (home != lastHome || away != lastAway)
            {
                // Scores that come in without a Scored call (a skip ahead) still count toward runs.
                if (home > lastHome && away == lastAway && !live) live = true;
                lastHome = home;
                lastAway = away;
            }
            worstDeficit = Math.Max(worstDeficit, away - home);
            if (started && !live && Scene != "tip" && Scene != "live") Tip();
            if (over || (q >= 4 && home - away <= -18) || (q == 3 && home - away <= -25)) leaving += real; else leaving = Math.Max(0, leaving - real * 0.5f);
            watching = "";
            foreach (var kv in homePoints)
            {
                if (kv.Value < 25) continue;
                watch.TryGetValue(kv.Key, out var w);
                if (NextMark(w, kv.Value) - kv.Value <= 4) { watching = kv.Key; break; }
            }
            Target = Aim(q, clock, home, away, phase, offense, attackEnd, started, atBreak, over);
            float k = 1 - MathF.Exp(-real * 1.2f);
            Now = Mood.Lerp(Now, Target, k, Scene == "arrival" ? 1 : 0.2f);
        }

        Mood Aim(int q, float clock, int home, int away, Phase phase, int offense, float attackEnd, bool started, bool atBreak, bool over)
        {
            Contexts.Clear();
            // Nobody is let in to a practice: every seat empty, not a sound from the stands.
            if (Occasion.kind == "practice") { ChantText = Label = ""; return new Mood { Lights = 1, Noise = -0.2f, Empty = 4 }; }
            string chant = "";
            var t = new Mood { Lights = 1, Noise = baseNoise, Empty = 0.03f };
            if (Finals) Contexts.Add("NBA Finals");
            else if (Playoffs) Contexts.Add(Elimination && Closeout ? "Game 7" : Elimination ? "Elimination game" : Closeout ? "Closeout game" : "Playoffs");
            if (Uniform > 0.85f) Contexts.Add("Matching shirts and towels");
            if (Occasion.rivalry) Contexts.Add("Rivalry night");
            if ((Occasion.kind ?? "") == "opener") Contexts.Add("Opening night");

            if (!live && Scene != "live")
            {
                Before(ref t, ref chant);
            }
            else
            {
                During(ref t, ref chant, q, clock, home - away, phase, offense, attackEnd, atBreak, over);
            }
            ChantText = chant;
            Label = Contexts.Count > 0 ? Contexts[Contexts.Count - 1] : "";
            return t;
        }

        void Before(ref Mood t, ref string chant)
        {
            float towels = TowelShare;
            switch (Scene)
            {
                case "arrival":
                case "welcome":
                    // People are still finding their seats.
                    t.Empty = Math.Max(0.04f, 0.42f - sceneTime * 0.012f);
                    t.Noise = baseNoise * 0.7f;
                    Contexts.Add("Doors open");
                    break;
                case "anthem":
                    t.Stand = 1; t.Noise = 0.04f; t.Lights = 0.5f; t.Spots = 0.25f; t.Empty = 0.03f;
                    Contexts.Add("Anthem: everyone standing, quiet");
                    break;
                case "visitors":
                    t.Stand = 0.15f; t.Boo = Occasion.rivalry ? 0.9f : 0.55f; t.Noise = 0.42f; t.Lights = 0.3f; t.Spots = 0.4f;
                    Contexts.Add("Visitors announced");
                    break;
                case "callout":
                case "starter":
                    t.Stand = 1; t.Lights = 0.08f; t.Phones = 0.8f; t.Spots = 1; t.Noise = 0.92f + eruption * 0.1f;
                    t.Towels = towels; t.Spin = 1;
                    Contexts.Add("Lights out: home starters");
                    break;
                default:
                    // The tip: on their feet until the first basket, all of them in the playoffs.
                    t.Stand = Playoffs ? 1 : 0.65f; t.Noise = Math.Max(0.7f, baseNoise + 0.25f); t.Towels = towels * 0.8f; t.Spin = 1;
                    Contexts.Add(Playoffs ? "Tip-off: standing till the first basket" : "Tip-off");
                    break;
            }
        }

        static void Up(ref Mood t, float stand, float noise) { t.Stand = Math.Max(t.Stand, stand); t.Noise = Math.Max(t.Noise, noise); }

        void During(ref Mood t, ref string chant, int q, float clock, int margin, Phase phase, int offense, float attackEnd, bool atBreak, bool over)
        {
            bool late = q >= 4, overtime = q >= 5, close = Math.Abs(margin) <= 5;
            bool clutch = (late && clock <= 120 && close) || (overtime && Math.Abs(margin) <= 6);
            float share = TowelShare;

            t.Noise += eruption * 0.35f;
            t.Stand = Math.Max(t.Stand, eruption * 0.5f);

            if (over)
            {
                if (margin > 0)
                {
                    bool buzzer = lastHomeScoreQ >= 4 && lastHomeScoreClock <= 2.5f && margin <= 3;
                    t.Stand = 1; t.Noise = 1; t.Towels = share; t.Spin = Playoffs ? 2 : 1; t.Phones = 0.35f;
                    Contexts.Add(buzzer ? "Buzzer beater: the building erupts" : Closeout ? "Series won: everyone on their feet" : "Home win");
                }
                else
                {
                    t.Noise = 0.08f; t.Boo = margin <= -15 ? 0.3f : 0;
                    t.Empty = Math.Min(0.85f, 0.15f + leaving * 0.05f);
                    Contexts.Add("Fans filing out");
                }
                return;
            }
            if (atBreak)
            {
                t.Noise = baseNoise * 0.9f; t.Stand = 0;
                Contexts.Add("Timeout: music and the dance cam");
                return;
            }

            if (homeRun >= 8)
            {
                Up(ref t, 0.55f, 0.86f); t.Towels = Math.Max(t.Towels, share * 0.6f); t.Spin = Math.Max(t.Spin, 1);
                t.Chant = 0.7f; chant = homeChant;
                Contexts.Add($"{homeRun}-0 home run");
            }
            if (awayRun >= 8)
            {
                t.Noise = Math.Min(t.Noise, 0.18f); t.Stand = 0;
                Contexts.Add("Away run: the building goes quiet");
            }
            // Defence chants come and go in waves of about forty seconds, and never stop in clutch time.
            bool wave = ((int)(clock / 40) & 1) == 0 || clutch;
            if (offense == 1 && phase == Phase.Live && wave && ((late && Math.Abs(margin) <= 8) || (Playoffs && q >= 3 && Math.Abs(margin) <= 8) || homeRun >= 6))
            {
                t.Chant = Math.Max(t.Chant, 0.8f); chant = "DE-FENSE";
                if (late) Up(ref t, 0.35f, 0.7f);
                Contexts.Add("Defense chant");
            }
            if (phase == Phase.FreeThrows && offense == 1)
            {
                t.Distract = attackEnd; t.Noise = Math.Max(t.Noise, 0.6f); t.Chant = 0;
                Contexts.Add("Free throw: fans behind the basket waving");
            }
            if (worstDeficit >= 12 && margin >= -4 && q >= 3)
            {
                Up(ref t, 0.8f, 1); t.Towels = Math.Max(t.Towels, share * 0.6f); t.Spin = Math.Max(t.Spin, 1);
                Contexts.Add("Comeback: the crowd senses it");
            }
            if (clutch)
            {
                // Everyone up; with a towel on every seat, every towel spinning.
                Up(ref t, 1, 0.96f); t.Towels = Math.Max(t.Towels, Playoffs ? share : share * 0.8f); t.Spin = Playoffs || Elimination ? 2 : 1;
                Contexts.Add(overtime ? "Overtime: nobody sits" : Playoffs ? "Clutch time: towels spinning" : "Clutch time: everyone standing");
            }
            if (late && margin >= 20)
            {
                if (Closeout && clock <= 180) { Up(ref t, 0.9f, 0.9f); t.Towels = share; t.Spin = 1; Contexts.Add("Closing out the series"); }
                else
                {
                    t.Stand = Math.Min(t.Stand, 0.05f); t.Noise = Math.Min(t.Noise, 0.42f);
                    t.Empty = Playoffs ? 0.04f : 0.03f + 0.1f * Math.Clamp(1 - clock / 480f, 0, 1);
                    Contexts.Add("Blowout: some leave early for the traffic");
                }
            }
            if ((late && margin <= -18) || (q == 3 && margin <= -25))
            {
                float most = Finals ? 0.18f : Playoffs ? 0.25f : 0.45f;
                t.Empty = Math.Max(t.Empty, Math.Min(most, 0.05f + leaving * 0.004f));
                t.Noise = Math.Min(t.Noise, 0.15f); t.Boo = 0.35f; t.Stand = 0; t.Chant = 0; chant = "";
                Contexts.Add("Heading for the exits");
            }
            if (watching != "")
            {
                t.Chant = Math.Max(t.Chant, 0.75f); chant = "M-V-P";
                Up(ref t, 0.4f, 0.8f);
                Contexts.Add("Record watch: M-V-P chant");
            }
            if (ovation > 0)
            {
                Up(ref t, 1, 1); t.Phones = 0.5f; t.Towels = Math.Max(t.Towels, share * 0.7f); t.Spin = Math.Max(t.Spin, 1);
                Contexts.Add($"Standing ovation: {ovationFor}");
            }
            t.Noise = Math.Min(1.1f, t.Noise);
        }
    }
}
