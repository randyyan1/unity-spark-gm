using System;
using System.Collections.Generic;

namespace Bm.Match
{
    public struct AgentFrame
    {
        public Agent Who;
        public float X, Z, VX, VZ, Heading, Turning, ActTime, ActLength;
        public Act Act;
        public bool Stance;
        public int How;
        /// <summary>Place in the frame of the man he screens or holds off, -1 for nobody.</summary>
        public int On;
    }

    /// <summary>One moment of the match, as a camera would see it. Nothing in it points back at the live simulation.</summary>
    public sealed class Frame
    {
        public float Time, Clock, ShotClock;
        public int Q, Trip, Offense, HomeScore, AwayScore;
        public Phase Phase;
        public readonly AgentFrame[] Agents = new AgentFrame[10];
        public float BallX, BallY, BallZ;
        public BallState Ball;
        /// <summary>The flight the ball is on, or null while it is not in the air.</summary>
        public Ball.Flight Flight;
        /// <summary>The hand the ball is in: 1 the holder's shooting hand, -1 the other.</summary>
        public int Hand = 1;
        public int Holder = -1, Target = -1, Rejected = -1, Rejector = -1;
        public bool Dribbling, Dead;
        public string Moment = "";
        public int Moments;
        public Agent Hero;
    }

    /// <summary>
    /// The last stretch of the match, ten frames a second. The camera runs a little behind the newest frame, so
    /// bodies can be posed for where they are about to go, and it can wind back for a replay.
    /// </summary>
    public sealed class Tape
    {
        const int Keep = 1400;
        readonly List<Frame> frames = new List<Frame>();
        public int Count => frames.Count;
        public float End => frames.Count == 0 ? 0 : frames[frames.Count - 1].Time;
        public float Start => frames.Count == 0 ? 0 : frames[0].Time;
        public Frame this[int i] => frames[i];

        public void Clear() => frames.Clear();

        public void Record(MatchSim sim)
        {
            Frame f;
            if (frames.Count >= Keep) { f = frames[0]; frames.RemoveAt(0); } else f = new Frame();
            f.Time = sim.Time;
            f.Clock = sim.Clock;
            f.ShotClock = sim.ShotClock;
            f.Q = sim.Q;
            f.Trip = sim.Trip;
            f.Offense = sim.Offense;
            f.HomeScore = sim.Sides[0].Score;
            f.AwayScore = sim.Sides[1].Score;
            f.Phase = sim.Phase;
            f.Holder = f.Target = f.Rejected = f.Rejector = -1;
            var stop = sim.Rejection;
            for (int i = 0; i < 10; i++)
            {
                var a = sim.Floor[i];
                f.Agents[i] = new AgentFrame { Who = a, X = a.Pos.x, Z = a.Pos.z, VX = a.Vel.x, VZ = a.Vel.z, Heading = a.Heading, Turning = a.Turning, Act = a.Act, ActTime = a.ActTime, ActLength = a.ActLength, Stance = a.Stance, How = a.How, On = a.On == null || !a.On.OnFloor ? -1 : a.On.Team.Index * 5 + a.On.Team.IndexOnFloor(a.On) };
                if (a == sim.Ball.Holder) f.Holder = i;
                if (stop != null && a == stop.Value.shooter) f.Rejected = i;
                if (stop != null && a == stop.Value.by) f.Rejector = i;
                if (sim.Ball.State == BallState.Loose && a == sim.Boarder) f.Target = i;
                if (sim.Ball.State == BallState.Pass && a == (sim.Ball.Thief ?? sim.Ball.To)) f.Target = i;
            }
            f.Ball = sim.Ball.State;
            f.Flight = null;
            if (sim.Ball.State == BallState.Pass || sim.Ball.State == BallState.Shot || sim.Ball.State == BallState.Loose)
            {
                f.Flight = sim.Ball.Path;
                f.Flight.Began = sim.Time - sim.Ball.Time;
            }
            f.BallX = sim.Ball.X;
            f.BallY = sim.Ball.Y;
            f.BallZ = sim.Ball.Z;
            f.Dribbling = sim.Dribbling;
            f.Hand = sim.Ball.Holder != null ? sim.Ball.Holder.Hand : 1;
            f.Dead = sim.Phase != Phase.Live;
            f.Moment = sim.Moment;
            f.Moments = sim.Moments;
            f.Hero = sim.LastShooter;
            frames.Add(f);
        }

        /// <summary>Index of the last frame at or before this time.</summary>
        public int IndexAt(float time)
        {
            int lo = 0, hi = frames.Count - 1;
            while (lo < hi)
            {
                int mid = (lo + hi + 1) / 2;
                if (frames[mid].Time <= time) lo = mid; else hi = mid - 1;
            }
            return lo;
        }
    }
}
