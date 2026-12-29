using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    public enum Sound { Bounce, Swish, Rim, Whistle, Buzzer, Cheer, Groan, Squeak, Thud }
    public sealed class Pop { public string Text; public Agent Who; public float Start; public bool Bad; }

    /// <summary>
    /// The whole televised match: it runs the engine a moment ahead, plays its tape through bodies and cameras,
    /// and stages replays and timeouts. A renderer draws what is here; the coach's screen talks to it in JSON.
    /// </summary>
    public sealed class Show
    {
        const float Ahead = 0.85f, Tick = 0.1f;
        public readonly MatchSim Sim;
        public readonly Tape Tape = new Tape();
        public readonly Stage Stage;
        public readonly Sideline Sideline;
        public readonly Huddle Huddle;
        public readonly Officials Officials;
        public readonly Intro Intro;
        public readonly Speech Speech;
        public readonly Stands Stands;
        public readonly Cutscenes Cutscenes;
        /// <summary>The mascot and the dancers. Nobody at practice, or when their files are not there.</summary>
        public readonly Spirit Spirit;
        /// <summary>Set when this is a practice; it then runs everything.</summary>
        public readonly PracticeScene Practice;
        /// <summary>Set when this is a film session; it then runs everything.</summary>
        public readonly FilmScene Film;
        /// <summary>The room the picture is in, or null out on the court.</summary>
        public Shape Indoors => Speech.Active ? Speech.Room.Set : Film != null && Film.Inside ? Film.Room.Set : null;
        /// <summary>How far the club's logo reaches over that room's carpet.</summary>
        public float RoomLogo => Speech.Active && !Speech.Room.Visitors ? LockerRoom.Logo : 0;
        public float RoomLight => Film != null ? Film.Light : Speech.Light;
        public readonly Net[] Nets;
        public readonly Arena Arena;
        public readonly Crowd Crowd;
        public readonly Eye Eye = new Eye();
        public readonly Operator Camera = new Operator();
        public readonly List<Actor> Actors = new List<Actor>();
        public readonly Queue<string> Outbox = new Queue<string>();
        public readonly List<Sound> Sounds = new List<Sound>();
        public readonly List<Pop> Pops = new List<Pop>();
        /// <summary>Things made fresh for this frame: solid ones, lettering on them, and smoke or light in the air.</summary>
        public readonly Shape Props = new Shape(), Ink = new Shape();
        /// <summary>The mascot's flag, when he has it out.</summary>
        public readonly Shape Cloth = new Shape();
        public readonly List<(Vector3 at, float size, Vector4 col)> Haze = new List<(Vector3, float, Vector4)>();

        readonly Letters letters;
        readonly Skeleton body;
        readonly Dictionary<Agent, Actor> cast = new Dictionary<Agent, Actor>();
        readonly Queue<(float time, string json)> later = new Queue<(float, string)>();
        int events, shots, decisions, seenMoments, seenEvents;
        readonly Queue<(float time, MatchEvent e)> news = new Queue<(float, MatchEvent)>();
        readonly Queue<(float time, BadgeMoment b)> badges = new Queue<(float, BadgeMoment)>();

        public float Play, Speed = 1, Excitement = 0.25f, Clock;
        public bool Paused, Started, KeyMoments, Replays = true, InReplay;
        public bool AtBreak { get; private set; }
        public bool Over { get; private set; }
        /// <summary>Whether anybody sits in the stands. Off while the crowd waits for its turn to be made better; "fans" turns it on.</summary>
        public bool Fans;
        public float Fade;                  // 1 is black: dips between scenes
        string replayName = "";
        int moments;                        // how many have been shown
        float replayFrom = -1, replayTo, replayT, replayAt = -99, lastReplay = -99, keyUntil = -1, hudAt, stateAt = -9, squeakAt;
        int replayAngle, lastPhase = -1;
        string crowdSaid = "";
        Agent replayHero;

        public Show(MatchSpec spec, BodyData data, MotionLibrary library, Letters letters, byte[] mascot = null, byte[] squad = null)
        {
            this.letters = letters;
            body = data.Skeleton;
            body.People?.Reset();
            Sim = new MatchSim(spec);
            Stage = new Stage(library, body);
            Nets = Array.ConvertAll(Stage.Hoops, h => new Net(h));
            Arena = new Arena(spec, letters);
            Crowd = new Crowd(spec);
            Sideline = new Sideline(Sim, library, body, ActorOf);
            Huddle = new Huddle(Sim, Sideline.Coaches[Math.Max(0, Sim.UserSide)], ActorOf);
            Officials = new Officials(library, body, spec.teams[0].shortName.Length + spec.teams[1].shortName.Length * 3);
            Intro = new Intro(this, library, body);
            Speech = new Speech(this, library, letters, body);
            Stands = new Stands(this, library, body, letters);
            Cutscenes = new Cutscenes(this);
            if (mascot != null && squad != null && !PracticeScene.Wanted(spec) && !FilmScene.Wanted(spec)) Spirit = new Spirit(this, library, body, letters, mascot, squad);
            Camera.View = Views.Broadcast;
            Tape.Record(Sim);
            // The coach's screen gets its first picture of the teams before the tip.
            Post(true);
            Pump(3);
            Play = Tape.Start + 0.05f;
            if (PracticeScene.Wanted(spec)) Practice = new PracticeScene(this, spec, body);
            else if (FilmScene.Wanted(spec)) Film = new FilmScene(this, spec, letters, library, body);
        }

        public Actor ActorOf(Agent a)
        {
            if (cast.TryGetValue(a, out var c)) return c;
            var p = Stage.For(a);
            c = new Actor { Body = p, Player = a, Name = a.Last, Outfit = Outfit.For(a.Spec, a.Team.Spec, a.Team.Index == 0, p.Build, letters).As(body.People?.At(p.Build)) };
            cast[a] = c;
            return c;
        }

        // ---- running the engine ahead of the picture ---------------------------

        void Pump(float ahead)
        {
            while (Tape.End < Play + ahead && Sim.Phase != Phase.Break && Sim.Phase != Phase.Over) StepSim();
        }

        void StepSim()
        {
            Sim.ServeTimeout();
            if (Sim.Phase == Phase.Break) { Tape.Record(Sim); Post(true); return; }
            Sim.Step(Tick);
            Tape.Record(Sim);
            for (; seenEvents < Sim.Events.Count; seenEvents++) news.Enqueue((Sim.Time, Sim.Events[seenEvents]));
            for (; seenMoments < Sim.BadgeMoments.Count; seenMoments++) badges.Enqueue((Sim.Time, Sim.BadgeMoments[seenMoments]));
            Post(Sim.Phase == Phase.Break || Sim.Phase == Phase.Over);
        }

        /// <summary>Queues a picture of the match for the coach's screen, to be handed over when the camera gets there.</summary>
        void Post(bool now)
        {
            if (!now && Sim.Time - stateAt < 0.5f && events == Sim.Events.Count) return;
            stateAt = Sim.Time;
            later.Enqueue((Sim.Time, Json.State(Sim, ref events, ref shots, ref decisions)));
        }

        /// <summary>Runs on, unseen, to the next play worth watching.</summary>
        void SeekMoment()
        {
            float from = Play;
            int trip = Sim.Trip;
            bool clutch = Sim.Highlight == "Clutch time";
            for (int i = 0; i < 1200; i++)
            {
                if (Sim.Phase == Phase.Break || Sim.Phase == Phase.Over) { Play = Tape.End; keyUntil = Tape.End; Cut(); return; }
                StepSim();
                if (Sim.Trip != trip) { trip = Sim.Trip; clutch = false; }
                bool close = Sim.Highlight == "Clutch time" && !clutch;
                if ((close || Sim.Moments != moments) && Sim.Time > from + 1)
                {
                    float at = Sim.Time;
                    Play = Math.Max(from, Math.Max(Tape.Start + 0.05f, at - 5.5f));
                    keyUntil = at + (close ? 14 : 2.6f);
                    Cut();
                    return;
                }
            }
            Play = Math.Max(Tape.Start + 0.05f, Tape.End - Ahead);
        }

        public void Glow(Vector3 at, float size, Vector4 col) => Haze.Add((at, size, col));
        public void Dip() => Fade = 1;
        void Cut() { Stage.Cut(); Camera.Cut(); Officials.Cut(); Fade = 1; }

        // ---- the picture ---------------------------------------------------------

        public void Update(float real)
        {
            Actors.Clear();
            Props.Clear();
            Ink.Clear();
            Cloth.Clear();
            Haze.Clear();
            Clock += real;
            lastReal = real;
            Fade = Math.Max(0, Fade - real * 3.2f);
            Feel(real);
            if (Practice != null) { Practice.Update(real, Actors, Eye); return; }
            if (Film != null) { Film.Update(real, Actors, Eye); return; }
            if (Speech.Active)
            {
                Speech.Update(real, Actors, Eye);
                if (!Speech.Active) LeaveRoom();
                return;
            }
            if (Intro.Active)
            {
                Intro.Update(real, Actors, Eye);
                Excitement += (Intro.Mood - Excitement) * (1 - MathF.Exp(-real * 1.6f));
                if (!Intro.Active) TipOff();
                return;
            }
            if (Huddle.Active)
            {
                Huddle.Update(real, Actors, Eye);
                // They dance for the stands. While those are empty the floor stays clear, or it looks like a practice.
                if (!Huddle.Active) AfterBreak();
                else if (Fans) Spirit?.Timeout(Math.Min(real, 0.1f), Actors, Huddle.Centre);
                return;
            }
            if (!Started && Play < 1)
            {
                // Before anybody starts the night, both teams are out there shooting.
                Deliver();
                Cutscenes.WarmUp(Math.Min(real, 0.1f), Actors, Eye);
                Spirit?.WarmUp(Math.Min(real, 0.1f), Actors);
                warm = true;
                return;
            }
            if (warm) { warm = false; Sideline.Place(); Cut(); }
            bool run = Started && !Paused && !AtBreak && !Over;
            float dt = run ? real * Speed : 0;
            if (InReplay) { Replay(real); return; }
            if (Stands.Active)
            {
                Stands.Update(real, Actors, Eye);
                if (Stands.Active) return;
                Actors.Clear();
                Cut();
            }
            if (Cutscenes.Active && !Paused)
            {
                Cutscenes.Update(Math.Min(real, 0.1f), Actors, Eye);
                if (Cutscenes.Active) return;
                Actors.Clear();
                Cut();
            }
            if (run)
            {
                if (KeyMoments && Play >= keyUntil) SeekMoment();
                Pump(Ahead + dt);
                Play = Math.Min(Play + dt, Tape.End);
                if (Play >= Tape.End - 0.001f && (Sim.Phase == Phase.Break || Sim.Phase == Phase.Over)) Stop();
            }
            Deliver();
            // The bodies are told how far the match really went on, or their feet and hands stay behind at 4x and on a slow machine.
            Stage.Update(Tape, Play, dt > 0 ? Math.Min(dt, 0.5f) : 0.0001f);
            var f = Tape[Tape.IndexAt(Play)];
            Watch(f, real);
            Everyone(f, dt > 0 ? Math.Min(dt, 0.1f) : real * 0.0f + 0.0001f);
            Camera.Live(Eye, Stage, Sideline, f, Attack(f), Math.Max(real, dt * 0.6f), Math.Max(0, Sim.UserSide));
            Hud(f);
        }

        float rest, lastReal;
        bool warm;
        void TipOff()
        {
            Outbox.Enqueue(new Json().Open().Add("type", "caption").Add("kind", "end").Close().ToString());
            Actors.Clear();
            Sideline.Place();
            Cut();
            Started = true;
        }

        /// <summary>Out of the locker room, to wherever the night has got to.</summary>
        void LeaveRoom()
        {
            Outbox.Enqueue(new Json().Open().Add("type", "room").Add("moment", Speech.Moment).Add("beat", "out").Close().ToString());
            Actors.Clear();
            Props.Clear();
            Ink.Clear();
            Cloth.Clear();
            Haze.Clear();
            Sideline.Place();
            Cut();
            if (Over) Cutscenes.Finish();
            else if (AtBreak) AfterBreak();
            else Cutscenes.Again();
        }

        /// <summary>Straight to the tip, whatever is on.</summary>
        void SkipIntro() { if (!Intro.Active) return; Intro.End(); TipOff(); }

        /// <summary>The crowd reads the moment; excitement settles toward how loud the building is.</summary>
        void Feel(float real)
        {
            var f = Now;
            Crowd.Update(real, f.Q, f.Clock, f.HomeScore, f.AwayScore, f.Phase, f.Offense, Attack(f), Started, AtBreak || Huddle.Active, Over);
            float cheer = 0.04f + 0.55f * Crowd.Now.Noise;
            Excitement += (cheer - Excitement) * (1 - MathF.Exp(-real * 0.35f));
            string said = Crowd.Label + "|" + Crowd.ChantText;
            if (said == crowdSaid) return;
            crowdSaid = said;
            Outbox.Enqueue(new Json().Open().Add("type", "crowd").Add("scene", Crowd.Scene).Add("label", Crowd.Label).Add("chant", Crowd.ChantText).Close().ToString());
        }

        bool ClutchFrame { get { var f = Tape[Tape.IndexAt(Play)]; return f.Q >= 4 && f.Clock < 180 && Math.Abs(f.HomeScore - f.AwayScore) <= 8; } }
        internal static float Attack(Frame f) => (f.Offense == 0 ? 1 : -1) * (f.Q <= 2 ? 1 : -1);

        internal void Everyone(Frame f, float dt)
        {
            for (int i = 0; i < 10; i++)
            {
                var a = ActorOf(f.Agents[i].Who);
                a.Near = true;
                Actors.Add(a);
            }
            bool seesBench = Camera.View != Views.Broadcast && Camera.View != Views.Top || InReplay;
            // After the horn the players are still, and everybody round them comes to rest rather than freezing in stride.
            if (Over) { rest += lastReal; dt = Math.Min(lastReal, 0.1f); }
            Sideline.Update(Play + rest, dt, Stage.Ball, f.Offense, Actors, seesBench);
            Officials.Update(Play + rest, dt, Stage.Ball, Attack(f), Actors);
            Spirit?.Live(dt, Actors, Eye, f.Offense == 0);
            foreach (var n in Nets) n.Step(dt, Stage.Ball);
        }

        /// <summary>The ball is heard when it touches something, not when the score says so.</summary>
        internal void Hear()
        {
            foreach (var on in Stage.Touched)
                Sounds.Add(on == Hit.Floor ? Sound.Bounce : on == Hit.Rim ? Sound.Rim : on == Hit.Glass ? Sound.Thud : Sound.Swish);
        }

        /// <summary>Things worth a sound, a cheer or a replay as the picture reaches them.</summary>
        void Watch(Frame f, float real)
        {
            Hear();
            int total = f.HomeScore + f.AwayScore;
            if (Play > squeakAt && f.Phase == Phase.Live)
            {
                squeakAt = Play + 0.35f + (Play * 7919 % 1) * 1.1f;
                Sounds.Add(Sound.Squeak);
            }
            if (f.Moments != moments)
            {
                moments = f.Moments;
                replayAt = Play;
                replayName = f.Moment;
                replayHero = f.Hero;
                Camera.Shake = replayName == "Poster" || replayName == "Dunk" ? 1 : 0;
                replayTotal = total;
                if (replayHero != null && !Stopped(replayName) && Play - lastFans > 50) { fansAt = Play; fansOf = replayHero; fansFor = replayName; }
            }
            // At high speed the moment is long gone by the time the picture slows down, so it is let go.
            if (Speed > 2 || Play > replayAt + 22) { replayAt = -99; if (Speed > 2) fansAt = -99; }
            bool special = replayName == "Poster" || replayName == "Ankle breaker" || replayName == "Buzzer beater";
            // A steal or a block starts a break the other way, so its replay waits for that to finish.
            bool ready = !Stopped(replayName) || f.Phase != Phase.Live || total != replayTotal || Play > replayAt + 14;
            if (Replays && Speed <= 2 && Started && replayAt > 0 && Play > replayAt + 1.5f && ready)
            {
                if (f.Phase != Phase.FreeThrows && (Play - lastReplay > (special ? 40 : 75) || KeyMoments) && replayAt - 2.4f > Tape.Start)
                {
                    InReplay = true;
                    lastReplay = Play;
                    replayFrom = replayT = replayAt - 2.0f;
                    replayTo = replayAt + 0.9f;
                    // The end it happened at, whoever has the ball by the time it is shown.
                    replayEnd = Attack(Tape[Tape.IndexAt(replayAt - 0.4f)]);
                    replayAngle = (int)(replayAt * 10) % 3;
                    Cut();
                    Outbox.Enqueue(new Json().Open().Add("type", "replay").Add("on", true).Add("text", replayName).Close().ToString());
                }
                replayAt = -99;
            }
            // The camera goes looking for a sign once the shooter is on the way back, and never twice in a row.
            if (Replays && Speed <= 2 && Started && fansAt > 0 && Play > fansAt + 1.7f && !InReplay && replayAt < 0)
            {
                if (f.Phase != Phase.FreeThrows && Play < fansAt + 4)
                {
                    lastFans = Play;
                    string scene = scenes[turn++ % scenes.Length];
                    // Those two only have something to dance about when it was the home side.
                    if ((scene == "mascot" || scene == "dance") && (Spirit == null || fansOf.Team.Index != 0)) scene = "star";
                    if (scene == "fans" && !Fans) scene = "star";
                    if (scene == "fans") Stands.Begin(fansOf, fansFor);
                    else Cutscenes.Begin(scene, fansOf);
                    Fade = 1;
                }
                fansAt = -99;
            }
        }
        static bool Stopped(string moment) => moment == "Steal" || moment == "Block";
        int replayTotal;
        Agent fansOf;
        string fansFor = "";
        static readonly string[] scenes = { "star", "mascot", "fans", "bench", "dance", "star", "coach", "fans" };
        int turn;
        float replayEnd = 1, fansAt = -99, lastFans = -50;

        void Replay(float real)
        {
            bool fresh = replayT <= replayFrom;
            replayT += real * (replayT > replayAt2 - 0.7f ? 0.32f : 0.6f);
            if (replayT >= replayTo) { StopReplay(); return; }
            Stage.Update(Tape, replayT, real * 0.45f);
            var f = Tape[Tape.IndexAt(replayT)];
            Everyone(f, real * 0.45f);
            Performer hero = replayHero != null ? Stage.For(replayHero) : null;
            Camera.Replay(Eye, Stage, hero, replayAngle, replayT - replayFrom, replayEnd, real, fresh);
        }
        float replayAt2 => replayFrom + 2.0f;
        public void StopReplay()
        {
            if (!InReplay) return;
            InReplay = false;
            Cut();
            Outbox.Enqueue(new Json().Open().Add("type", "replay").Add("on", false).Close().ToString());
        }

        void Deliver()
        {
            while (later.Count > 0 && later.Peek().time <= Play + 0.001f) Outbox.Enqueue(later.Dequeue().json);
            while (news.Count > 0 && news.Peek().time <= Play + 0.001f) Hear(news.Dequeue().e);
            while (badges.Count > 0 && badges.Peek().time <= Play + 0.001f)
            {
                var b = badges.Dequeue().b;
                Agent who = Sim.Sides[0].Find(b.playerId) ?? Sim.Sides[1].Find(b.playerId);
                Pops.Add(new Pop { Text = MatchSim.BadgeName(b.badge), Who = who, Start = Clock, Bad = b.flaw });
                Outbox.Enqueue(new Json().Open().Add("type", "badge").Add("id", b.badge).Add("playerId", b.playerId).Add("flaw", b.flaw).Close().ToString());
            }
            Pops.RemoveAll(p => Clock - p.Start > 2.6f);
        }

        void Hear(MatchEvent e)
        {
            int side = e.teamId == "" ? -1 : e.teamId == Sim.Sides[0].Spec.id ? 0 : 1;
            switch (e.type)
            {
                case "score":
                    bool big = e.text.Contains("throws it down") || e.pts == 3 || ClutchFrame;
                    Crowd.Scored(side, e.pts, e.playerId, e.q, Now.Clock);
                    Spirit?.Scored(side, big);
                    Excitement = side == 0 ? Math.Min(1.05f, Excitement + (big ? 0.5f : 0.2f)) : Math.Max(0.08f, Excitement - 0.1f);
                    Sounds.Add(side == 0 ? Sound.Cheer : Sound.Groan);
                    if (e.pts == 3) Officials.Signal(Gesture.Both, Play, 1.7f, Stage.Ball);
                    var by = Sim.Sides[Math.Max(0, side)].Find(e.playerId);
                    if (fansAt < 0 && by != null && Play - lastFans > 75 && (e.pts == 3 || e.text.Contains("throws it down"))) { fansAt = Play; fansOf = by; fansFor = e.pts == 3 ? "Big three" : "Dunk"; }
                    if (big && side >= 0)
                    {
                        bool dunk = e.text.Contains("throws it down");
                        Sideline.Cheer(side, Play, dunk ? 2.9f : 2.4f, dunk);
                        Sideline.React(1 - side, Play, 1.5f, true);
                    }
                    break;
                case "foul": Sounds.Add(Sound.Whistle); Officials.Signal(Gesture.Up, Play, 2.2f, Stage.Ball); if (side == Sim.UserSide) Sideline.Signal(side, Gesture.Hands, Play, 1.6f); if (side >= 0) Sideline.React(side, Play, 1.5f, true); break;
                case "timeout": Sounds.Add(Sound.Whistle); Officials.Signal(Gesture.Palms, Play, 1.8f, Stage.Ball); break;
                case "block": case "steal": if (side == 0) { Excitement = Math.Min(1, Excitement + 0.3f); Sounds.Add(Sound.Cheer); } if (side >= 0) Sideline.Cheer(side, Play, 1.8f, e.type == "block"); break;
            }
        }

        void Stop()
        {
            Deliver();
            while (later.Count > 0) Outbox.Enqueue(later.Dequeue().json);
            string kind = Sim.Phase == Phase.Over ? "final" : Sim.BreakKind;
            if (Sim.Phase == Phase.Over) { Over = true; Sounds.Add(Sound.Buzzer); Excitement = Sim.Margin(0) > 0 ? 1.1f : 0.1f; Fade = 1; Cutscenes.Finish(); }
            else
            {
                AtBreak = true;
                if (kind != "timeout") Sounds.Add(Sound.Buzzer);
                Fade = 1;
                // At the half the coach's screen sends them to the locker room, once the television is done with the coach.
                if (kind != "half" || Sim.UserSide < 0) Huddle.Begin(body);
                Sounds.Add(Sound.Whistle);
            }
            Outbox.Enqueue(new Json().Open().Add("type", "break").Add("kind", kind).Add("side", Sim.BreakSide).Close().ToString());
        }

        void AfterBreak()
        {
            if (Sim.Phase == Phase.Break) Sim.Resume();
            AtBreak = false;
            Post(true);
            float at = Tape.End;
            Play = at;
            StepSim();
            Pump(Ahead);
            Play = Math.Min(Tape.End, at + Tick);
            keyUntil = Play + 1;
            Cut();
            Sideline.Place();
        }

        void Hud(Frame f)
        {
            if (Clock - hudAt < 0.1f && lastPhase == (int)f.Phase) return;
            hudAt = Clock;
            lastPhase = (int)f.Phase;
            Outbox.Enqueue(new Json().Open().Add("type", "hud").Add("q", f.Q).Add("clock", f.Clock).Add("shotClock", f.ShotClock).Add("phase", f.Phase.ToString()).List("score").Add(null, f.HomeScore).Add(null, f.AwayScore).End()
                .Add("holder", f.Holder >= 0 ? f.Agents[f.Holder].Who.Spec.id : null).Add("offense", f.Offense).Close().ToString());
        }

        public Frame Now => Tape[Tape.IndexAt(InReplay ? replayT : Play)];
        public Agent Holder { get { var f = Now; return f.Holder >= 0 ? f.Agents[f.Holder].Who : null; } }

        // ---- the coach's screen ---------------------------------------------------

        /// <summary>One order from the coach's screen. Returns a JSON reply when it asked for one with an id.</summary>
        public void Command(string id, string name, string a, string b, string c)
        {
            if (Practice != null) { var said = Practice.Command(name, a, b, c); if (!string.IsNullOrEmpty(id)) Outbox.Enqueue(Json.Reply(id, said)); return; }
            if (Film != null) { Film.Command(name, a, b); return; }
            Reply r = new Reply { ok = true };
            int me = Math.Max(0, Sim.UserSide);
            switch (name)
            {
                case "crowd": Crowd.Pregame(a); break;
                case "fans": Fans = a == "1"; break;
                case "intro": if (Play < 1 && !Started) Intro.Begin(); break;
                case "skipintro": SkipIntro(); break;
                case "nextintro": if (Intro.Active) { Intro.Next(); if (!Intro.Active) TipOff(); } break;
                case "room": Intro.End(); Stands.Skip(); Speech.Begin(a, b == "1"); break;
                case "roomnext": Speech.NextShot(); break;
                case "roomout": Speech.End(); break;
                case "roomskip": if (Speech.Active) { Speech.Skip(); LeaveRoom(); } break;
                case "single": Speech.Single(a, b); break;
                case "tone": Speech.Tone(a); break;
                case "voice": Speech.Voice(int.TryParse(a, out int who) ? who : -1); break;
                case "lift":
                    // "id:3,id:-2", then "effort:calm:seconds".
                    var inv = System.Globalization.CultureInfo.InvariantCulture;
                    var feel = (b ?? "").Split(':').Select(x => float.TryParse(x, System.Globalization.NumberStyles.Float, inv, out float v) ? v : 0).ToArray();
                    r = Sim.Lift((a ?? "").Split(',').Select(x => x.Split(':')).Where(x => x.Length == 2).Select(x => (x[0], int.Parse(x[1], inv))), feel[0], feel.Length > 1 ? feel[1] : 0, feel.Length > 2 ? feel[2] : 0);
                    if (string.IsNullOrEmpty(c)) Speech.Speak(feel[0] >= 0.5f ? Gesture.Hands : feel.Length > 1 && feel[1] >= 0.5f ? Gesture.Palms : Gesture.Clap);
                    Speech.React(r.reactions);
                    break;
                case "ask": Huddle.Ask(a); if (Speech.Active) Speech.Ask(a); break;
                case "brief":
                    // "1:4.5" is whether it suits the player, then what they learn from it.
                    var word = (c ?? "").Split(':');
                    float gain = word.Length > 1 && float.TryParse(word[1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out float g) ? g : 0;
                    Sim.Brief(a, b, word[0] == "1", gain);
                    Huddle.Answer(a, word[0] == "1");
                    if (Speech.Active) Speech.Answer(a, word[0] == "1");
                    break;
                case "start": if (Speech.Active) { Speech.Skip(); LeaveRoom(); } SkipIntro(); Started = true; if (!Huddle.Active && Play < 1) Fade = 1; break;
                case "pause": Paused = a == "1"; break;
                case "speed": Speed = Math.Max(0.25f, Math.Min(16, float.Parse(a, System.Globalization.CultureInfo.InvariantCulture))); break;
                case "viewing": KeyMoments = a == "key"; keyUntil = Play; break;
                case "replays": Replays = a == "1"; if (!Replays) StopReplay(); break;
                case "skipreplay": StopReplay(); if (Stands.Active || Cutscenes.Active) { Stands.Skip(); Cutscenes.Skip(); Cut(); } break;
                case "camera": Camera.View = a; Camera.Cut(); break;
                case "resume": Sim.AutoCoach = false; if (Speech.Active) Speech.End(); else if (Huddle.Active) Huddle.End(); else if (AtBreak) AfterBreak(); Paused = false; Started = true; break;
                case "resumenow": Speech.Skip(); Huddle.Skip(); if (AtBreak) AfterBreak(); Paused = false; break;
                case "timeout": r = Sim.CallTimeout(); if (r.ok) { Sideline.Signal(me, Gesture.Palms, Play, 1.5f); Post(true); } break;
                case "sub": r = Sim.QueueSub(a, b); break;
                case "unsub": Sim.CancelSub(a); break;
                case "tactic": Sim.SetTactic(a, b); Signal(Gesture.Palms); break;
                case "play": Sim.SetPlay(a, b, c == "1"); if (a != "auto") Signal(Gesture.Point); break;
                case "focus": Sim.SetFocus(a); Huddle.Speak(Gesture.Point, a); break;
                case "double": Sim.SetDouble(a); Signal(Gesture.Point); break;
                case "matchup": Sim.SetMatchup(a, b); Huddle.Speak(Gesture.Point, b); break;
                case "shout": r = Sim.Shout(a); if (r.ok) Sideline.Signal(me, a == "calm" ? Gesture.Palms : a == "demand" ? Gesture.Hands : Gesture.Clap, Play, 1.8f); break;
                case "talk":
                    r = Sim.TeamTalk(a);
                    Huddle.Speak(a == "fire" ? Gesture.Hands : a == "calm" ? Gesture.Palms : a == "praise" ? Gesture.Clap : Gesture.Point);
                    Huddle.React(r.reactions);
                    break;
                case "autosubs": Sim.AutoSubs = a == "1"; break;
                case "skip": Skip(a); break;
            }
            if (!string.IsNullOrEmpty(id)) Outbox.Enqueue(Json.Reply(id, r));
            // Orders show on the coach's screen at once, even while play is stopped.
            Outbox.Enqueue(new Json().Open().Add("type", "orders").Raw("state", Orders()).Close().ToString());
        }

        string Orders()
        {
            var s = Sim.Sides[Math.Max(0, Sim.UserSide)];
            var t = s.Tactics;
            var j = new Json().Open().Add("timeoutAsked", Sim.TimeoutAsked).Add("autoSubs", Sim.AutoSubs).Add("focus", s.FocusId).Add("double", s.DoubleId).Add("shoutReadyAt", s.ShoutReadyAt);
            j.List("queue");
            foreach (var q in s.Queue) j.Open().Add("outId", q.outId).Add("inId", q.inId).Close();
            j.End().Open("tactics").Add("offense", t.offense).Add("defense", t.defense).Add("pace", t.pace).Add("threeVolume", t.threeVolume).Add("defIntensity", t.defIntensity).Add("crashBoards", t.crashBoards).Close();
            j.Open("play").Add("type", s.PlayType).Add("playerId", string.IsNullOrEmpty(s.PlayTargetId) ? null : s.PlayTargetId).Add("keep", s.KeepPlay).Close();
            j.Open("matchups");
            foreach (var kv in s.Matchups) j.Add(kv.Key, kv.Value);
            return j.Close().Close().ToString();
        }

        void Signal(Gesture g)
        {
            if (Speech.Active) Speech.Speak(g);
            else if (Huddle.Active) Huddle.Speak(g);
            else Sideline.Signal(Math.Max(0, Sim.UserSide), g, Play, 1.6f, Stage.Ball);
        }

        /// <summary>Plays on without pictures, to the next break or the end, with the assistant in charge if it is to the end.</summary>
        void Skip(string to)
        {
            bool end = to == "end", auto = Sim.AutoCoach;
            Speech.Skip();
            if (Huddle.Active || AtBreak) { Huddle.Skip(); AtBreak = false; }
            InReplay = false;
            Intro.End();
            Stands.Skip();
            Cutscenes.End();
            Started = true;
            if (end) Sim.AutoCoach = true;
            int q = Sim.Q;
            for (int guard = 0; guard < 400000 && Sim.Phase != Phase.Over; guard++)
            {
                if (Sim.Phase == Phase.Break)
                {
                    if (!end && Sim.BreakKind != "timeout" && guard > 0) break;
                    Sim.Resume();
                }
                StepSim();
                if (later.Count > 6) while (later.Count > 1) Outbox.Enqueue(later.Dequeue().json);
            }
            Sim.AutoCoach = auto;
            Play = Tape.End;
            news.Clear();
            badges.Clear();
            moments = Sim.Moments;
            replayAt = -99;
            Cut();
            Stop();
        }
    }
}
