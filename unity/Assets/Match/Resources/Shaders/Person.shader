Shader "Bm/Person"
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
            #pragma vertex PersonVert
            #pragma fragment PersonFrag
            #include "Person.hlsl"
            ENDCG
        }
    }
}
