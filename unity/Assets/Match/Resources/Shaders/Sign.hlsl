// Lettering and soft glows.
#include "Light.hlsl"
sampler2D _Letters;
float4 _SignMode;           // glow strength, lit by the court, fade
struct SignIn { float3 pos : POSITION; float2 uv : TEXCOORD0; float4 col : COLOR; };
struct SignOut { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float4 col : COLOR; float3 world : TEXCOORD1; };
SignOut SignVert(SignIn i)
{
    SignOut o;
    float4 w = mul(unity_ObjectToWorld, float4(i.pos, 1));
    o.pos = mul(UNITY_MATRIX_VP, w);
    o.world = w.xyz;
    o.uv = i.uv;
    o.col = i.col;
    return o;
}
float4 SignFrag(SignOut i) : SV_Target
{
    // Texture corners at minus one mean a plain filled quad; past two, a round glow.
    float a = i.uv.x < -0.5 ? 1 : tex2D(_Letters, i.uv).r;
    if (i.uv.x > 1.5) { float2 q = i.uv - 3; a = pow(saturate(1 - dot(q, q)), 3); }
    float3 c = i.col.rgb;
    if (_SignMode.y > 0.5) c = c * (FloorShadow(i.world) * 1.05 + 0.36) * CourtLight(i.world);
    else c *= _SignMode.x * saturate(1 + _BmHouse.y * 1.09);     // a dip to black takes the lit boards with it
    return float4(BM_OUT(_SignMode.y > 0.5 ? Film(c) : saturate(c)), a * i.col.a * _SignMode.z);
}
