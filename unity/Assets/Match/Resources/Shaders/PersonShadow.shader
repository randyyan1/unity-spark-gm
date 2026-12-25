Shader "Bm/PersonShadow"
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
            #pragma vertex PersonShadowVert
            #pragma fragment PersonShadowFrag
            #include "Person.hlsl"
            ENDCG
        }
    }
}
