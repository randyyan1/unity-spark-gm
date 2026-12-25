Shader "Bm/Sign"
{
    SubShader
    {
        Pass
        {
            Cull Off
            ZWrite Off
            Offset -1, -1
            Blend SrcAlpha OneMinusSrcAlpha
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #define BM_OUT(c) (c)
            #pragma vertex SignVert
            #pragma fragment SignFrag
            #include "Sign.hlsl"
            ENDCG
        }
    }
}
