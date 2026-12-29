using System;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>How a hand is held: the bend at the knuckles, the bend of the fingers themselves, and where the thumb goes.</summary>
    public struct HandShape
    {
        public float Knuckles, Tips, Thumb;     // radians; the thumb runs from -1 (across the palm) through 0 (beside it) to 1 (stretched out)
        public HandShape(float knuckles, float tips, float thumb) { Knuckles = knuckles; Tips = tips; Thumb = thumb; }

        public static readonly HandShape Loose = new HandShape(0.34f, 0.36f, -0.05f), Running = new HandShape(0.6f, 0.75f, -0.25f), Ready = new HandShape(0.12f, 0.22f, 0.7f),
            Ball = new HandShape(0.2f, 0.34f, 1), BallPush = new HandShape(0.08f, 0.14f, 0.92f), BallCatch = new HandShape(0.32f, 0.42f, 0.96f),
            Flat = new HandShape(0.04f, 0.08f, 0.2f), Fist = new HandShape(1.35f, 1.55f, -1), Follow = new HandShape(0.5f, 0.35f, 0.4f), Pole = new HandShape(1.05f, 1.25f, -0.4f),
            OpenTalk = new HandShape(0.16f, 0.2f, 0.42f), Point = new HandShape(0.88f, 1.05f, -0.35f), Pinch = new HandShape(0.62f, 0.78f, -0.42f), Wave = new HandShape(0.06f, 0.12f, 0.55f);

        public static HandShape Mix(HandShape a, HandShape b, float t) => new HandShape(a.Knuckles + (b.Knuckles - a.Knuckles) * t, a.Tips + (b.Tips - a.Tips) * t, a.Thumb + (b.Thumb - a.Thumb) * t);
    }

    /// <summary>
    /// Gives each hand independent finger joints (Index, Middle/Tips, Ring, Little) and a two-segment Thumb (CMC + IP)
    /// so every finger articulates, splays, and cascades naturally instead of moving as a fused paddle.
    /// Coordinates come from scripts/player-models/scan/joints.py (Ten24 scan fitted to a 9.64 cm wrist-to-knuckle hand).
    /// </summary>
    public static class Hands
    {
        const float Size = 0.0964f;
        static readonly Vector3 middle = new Vector3(0.1083f, -0.0017f, 0.0111f), little = new Vector3(0.0931f, -0.0422f, 0.0152f),
            littleTip = new Vector3(0.0978f, -0.0427f, 0.0508f), ringTip = new Vector3(0.1162f, -0.0259f, 0.0611f),
            middleTip = new Vector3(0.1305f, -0.0032f, 0.0645f), indexTip = new Vector3(0.1225f, 0.0215f, 0.0598f),
            thumbRoot = new Vector3(0.0468f, 0.0397f, 0.0254f), thumbMid = new Vector3(0.0745f, 0.0394f, 0.0388f), thumbTip = new Vector3(0.1001f, 0.0391f, 0.0513f);
        /// <summary>The middle of the palm, on the skin.</summary>
        static readonly Vector3 palm = new Vector3(0.082f, 0.002f, 0.017f);
        // The middle joint of each finger, from the little finger to the index, and the direction each finger runs through it.
        static readonly Vector3[] joint = { new Vector3(0.0931f, -0.0422f, 0.0152f), new Vector3(0.1004f, -0.0242f, 0.0091f), new Vector3(0.1160f, -0.0028f, 0.0117f), new Vector3(0.1085f, 0.0218f, 0.0125f) };
        static readonly Vector3[] fingerTips = { littleTip, ringTip, middleTip, indexTip };
        static readonly Vector2[] runs = { new Vector2(0.538f, 0.843f), new Vector2(0.673f, 0.740f), new Vector2(0.713f, 0.701f), new Vector2(0.783f, 0.622f) };

        /// <summary>A hand's own directions with the body at rest: along the fingers, towards the thumb, and out of the palm.</summary>
        public readonly struct Frame
        {
            public readonly Vector3 Root, Along, Across, Out;
            public readonly float Scale;
            public Frame(Vector3[] joints, int hand)
            {
                Root = joints[hand];
                Vector3 d = joints[hand + 1] - Root;
                Scale = d.Length() / Size;
                float way = joints[hand].X < 0 ? -1 : 1;
                Along = Vector3.Normalize(d);
                Across = new Vector3(-0.484f * way, 0.582f, 0.654f);
                Across = Vector3.Normalize(Across - Along * Vector3.Dot(Across, Along));
                Out = Vector3.Normalize(new Vector3(-0.819f * way, -0.563f, -0.105f));
                Out = Vector3.Normalize(Out - Along * Vector3.Dot(Out, Along) - Across * Vector3.Dot(Out, Across));
            }
            public Vector3 Offset(Vector3 v) => (Along * v.X + Across * v.Y + Out * v.Z) * Scale;
            public Vector3 Place(Vector3 v) => Root + Offset(v);
            public Vector3 Find(Vector3 p) { p -= Root; return new Vector3(Vector3.Dot(p, Along), Vector3.Dot(p, Across), Vector3.Dot(p, Out)) / Scale; }
            public Vector3 Palm => Offset(palm);
            public Vector3 Thumb => Vector3.Normalize(Offset(thumbTip - thumbRoot));
        }

        /// <summary>Adds 12 finger/thumb bones (6 per hand: Tips/Middle, Thumb, Little, Index, Ring, ThumbTip) to a skeleton.</summary>
        public static void Grow(Skeleton s)
        {
            int n = s.Names.Length;
            Array.Resize(ref s.Names, n + 12);
            Array.Resize(ref s.Parents, n + 12);
            for (int k = 0; k < 2; k++)
            {
                string side = k == 0 ? "L" : "R";
                int hand = Array.IndexOf(s.Names, "Hand" + side);
                int thumbIdx = n + k * 2 + 1;
                s.Names[n + k * 2] = "Tips" + side;          // Middle finger PIP/DIP
                s.Parents[n + k * 2] = hand + 1;
                s.Names[thumbIdx] = "Thumb" + side;          // Thumb CMC/MCP
                s.Parents[thumbIdx] = hand;
                s.Names[n + 4 + k] = "Little" + side;        // Pinky PIP/DIP
                s.Parents[n + 4 + k] = hand + 1;
                s.Names[n + 6 + k * 3] = "Index" + side;     // Index PIP/DIP
                s.Parents[n + 6 + k * 3] = hand + 1;
                s.Names[n + 6 + k * 3 + 1] = "Ring" + side;  // Ring PIP/DIP
                s.Parents[n + 6 + k * 3 + 1] = hand + 1;
                s.Names[n + 6 + k * 3 + 2] = "ThumbTip" + side; // Thumb IP/tip
                s.Parents[n + 6 + k * 3 + 2] = thumbIdx;
            }
            for (int b = 0; b < s.Rest.Length; b++) s.Rest[b] = Joints(s, s.Rest[b]);
        }

        /// <summary>The joints of a body with all 12 finger/thumb joints added.</summary>
        public static Vector3[] Joints(Skeleton s, Vector3[] rest)
        {
            int n = rest.Length;
            if (n >= s.Names.Length) return rest;
            Array.Resize(ref rest, s.Names.Length);
            for (int k = 0; k < 2; k++)
            {
                var f = new Frame(rest, s.Find(k == 0 ? "HandL" : "HandR"));
                rest[n + k * 2] = f.Place(joint[2]);        // Tips = Middle
                rest[n + k * 2 + 1] = f.Place(thumbRoot);   // Thumb base
                rest[n + 4 + k] = f.Place(joint[0]);        // Little
                rest[n + 6 + k * 3] = f.Place(joint[3]);    // Index
                rest[n + 6 + k * 3 + 1] = f.Place(joint[1]);// Ring
                rest[n + 6 + k * 3 + 2] = f.Place(thumbMid);// ThumbTip
            }
            return rest;
        }

        /// <summary>Distributes finger skin across Index, Middle (Tips), Ring, Little, and 2-segment Thumb bones.</summary>
        public static void Share(Skeleton s, Vector3[] joints, Vector3[] at, byte[] bones, byte[] weights)
        {
            for (int k = 0; k < 2; k++)
            {
                string side = k == 0 ? "L" : "R";
                int hand = s.Find("Hand" + side), tips = s.Find("Tips" + side), thumb = tips + 1, small = s.Find("Little" + side);
                int index = s.Find("Index" + side), ring = s.Find("Ring" + side), thumbTipBone = s.Find("ThumbTip" + side);
                int[] fingerBones = { small, ring, tips, index };
                var f = new Frame(joints, hand);
                for (int i = 0; i < at.Length; i++)
                {
                    int o = i * 4;
                    bool near = false;
                    for (int e = o; e < o + 4; e++) near |= weights[e] > 0 && (bones[e] == hand || bones[e] == hand + 1);
                    if (!near) continue;
                    Vector3 p = f.Find(at[i]);
                    int a = 0;
                    while (a < 2 && p.Y > joint[a + 1].Y) a++;
                    float t = Math.Max(0, Math.Min(1, (p.Y - joint[a].Y) / (joint[a + 1].Y - joint[a].Y)));
                    Vector3 bend = Vector3.Lerp(joint[a], joint[a + 1], t);
                    Vector2 run = Vector2.Normalize(Vector2.Lerp(runs[a], runs[a + 1], t));

                    // Pick the closest individual finger segment (0=Little, 1=Ring, 2=Middle/Tips, 3=Index).
                    int bestF = 2;
                    float bestD = float.MaxValue;
                    for (int fi = 0; fi < 4; fi++)
                    {
                        float d = Off(p, joint[fi], fingerTips[fi]);
                        if (d < bestD) { bestD = d; bestF = fi; }
                    }
                    float fingerShare = Ease(((p.X - bend.X) * run.X + (p.Z - bend.Z) * run.Y + 0.007f) / 0.014f);
                    Give(bones, weights, o, hand + 1, fingerBones[bestF], fingerShare);

                    // Split thumb into proximal (Thumb) and distal (ThumbTip) segments.
                    Vector3 line = thumbTip - thumbRoot, dv = p - thumbRoot;
                    float u = Vector3.Dot(dv, line) / line.LengthSquared(), off = Off(p, thumbRoot, thumbTip);
                    float thumbMask = Ease((u + 0.16f) / 0.32f) * Ease((0.026f - off) / 0.006f);
                    if (thumbMask > 0f)
                    {
                        Give(bones, weights, o, hand, thumb, thumbMask);
                        float tipMask = Ease((u - 0.44f) / 0.24f) * Ease((0.022f - off) / 0.006f);
                        if (tipMask > 0f && thumbTipBone >= 0)
                            Give(bones, weights, o, thumb, thumbTipBone, tipMask);
                    }
                }
            }
        }

        /// <summary>How far a point is from the line between two others.</summary>
        static float Off(Vector3 p, Vector3 a, Vector3 b) => (p - a - (b - a) * Math.Max(0, Math.Min(1, Vector3.Dot(p - a, b - a) / (b - a).LengthSquared()))).Length();

        static float Ease(float t) { t = Math.Max(0, Math.Min(1, t)); return t * t * (3 - 2 * t); }

        static void Give(byte[] bones, byte[] weights, int o, int from, int to, float share)
        {
            if (share <= 0) return;
            for (int e = o; e < o + 4; e++)
            {
                if (bones[e] != from || weights[e] == 0) continue;
                int part = (int)MathF.Round(weights[e] * share);
                if (part == weights[e]) { bones[e] = (byte)to; return; }
                if (part == 0) return;
                int spare = -1;
                for (int k = o; k < o + 4; k++) if (k != e && (spare < 0 || weights[k] < weights[spare])) spare = k;
                // The smallest share gives up its place when all four are taken.
                weights[e] = (byte)(weights[e] - part);
                weights[e] = (byte)Math.Min(255, weights[e] + weights[spare]);
                bones[spare] = (byte)to;
                weights[spare] = (byte)part;
                return;
            }
        }
    }
}
