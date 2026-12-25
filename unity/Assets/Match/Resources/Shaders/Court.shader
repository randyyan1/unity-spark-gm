Shader "Bm/Court"
{
    SubShader
    {
        // Paints the markings into a texture, once.
        Pass
        {
            Cull Off
            ZWrite Off
            ZTest Always
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #define BM_OUT(c) (c)
            #pragma vertex BlitVert
            #pragma fragment CourtFrag
            #include "Floor.hlsl"
            BlitOut BlitVert(appdata_img i)
            {
                BlitOut o;
                o.pos = UnityObjectToClipPos(i.vertex);
                o.uv = i.texcoord;
                return o;
            }
            ENDCG
        }
    }
}
