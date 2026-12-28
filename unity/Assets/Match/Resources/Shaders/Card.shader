// A photograph on a stick: the picture's empty parts are cut away and a white border is left round the head.
Shader "Bm/Card"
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
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Light.hlsl"
            sampler2D _FaceTex;
            struct In { float3 pos : POSITION; float2 uv : TEXCOORD0; };
            struct Out { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 world : TEXCOORD1; };
            Out Vert(In i)
            {
                Out o;
                o.world = i.pos;
                o.pos = mul(UNITY_MATRIX_VP, float4(i.pos, 1));
                o.uv = i.uv;
                return o;
            }
            float4 Frag(Out i) : SV_Target
            {
                float4 c = tex2D(_FaceTex, i.uv);
                float round = c.a;
                for (int k = 0; k < 8; k++)
                {
                    float a = k * 0.7854;
                    round = max(round, tex2Dlod(_FaceTex, float4(i.uv + float2(cos(a) * 0.045, sin(a) * 0.036), 0, 0)).a);
                }
                clip(round - 0.3);
                float3 col = lerp(float3(0.9, 0.9, 0.88), c.rgb, c.a);
                return float4(col * (0.35 + 0.65 * saturate(CourtLight(i.world) + 0.3)), saturate(round * 1.6 - 0.3));
            }
            ENDCG
        }
    }
}
