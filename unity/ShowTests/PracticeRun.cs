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
        check(Sound(show) && show.Actors.Count == show.Sim.Sides.Sum(s => s.Roster.Count) + 1, $"everybody is round the coach ({show.Actors.Count} people)");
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
