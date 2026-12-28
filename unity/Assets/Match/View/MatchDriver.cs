using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace Bm.Match.View
{
    /// <summary>
    /// The one object in the scene. The page sends it a game to play and the coach's orders; it sends back what
    /// the coach's screen needs. Press Play in the Editor and it runs a sample game instead.
    /// </summary>
    public sealed class MatchDriver : MonoBehaviour
    {
        [Serializable] class Order { public string id = "", name = "", a = "", b = "", c = ""; }

        Show show;
        Painter painter;
        Speakers speakers;
        BodyData bodies;
        MotionLibrary motion;
        Letters letters;
        Camera eye;
        float volume = 0.7f, slow, settle;

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void BmPost(string text);
#else
        static void BmPost(string text) { }
#endif

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (FindAnyObjectByType<MatchDriver>() == null) new GameObject("Match").AddComponent<MatchDriver>();
        }

        void Awake()
        {
            Application.runInBackground = true;
            QualitySettings.vSyncCount = 1;
            eye = Camera.main;
            if (eye == null) eye = new GameObject("Camera") { tag = "MainCamera" }.AddComponent<Camera>();
            if (eye.GetComponent<AudioListener>() == null) eye.gameObject.AddComponent<AudioListener>();
            eye.clearFlags = CameraClearFlags.SolidColor;
            eye.backgroundColor = new Color(0.004f, 0.004f, 0.006f);
            eye.nearClipPlane = 0.1f;
            eye.farClipPlane = 220;
            eye.allowHDR = false;
            eye.allowMSAA = true;
            bodies = new BodyData(Resources.Load<TextAsset>("bodies").bytes);
            var people = Resources.Load<TextAsset>("people");
            if (people != null)
            {
                bodies.Skeleton.People = new People(people.bytes, bodies.Skeleton);
                bodies.Skeleton.People.Lighten(Resources.Load<TextAsset>("people_light").bytes);
            }
            motion = new MotionLibrary(Resources.Load<TextAsset>("motion").bytes, bodies.Skeleton);
            foreach (var (plan, visitors) in LockerRoom.All)
            {
                var light = Resources.Load<TextAsset>(LockerRoom.Name(plan, visitors));
                if (light != null) LockerRoom.Baked[light.name] = light.bytes;
            }
            letters = new Letters(Resources.Load<TextAsset>("letters").bytes);
            var kits = Resources.Load<TextAsset>("kits");
            if (kits != null) Kits.Loaded = new Kits(kits.bytes);
            speakers = new Speakers(gameObject);
        }

        void Start()
        {
            BmPost("{\"type\":\"ready\"}");
#if UNITY_EDITOR
            var sample = Resources.Load<TextAsset>("sample-match");
            if (sample != null) { Load(sample.text); show.Command("", "start", "", "", ""); }
#endif
        }

        // ---- called from the page --------------------------------------------------

        public void Load(string json)
        {
            painter?.Dispose();
            var spec = JsonUtility.FromJson<MatchSpec>(json);
            // The home side's mascot, and its dancers in its colours. Practice sides are called BOS-1 and BOS-2 and have neither.
            var mascot = Resources.Load<TextAsset>("Mascots/" + spec.teams[0].id);
            var squad = mascot != null ? Resources.Load<TextAsset>("squad") : null;
            show = new Show(spec, bodies, motion, letters, mascot != null ? mascot.bytes : null, squad != null ? squad.bytes : null);
            painter = new Painter(show, bodies, letters, eye);
            settle = 3;
            slow = 0;
            Detail();
        }

        public void Do(string json)
        {
            if (show == null) return;
            var o = JsonUtility.FromJson<Order>(json);
            if (o.name == "volume") { volume = Mathf.Clamp01(float.Parse(o.a, System.Globalization.CultureInfo.InvariantCulture)); return; }
            if (o.name == "quality") { SetQuality(o.a); return; }
            show.Command(o.id, o.name, o.a, o.b, o.c);
        }

        /// <summary>A click on the picture: "x,y" from the bottom left, 0 to 1.</summary>
        public void Click(string at)
        {
            if (show == null) return;
            if (show.Intro != null && show.Intro.Active) { show.Command("", "nextintro", "", "", ""); return; }
            if (show.InReplay || show.Stands.Active) { show.Command("", "skipreplay", "", "", ""); return; }
            var p = at.Split(',');
            var c = System.Globalization.CultureInfo.InvariantCulture;
            string id = painter.Pick(new Vector2(float.Parse(p[0], c), float.Parse(p[1], c)));
            if (id != null) BmPost(new Json().Open().Add("type", "pick").Add("playerId", id).Close().ToString());
        }

        public void Unload(string _)
        {
            painter?.Dispose();
            painter = null;
            show = null;
        }

        void Update()
        {
            if (show == null) return;
            // Below four pictures a second the match slows down; above it the clock keeps time, or a tired laptop would see half the baskets.
            float dt = Mathf.Min(0.25f, Time.unscaledDeltaTime);
            show.Update(dt);
            painter.Frame();
            speakers.Update(show, dt, volume);
            while (show.Outbox.Count > 0) BmPost(show.Outbox.Dequeue());
            Adapt(Time.unscaledDeltaTime);
        }

        // Each step down gives up the least noticeable thing left: the finishing pass (only ever on when somebody picks High),
        // fine pixels, half the crowd, reflections, then more pixels.
        static readonly (int quality, float sharp)[] steps = { (3, 1.25f), (2, 1.25f), (2, 1), (1, 1), (0, 1), (0, 0.8f), (0, 0.65f) };
        int step, counted, stuck;
        bool chosen;
        float spent;

        /// <summary>Drops detail when the machine cannot hold about forty frames a second, and never flickers back.</summary>
        void Adapt(float real)
        {
            counted++;
            spent += real;
            if (spent > 5)
            {
                BmPost(new Json().Open().Add("type", "speed").Add("fps", counted / spent).Add("quality", painter.Quality).Add("step", step).Close().ToString());
                spent = counted = 0;
            }
            settle -= Math.Min(real, 1);
            if (settle > 0 || chosen || step == steps.Length - 1) return;
            // Frames this long mean there is no graphics card to speak of: go straight to the bottom rather than step by step.
            stuck = real > 0.5f ? stuck + 1 : 0;
            slow += (Math.Min(real, 0.1f) - slow) * 0.03f;
            if (stuck < 2 && slow < 0.0255f) return;
            step = stuck >= 2 ? steps.Length - 1 : step + 1;
            Detail();
            slow = 0;
            settle = 3;
        }

        /// <summary>High, medium and low stay put. Auto starts one below high, without the finishing pass, and finds its own level.</summary>
        void SetQuality(string level)
        {
            chosen = level != "auto";
            step = level == "low" ? 5 : level == "medium" ? 3 : level == "high" ? 0 : 1;
            slow = 0;
            settle = 3;
            Detail();
        }

        void Detail()
        {
            painter.Quality = Math.Min(2, steps[step].quality);
            bool rich = steps[step].quality == 3 && Finish.Possible;
            var finish = eye.GetComponent<Finish>();
            if (rich && finish == null) finish = eye.gameObject.AddComponent<Finish>();
            if (finish != null) finish.enabled = rich;
            painter.Rich = steps[step].quality == 3;
            BmPost(new Json().Open().Add("type", "sharpness").Add("ratio", steps[step].sharp).Close().ToString());
        }

#if UNITY_EDITOR
        void OnGUI()
        {
            if (show == null) return;
            var f = show.Now;
            GUI.Label(new Rect(12, 8, 700, 24), $"{show.Sim.Sides[0].Spec.name} {f.HomeScore}  {show.Sim.Sides[1].Spec.name} {f.AwayScore}   Q{f.Q} {MatchSim.ClockText(f.Clock)}   {1 / Mathf.Max(0.001f, Time.smoothDeltaTime):0} fps, quality {painter.Quality}");
            float x = 12;
            void Button(string text, string name, string a = "")
            {
                if (GUI.Button(new Rect(x, 34, 84, 24), text)) show.Command("", name, a, "", "");
                x += 88;
            }
            foreach (var v in new[] { Views.Broadcast, Views.Coach, Views.Low, Views.Baseline, Views.Top, Views.Follow }) Button(v, "camera", v);
            Button("1x", "speed", "1"); Button("4x", "speed", "4"); Button("Timeout", "timeout"); Button("Resume", "resume"); Button("Fire up", "talk", "fire"); Button("Key plays", "viewing", "key");
        }
#endif
    }
}
