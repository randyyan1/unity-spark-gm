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

        // On the way out nobody walks through the coach or the staff.
        float near = 9;
        for (int club = 0; club < 6; club++)
        {
            var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true });
            foreach (var t in spec.teams) t.name += new string('x', club);
            var show = new Show(spec, bodies, moves, letters);
            show.Command("", "room", "pre", "0", "");
            for (int i = 0; i < 12; i++) { show.Command("", "roomnext", "", "", ""); for (int k = 0; k < 10; k++) show.Update(1 / 30f); }
            show.Command("", "roomout", "", "", "");
            for (int k = 0; k < 30 * 5 && show.Speech.Active; k++)
            {
                show.Update(1 / 30f);
                if (!show.Speech.Active) break;
                var staff = show.Actors.Where(a => a.Player == null).ToList();
                foreach (var a in show.Actors.Where(a => a.Player != null && a.Walk.Speed.Length() > 0.3f))
                    foreach (var s in staff) near = Math.Min(near, System.Numerics.Vector2.Distance(a.Walk.At, s.Walk.At));
            }
        }
        check(near > 0.5f, $"leaving: nobody comes nearer to the staff than {near:0.00} m");

        // Seated players start seated (no mid-air drop onto chairs) and no elbow/forearm/hand perforates a thigh or torso.
        {
            var spec = JsonSerializer.Deserialize<MatchSpec>(File.ReadAllText(Res + "sample-match.json"), new JsonSerializerOptions { IncludeFields = true });
            var show = new Show(spec, bodies, moves, letters);
            for (int i = 0; i < 15; i++) show.Update(1 / 30f); // players were standing/moving on court first
            var skel = bodies.Skeleton;
            int armL = skel.Find("ArmL"), armR = skel.Find("ArmR"), thighL = skel.Find("ThighL"), thighR = skel.Find("ThighR"), chest = skel.Find("Chest");
            float maxSitHip = 0f, minLimbLeg = 9f, minArmSide = 9f;
            string limbWho = "", armWho = "";
            foreach (string m in new[] { "pre", "half", "post" })
            {
                show.Command("", "room", m, "0", "");
                for (int step = 0; step < 45; step++)
                {
                    show.Update(1 / 30f);
                    if (step == 18) show.Command("", "roomnext", "", "", "");
                    foreach (var a in show.Actors)
                    {
                        var b = a.Body;
                        if (b.Sitting && m != "half") maxSitHip = Math.Max(maxSitHip, b.Joint(0).Y);
                        for (int s = 0; s < 2; s++)
                        {
                            int arm = s == 0 ? armL : armR;
                            var elbow = b.Pose.Pos[arm + 1];
                            var wrist = b.Pose.Pos[arm + 2];
                            if (!b.Sitting)
                            {
                                var way = System.Numerics.Vector3.Transform(System.Numerics.Vector3.Normalize(elbow - b.Pose.Pos[arm]), System.Numerics.Quaternion.Conjugate(b.Pose.World[chest]));
                                if (-way.Y > 0.75f && MathF.Abs(way.Z) < 0.1f && way.X * (s == 0 ? -1 : 1) < minArmSide) { minArmSide = way.X * (s == 0 ? -1 : 1); armWho = $"{a.Name} m={m} step={step} s={s} {b.Showing}"; }
                            }
                            for (int l = 0; l < 2; l++)
                            {
                                int th = l == 0 ? thighL : thighR;
                                var hip = b.Pose.Pos[th];
                                var knee = b.Pose.Pos[th + 1];
                                var ab = knee - hip;
                                float len2 = ab.LengthSquared();
                                if (len2 < 1e-5f) continue;
                                foreach (var (tag, pt) in new[] { ("elbow", elbow), ("fore", (elbow + wrist) * 0.5f), ("wrist", wrist) })
                                {
                                    float t = Math.Max(0f, Math.Min(1f, System.Numerics.Vector3.Dot(pt - hip, ab) / len2));
                                    float d = System.Numerics.Vector3.Distance(pt, hip + ab * t);
                                    if (d < minLimbLeg) { minLimbLeg = d; limbWho = $"{a.Name} sit={b.Sitting} m={m} step={step} {tag} s={s} l={l}"; }
                                }
                            }
                        }
                    }
                }
            }
            check(maxSitHip < 0.72f, $"seated players never spawn or drop from standing height (max seated hip {maxSitHip:0.00} m)");
            check(minLimbLeg > 0.115f, $"elbows, forearms and hands clear thighs and knees (closest {minLimbLeg * 100f:0.0} cm; {limbWho})");
            check(minArmSide > 0.12f, $"hanging arms stay clear of the trunk without fusing ({minArmSide:0.00}; {armWho})");
        }
    }
}
