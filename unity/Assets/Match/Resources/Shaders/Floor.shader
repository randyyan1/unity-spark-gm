Shader "Bm/Floor"
{
    SubShader
    {
        Pass
        {
            Cull Off
            Blend SrcAlpha OneMinusSrcAlpha
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #define BM_OUT(c) (c)
            #pragma vertex FloorVert
            #pragma fragment FloorFrag
            #include "Floor.hlsl"
            ENDCG
        }
    }
}
