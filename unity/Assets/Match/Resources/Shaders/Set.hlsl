// The building: seats, tables, hoops, signs. Colour, glow and gloss live on the corners, so it is one draw.
#include "Light.hlsl"
sampler2D _Letters;
float4 _TeamA, _TeamB;
struct SetIn { float3 pos : POSITION; float3 nrm : NORMAL; float2 uv : TEXCOORD0; float4 col : COLOR; };
struct SetOut { float4 pos : SV_POSITION; float3 world : TEXCOORD0; float3 nrm : TEXCOORD1; float4 col : COLOR; float2 uv : TEXCOORD2; };
SetOut SetVert(SetIn i)
{
    SetOut o;
    o.world = mul(unity_ObjectToWorld, float4(i.pos, 1)).xyz;
    o.nrm = mul((float3x3)unity_ObjectToWorld, i.nrm);
    o.pos = mul(UNITY_MATRIX_VP, float4(o.world, 1));
    o.col = i.col;
    o.uv = i.uv;
    return o;
}
// uv.x is roughness. uv.y above zero glows; above one it is an advertising board that scrolls.
float4 SetFrag(SetOut i) : SV_Target
{
    float3 n = normalize(i.nrm), v = normalize(_WorldSpaceCameraPos - i.world), c = i.col.rgb;
    if (i.uv.y > 0.01)
    {
        if (i.uv.y > 1.5)
        {
            // Pixel pitch of a real board, with team colours chasing along it.
            float along = i.uv.x + _BmHouse.w * 0.7, band = frac(along * 0.06);
            float3 a = lerp(_TeamA.rgb, _TeamB.rgb, smoothstep(0.47, 0.5, band) * smoothstep(1, 0.97, band));
            float chase = smoothstep(0.9, 1, frac(along * 0.5 - _BmHouse.w * (1 + _BmHouse.z * 2)));
            c = a * (0.55 + chase * 1.6) * (1 + _BmHouse.z * 0.6);
        }
        else c *= i.uv.y * 4 * (i.world.y > 15 ? 0.03 + 0.97 * _BmShow.x : 1);      // the lights themselves go out too
        return float4(BM_OUT(Film(c)), i.col.a);
    }
    float light = CourtLight(i.world);
    float3 lit = Lit(c, n, v, i.world, i.uv.x, 0.25, 0, 0.1, i.col.a);
    // The stands keep a dim house light of their own.
    lit += c * _BmHouse.x * float3(0.10, 0.11, 0.15) * (1 - light) * i.col.a;
    return float4(BM_OUT(Film(lit)), 1);
}

// Glass, nets and light cones: colour with real transparency.
float4 GlassFrag(SetOut i) : SV_Target
{
    float3 n = normalize(i.nrm), v = normalize(_WorldSpaceCameraPos - i.world);
    if (dot(n, v) < 0) n = -n;
    float3 r = Ceiling(i.world, reflect(-v, n), 0.1);
    float f = pow(1 - saturate(dot(n, v)), 4);
    return float4(BM_OUT(Film(i.col.rgb + r * 0.10 * i.uv.x)), saturate(i.col.a + f * 0.4 * i.uv.x));
}
