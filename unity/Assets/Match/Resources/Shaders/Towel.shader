Shader "Bm/Towel"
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
            #pragma vertex TowelVert
            #pragma fragment TowelFrag
            #include "Crowd.hlsl"
            ENDCG
        }
    }
}
