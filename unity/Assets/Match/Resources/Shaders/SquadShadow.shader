Shader "Bm/SquadShadow"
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
            #pragma vertex SquadShadowVert
            #pragma fragment PersonShadowFrag
            #include "Squad.hlsl"
            ENDCG
        }
    }
}
