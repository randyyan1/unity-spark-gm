// Every fan is one quad that turns to the camera. The atlas holds eight people seated, cheering and from behind.
#include "Light.hlsl"
sampler2D _CrowdTex;
float4 _TeamA, _TeamB;
struct FanIn { float3 pos : POSITION; float2 uv : TEXCOORD0; float4 who : TEXCOORD1; float4 col : COLOR; };   // who: person, seat direction, random, size
struct FanOut { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 col : TEXCOORD1; float light : TEXCOORD2; };
FanOut FanVert(FanIn i)
{
    FanOut o;
    float3 to = _WorldSpaceCameraPos - i.pos;
    float2 dir = normalize(to.xz + 1e-4);
    float2 facing = float2(sin(i.who.y), cos(i.who.y));
    float r = i.who.z, t = _BmHouse.w;
    // Excitement gets people out of their seats, keenest first; a wave runs round so they never move as one.
    float mood = saturate((_BmHouse.z * 1.25 - r) * 5);
    float cheer = step(0.5, mood + 0.12 * sin(t * 0.7 + r * 50) - 0.05);
    float behind = step(dot(dir, facing), -0.05);
    float row = behind > 0.5 ? 2 : cheer;
    float hop = cheer * abs(sin(t * (5 + r * 3) + r * 40)) * 0.10 + sin(t * (0.8 + r) + r * 20) * 0.012;
    float2 right = float2(dir.y, -dir.x);
    float2 q = i.uv - float2(0.5, 0);
    float flip = r * 7 - floor(r * 7) > 0.5 ? -1 : 1;
    float sway = cheer * sin(t * 3 + r * 30) * 0.05 * i.uv.y;
    float3 world = i.pos;
    world.xz -= right * ((q.x + sway) * 1.5 * i.who.w);
    world.y += (i.uv.y * 1.97 - 0.12) * i.who.w + hop;
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    // Two thirds of the sheet tall, colour half on top.
    float2 cell = float2((i.who.x + (flip > 0 ? i.uv.x : 1 - i.uv.x) * 0.98 + 0.01) / 8, 1 - (row + 1 - i.uv.y * 0.985 - 0.007) / 6);
    o.uv = cell;
    o.col = i.col.rgb;
    float2 near = max(abs(i.pos.xz) - float2(15, 9), 0);
    o.light = 0.075 * _BmHouse.x + 0.42 / (1 + dot(near, near) * 0.03);
    // Phone lights and camera flashes, rarely.
    o.light += step(0.9994, frac(r * 91.7 + floor(t * 9 + r * 100) * 0.37)) * 14 * _BmHouse.z;
    return o;
}
float4 FanFrag(FanOut i) : SV_Target
{
    float4 t = tex2D(_CrowdTex, i.uv);
    clip(t.a - 0.45);
    float mask = tex2D(_CrowdTex, i.uv - float2(0, 0.5)).r;
    float3 c = t.rgb / max(t.a, 0.5);
    c = lerp(c, c * i.col * 1.25, mask) * i.light;
    return float4(BM_OUT(Film(c)), 1);
}
