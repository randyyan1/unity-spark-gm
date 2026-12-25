// Every fan is one quad that turns to the camera. The sheet holds sixteen people:
// sitting back, leaning in, clapping (two frames), arms up, and sitting from behind.
#include "Light.hlsl"
sampler2D _CrowdTex, _CrowdMask;
float4 _TeamA, _TeamB;
float4 _BmGap;              // nobody is drawn here, because real bodies stand there: x, z, radius squared
struct FanIn { float3 pos : POSITION; float2 uv : TEXCOORD0; float4 who : TEXCOORD1; float4 col : COLOR; };   // who: person, seat direction, random, size
struct FanOut { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 col : TEXCOORD1; float light : TEXCOORD2; float3 flash : TEXCOORD3; };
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
    // On their feet, people switch between clapping and throwing their arms up, each in their own time.
    float turn = frac(r * 17.3 + floor(t * 0.4 + r * 9) * 0.37), clap = 2 + step(0, sin(t * (15 + r * 9) + r * 60));
    float leaning = step(0.62, frac(r * 29.7 + floor(t * 0.05 + r * 7) * 0.31));
    float row = behind > 0.5 ? 5 : cheer > 0.5 ? (turn > 0.45 ? 4 : clap) : leaning;
    float hop = cheer * abs(sin(t * (5 + r * 3) + r * 40)) * 0.10 * step(0.45, turn) + sin(t * (0.8 + r) + r * 20) * 0.012;
    float2 right = float2(dir.y, -dir.x);
    float2 q = i.uv - float2(0.5, 0);
    float flip = r * 7 - floor(r * 7) > 0.5 ? -1 : 1;
    float sway = cheer * sin(t * 3 + r * 30) * 0.05 * i.uv.y;
    float3 world = i.pos;
    world.xz -= right * (q.x * 0.94 + sway) * i.who.w;
    world.y += (i.uv.y * 1.97 - 0.12) * i.who.w + hop;
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    float2 cell = float2((i.who.x + (flip > 0 ? i.uv.x : 1 - i.uv.x) * 0.98 + 0.01) / 16, 1 - (row + 1 - i.uv.y * 0.985 - 0.007) / 6);
    o.uv = cell;
    o.col = i.col.rgb;
    float2 near = max(abs(i.pos.xz) - float2(15, 9), 0);
    o.light = 0.075 * _BmHouse.x * (0.35 + 0.65 * _BmShow.x) + 0.42 / (1 + dot(near, near) * 0.03) * _BmShow.x;
    float2 gap = i.pos.xz - _BmGap.xy;
    if (dot(gap, gap) < _BmGap.z) o.pos = float4(0, 0, -9, 1);
    // Phone lights and camera flashes, rarely.
    o.flash = float3((i.uv - float2(0.5, 0.63)) * float2(0.94, 1.97), step(0.9994, frac(r * 91.7 + floor(t * 9 + r * 100) * 0.37)) * 6 * _BmHouse.z);
    // With the lights down, one in four holds up a phone.
    o.flash.z += step(0.75, frac(r * 57.3)) * saturate(1 - _BmShow.x * 2) * (0.8 + 0.3 * sin(t * 2 + r * 40));
    return o;
}
float4 FanFrag(FanOut i) : SV_Target
{
    float4 t = tex2Dbias(_CrowdTex, float4(i.uv, 0, -0.6));
    // An edge one pixel wide, which multisampling then smooths.
    float edge = saturate((t.a - 0.5) / max(fwidth(t.a), 0.02) + 0.5);
    clip(edge - 0.2);
    float3 c = lerp(t.rgb, t.rgb * i.col * 1.25, tex2D(_CrowdMask, i.uv).r) * i.light + i.flash.z * exp(-dot(i.flash.xy, i.flash.xy) * 260);
    return float4(BM_OUT(Film(c)), edge);
}

// ---- the upper decks: one quad for a row of people, who are dealt out here --------------
struct DeckIn { float3 pos : POSITION; float2 uv : TEXCOORD0; float4 who : TEXCOORD1; };                 // who: seed, people, rows up, spare
struct DeckOut { float4 pos : SV_POSITION; float3 uv : TEXCOORD0; float2 who : TEXCOORD1; };
DeckOut DeckVert(DeckIn i)
{
    DeckOut o;
    o.pos = mul(UNITY_MATRIX_VP, float4(i.pos, 1));
    o.uv = float3(i.uv.x * i.who.y, i.uv.y, i.who.y);
    o.who = i.who.xz;
    return o;
}
float Deal(float n) { return frac(sin(n * 12.9898) * 43758.5453); }
float4 Seated(DeckOut i, float seat, float2 dx, float2 dy)
{
    if (seat < 0 || seat >= i.uv.z) return 0;
    float n = i.who.x * 613 + seat, r = Deal(n), t = _BmHouse.w;
    if (r < 0.06) return 0;
    float r2 = Deal(n + 31.7), mood = step(r, _BmHouse.z * 1.25 - 0.1);
    float row = mood * step(0.35, frac(r2 * 9 + floor(t * 0.5 + r * 9) * 0.37)) * 4 + step(0.6, r2) * (1 - mood);
    float hop = mood * abs(sin(t * (4 + r * 3) + r * 40)) * 0.05;
    float2 q = float2((i.uv.x - seat - 0.5) * 0.52 / 0.94 + 0.5 + (r2 - 0.5) * 0.12, i.uv.y - hop);
    if (q.x < 0.02 || q.x > 0.98 || q.y < 0.01 || q.y > 0.99) return 0;
    float2 uv = float2((floor(r * 97 % 16) + q.x) / 16, 1 - (row + 1 - q.y * 0.985 - 0.007) / 6);
    float4 c = tex2Dgrad(_CrowdTex, uv, dx, dy);
    float3 plain = lerp(float3(0.08, 0.09, 0.12), float3(0.6, 0.58, 0.55), frac(r2 * 7.3));
    float3 shirt = r2 < 0.46 ? _TeamA.rgb * 1.1 + 0.01 : r2 < 0.6 ? _TeamB.rgb * 0.85 + 0.01 : plain;
    c.rgb = lerp(c.rgb, c.rgb * shirt * 1.25, tex2Dgrad(_CrowdMask, uv, dx, dy).r);
    c.rgb *= 0.15 * (0.35 + 0.65 * _BmShow.x);
    float2 lamp = float2((q.x - 0.5) * 0.94, (q.y - 0.63) * 1.97);
    float lit = step(0.75, frac(r2 * 57.3)) * saturate(1 - _BmShow.x * 2) * 0.7 + step(0.9992, frac(r * 91.7 + floor(t * 9 + r2 * 100) * 0.37)) * 5 * _BmHouse.z;
    float bulb = lit * exp(-dot(lamp, lamp) * 160);
    c.rgb += bulb;
    c.a = max(c.a, saturate(bulb * 2));
    return c;
}
float4 DeckFrag(DeckOut i) : SV_Target
{
    // Neighbours overlap, so each point looks at the two people nearest to it.
    float2 g = float2(0.52 / 0.94 / 16, 0.985 / 6), dx = ddx(i.uv.xy) * g, dy = ddy(i.uv.xy) * g;
    float a = floor(i.uv.x), b = frac(i.uv.x) > 0.5 ? a + 1 : a - 1;
    float4 c = Seated(i, a, dx, dy), d = Seated(i, b, dx, dy);
    c = c.a > 0.45 ? c : d;
    float edge = saturate((c.a - 0.4) / max(fwidth(c.a), 0.05) + 0.5);
    clip(edge - 0.3);
    return float4(BM_OUT(Film(c.rgb)), edge);
}
