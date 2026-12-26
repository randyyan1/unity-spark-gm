Shader "Bm/Room"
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
            #pragma vertex RoomVert
            #pragma fragment RoomFrag
            #include "Room.hlsl"
            ENDCG
        }
    }
}
