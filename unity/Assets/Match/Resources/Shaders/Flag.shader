Shader "Bm/Flag"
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
            #pragma vertex FlagVert
            #pragma fragment FlagFrag
            #include "Flag.hlsl"
            ENDCG
        }
    }
}
