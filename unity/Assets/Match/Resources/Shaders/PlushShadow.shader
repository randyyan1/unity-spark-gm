Shader "Bm/PlushShadow"
{
    SubShader
    {
        Pass
        {
            Cull Off
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #define BM_OUT(c) (c)
            #pragma vertex PlushShadowVert
            #pragma fragment PersonShadowFrag
            #include "Plush.hlsl"
            ENDCG
        }
    }
}
