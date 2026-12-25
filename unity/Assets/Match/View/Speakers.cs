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

        float swellRoar;
        public void Update(Show show, float dt, float volume)
        {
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
        }
    }
}
