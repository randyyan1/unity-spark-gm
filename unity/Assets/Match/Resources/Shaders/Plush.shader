Shader "Bm/Plush"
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
            #pragma vertex PlushVert
            #pragma fragment PlushFrag
            #include "Plush.hlsl"
            ENDCG
        }
    }
}
