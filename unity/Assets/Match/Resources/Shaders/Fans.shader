Shader "Bm/Fans"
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
            #pragma vertex SolidVert
            #pragma fragment SolidFrag
            #include "Crowd.hlsl"
            ENDCG
        }
    }
}
