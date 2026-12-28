using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text.Json;
using Bm.Match;

/// <summary>Runs whole practices with their bodies, as the page would, and looks for what would be wrong on screen or in the marks.</summary>
static class PracticeRun
{
    static readonly JsonSerializerOptions fields = new JsonSerializerOptions { IncludeFields = true };
    static readonly string Res = Path.Combine(AppContext.BaseDirectory, "../../../../Assets/Match/Resources/");
    static readonly string[] kinds = { "shooting", "ones", "offense", "defense", "sprints", "scrimmage" };

    static Show Stage(MatchSpec spec)
    {
        var bodies = new BodyData(File.ReadAllBytes(Res + "bodies.bytes"));
        bodies.Skeleton.People = new People(File.ReadAllBytes(Res + "people.bytes"), bodies.Skeleton);
        return new Show(spec, bodies, new MotionLibrary(File.ReadAllBytes(Res + "motion.bytes"), bodies.Skeleton), new Letters(File.ReadAllBytes(Res + "letters.bytes")));
    }

    /// <summary>Whether a spot is between the left and right edges of a 16 by 10 picture.</summary>
    static bool InPicture(Eye eye, Vector3 at)
    {
        Vector3 f = Vector3.Normalize(eye.Look - eye.At), r = Vector3.Normalize(new Vector3(f.Z, 0, -f.X)), to = at - eye.At;
        float deep = Vector3.Dot(to, f);
        return deep > 0 && MathF.Abs(Vector3.Dot(to, r)) < deep * MathF.Tan(eye.Fov * MathF.PI / 360) * 1.6f;
    }

    static JsonElement? Said(Show show, string type)
    {
        JsonElement? found = null;
        while (show.Outbox.Count > 0) { var j = JsonDocument.Parse(show.Outbox.Dequeue()).RootElement; if (j.GetProperty("type").GetString() == type) found = j; }
        return found;
    }

    static float Best(JsonElement? drill) => drill.Value.GetProperty("players").EnumerateObject().Average(p => p.Value[2].GetSingle());

    static bool Sound(Show show) => show.Actors.All(a => !float.IsNaN(a.Body.Chest.X) && a.Body.Chest.Y > 0.1f && MathF.Abs(a.Body.World.X) < 18 && MathF.Abs(a.Body.World.Z) < 12) && !float.IsNaN(show.Eye.At.X);

    public static void Checks(Action<bool, string> check)
    {
        Console.WriteLine("Practice");
        var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), fields);
        check(Stage(spec).Practice == null, "an ordinary match is not a practice");
        spec.practice = new PracticeSpec { drills = kinds.Select(k => new DrillSpec { id = k, kind = k, reps = k == "sprints" ? 2 : 4, seconds = 40 }).ToArray() };
        spec.occasion = new OccasionSpec { kind = "practice" };
        var show = Stage(spec);
        check(Said(show, "practice") != null, "it says it knows how to run a practice");
        for (int i = 0; i < 60; i++) show.Update(1 / 20f);
        check(show.Crowd.Now.Empty >= 1 && show.Crowd.Now.Noise <= 0 && !show.Huddle.Active, "the building is empty and quiet");
        check(Sound(show) && show.Actors.Count == show.Sim.Sides.Sum(s => s.Roster.Count) + 1 + show.Sideline.Staff(0).Take(3).Count(), $"everybody is round the coach ({show.Actors.Count} people)");
        float live = 0;
        for (int d = 0; d < kinds.Length; d++)
        {
            show.Command("", "drill", d.ToString(), "", "");
            JsonElement? end = null;
            bool sound = true, apart = true;
            float t = 0;
            for (; t < 400 && end == null; t += 0.05f)
            {
                show.Update(0.05f);
                sound &= Sound(show);
                if (kinds[d] == "ones" && show.Sim.Phase == Phase.Live) apart &= show.Now.Agents.Count(a => MathF.Abs(a.Z) < 18) <= 5;
                var said = Said(show, "drill");
                if (said != null && said.Value.GetProperty("done").GetBoolean()) end = said;
            }
            check(end != null && sound, $"{kinds[d]}: runs to its end with everybody in one piece ({t:0} s)");
            if (end == null) return;
            if (kinds[d] == "sprints") live = Best(end);
            if (kinds[d] == "ones") check(apart, "one on one: the others keep out of the way");
            if (kinds[d] == "offense" || kinds[d] == "defense") check(end.Value.GetProperty("reps").EnumerateArray().Count() == 4 && end.Value.GetProperty("reps").EnumerateArray().All(r => r.GetProperty("side").GetInt32() == (kinds[d] == "offense" ? 0 : 1)), $"{kinds[d]}: the same side has the ball every trip");
        }
        foreach (int d in new[] { 2, 4 })
        {
            show.Command("", "drill", d.ToString(), "", "");
            int seen = 0, all = 0, close = 0;
            for (int i = 0; i < 400; i++)
            {
                show.Update(0.05f);
                if (i < 20) continue;
                all++;
                if (InPicture(show.Eye, show.Sideline.Coaches[0].Body.World + new Vector3(0, 1.6f, 0))) seen++;
                var men = show.Actors.Where(a => a.Player != null).Select(a => a.Body.World).ToList();
                for (int p = 0; p < men.Count; p++) for (int q = p + 1; q < men.Count; q++) if (Vector3.Distance(men[p], men[q]) < 0.7f) close++;
            }
            check(seen == all, $"{kinds[d]}: behind the coach, the coach is in the picture ({seen} of {all})");
            if (kinds[d] == "sprints") check(close < all / 5, $"sprints: they do not run on top of each other ({close} close pairs in {all} pictures)");
        }
        show.Command("", "drill", "2", "", "");
        for (int i = 0; i < 100; i++) show.Update(0.05f);
        show.Command("", "whistle", "", "", "");
        check(Said(show, "drill")?.GetProperty("done").GetBoolean() == true, "the whistle stops a drill");
        foreach (int d in new[] { 0, 4, 5 })
        {
            show.Command("", "drill", d.ToString(), "", "");
            show.Update(0.05f);
            show.Command("", "skip", "", "", "");
            var said = Said(show, "drill");
            check(said?.GetProperty("done").GetBoolean() == true, $"{kinds[d]}: can be played out unseen");
            if (kinds[d] == "sprints") check(MathF.Abs(Best(said) - live) < 0.5f, $"line runs take as long unseen as they do on screen ({Best(said):0.0} s against {live:0.0} s)");
            show.Update(0.05f);
            check(Sound(show), $"{kinds[d]}: and the talk after it looks right");
        }
    }

    /// <summary>What the coach does during a drill has to change the drill, there and then.</summary>
    public static void Calls(Action<bool, string> check)
    {
        Console.WriteLine("Coaching a drill");
        var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), fields);
        spec.practice = new PracticeSpec { drills = kinds.Select(k => new DrillSpec { id = k, kind = k, reps = k == "sprints" ? 3 : k == "ones" ? 10 : 6, seconds = 60 }).ToArray() };
        spec.occasion = new OccasionSpec { kind = "practice" };
        var show = Stage(spec);
        check(Said(show, "practice")?.TryGetProperty("calls", out _) == true, "it says the coach can step in");
        bool whole = true;
        JsonElement? Go(float t, Func<JsonElement, bool> until = null)
        {
            JsonElement? last = null;
            for (float x = 0; x < t; x += 0.05f)
            {
                show.Update(0.05f);
                whole &= Sound(show);
                var said = Said(show, "drill");
                if (said == null) continue;
                last = said;
                if (until != null && until(said.Value)) break;
            }
            return last;
        }
        void Say(string name, string a = "", string b = "", string c = "") => show.Command("", name, a, b, c);
        var look = show.Eye.At;
        int angles = 0;
        for (int i = 0; i < 9; i++) { Go(1); if (show.Eye.At != look) { angles++; look = show.Eye.At; } }
        check(angles == 2 || angles == 3, $"the talk is still pictures, one after another ({angles} cuts in 9 s)");

        Say("drill", "0");
        Go(6);
        var man = show.Sim.Sides[1].Roster[2];
        Say("work", man.Spec.id);
        var now = Go(4);
        check(now.Value.GetProperty("helped").EnumerateObject().Any(), "the assistants work with somebody too");
        check(Vector3.Distance(show.Sideline.Coaches[0].Body.World, show.ActorOf(man).Body.World) < 2.2f, "the coach goes over to the shooter");
        var end = Go(80, j => j.GetProperty("done").GetBoolean());
        check(end.Value.GetProperty("worked").TryGetProperty(man.Spec.id, out _), "and the shots he took there are counted");

        Say("drill", "2");
        Say("tell", "post");
        Go(1);
        check(show.Sim.Told == "post", "a play is called");
        for (int i = 0; i < 400 && show.Sim.Reps.Count < 2; i++) Go(0.5f);
        Say("tell", "three");
        end = Go(200, j => j.GetProperty("done").GetBoolean());
        var calls = end.Value.GetProperty("reps").EnumerateArray().Select(r => r.GetProperty("call").GetString()).ToList();
        check(calls[0] == "post" && calls[calls.Count - 1] == "three", $"every trip knows what was called ({string.Join(", ", calls)})");

        Say("drill", "3");
        Go(4);
        Say("tell", "2-3 Zone");
        check(show.Sim.Sides[0].Tactics.defense == "2-3 Zone", "a coverage changes at once");
        var one = show.Sim.Sides[0].Five[0];
        Say("teach", one.Spec.id, "1");
        look = show.Eye.At;
        Go(0.5f);
        check(one.Coached > 0 && Vector3.Distance(show.Eye.Look, show.Sideline.Coaches[0].Body.World) < 2.5f, "a word to one player lifts him, and the coach's face is on screen");
        Go(4);
        Say("whistle");
        check(show.Sim.Sides.All(s => s.Roster.All(a => a.Coached == 0)), "nothing of it stays when the drill is over");
        Go(1);
        Say("drill", "4");
        Go(2.5f);
        Say("push", "push");
        end = Go(200, j => j.GetProperty("done").GetBoolean());
        check(end != null && whole, "pushed runs come to their end, everybody in one piece");

        // What the calls are worth, over many trips.
        var sim = show.Sim;
        float Each(string kind, Func<MatchSim, string> call, Func<Rep, float> worth)
        {
            float all = 0;
            int n = 0;
            for (int k = 0; k < 40; k++)
            {
                sim.BeginDrill(new DrillSpec { id = kind, kind = kind, reps = 10 }, sim.Sides[0].Five.ToArray(), sim.Sides[1].Five.ToArray());
                int seen = -1;
                for (int guard = 0; guard < 9000 && sim.Phase != Phase.Break; guard++)
                {
                    if (seen != sim.Reps.Count) { seen = sim.Reps.Count; sim.Tell(call(sim)); }
                    sim.Step(0.1f);
                }
                foreach (var r in sim.Reps) { all += worth(r); n++; }
            }
            return all / n;
        }
        float Won(Rep r) => r.Points > 0 || r.Fouled ? 1 : 0;
        float right = Each("ones", s => MatchSim.Weapon(s.One), Won), none = Each("ones", s => "auto", Won), wrong = Each("ones", s => MatchSim.Weapon(s.One) == "gap" ? "crowd" : "gap", Won);
        check(right < none - 0.05f && wrong > right + 0.1f, $"one on one: the right word stops more of them (scored {right:P0}, {none:P0} without a word, {wrong:P0} with the wrong one)");
        var plays = new[] { "pnr", "iso", "three", "post" };
        float mixed = Each("offense", s => plays[s.Reps.Count / 2 % 4], r => r.Points), same = Each("offense", s => "iso", r => r.Points), alone = Each("offense", s => "auto", r => r.Points);
        check(mixed > same, $"offense: mixing the calls beats calling one all day ({mixed:0.00} a trip, {same:0.00} the same, {alone:0.00} on their own)");
    }

    /// <summary>practice specs.json [rounds]: what these squads manage in each drill, to set the marks by.</summary>
    public static int Measure(string[] args)
    {
        var pool = JsonSerializer.Deserialize<MatchSpec[]>(File.ReadAllText(args[1]), fields);
        int rounds = args.Length > 2 ? int.Parse(args[2]) : 4;
        var got = new Dictionary<string, List<string>>();
        for (int n = 0; n < pool.Length * rounds; n++)
        {
            var spec = JsonSerializer.Deserialize<MatchSpec>(JsonSerializer.Serialize(pool[n % pool.Length], fields), fields);
            spec.seed = n + 1;
            var show = Stage(spec);
            for (int d = 0; d < spec.practice.drills.Length; d++)
            {
                show.Outbox.Clear();
                show.Command("", "drill", d.ToString(), "", "");
                show.Command("", "skip", "", "", "");
                JsonElement? said = Said(show, "drill");
                Console.WriteLine(spec.practice.drills[d].id + "\t" + (n % pool.Length) + "\t" + said.Value.GetRawText());
            }
        }
        return 0;
    }
}
