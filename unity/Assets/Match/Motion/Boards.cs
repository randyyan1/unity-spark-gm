using System;
using System.Numerics;

namespace Bm.Match
{
    // Going up for a rebound: meeting the ball at the top of the jump, bringing it down to the chin, and coming down with it.
    public sealed partial class Stage
    {
        /// <summary>The ball coming off the rim: when somebody takes it, where, and who.</summary>
        float boardAt = -9;
        Vector3 boardSpot;
        Agent boarder;

        /// <summary>Looks ahead on the tape for a miss on its way into somebody's hands.</summary>
        void Coming(Tape tape, int at)
        {
            if (Now > boardAt + 1.2f || Now < boardAt - 1.2f) boarder = null;
            for (int k = at; k < tape.Count && tape[k].Time < Now + 0.7f; k++)
            {
                var g = tape[k];
                if (g.Flight == null || g.Flight.Kind != BallState.Loose || g.Target < 0) continue;
                var way = g.Flight;
                if (way.Legs[way.Legs.Length - 1].Y < 6) return;
                boarder = g.Agents[g.Target].Who;
                boardAt = way.Began + way.Length;
                boardSpot = Along(way, way.Length);
                return;
            }
        }

        /// <summary>How high a man has his hands at full stretch, standing, for a man of the base height.</summary>
        const float Stretch = 2.36f;

        void Board(Performer p, Agent who, Cue c, Frame f, int i)
        {
            float rel = Now - boardAt;
            if (rel < -0.6f || rel > 0.7f) return;
            Vector3 flat = boardSpot - p.World;
            flat.Y = 0;
            bool his = who == boarder;
            float near = 1 - Smooth01((flat.Length() - 1.1f) / 0.6f);
            // Up as far as it takes to have the hands on it, and no longer in the air than such a jump lasts. NBA players
            // jump 0.69 m from a stand, give or take 0.07.
            float rise = Math.Max(0.12f, Math.Min(0.85f, boardSpot.Y - Stretch * p.Scale)) * (his ? 1 : 0.8f), late = his ? 0 : 0.05f;
            p.Leap = rise;
            float air = rise * Math.Max(0, 1 - MathF.Pow((rel - late) / MathF.Sqrt(2 * rise / G), 2));
            float up = Smooth01((rel + 0.36f) / 0.2f);
            Vector3 fwd = p.Forward, right = new Vector3(fwd.Z, 0, -fwd.X) * (p.Lefty ? -1 : 1);
            p.Shape(true, HandShape.Ready);
            p.Shape(false, HandShape.Ready);
            if (!his)
            {
                // One hand up through the crowd, a moment late and short of it; the other arm holds a man off.
                float down = up * (1 - Smooth01((rel - 0.12f) / 0.25f));
                Vector3 top = p.World + new Vector3(0, 2.36f * p.Scale + air, 0) + fwd * 0.25f * p.Scale + right * 0.12f, over = boardSpot - top;
                if (over.Length() > 0.16f) top += over * (Math.Min(over.Length() - 0.16f, 0.22f) / over.Length());
                p.Reach(true, top, down);
                p.Reach(false, p.Chest - right * 0.42f * p.Scale + fwd * 0.22f - new Vector3(0, 0.08f, 0), down * 0.8f);
                p.LookAt = boardSpot;
                return;
            }
            if (rel >= 0)
            {
                if (f.Ball == BallState.Held ? f.Holder != i : f.Ball != BallState.Loose) return;
                if (!(Secured(who) is Vector3 to)) return;
                p.ReachFrom(true, to + new Vector3(0.12f, 0, -0.02f), 1);
                p.ReachFrom(false, to + new Vector3(-0.12f, 0, -0.02f), 1);
                return;
            }
            // Both hands open on the way up, and they close on the ball where it is going to be.
            Vector3 wait = p.World + new Vector3(0, Math.Min(boardSpot.Y, 2.36f * p.Scale + air), 0) + fwd * 0.3f * p.Scale, meet = Vector3.Lerp(wait, boardSpot, near * Smooth01((rel + 0.24f) / 0.16f));
            float open = 0.12f + 0.10f * Smooth01(-rel / 0.2f);
            p.Reach(true, meet + right * open, up);
            p.Reach(false, meet - right * open, up);
            p.LookAt = Ball;
        }

        /// <summary>The middle of his two hands, which is where the ball is once he has it.</summary>
        static Vector3 Between(Performer p) => (p.Palm(true) + p.Palm(false)) / 2 + p.Forward * 0.03f;

        /// <summary>
        /// The ball after he has it: ripped down from where he took it to under the chin, elbows out, while he is still in the
        /// air. From the chest, for a man of the base height. Null when it is not a rebound.
        /// </summary>
        Vector3? Secured(Agent who)
        {
            float rel = Now - boardAt;
            if (who != boarder || rel < -0.05f || rel > 0.95f) return null;
            Vector3 top = new Vector3(0, 0.80f, 0.30f), chin = new Vector3(0.03f, 0.05f, 0.32f);
            return Vector3.Lerp(top, chin, Smooth01((rel - 0.06f) / 0.34f));
        }
    }
}
