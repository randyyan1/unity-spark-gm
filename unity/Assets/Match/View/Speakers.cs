using System.Collections.Generic;
using UnityEngine;

namespace Bm.Match.View
{
    /// <summary>Every sound in the building, made from noise and tones when the match loads, so there are no recordings to licence.</summary>
    public sealed class Speakers
    {
        const int Rate = 22050;
        readonly Dictionary<Sound, AudioClip> clips = new Dictionary<Sound, AudioClip>();
        readonly AudioSource[] voices = new AudioSource[8];
        readonly AudioSource crowd, roar;
        readonly System.Random rng = new System.Random(5);
        int next;

        public Speakers(GameObject host)
        {
            AudioSource Add() { var s = host.AddComponent<AudioSource>(); s.playOnAwake = false; s.spatialBlend = 0; return s; }
            for (int i = 0; i < voices.Length; i++) voices[i] = Add();
            crowd = Add();
            crowd.clip = Clip("crowd", 6, Murmur(6, 420, 0.5f));
            crowd.loop = true;
            roar = Add();
            roar.clip = Clip("roar", 5, Murmur(5, 1100, 0.9f));
            roar.loop = true;
            crowd.volume = roar.volume = 0;
            clips[Sound.Bounce] = Clip("bounce", 0.16f, Make(0.16f, (t, n) => (Mathf.Sin(2 * Mathf.PI * (95 + 80 * Mathf.Exp(-t * 60)) * t) * 0.9f + n * 0.25f * Mathf.Exp(-t * 160)) * Mathf.Exp(-t * 34)));
            clips[Sound.Thud] = Clip("thud", 0.3f, Make(0.3f, (t, n) => Mathf.Sin(2 * Mathf.PI * 62 * t) * Mathf.Exp(-t * 18)));
            float low = 0;
            clips[Sound.Swish] = Clip("swish", 0.42f, Make(0.42f, (t, n) => { low += (n - low) * 0.55f; return (n - low) * 1.4f * Mathf.Sin(Mathf.PI * Mathf.Clamp01(t / 0.42f)) * Mathf.Exp(-t * 5); }));
            clips[Sound.Rim] = Clip("rim", 0.5f, Make(0.5f, (t, n) => (Mathf.Sin(2 * Mathf.PI * 311 * t) + 0.6f * Mathf.Sin(2 * Mathf.PI * 742 * t) + 0.35f * Mathf.Sin(2 * Mathf.PI * 1207 * t) + n * 0.3f * Mathf.Exp(-t * 90)) * 0.42f * Mathf.Exp(-t * 11)));
            clips[Sound.Whistle] = Clip("whistle", 0.55f, Make(0.55f, (t, n) => (Mathf.Sin(2 * Mathf.PI * 2850 * t + 2.2f * Mathf.Sin(2 * Mathf.PI * 34 * t)) + n * 0.18f) * 0.36f * Mathf.Clamp01(t * 50) * Mathf.Clamp01((0.55f - t) * 14)));
            clips[Sound.Buzzer] = Clip("buzzer", 1.5f, Make(1.5f, (t, n) => (Mathf.Sign(Mathf.Sin(2 * Mathf.PI * 196 * t)) + Mathf.Sign(Mathf.Sin(2 * Mathf.PI * 247 * t))) * 0.2f * Mathf.Clamp01(t * 40) * Mathf.Clamp01((1.5f - t) * 8)));
            clips[Sound.Squeak] = Clip("squeak", 0.1f, Make(0.1f, (t, n) => Mathf.Sin(2 * Mathf.PI * (2300 + 5200 * t) * t) * 0.25f * Mathf.Sin(Mathf.PI * t / 0.1f)));
            crowd.Play();
            roar.Play();
        }

        AudioClip Clip(string name, float seconds, float[] data)
        {
            var c = AudioClip.Create(name, data.Length, 1, Rate, false);
            c.SetData(data, 0);
            return c;
        }

        float[] Make(float seconds, System.Func<float, float, float> wave)
        {
            var d = new float[(int)(seconds * Rate)];
            for (int i = 0; i < d.Length; i++) d[i] = Mathf.Clamp(wave(i / (float)Rate, (float)rng.NextDouble() * 2 - 1), -1, 1);
            return d;
        }

        /// <summary>Thousands of voices blur into filtered noise that swells and falls. The ends are crossed over so it loops.</summary>
        float[] Murmur(float seconds, float cut, float edge)
        {
            int n = (int)(seconds * Rate), over = Rate / 2;
            var raw = new float[n + over];
            float a = 0, b = 0, c = 0, k = 1 - Mathf.Exp(-2 * Mathf.PI * cut / Rate), peak = 0;
            var swell = new float[6];
            for (int i = 0; i < 6; i++) swell[i] = (float)rng.NextDouble() * 6.28f;
            for (int i = 0; i < raw.Length; i++)
            {
                float x = (float)rng.NextDouble() * 2 - 1, t = i / (float)Rate, s = 1;
                a += (x - a) * k;
                b += (a - b) * k;
                c += (b - c) * 0.01f;
                for (int j = 0; j < 6; j++) s += 0.11f * edge * Mathf.Sin(t * (1.7f + j * 1.9f) + swell[j]);
                raw[i] = (b - c) * s;
                peak = Mathf.Max(peak, Mathf.Abs(raw[i]));
            }
            var d = new float[n];
            for (int i = 0; i < n; i++)
            {
                float w = i < over ? i / (float)over : 1;
                d[i] = (raw[i] * Mathf.Sqrt(w) + (i < over ? raw[n + i] * Mathf.Sqrt(1 - w) : 0)) / peak * 0.8f;
            }
            return d;
        }

        // ---- music -------------------------------------------------------------------

        readonly Dictionary<Music, AudioClip> songs = new Dictionary<Music, AudioClip>();
        AudioSource band;
        Music playing;

        // Note, then how many beats. Both tunes are more than a century old and belong to everybody.
        static readonly float[] anthem = { 65, .75f, 62, .25f, 58, 1, 62, 1, 65, 1, 70, 2, 74, .75f, 72, .25f, 70, 1, 62, 1, 64, 1, 65, 2, 65, .5f, 65, .5f, 74, 1.5f, 72, .5f, 70, 1, 69, 2, 67, .75f, 69, .25f, 70, 1, 70, 1, 65, 1, 62, 1, 58, 1.5f };
        static readonly float[] canada = { 69, 2, 72, 1.5f, 72, .5f, 65, 3, 67, 1, 69, 1, 70, 1, 72, 1, 74, 1, 67, 3, 69, 2, 71, 1.5f, 71, .5f, 72, 3, 74, 1, 76, 1, 76, 1, 74, 1, 74, 1, 72, 3 };

        static float Pitch(float note) => 440 * Mathf.Pow(2, (note - 69) / 12);

        /// <summary>A small brass choir: the tune, and a low voice under it that follows the harmony.</summary>
        float[] Brass(float[] tune, float beat)
        {
            float total = 1.6f;
            for (int i = 1; i < tune.Length; i += 2) total += tune[i] * beat;
            var d = new float[(int)(total * Rate)];
            float at = 0.05f;
            for (int i = 0; i < tune.Length; i += 2)
            {
                float len = tune[i + 1] * beat;
                foreach (var v in new[] { (note: tune[i], loud: 0.30f), (note: tune[i] - 12, loud: 0.16f), (note: tune[i] - 8.98f, loud: 0.05f), (note: tune[i] + 0.06f, loud: 0.16f) })
                {
                    float f = Pitch(v.note);
                    int from = (int)(at * Rate), n = (int)((len + 0.28f) * Rate);
                    for (int k = 0; k < n && from + k < d.Length; k++)
                    {
                        float t = k / (float)Rate, env = Mathf.Clamp01(t / 0.05f) * (t < len ? 1 - 0.25f * t / len : 0.75f * Mathf.Clamp01(1 - (t - len) / 0.28f)), bright = 0.45f + 0.4f * Mathf.Clamp01(t / 0.12f);
                        float p = 2 * Mathf.PI * f * t + 0.10f * Mathf.Sin(2 * Mathf.PI * 5.2f * t) * Mathf.Clamp01(t * 3), s = 0, a = 1;
                        for (int h = 1; h <= 6; h++) { s += a * Mathf.Sin(p * h); a *= bright; }
                        d[from + k] += s * env * v.loud * 0.42f;
                    }
                }
                at += len;
            }
            Hall(d);
            return d;
        }

        /// <summary>A walkout beat: kick, stamp and clap, and a low riff. Two bars that loop.</summary>
        float[] Beat()
        {
            const float beat = 60 / 96f;
            var d = new float[(int)(8 * beat * Rate)];
            void Hit(float when, float length, System.Func<float, float, float> wave)
            {
                int from = (int)(when * beat * Rate);
                for (int k = 0; k < length * Rate; k++) d[(from + k) % d.Length] += wave(k / (float)Rate, (float)rng.NextDouble() * 2 - 1);
            }
            foreach (float b in new[] { 0f, 0.5f, 2, 2.5f, 4, 4.5f, 6, 6.5f, 7.25f }) Hit(b, 0.4f, (t, n) => Mathf.Sin(2 * Mathf.PI * (48 * t + 7 * (1 - Mathf.Exp(-t * 28)) / 4)) * Mathf.Exp(-t * 11) * 0.75f + n * 0.12f * Mathf.Exp(-t * 60));
            foreach (float b in new[] { 1f, 3, 5, 7 }) Hit(b, 0.3f, (t, n) => n * 0.5f * (Mathf.Exp(-t * 26) + 0.7f * Mathf.Exp(-Mathf.Abs(t - 0.018f) * 160)));
            float[] riff = { 0, 33, 1.5f, 33, 2, 36, 3, 31, 4, 33, 5.5f, 33, 6, 40, 7, 38 };
            for (int i = 0; i < riff.Length; i += 2)
            {
                float f = Pitch(riff[i + 1]);
                Hit(riff[i], 0.5f, (t, n) => (Mathf.Sin(2 * Mathf.PI * f * t) + 0.5f * Mathf.Sin(4 * Mathf.PI * f * t) + 0.25f * Mathf.Sin(6 * Mathf.PI * f * t)) * 0.28f * Mathf.Clamp01(t * 90) * Mathf.Exp(-t * 5));
            }
            for (int i = 0; i < d.Length; i++) d[i] = (float)System.Math.Tanh(d[i] * 1.1f);
            return d;
        }

        /// <summary>The size of the building, as a few late echoes.</summary>
        static void Hall(float[] d)
        {
            foreach (var e in new[] { (late: 0.083f, keep: 0.34f), (late: 0.141f, keep: 0.28f), (late: 0.227f, keep: 0.22f) })
                for (int k = (int)(e.late * Rate), i = k; i < d.Length; i++) d[i] += d[i - k] * e.keep;
            float peak = 0.01f;
            foreach (float x in d) peak = Mathf.Max(peak, Mathf.Abs(x));
            for (int i = 0; i < d.Length; i++) d[i] *= 0.8f / peak;
        }

        void Play(Music m)
        {
            if (m == playing) return;
            playing = m;
            if (band == null) { band = voices[0].gameObject.AddComponent<AudioSource>(); band.playOnAwake = false; band.spatialBlend = 0; }
            if (m == Music.None) { band.Stop(); return; }
            if (!songs.TryGetValue(m, out var c))
            {
                var d = m == Music.Walkout ? Beat() : m == Music.Anthem ? Brass(anthem, 0.63f) : Brass(canada, 0.53f);
                songs[m] = c = Clip(m.ToString(), d.Length / (float)Rate, d);
            }
            band.clip = c;
            band.loop = m == Music.Walkout;
            band.Play();
        }

        float swellRoar;
        public void Update(Show show, float dt, float volume)
        {
            bool room = show.Indoors != null;
            Play(show.Intro.Active ? show.Intro.Music : show.Speech.Loud ? Music.Walkout : Music.None);
            if (band != null) band.volume = volume * (room ? 0.2f : playing == Music.Walkout ? 0.42f : 0.6f);
            foreach (var s in show.Sounds)
            {
                if (s == Sound.Cheer) { swellRoar = Mathf.Min(1, swellRoar + 0.35f + show.Excitement * 0.5f); continue; }
                if (s == Sound.Groan) { swellRoar = Mathf.Max(swellRoar, 0.16f); continue; }
                if (!clips.TryGetValue(s, out var clip)) continue;
                var v = voices[next++ % voices.Length];
                v.pitch = s == Sound.Bounce || s == Sound.Squeak || s == Sound.Rim ? 0.92f + 0.16f * (float)rng.NextDouble() : 1;
                v.PlayOneShot(clip, volume * (s == Sound.Squeak ? 0.22f : s == Sound.Bounce ? 0.5f : s == Sound.Buzzer ? 0.5f : 0.6f));
            }
            show.Sounds.Clear();
            swellRoar *= Mathf.Exp(-dt * 0.55f);
            // The building's own level comes from the crowd's mood: hushed for the anthem, a roar for the lights-out intros
            // and clutch time. A chant pulses the roar in time with the claps the crowd shader shows (1.9 beats a second).
            var mood = show.Crowd.Now;
            float beat = Mathf.Repeat(show.Clock * 1.9f, 1f), pulse = mood.Chant * (beat < 0.5f ? 0.35f : -0.15f);
            crowd.volume = volume * Mathf.Clamp01(0.06f + 0.3f * mood.Noise + 0.08f * show.Excitement);
            crowd.pitch = 1 - 0.18f * mood.Boo;
            roar.volume = volume * Mathf.Clamp01(swellRoar * 0.7f + Mathf.Max(0, mood.Noise - 0.55f) * 0.5f + pulse * 0.4f + mood.Boo * 0.2f);
            roar.pitch = 1 - 0.25f * mood.Boo;
            // Behind closed doors the building is a hum in the walls.
            if (room) { crowd.volume *= 0.18f; roar.volume *= 0.08f; }
        }
    }
}
