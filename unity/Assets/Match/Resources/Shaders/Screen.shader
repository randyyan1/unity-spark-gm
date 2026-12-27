// The film on the wall of the film room: a picture that gives its own light, a little brighter in the middle.
Shader "Bm/Screen"
{
    SubShader
    {
        Pass
        {
            Cull Off
            CGPROGRAM
            #pragma target 3.5
            #include "UnityCG.cginc"
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Light.hlsl"
            sampler2D _FaceTex;
            struct In { float3 pos : POSITION; float2 uv : TEXCOORD0; };
            struct Out { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
            Out Vert(In i)
            {
                Out o;
                o.pos = mul(UNITY_MATRIX_VP, float4(i.pos, 1));
                o.uv = i.uv;
                return o;
            }
            float4 Frag(Out i) : SV_Target
            {
                float2 off = i.uv - 0.5;
                float3 c = tex2D(_FaceTex, i.uv).rgb * (1.04 - 0.35 * dot(off, off)) * (0.92 + _BmHouse.y);
                // The picture is finished already, so where a finishing pass follows it is turned back into light first.
                if (_BmLook.x > 0.5) c = c * (0.6 + 0.9 * c);
                return float4(c, 1);
            }
            ENDCG
        }
    }
}
