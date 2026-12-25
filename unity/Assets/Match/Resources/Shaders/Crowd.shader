Shader "Bm/Crowd"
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
            #pragma vertex FanVert
            #pragma fragment FanFrag
            #include "Crowd.hlsl"
            ENDCG
        }
    }
}
