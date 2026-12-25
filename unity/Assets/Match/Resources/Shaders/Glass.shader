Shader "Bm/Glass"
{
    SubShader
    {
        Pass
        {
            Cull Off
            ZWrite Off
            Blend SrcAlpha OneMinusSrcAlpha
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #define BM_OUT(c) (c)
            #pragma vertex SetVert
            #pragma fragment GlassFrag
            #include "Set.hlsl"
            ENDCG
        }
    }
}
