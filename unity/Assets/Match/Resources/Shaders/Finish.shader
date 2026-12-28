Shader "Bm/Finish"
{
    Properties { _MainTex ("Picture", 2D) = "black" {} }
    SubShader
    {
        Cull Off
        ZWrite Off
        ZTest Always
        CGINCLUDE
        #pragma target 3.5
        #include "UnityCG.cginc"
        #include "Finish.hlsl"
        FinishIn FinishVert(appdata_img i)
        {
            FinishIn o;
            o.pos = UnityObjectToClipPos(i.vertex);
            o.uv = i.texcoord;
            return o;
        }
        ENDCG
        Pass
        {
            CGPROGRAM
            #pragma vertex FinishVert
            #pragma fragment GlowFirst
            ENDCG
        }
        Pass
        {
            CGPROGRAM
            #pragma vertex FinishVert
            #pragma fragment GlowDown
            ENDCG
        }
        Pass
        {
            CGPROGRAM
            #pragma vertex FinishVert
            #pragma fragment GlowUp
            ENDCG
        }
        Pass
        {
            CGPROGRAM
            #pragma vertex FinishVert
            #pragma fragment FinishFrag
            ENDCG
        }
    }
}
