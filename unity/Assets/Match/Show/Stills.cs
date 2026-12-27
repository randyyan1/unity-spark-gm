using System;
using System.Collections.Generic;
using System.Numerics;

namespace Bm.Match
{
    /// <summary>
    /// Still pictures of people who stand or sit somewhere and talk: worked out once, when the camera cuts, and then left alone.
    /// The page keeps its card on the right or below, so faces sit a little left of the middle and above it.
    /// </summary>
    public sealed class Stills
    {
        readonly int head;
        public Stills(Skeleton body) { head = body.Find("Head"); }

        public static Vector3 Ahead(Actor a) => new Vector3(MathF.Sin(a.Walk.Yaw), 0, MathF.Cos(a.Walk.Yaw));

        /// <summary>One face, from a step to the side of where he looks, left of the middle. Side -1 is from his other side.</summary>
        public void Portrait(Eye eye, Actor a, float far, float fov, int left = 1)
        {
            Vector3 at = Spot(a), f = Ahead(a), r = new Vector3(f.Z, 0, -f.X), from = at + Vector3.Normalize(f + r * (0.42f * left)) * far + new Vector3(0, 0.03f, 0);
            Vector3 to = Vector3.Normalize(at - from), side = new Vector3(to.Z, 0, -to.X);
            eye.Set(from, at + side * (0.20f * far) - new Vector3(0, 0.17f, 0), fov);
        }

        /// <summary>A few people beside each other, from the front.</summary>
        public void Group(Eye eye, List<Actor> who, float far, float fov)
        {
            if (who.Count == 0) return;
            Vector3 at = Vector3.Zero, f = Vector3.Zero;
            foreach (var a in who) { at += Spot(a) / who.Count; f += Ahead(a); }
            f = Vector3.Normalize(f);
            Vector3 r = new Vector3(f.Z, 0, -f.X), from = at + Vector3.Normalize(f + r * (at.X > 3 ? 0.5f : -0.35f)) * far + new Vector3(0, 0.10f, 0), to = Vector3.Normalize(at - from);
            eye.Set(from, at + new Vector3(to.Z, 0, -to.X) * (0.16f * far) - new Vector3(0, 0.16f, 0), fov);
        }

        /// <summary>Where his face is once he stands or sits at his place, as high as he last held it.</summary>
        public Vector3 Spot(Actor a)
        {
            float high = a.Body.Joint(head).Y - a.Body.World.Y;
            if (!(high > 0.8f)) high = a.Player != null ? 1.25f : 1.68f;
            return new Vector3(a.Walk.At.X, a.Body.Ground + high + 0.07f, a.Walk.At.Y) + Ahead(a) * (a.Player != null ? 0.14f : 0.06f);
        }
    }
}
