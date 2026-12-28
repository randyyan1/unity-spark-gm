using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Bm.Match
{
    /// <summary>Writes the messages the coach's screen reads. Small on purpose: objects, arrays, strings and numbers.</summary>
    public sealed class Json
    {
        readonly StringBuilder b = new StringBuilder();
        bool comma;

        void Next() { if (comma) b.Append(','); comma = true; }
        public Json Open(string key = null) { Key(key); b.Append('{'); comma = false; return this; }
        public Json Close() { b.Append('}'); comma = true; return this; }
        public Json List(string key = null) { Key(key); b.Append('['); comma = false; return this; }
        public Json End() { b.Append(']'); comma = true; return this; }
        void Key(string key) { Next(); if (key != null) { Quote(key); b.Append(':'); } }

        public Json Add(string key, string v) { Key(key); if (v == null) b.Append("null"); else Quote(v); return this; }
        public Json Add(string key, int v) { Key(key); b.Append(v); return this; }
        public Json Add(string key, bool v) { Key(key); b.Append(v ? "true" : "false"); return this; }
        public Json Add(string key, float v) { Key(key); b.Append(v.ToString("0.##", CultureInfo.InvariantCulture)); return this; }
        /// <summary>Text that is already JSON.</summary>
        public Json Raw(string key, string json) { Key(key); b.Append(json); return this; }

        void Quote(string s)
        {
            b.Append('"');
            foreach (char c in s)
                if (c == '"' || c == '\\') b.Append('\\').Append(c);
                else if (c < ' ') b.Append("\\u").Append(((int)c).ToString("x4"));
                else b.Append(c);
            b.Append('"');
        }

        public override string ToString() => b.ToString();

        static void Box(Json j, BoxLine b) => j.List("box").Add(null, b.min).Add(null, b.pts).Add(null, b.fgm).Add(null, b.fga).Add(null, b.tpm).Add(null, b.tpa).Add(null, b.ftm).Add(null, b.fta)
            .Add(null, b.oreb).Add(null, b.dreb).Add(null, b.ast).Add(null, b.stl).Add(null, b.blk).Add(null, b.to).Add(null, b.pf).Add(null, b.pm).End();

        /// <summary>The whole coaching picture at this moment, plus whatever is new in the logs since last time.</summary>
        public static string State(MatchSim m, ref int events, ref int shots, ref int decisions)
        {
            var j = new Json();
            j.Open().Add("type", "state").Add("q", m.Q).Add("clock", m.Clock).Add("shotClock", m.ShotClock).Add("offense", m.Offense).Add("phase", m.Phase.ToString())
                .Add("breakKind", m.BreakKind).Add("breakSide", m.BreakSide).Add("timeoutAsked", m.TimeoutAsked).Add("autoSubs", m.AutoSubs);
            j.List("sides");
            foreach (var s in m.Sides)
            {
                j.Open().Add("score", s.Score).Add("fouls", s.Fouls).Add("timeouts", s.Timeouts).Add("run", s.Run).Add("momentum", s.Momentum).Add("focus", s.FocusId).Add("double", s.DoubleId)
                    .Add("shoutReadyAt", s.ShoutReadyAt);
                j.List("byQuarter");
                foreach (int q in s.ByQuarter) j.Add(null, q);
                j.End().List("lineup");
                foreach (var a in s.Five) j.Add(null, a.Spec.id);
                j.End().List("queue");
                foreach (var q in s.Queue) j.Open().Add("outId", q.outId).Add("inId", q.inId).Close();
                j.End();
                var t = s.Tactics;
                j.Open("tactics").Add("offense", t.offense).Add("defense", t.defense).Add("pace", t.pace).Add("threeVolume", t.threeVolume).Add("defIntensity", t.defIntensity).Add("crashBoards", t.crashBoards).Close();
                j.Open("play").Add("type", s.PlayType).Add("playerId", string.IsNullOrEmpty(s.PlayTargetId) ? null : s.PlayTargetId).Add("keep", s.KeepPlay).Close();
                j.Open("matchups");
                foreach (var kv in s.Matchups) j.Add(kv.Key, kv.Value);
                j.Close().Close();
            }
            j.End().Open("players");
            foreach (var s in m.Sides)
                foreach (var a in s.Roster)
                {
                    j.Open(a.Spec.id).Add("energy", a.Energy).Add("confidence", a.Confidence).Add("out", a.FouledOut);
                    Box(j, a.Box);
                    j.Close();
                }
            j.Close().List("events");
            for (; events < m.Events.Count; events++)
            {
                var e = m.Events[events];
                j.Open().Add("q", e.q).Add("clock", e.clock).Add("type", e.type).Add("text", e.text).Add("hScore", e.hScore).Add("aScore", e.aScore);
                if (e.teamId != "") j.Add("teamId", e.teamId);
                if (e.playerId != "") j.Add("playerId", e.playerId);
                if (e.pts != 0) j.Add("pts", e.pts);
                j.Close();
            }
            j.End().List("shots");
            for (; shots < m.Shots.Count; shots++)
            {
                var s = m.Shots[shots];
                j.Open().Add("side", s.side).Add("q", s.q).Add("playerId", s.playerId).Add("zone", s.zone).Add("made", s.made).Add("x", s.x).Add("z", s.z).Close();
            }
            j.End().List("decisions");
            for (; decisions < m.Decisions.Count; decisions++)
            {
                var d = m.Decisions[decisions];
                j.Open().Add("q", d.q).Add("clock", d.clock).Add("margin", d.margin).Add("type", d.type).Raw("detail", string.IsNullOrEmpty(d.detail) ? "null" : d.detail).Add("auto", d.auto).Close();
            }
            j.End().Open("morale");
            foreach (var kv in m.MoraleDelta) j.Add(kv.Key, kv.Value);
            j.Close();
            if (m.Phase == Phase.Over) Learned(j, m);
            return j.Close().ToString();
        }

        /// <summary>What every player tried tonight and what worked, by kind and move: [worked, tried].</summary>
        static void Learned(Json j, MatchSim m)
        {
            j.Open("moves");
            foreach (var s in m.Sides)
                foreach (var a in s.Roster)
                {
                    if (a.Box.min <= 0) continue;
                    j.Open(a.Spec.id);
                    for (int k = 0; k < 4; k++)
                    {
                        if (a.Moves.Total(k) == 0) continue;
                        j.Open(Moves.Kinds[k]);
                        for (int i = 0; i < Moves.Ids[k].Length; i++)
                            if (a.Moves.Tried(k, i) > 0) j.List(Moves.Ids[k][i]).Add(null, a.Moves.Worked(k, i)).Add(null, a.Moves.Tried(k, i)).End();
                        j.Close();
                    }
                    j.Close();
                }
            j.Close();
        }

        public static string Reply(string id, Reply r)
        {
            var j = new Json().Open().Add("type", "reply").Add("id", id).Add("ok", r.ok).Add("message", r.message);
            j.List("reactions");
            foreach (var x in r.reactions) j.Open().Add("playerId", x.playerId).Add("name", x.name).Add("mood", x.mood).Add("delta", x.delta).Close();
            return j.End().Close().ToString();
        }
    }
}
