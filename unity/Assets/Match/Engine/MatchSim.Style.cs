using System;

namespace Bm.Match
{
    // Personal style: which dribble moves a player goes to, how he strings them together, and how he shoots and passes.
    public sealed partial class MatchSim
    {
        static readonly Act[] moves = { Act.Crossover, Act.BetweenLegs, Act.BehindBack, Act.InOut, Act.Hesitation, Act.Spin };
        readonly float[] liking = new float[6];

        /// <summary>Whether a move takes the ball from one hand to the other.</summary>
        public static bool Switches(Act a) => a == Act.Crossover || a == Act.BetweenLegs || a == Act.BehindBack || a == Act.Spin;

        /// <summary>The side of the body his shooting hand is on, across the floor.</summary>
        static Vec2 StrongSide(Agent a) => new Vec2(MathF.Cos(a.Heading), MathF.Sin(a.Heading)).Side * (a.Spec.look != null && a.Spec.look.lefty ? 1 : -1);

        /// <summary>
        /// Taste decides what he likes, his handle decides what he can do, and the defender decides what is there: the ball
        /// goes away from a man who sits on it, and stays put behind a fake against one who does not.
        /// </summary>
        Act PickMove(Agent h, Agent man, bool going)
        {
            for (int i = 0; i < 6; i++) liking[i] = Moves.Share(h.Style, Moves.Dribble, i);
            if (!going) liking[Moves.Spin] = 0;
            if (man != null)
            {
                float gap = Vec2.Distance(man.Pos, h.Pos), shade = Vec2.Dot(man.Pos - h.Pos, StrongSide(h)) * h.Hand;
                bool sits = shade > 0.5f;
                for (int i = 0; i < 6; i++) if (Switches(moves[i]) == sits) liking[i] *= 1.8f;
                if (gap < 3.5f) { liking[Moves.Legs] *= 1.3f; liking[Moves.Behind] *= 1.4f; liking[Moves.Spin] *= 1.4f; liking[Moves.Hesi] *= 0.6f; }
                else if (gap > 5.5f) { liking[Moves.Hesi] *= 1.5f; liking[Moves.Spin] = 0; }
            }
            float all = 0;
            foreach (float w in liking) all += w;
            float roll = rng.Next() * all;
            for (int i = 0; i < 6; i++) { roll -= liking[i]; if (roll <= 0 && liking[i] > 0) return moves[i]; }
            return Act.Crossover;
        }

        /// <summary>Makes the move: the ball changes hands and the body goes with it.</summary>
        void Work(Agent h, Act act)
        {
            float quick = (h.Style.handle == "shifty" ? 0.88f : h.Style.handle == "tall" ? 1.1f : 1) * (1.08f - 0.16f * M.R(h.Rt.handle));
            h.Do(act, (act == Act.Spin ? 0.62f : act == Act.Hesitation ? 0.56f : 0.46f) * quick);
            if (Switches(act)) h.Hand = -h.Hand;
            h.ShadedFor = 0;
            h.WorkedAt = Time;
            Vec2 to = StrongSide(h) * h.Hand;
            Vec2 go = act == Act.Hesitation ? h.Vel * 0.35f : act == Act.InOut ? h.Vel * 0.8f + to * 3 : act == Act.BetweenLegs ? h.Vel * 0.5f + to * 3 : h.Vel * 0.75f + to * 5.5f;
            h.Push = go;
            h.ShoveUntil = Time + 0.22f;
            h.FlickAt = Time + h.ActLength + Pause(h);
        }

        /// <summary>How long he just dribbles between moves: in a real game one or two moves are a lot for a trip.</summary>
        float Pause(Agent h)
        {
            switch (h.Style.handle)
            {
                case "rhythm": return rng.Range(1.8f, 3.4f);
                case "shifty": return rng.Range(2.0f, 3.8f);
                case "strong": return rng.Range(4.0f, 7);
                case "tall": return rng.Range(3.6f, 6.5f);
                default: return rng.Range(2.8f, 5.5f);
            }
        }

        /// <summary>A good handler now and then strings two or three moves together.</summary>
        void Chain(Agent h, Agent man)
        {
            float flair = M.R(h.Rt.handle);
            for (int left = flair > 0.85f ? 2 : 1; left > 0 && rng.Chance((flair - 0.35f) * 0.55f); left--) h.Combo.Enqueue(PickMove(h, man, false));
        }

        void NextMove(Agent a)
        {
            if (a.Combo.Count == 0) return;
            if (Ball.Holder != a || !Dribbling || drive != null) { a.Combo.Clear(); return; }
            Work(a, a.Combo.Dequeue());
        }

        /// <summary>
        /// What the hands do between real moves: size the man up in his own rhythm, and take the ball away from a defender who is
        /// sitting on it. None of it beats anybody.
        /// </summary>
        void KeepHandle(float dt)
        {
            var h = Ball.Holder;
            if (h == null || !Dribbling || h.Busy) return;
            var man = Guarding(h);
            float gap = man == null ? 99 : Vec2.Distance(man.Pos, h.Pos);
            float shade = man == null || gap > 5 ? 0 : Vec2.Dot(man.Pos - h.Pos, StrongSide(h)) * h.Hand;
            h.ShadedFor = shade > 0.7f ? h.ShadedFor + dt : 0;
            // Off that hand when it is worth it, not at every step the defender takes.
            if (h.ShadedFor > 0.7f && Time > h.WorkedAt + 1.4f) { Work(h, h.Vel.Length < 9 && h.Style.handle == "rhythm" ? Act.BetweenLegs : gap < 3.2f && h.Rt.handle > 74 ? Act.BehindBack : Act.Crossover); return; }
            if (drive != null || h.Rt.handle < 55 || Time < h.FlickAt) return;
            if (h.FlickAt < Time - 3) { h.FlickAt = Time + Pause(h); return; }
            // Nobody near: he just brings it up.
            if (gap > 7 || h.Vel.Length > 12) { h.FlickAt = Time + Pause(h); return; }
            Work(h, PickMove(h, man, false));
        }

        // ---- shooting and passing ------------------------------------------------

        static bool Jumper(Act a) => a == Act.JumpShot || a == Act.StepbackShot || a == Act.Fade;

        /// <summary>Seconds a personal release adds or saves.</summary>
        static float Tempo(Agent a, Act act) => !Jumper(act) ? 0 : a.Style.form == "compact" ? -0.07f : a.Style.form == "high" ? 0.05f : a.Style.form == "push" ? 0.06f : a.Style.form == "drift" ? -0.02f : 0;

        /// <summary>Every form gives something and costs something. On an average look they come out even.</summary>
        static float StyleShot(Agent a, Act act, float contest)
        {
            if (!Jumper(act)) return 0;
            switch (a.Style.form)
            {
                case "high": return 0.05f * contest - 0.012f;
                case "compact": return -0.008f;
                case "push": return 0.016f - 0.05f * contest;
                case "drift": return act == Act.Fade ? 0.02f : -0.004f;
                default: return 0;
            }
        }

        /// <summary>Players lean towards the shots they trust.</summary>
        static float ShotTaste(Agent a, Act act, bool offCatch)
        {
            if (!Jumper(act) && act != Act.Hook) return 0;
            float share = Moves.Share(a.Style, Moves.Shot, ShotKind(act, offCatch));
            return M.Clamp((share - 0.2f) * 0.12f, -0.02f, 0.05f);
        }

        static int ShotKind(Act act, bool offCatch) => act == Act.StepbackShot ? 2 : act == Act.Fade ? 3 : act == Act.Hook ? 4 : offCatch ? 0 : 1;

        /// <summary>What he has in mind this trip, 0 to 1. The same all through it, so weighing a shot twice gives one answer.</summary>
        float Whim(Agent a)
        {
            float x = MathF.Sin(Trip * 12.9898f + a.Spec.number * 78.233f) * 43758.547f;
            return x - MathF.Floor(x);
        }

        static float TwoHanded(Agent a)
        {
            float two = Moves.Share(a.Style, Moves.Finish, Moves.TwoHand), all = 0;
            for (int i = Moves.OneHand; i < Moves.FinishCount; i++) all += Moves.Share(a.Style, Moves.Finish, i);
            return all > 0 ? two / all : 1;
        }

        /// <summary>Settles how a drive ends: which layup or which dunk.</summary>
        int PickFinish(Agent a, Act act, bool alone)
        {
            switch (act)
            {
                case Act.Euro: return Moves.Euro;
                case Act.Floater: return Moves.Floater;
                case Act.DunkTwo: return Moves.TwoHand;
                case Act.AlleyOop: return Moves.OneHand;
                case Act.DunkOne: return Pick(a.Style, Moves.OneHand, Moves.FinishCount, Moves.TwoHand, -1, alone ? 9 : 1.5f);
                default: return Pick(a.Style, 0, Moves.OneHand, Moves.Euro, Moves.Floater);
            }
        }

        /// <summary>One of a run of finishes by his shares. With nobody near, the showy ones come out.</summary>
        int Pick(StyleSpec style, int from, int to, int not, int nor = -1, float show = 1)
        {
            float Of(int i) => i == not || i == nor ? 0 : Moves.Share(style, Moves.Finish, i) * (i >= Moves.Hawk ? show : 1);
            float all = 0;
            for (int i = from; i < to; i++) all += Of(i);
            float roll = rng.Next() * all;
            for (int i = from; i < to; i++) { roll -= Of(i); if (roll < 0) return i; }
            return from;
        }

        readonly float[] options = new float[Moves.PassCount];

        int PickPass(Agent from, Vec2 to, bool safe)
        {
            float dist = Vec2.Distance(from.Pos, to), all = 0;
            for (int i = 0; i < Moves.PassCount; i++)
            {
                float w = i == Moves.Bounce ? 0 : Moves.Share(from.Style, Moves.Pass, i);
                if (dist > 30 && i != Moves.Whip) w *= i == Moves.Over ? 3 : 0.3f;
                if (i == Moves.Whip && dist < 8) w *= 0.4f;
                if ((i == Moves.BackPass || i == Moves.NoLook) && (safe || dist < 7)) w = 0;
                if (i == Moves.BackPass && dist > 18) w = 0;
                options[i] = w;
                all += w;
            }
            float roll = rng.Next() * all;
            for (int i = 0; i < Moves.PassCount; i++) { roll -= options[i]; if (roll < 0) return i; }
            return 0;
        }
    }
}
