Shader "Bm/Deck"
{
    SubShader
    {
        Pass
        {
            Cull Off
            AlphaToMask On
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #define BM_OUT(c) (c)
            #pragma vertex DeckVert
            #pragma fragment DeckFrag
            #include "Crowd.hlsl"
            ENDCG
        }
    }
}
