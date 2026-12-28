using UnityEngine;

namespace Bm.Match.View
{
    /// <summary>
    /// The finishing pass of the high setting: the scene is drawn as plain light into a floating point picture, bright things
    /// spill over, and film, colour and lens come last. Off on every other setting, where each shader does its own film.
    /// </summary>
    [RequireComponent(typeof(Camera))]
    public sealed class Finish : MonoBehaviour
    {
        const int Levels = 6;
        static readonly int look = Shader.PropertyToID("_BmLook"), step = Shader.PropertyToID("_Step"), lens = Shader.PropertyToID("_Lens"), glowTex = Shader.PropertyToID("_GlowTex");
        readonly RenderTexture[] down = new RenderTexture[Levels];
        Material material;
        Camera eye;

        /// <summary>Whether this machine can hold light brighter than white in a picture.</summary>
        public static bool Possible => SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBHalf) && Resources.Load<Shader>("Shaders/Finish") is Shader s && s.isSupported;

        void OnEnable()
        {
            eye = GetComponent<Camera>();
            if (material == null) material = new Material(Resources.Load<Shader>("Shaders/Finish"));
            eye.allowHDR = true;
            Shader.SetGlobalVector(look, new Vector4(1, 0, 0, 0));
        }

        void OnDisable()
        {
            if (eye != null) eye.allowHDR = false;
            Shader.SetGlobalVector(look, Vector4.zero);
        }

        void OnDestroy() { if (material != null) Destroy(material); }

        void Pass(Texture from, RenderTexture to, int pass, float strength = 0)
        {
            material.SetVector(step, new Vector4(1f / from.width, 1f / from.height, strength, 0));
            Graphics.Blit(from, to, material, pass);
        }

        void OnRenderImage(RenderTexture from, RenderTexture to)
        {
            int w = from.width / 2, h = from.height / 2;
            Texture last = from;
            for (int i = 0; i < Levels; i++)
            {
                down[i] = RenderTexture.GetTemporary(Mathf.Max(2, w), Mathf.Max(2, h), 0, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear);
                down[i].filterMode = FilterMode.Bilinear;
                down[i].wrapMode = TextureWrapMode.Clamp;
                Pass(last, down[i], i == 0 ? 0 : 1);
                last = down[i];
                w /= 2;
                h /= 2;
            }
            RenderTexture up = down[Levels - 1];
            for (int i = Levels - 2; i >= 0; i--)
            {
                var next = RenderTexture.GetTemporary(down[i].width, down[i].height, 0, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear);
                next.filterMode = FilterMode.Bilinear;
                next.wrapMode = TextureWrapMode.Clamp;
                material.SetTexture(glowTex, down[i]);
                Pass(up, next, 2);
                if (up != down[Levels - 1]) RenderTexture.ReleaseTemporary(up);
                up = next;
            }
            material.SetTexture(glowTex, up);
            material.SetVector(lens, new Vector4(from.width / (float)from.height, Time.unscaledTime, 0.42f, 0.10f));
            Pass(from, to, 3, 0.10f);
            RenderTexture.ReleaseTemporary(up);
            for (int i = 0; i < Levels; i++) RenderTexture.ReleaseTemporary(down[i]);
        }
    }
}
