using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using Bm.Match;

// The locker room before, at half and after a match, clicked through at every pace: nobody may fall apart on the way.
static class RoomRun
{
    static readonly string Res = Path.Combine(AppContext.BaseDirectory, "../../../../Assets/Match/Resources/");

    public static void Checks(Action<bool, string> check)
    {
        Console.WriteLine("Locker room");
        var bodies = new BodyData(File.ReadAllBytes(Res + "bodies.bytes"));
        bodies.Skeleton.People = new People(File.ReadAllBytes(Res + "people.bytes"), bodies.Skeleton);
        var moves = new MotionLibrary(File.ReadAllBytes(Res + "motion.bytes"), bodies.Skeleton);
        var letters = new Letters(File.ReadAllBytes(Res + "letters.bytes"));
        foreach (string moment in new[] { "pre", "half", "post" })
        {
            string wrong = "";
            for (int night = 0; night < 8 && wrong == ""; night++)
            {
                var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true });
                // Who gets ready how goes by the number on the shirt.
                foreach (var p in spec.teams.SelectMany(t => t.players)) p.number += night;
                var show = new Show(spec, bodies, moves, letters);
                var random = new Random(night);
                float dt = night % 2 == 0 ? 0.25f : 1 / 30f;
                try
                {
                    // They have been out on the floor before, and in here before.
                    for (int i = 0; i < 20; i++) show.Update(dt);
                    if (night % 3 > 0) { show.Command("", "room", "pre", "", ""); for (int i = 0; i < 40; i++) show.Update(dt); show.Command("", "roomskip", "", "", ""); for (int i = 0; i < 20; i++) show.Update(dt); }
                    show.Command("", "room", moment, night % 4 < 2 ? "1" : "0", "");
                    for (int shot = 0; shot < 9 && wrong == ""; shot++)
                    {
                        for (double left = random.NextDouble() * 4; left > 0; left -= dt)
                        {
                            show.Update(dt);
                            if (show.Actors.Any(a => float.IsNaN(a.Body.Chest.X)) || float.IsNaN(show.Eye.At.X)) wrong = "somebody is nowhere";
                        }
                        show.Command("", "roomnext", "", "", "");
                    }
                }
                catch (ArithmeticException e) { wrong = e.Message; }
            }
            check(wrong == "", $"{moment}: eight nights, skipping through the scenes {wrong}");
        }
    }
}
