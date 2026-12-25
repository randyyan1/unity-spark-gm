Shader "Bm/Set"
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
            #pragma vertex SetVert
            #pragma fragment SetFrag
            #include "Set.hlsl"
            ENDCG
        }
    }
}
