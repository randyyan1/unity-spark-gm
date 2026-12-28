using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>Where the camera is and what it looks at.</summary>
    public sealed class Eye
    {
        public Vector3 At = new Vector3(0, 8.6f, -21), Look;
        public float Fov = 30;
        public void Set(Vector3 at, Vector3 look, float fov, bool cut = false) { At = at; Look = look; Fov = fov; }
        public void Ease(Vector3 at, Vector3 look, float fov, float rate, float dt, bool cut)
        {
            float k = cut ? 1 : 1 - MathF.Exp(-dt * rate);
            At += (at - At) * k;
            Look += (look - Look) * k;
            Fov += (fov - Fov) * k;
        }
    }

    public static class Views
    {
        public const string Broadcast = "broadcast", Coach = "coach", Low = "courtside", Baseline = "baseline", Top = "tactical", Follow = "player";
    }

    /// <summary>The live and replay cameras. Each keeps its subject in frame the way an operator would: late, smooth, and leading the play.</summary>
    public sealed class Operator
    {
        public string View = Views.Broadcast;
        Vector3 focus, drift, pan;
        Vector2 rear;
        float lead, over, zoomed;
        bool fresh = true;
        string last = "";
        public float Shake;

        public void Cut() => fresh = true;

        public void Live(Eye eye, Stage stage, Sideline line, Frame f, float attack, float dt, int side)
        {
            bool cut = fresh || View != last;
            last = View;
            fresh = false;
            Vector3 ball = stage.Ball;
            float k = cut ? 1 : 1 - MathF.Exp(-dt * 2.6f), slow = cut ? 1 : 1 - MathF.Exp(-dt * 1.1f);
            // Lead towards the basket being attacked, more while the ball is on the move.
            lead += (attack * (MathF.Abs(ball.X) < 7 ? 2.6f : 0.6f) - lead) * slow;
            focus += (new Vector3(ball.X + lead, Math.Min(2.2f, ball.Y), ball.Z) - focus) * k;
            Shake *= MathF.Exp(-dt * 5);
            float x = Math.Max(-11.2f, Math.Min(11.2f, focus.X));
            switch (View)
            {
                case Views.Coach:
                    // Right behind your own coach, inside the coach's box. The camera goes where the coach walks and
                    // turns as the coach turns, so you watch the match the way they do.
                    Vector3 him = line.Coaches[side].Body.World;
                    him.Y = 0;
                    drift += (him - drift) * (cut ? 1 : 1 - MathF.Exp(-dt * 3.2f));
                    // How far round to the side the play is, as the coach sees it.
                    float turn = MathF.Atan2(focus.X - drift.X, Math.Max(2.2f, focus.Z - drift.Z));
                    // Never so far round that the bench gets in the way.
                    float round = Math.Max(-0.62f, Math.Min(0.62f, turn * 0.62f)), far = Vector2.Distance(new Vector2(focus.X, focus.Z), new Vector2(drift.X, drift.Z));
                    float shoulder = turn >= 0 ? 0.5f : -0.5f;
                    over += (shoulder - over) * (cut ? 1 : 1 - MathF.Exp(-dt * 0.9f));
                    Vector3 ahead = new Vector3(MathF.Sin(round), 0, MathF.Cos(round)), across = new Vector3(ahead.Z, 0, -ahead.X);
                    Vector3 stand = drift - ahead * 2.35f + across * over + new Vector3(0, 2.12f, 0);
                    // The eye line is between straight ahead and the ball, so coach and play share the picture.
                    float aim = round + (turn - round) * 0.48f;
                    // Far off to the side the picture stays wide, and turns only as far as keeps the coach in it.
                    float narrow = Math.Max(0, Math.Min(1, (far - 9) / 11)) * (1 - Math.Max(0, Math.Min(1, (MathF.Abs(turn) - 0.5f) / 0.5f))), coach = MathF.Atan2(drift.X - stand.X, drift.Z - stand.Z);
                    float most = MathF.Atan(MathF.Tan((48 - 15 * narrow) * MathF.PI / 360) * 1.05f);
                    aim = Math.Max(coach - most, Math.Min(coach + most, aim));
                    float tall = Math.Min(3.2f, ball.Y) - 1.1f;
                    Vector3 view = stand + new Vector3(MathF.Sin(aim), 0, MathF.Cos(aim)) * 9;
                    view.Y = 1.42f - Math.Max(0, 6 - far) * 0.07f + Math.Max(0, tall) * 0.22f;
                    if (cut) { pan = view; zoomed = 48 - 15 * narrow; }
                    pan += (view - pan) * (1 - MathF.Exp(-dt * 4.5f));
                    zoomed += (48 - 15 * narrow - zoomed) * (1 - MathF.Exp(-dt * 1.2f));
                    eye.Set(stand, pan, zoomed);
                    break;
                case Views.Low:
                    eye.Ease(new Vector3(x * 0.72f, 1.55f, -8.3f), new Vector3(focus.X, 1.45f, focus.Z * 0.6f), 40, 3, dt, cut);
                    break;
                case Views.Baseline:
                    eye.Ease(new Vector3(attack * 17.0f, 3.3f, -5.4f), new Vector3(focus.X * 0.8f, 1.5f, focus.Z * 0.5f), 38, 2.2f, dt, cut);
                    break;
                case Views.Top:
                    eye.Ease(new Vector3(x * 0.85f, 18.5f, -7.5f), new Vector3(x * 0.92f, 0, -0.3f), 34, 2.4f, dt, cut);
                    break;
                case Views.Follow:
                    var hero = f.Holder >= 0 ? stage.OnFloor[f.Holder] : null;
                    if (hero != null) drift += (hero.World - drift) * (cut ? 1 : 1 - MathF.Exp(-dt * 4));
                    Vector3 to = new Vector3(attack * Arena.RimX, 1.6f, 0);
                    // Behind him as he faces the basket. Right under it that way round means nothing, so keep the last one.
                    Vector2 away = new Vector2(drift.X - to.X, drift.Z);
                    if (cut) rear = new Vector2(-attack, 0);
                    if (away.Length() > 1.6f) rear += (Vector2.Normalize(away) - rear) * (cut ? 1 : 1 - MathF.Exp(-dt * 2));
                    Vector2 from = new Vector2(drift.X, drift.Z) + (rear.LengthSquared() > 0.01f ? Vector2.Normalize(rear) : new Vector2(-attack, 0)) * 4.6f;
                    // Stay on the floor, clear of the baskets and the benches, and look down from higher when he is close.
                    from = new Vector2(Math.Max(-11.6f, Math.Min(11.6f, from.X)), Math.Max(-8.2f, Math.Min(8.2f, from.Y)));
                    float near = Math.Max(0, 4.6f - Vector2.Distance(from, new Vector2(drift.X, drift.Z)));
                    eye.Ease(new Vector3(from.X, 2.35f + near * 0.35f, from.Y), drift + (to - drift) * 0.35f + new Vector3(0, 0.6f, 0), 48 + near * 3, 3.2f, dt, cut);
                    break;
                default:
                    float zoom = Math.Max(0, 1 - MathF.Abs(MathF.Abs(focus.X) - 8) / 9);
                    eye.Set(new Vector3(x * 0.52f, 8.7f, -21.5f), new Vector3(x * 0.92f, 1.05f, 0.35f + focus.Z * 0.12f), 27.5f - 3 * zoom);
                    break;
            }
            if (Shake > 0.01f) eye.Look += new Vector3(MathF.Sin(Shake * 91), MathF.Sin(Shake * 77), 0) * 0.05f * Shake;
        }

        public void Replay(Eye eye, Stage stage, Performer hero, int angle, float t, float end, float real, bool fresh)
        {
            Vector3 rim = new Vector3(end * Arena.RimX, 2.6f, 0), him = hero != null ? hero.World + new Vector3(0, 1.4f, 0) : stage.Ball;
            Vector3 look = Vector3.Lerp(him, stage.Ball, 0.35f);
            if (angle == 0) eye.Ease(new Vector3(end * (Arena.HalfX + 1.4f), 1.1f, -4.2f + t * 0.5f), Vector3.Lerp(look, rim, 0.25f), 42, 6, real, fresh);
            else if (angle == 1) eye.Ease(new Vector3(him.X - end * 4.2f, 1.0f, him.Z - 4.6f + t * 0.4f), look, 40, 5, real, fresh);
            else eye.Ease(new Vector3(end * (Arena.BoardX - 0.4f), 4.6f, -1.7f), look, 50, 7, real, fresh);
        }
    }
}
