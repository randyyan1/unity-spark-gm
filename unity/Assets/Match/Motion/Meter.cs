using System;
using System.Linq;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Counts what would look wrong on screen, from the bodies as they are really drawn: joints that jerk, planted feet that
    /// slide, bodies inside each other and a ball away from the hand that holds it. Speeds are per second, so they can be read at any frame rate.
    /// </summary>
    public sealed class Meter
    {
        /// <summary>A joint thrown one way and straight back, at 3 m/s from one picture to the next at 60 a second.</summary>
        const float Thrown = 180, Inside = 0.36f, Away = 0.25f, Leap = 22;
        static readonly string[] watched = { "Hips", "Head", "ForearmL", "ForearmR", "HandL", "HandR", "ShinL", "ShinR", "FootL", "FootR" };

        readonly int[] bone;
        readonly Vector3[,] was, speed, push;
        readonly Vector3[,] foot = new Vector3[10, 2];
        readonly bool[,] down = new bool[10, 2];
        readonly Agent[] who = new Agent[10];
        readonly int[] known = new int[10];
        readonly int footL, footR;
        Vector3 ball;
        bool seen;
        float planted, slid, held, away, apart;

        public int Pictures { get; private set; }
        public float Seconds { get; private set; }
        public int Jerks { get; private set; }
        public int Leaps { get; private set; }

        public float JerksAMinute => Seconds > 0 ? Jerks * 60 / Seconds : 0;
        /// <summary>How fast a foot drifts while it stands on the floor, in centimetres a second.</summary>
        public float Slide => planted > 0 ? slid / planted * 100 : 0;
        /// <summary>Share of the time that two bodies are inside each other, in percent.</summary>
        public float Overlap => Seconds > 0 ? apart / Seconds * 100 : 0;
        /// <summary>Share of the time a held ball is over 25 cm from both palms, in percent.</summary>
        public float BallAway => held > 0 ? away / held * 100 : 0;

        public Meter(Skeleton body)
        {
            bone = watched.Select(body.Find).ToArray();
            footL = body.Find("FootL");
            footR = body.Find("FootR");
            was = new Vector3[10, bone.Length];
            speed = new Vector3[10, bone.Length];
            push = new Vector3[10, bone.Length];
        }

        /// <summary>The picture jumped, so the next one is not compared with the last.</summary>
        public void Cut()
        {
            seen = false;
            Array.Clear(known, 0, 10);
            Array.Clear(down, 0, down.Length);
        }

        /// <summary>One picture, `dt` seconds of play after the last.</summary>
        public void Watch(Stage stage, Frame f, float dt)
        {
            if (dt <= 0) return;
            Pictures++;
            Seconds += dt;
            if (seen && Vector3.Distance(stage.Ball, ball) / dt > Leap) Leaps++;
            ball = stage.Ball;
            seen = true;
            Hold(stage, f, dt);
            bool inside = false;
            for (int i = 0; i < 10; i++)
            {
                var p = stage.OnFloor[i];
                if (who[i] != f.Agents[i].Who) { who[i] = f.Agents[i].Who; known[i] = 0; down[i, 0] = down[i, 1] = false; }
                known[i]++;
                float limit = Thrown * dt;
                for (int k = 0; k < bone.Length; k++)
                {
                    Vector3 at = p.Joint(bone[k]), v = (at - was[i, k]) / dt, now = v - speed[i, k];
                    if (known[i] > 3 && -Vector3.Dot(now, push[i, k]) > limit * limit) Jerks++;
                    was[i, k] = at;
                    speed[i, k] = v;
                    push[i, k] = now;
                }
                for (int s = 0; s < 2; s++)
                {
                    Vector3 at = p.Joint(s == 0 ? footL : footR);
                    bool on = (p.Pose.Contact & (1 << s)) != 0 && at.Y < 0.13f;
                    if (on && down[i, s])
                    {
                        planted += dt;
                        slid += Vector2.Distance(new Vector2(at.X, at.Z), new Vector2(foot[i, s].X, foot[i, s].Z));
                    }
                    foot[i, s] = at;
                    down[i, s] = on;
                }
                for (int j = i + 1; j < 10 && !inside; j++)
                {
                    Vector3 a = p.Chest, b = stage.OnFloor[j].Chest;
                    inside = Vector2.Distance(new Vector2(a.X, a.Z), new Vector2(b.X, b.Z)) < Inside;
                }
            }
            if (inside) apart += dt;
        }

        void Hold(Stage stage, Frame f, float dt)
        {
            if (f.Holder < 0 || f.Ball != BallState.Held || f.Dribbling) return;
            var act = f.Agents[f.Holder].Act;
            if (act >= Act.JumpShot && act <= Act.FreeThrow) return;
            var h = stage.OnFloor[f.Holder];
            held += dt;
            if (Math.Min(Vector3.Distance(stage.Ball, h.Palm(true)), Vector3.Distance(stage.Ball, h.Palm(false))) > Away) away += dt;
        }
    }

    /// <summary>
    /// Plays a game of its own in even steps of 1/60 second and measures it, so two builds or two machines can be compared.
    /// It does a little at a time and leaves the match on screen alone.
    /// </summary>
    public sealed class Trial
    {
        const float Step = 1f / 60;
        readonly MatchSim sim;
        readonly Tape tape = new Tape();
        readonly Stage stage;
        readonly float length;
        float play, end;

        public readonly Meter Meter;
        public bool Done { get; private set; }
        public float Share => Done ? 1 : Math.Min(1, Meter.Seconds / length);

        public Trial(MatchSpec spec, MotionLibrary library, Skeleton body, float seconds)
        {
            sim = new MatchSim(spec) { AutoCoach = true };
            stage = new Stage(library, body);
            Meter = new Meter(body);
            length = seconds;
            tape.Record(sim);
            play = tape.Start + 0.05f;
            end = play + seconds;
        }

        /// <summary>One sixtieth of a second of play.</summary>
        public void Next()
        {
            if (Done) return;
            while (tape.End < play + 2.5f && sim.Phase != Phase.Over && sim.Phase != Phase.Break)
            {
                sim.ServeTimeout();
                if (sim.Phase == Phase.Break) break;
                sim.Step(0.1f);
                tape.Record(sim);
            }
            if (play >= end || play >= tape.End - 0.5f) { Done = true; return; }
            stage.Update(tape, play, Step);
            Meter.Watch(stage, tape[tape.IndexAt(play)], Step);
            play += Step;
        }
    }
}
