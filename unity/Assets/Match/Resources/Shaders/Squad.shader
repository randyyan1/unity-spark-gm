Shader "Bm/Squad"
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
            #pragma vertex SquadVert
            #pragma fragment SquadFrag
            #include "Squad.hlsl"
            ENDCG
        }
    }
}
