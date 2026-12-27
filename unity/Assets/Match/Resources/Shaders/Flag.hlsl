// The mascot's flag: thin cloth in the club's colours with its logo, which reads the right way round from both sides.
#include "Light.hlsl"
sampler2D _LogoTex;
float4 _TeamA, _TeamB;
struct FlagIn { float3 pos : POSITION; float3 nrm : NORMAL; float2 uv : TEXCOORD0; };
struct FlagOut { float4 pos : SV_POSITION; float3 world : TEXCOORD0; float3 nrm : TEXCOORD1; float2 uv : TEXCOORD2; };
FlagOut FlagVert(FlagIn i)
{
    FlagOut o;
    o.world = mul(unity_ObjectToWorld, float4(i.pos, 1)).xyz;
    o.nrm = mul((float3x3)unity_ObjectToWorld, i.nrm);
    o.pos = mul(UNITY_MATRIX_VP, float4(o.world, 1));
    o.uv = i.uv;
    return o;
}
float4 FlagFrag(FlagOut i) : SV_Target
{
    float3 v = normalize(_WorldSpaceCameraPos - i.world), n = normalize(i.nrm);
    float side = dot(n, v) < 0 ? -1 : 1;
    n *= side;
    // Metres on the cloth: from the pole, and from the top.
    float2 p = i.uv * float2(1.85, 1.2), aa = max(fwidth(p), 0.0005);
    float2 spot = float2((0.925 - p.x) * side, 0.6 - p.y) / 0.98;
    float4 logo = tex2D(_LogoTex, spot + 0.5);
    float round = length(spot) - 0.5, soft = aa.x + aa.y;
    float3 ink = dot(_TeamA.rgb, float3(0.3, 0.6, 0.1)) > 0.5 ? 0.03 : 0.85;
    // A band of the second colour along the top and the bottom, with a thin line beside it.
    float edge = min(p.y, 1.2 - p.y);
    float3 c = lerp(_TeamB.rgb, _TeamA.rgb, smoothstep(-aa.y, aa.y, edge - 0.085));
    c = lerp(c, ink, 1 - smoothstep(0.007 - aa.y * 0.5, 0.007 + aa.y, abs(edge - 0.105)));
    c = lerp(c, lerp(lerp(_TeamA.rgb, _TeamB.rgb, logo.g), ink, logo.r), saturate(0.5 - round * 0.98 / soft));
    // Sewn double round the edge, and round the pole.
    float hem = min(min(p.x - 0.03, 1.85 - p.x), edge);
    c *= 1 - 0.22 * (1 - smoothstep(0.0, 0.002 + soft, abs(hem - 0.018)));
    float thin = hem > 0.018 ? 1 : 0.35;
    float3 lit = Lit(c, n, v, i.world, 0.52, 0.10, 0.12, 0.1, 1);
    // The lamps shine through it from behind.
    float3 l = normalize(_BmKeyDir.xyz);
    lit += c * float3(1.62, 1.54, 1.42) * saturate(-dot(n, l)) * 0.42 * thin * CourtLight(i.world);
    return float4(BM_OUT(Film(Air(lit, i.world))), 1);
}
