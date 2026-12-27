using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Three referees working a match the way three referees do: one under the basket, one level with the free throw
    /// line across the floor, one trailing the play. When the ball changes ends they change jobs, not places.
    /// </summary>
    public sealed class Officials
    {
        public readonly Actor[] Crew = new Actor[3];
        readonly Gesturer[] hands = { new Gesturer(), new Gesturer(), new Gesturer() };
        bool fresh = true;

        public Officials(MotionLibrary lib, Skeleton body, int seed)
        {
            for (int i = 0; i < 3; i++)
            {
                float tall = 1.80f + 0.035f * ((seed + i * 2) % 4);
                int build = body.People?.Cast(null, tall, seed * 3 + i + 200, 40 + i * 5) ?? i % 2;
                var p = new Performer(lib, body, build, tall, false);
                Crew[i] = new Actor { Body = p, Name = "Referee", Near = true, Outfit = Outfit.Referee(seed + i).As(body.People?.At(build)), Walk = new Walker { Top = 6.2f } };
            }
        }

        public void Cut() => fresh = true;

        /// <summary>The nearest one makes the call.</summary>
        public void Signal(Gesture g, float now, float seconds, Vector3 at)
        {
            int best = 0;
            for (int i = 1; i < 3; i++) if (Vector3.Distance(Crew[i].Body.World, at) < Vector3.Distance(Crew[best].Body.World, at)) best = i;
            hands[best].Do(g, now, seconds, at);
        }

        public void Update(float now, float dt, Vector3 ball, float attack, List<Actor> into)
        {
            for (int i = 0; i < 3; i++)
            {
                var c = Crew[i];
                var w = c.Walk;
                Vector2 to;
                if (i == 2) to = new Vector2(attack * 8.2f + Math.Max(-3, Math.Min(3, ball.X - attack * 8.2f)) * 0.4f, 8.15f);
                else
                {
                    float end = i == 0 ? -1 : 1;
                    if (end == attack) to = new Vector2(end * (Arena.HalfX + 0.75f), ball.Z > 1 ? 3.4f : -3.4f);
                    else to = new Vector2(Math.Max(-4.8f, Math.Min(4.8f, ball.X - attack * 4.5f)), -7.75f);
                }
                if (fresh) { w.At = w.Goal = to; w.Speed = Vector2.Zero; w.Yaw = MathF.Atan2(ball.X - to.X, ball.Z - to.Y); c.Body.Restart(); }
                else if (Vector2.Distance(w.Goal, to) > 0.9f) w.Goal = to;
                // The way between the sideline and the baseline is outside the corner, never through the lane.
                w.Via.Clear();
                if (i < 2 && !fresh)
                {
                    float side = (i == 0 ? -1 : 1) == attack ? attack : MathF.Sign(w.At.X);
                    bool below = Math.Abs(w.At.X) > Arena.HalfX + 0.2f, beside = w.At.Y < -Arena.HalfZ + 0.6f;
                    if ((i == 0 ? -1 : 1) == attack ? !below : below && !beside) w.Via.Add(new Vector2(side * (Arena.HalfX + 0.6f), -7.35f));
                }
                // A few steps are walked; only the length of the floor is run.
                float far = w.Via.Count > 0 ? Vector2.Distance(w.At, w.Via[0]) + Vector2.Distance(w.Via[0], w.Goal) : Vector2.Distance(w.At, w.Goal);
                w.Top = far < 2.5f && w.Speed.Length() < 1.9f ? 1.7f : 1.6f + Math.Min(4.8f, far * 0.9f);
                w.Snap = 2.4f;
                w.Face = MathF.Atan2(ball.X - w.At.X, ball.Z - w.At.Y);
                if (w.There) Gesturer.Rest(c.Body, now, i * 3 + 1);
                hands[i].Apply(c.Body, now);
                c.Body.LookAt = ball;
                w.Update(c.Body, now, dt);
                into.Add(c);
            }
            fresh = false;
        }
    }
}
