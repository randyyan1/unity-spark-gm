Shader "Bm/Hair"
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
            #pragma vertex PersonVert
            #pragma fragment HairFrag
            #include "Person.hlsl"
            ENDCG
        }
    }
}
