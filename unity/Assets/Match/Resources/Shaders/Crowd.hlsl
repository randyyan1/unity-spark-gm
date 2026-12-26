// Every fan is one quad that turns to the camera. The sheet holds sixteen people:
// sitting back, leaning in, clapping (two frames), arms up, sitting from behind, standing at ease, standing from behind.
// Each cell is 1.2 m by 2.4 m of a whole person, soles included; a fan's position is where the feet are.
// What the crowd does comes from Show/Crowd.cs: who stands, who holds a towel and how it moves, matching playoff
// shirts, empty seats, phone lights, chants in time, spotlights for the intros, and the waving behind the basket.
#include "Light.hlsl"
sampler2D _CrowdTex, _CrowdMask;
float4 _TeamA, _TeamB;
float4 _BmGap;              // nobody is drawn here, because real bodies stand there: x, z, radius squared
float4 _BmCrowd;            // share standing, share holding a towel up, towel motion (0 held, 1 waved, 2 helicopter), share in the giveaway shirt
float4 _BmCrowd2;           // share of seats empty, share with a phone light, chant, spotlights
float4 _BmCrowd3;           // free-throw distraction end (-1, 0 or 1), boo, unused, unused
float4 _BmGiveaway, _BmTowel;

struct FanIn { float3 pos : POSITION; float2 uv : TEXCOORD0; float4 who : TEXCOORD1; float4 col : COLOR; };   // who: person, seat direction, random, size
struct FanOut { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 col : TEXCOORD1; float light : TEXCOORD2; float3 flash : TEXCOORD3; float3 phone : TEXCOORD4; float3 world : TEXCOORD5; float up : TEXCOORD6; };

float Hash(float r, float k) { return frac(r * k + 0.137 * k); }

// What one fan is doing this frame. The fan's quad and their towel both ask, so they always agree.
struct Doing { float fan, gone, stand, cheer, towel, distract; };
Doing Decide(float4 who, float3 pos)
{
    Doing d;
    float r = who.z, t = _BmHouse.w;
    // The table crew and the photographers have r of 1.6 and up, and do none of this.
    d.fan = step(r, 1.0);
    float courtside = step(pos.y, 0.5);
    d.gone = d.fan * step(Hash(r, 13.37), _BmCrowd2.x * (courtside > 0.5 ? 0.25 : 1));
    // Excitement gets people out of their seats, keenest first; a wave runs round so they never move as one.
    float mood = saturate((_BmHouse.z * 1.25 - r) * 5);
    d.cheer = step(0.5, mood + 0.12 * sin(t * 0.7 + r * 50) - 0.05);
    d.stand = max(d.cheer, d.fan * step(Hash(r, 7.77), _BmCrowd.x));
    d.towel = d.fan * d.stand * step(Hash(r, 3.31), _BmCrowd.y);
    // Behind the basket an away shooter faces, most of the end waves arms and towels to put him off.
    d.distract = d.fan * step(13.0, pos.x * _BmCrowd3.x) * step(Hash(r, 29.1), 0.85);
    d.stand = max(d.stand, d.distract);
    return d;
}

float HouseLight(float3 pos)
{
    float2 near = max(abs(pos.xz) - float2(15, 9), 0);
    float t = _BmHouse.w, ang = atan2(pos.z, pos.x);
    // Spotlights sweep the stands during the intros.
    float spot = pow(saturate(cos(ang * 3 - t * 1.3)), 30) + pow(saturate(cos(ang * 2 + t * 0.9 + 1.7)), 30);
    return 0.055 * _BmHouse.x + 0.62 / (1 + dot(near, near) * 0.05) * lerp(0.12, 1, saturate(_BmHouse.x)) + _BmCrowd2.w * spot * 1.4;
}

FanOut FanVert(FanIn i)
{
    FanOut o;
    float3 to = _WorldSpaceCameraPos - i.pos;
    float2 dir = normalize(to.xz + 1e-4);
    float2 facing = float2(sin(i.who.y), cos(i.who.y));
    float r = i.who.z, t = _BmHouse.w;
    Doing d = Decide(i.who, i.pos);
    float behind = step(dot(dir, facing), -0.05);
    // On their feet, people switch between clapping and throwing their arms up, each in their own time.
    // Standing for the anthem, or for the tip before anyone has scored, they stand still.
    float turn = frac(r * 17.3 + floor(t * 0.4 + r * 9) * 0.37), clap = 2 + step(0, sin(t * (15 + r * 9) + r * 60));
    // A chant claps in time across the whole building.
    clap = lerp(clap, 2 + step(0.5, frac(t * 1.9)), step(0.3, _BmCrowd2.z));
    float leaning = step(0.62, frac(r * 29.7 + floor(t * 0.05 + r * 7) * 0.31));
    float up = max(d.towel, d.distract);
    // Some of those on their feet only watch; a chant brings everybody in.
    float still = step(0.3, _BmHouse.z) * step(frac(r * 53.1 + floor(t * 0.23 + r * 5) * 0.29), 0.72);
    clap = max(still, step(0.3, _BmCrowd2.z)) > 0.5 ? clap : 6;
    float row = behind > 0.5 ? (d.stand > 0.5 ? 7 : 5) : up > 0.5 ? 4 : d.stand > 0.5 ? (d.cheer > 0.5 && turn > 0.62 && _BmCrowd2.z < 0.3 ? 4 : clap) : leaning;
    float hop = d.cheer * abs(sin(t * (5 + r * 3) + r * 40)) * 0.10 * step(0.62, turn);
    float2 right = float2(dir.y, -dir.x);
    float2 q = i.uv - float2(0.5, 0);
    float flip = r * 7 - floor(r * 7) > 0.5 ? -1 : 1;
    float sway = (d.cheer * 0.05 + d.distract * 0.22) * sin(t * (3 + d.distract * 2) + r * 30) * i.uv.y;
    float size = i.who.w * (1 - d.gone);
    float3 world = i.pos;
    sway += sin(t * (0.8 + r) + r * 20) * 0.012 * i.uv.y;           // nobody sits like a post
    world.xz -= right * (q.x * 1.2 + sway) * size;
    world.y += ((i.uv.y * 2.4 - 0.05) * i.who.w + hop) * (1 - d.gone);
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    float2 cell = float2((i.who.x + (flip > 0 ? i.uv.x : 1 - i.uv.x) * 0.98 + 0.01) / 16, 1 - (row + 1 - i.uv.y * 0.99 - 0.005) / 8);
    o.uv = cell;
    // Playoff nights put the same shirt on nearly every seat; the courtside rows wear what they like.
    o.col = lerp(i.col.rgb, _BmGiveaway.rgb, d.fan * (1 - step(i.pos.y, 0.5)) * step(Hash(r, 5.53), _BmCrowd.w));
    // Under the row in front it is dark: legs and laps get less of the light than heads.
    o.light = HouseLight(i.pos) * lerp(0.42, 1, smoothstep(0.1, 0.62, i.uv.y));
    o.world = world;
    o.up = i.uv.y;
    // Phone lights and camera flashes, rarely; for the lights-out intros, phones held up all round the bowl.
    o.flash = float3((i.uv - float2(0.5, 0.68)) * float2(1.2, 2.4), step(0.9994, frac(r * 91.7 + floor(t * 9 + r * 100) * 0.37)) * 6 * _BmHouse.z);
    float phone = d.fan * step(Hash(r, 41.3), _BmCrowd2.y) * (0.75 + 0.25 * sin(t * 2.3 + r * 20));
    o.phone = float3((i.uv - float2(0.5 + 0.2 * flip, 0.88)) * float2(1.2, 2.4), phone);
    float2 gap = i.pos.xz - _BmGap.xy;
    // Nor right at the lens, where a flat picture of a person would show.
    if (dot(gap, gap) < _BmGap.z || dot(to.xz, to.xz) < 2.2) o.pos = float4(0, 0, -9, 1);
    return o;
}
float4 FanFrag(FanOut i) : SV_Target
{
    float4 t = tex2Dbias(_CrowdTex, float4(i.uv, 0, -0.6));
    // An edge one pixel wide, which multisampling then smooths.
    float edge = saturate((t.a - 0.5) / max(fwidth(t.a), 0.02) + 0.5);
    float glow = i.phone.z * exp(-dot(i.phone.xy, i.phone.xy) * 900);
    edge = max(edge, saturate(glow * 4));
    clip(edge - 0.2);
    // Dark skin and hair get a little more light than cloth, or a head disappears against the dark rows behind it.
    float shirt = tex2D(_CrowdMask, i.uv).r;
    float3 own = t.rgb * (1 + 0.9 * saturate(1 - dot(t.rgb, 1.6)) * smoothstep(0.35, 0.5, i.up)) + 0.006;
    float3 c = lerp(own, t.rgb * i.col * 1.2, shirt) * i.light + i.flash.z * exp(-dot(i.flash.xy, i.flash.xy) * 260);
    c = Air(c, i.world) + glow * float3(3.2, 3.4, 3.8);
    return float4(BM_OUT(Film(c)), edge);
}

// ---- towels ----------------------------------------------------------------------------
// One quad a fan, shown only for fans holding a towel up. Held up, waved side to side, or helicoptered over the head.
struct TowelOut { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float light : TEXCOORD1; };
TowelOut TowelVert(FanIn i)
{
    TowelOut o;
    float3 to = _WorldSpaceCameraPos - i.pos;
    float2 dir = normalize(to.xz + 1e-4);
    float2 right = float2(dir.y, -dir.x);
    float r = i.who.z, t = _BmHouse.w, size = i.who.w;
    Doing d = Decide(i.who, i.pos);
    float shown = max(d.towel, d.distract * step(0.5, Hash(r, 61.7))) * (1 - d.gone);
    float flip = r * 7 - floor(r * 7) > 0.5 ? -1 : 1;
    float hop = d.cheer * abs(sin(t * (5 + r * 3) + r * 40)) * 0.10;
    float3 hand = i.pos + float3(right.x * 0.14 * flip * size, 2.02 * size + hop, right.y * 0.14 * flip * size);
    float motion = d.distract > 0.5 ? 1 : _BmCrowd.z;
    float spin = t * (8.5 + r * 4) + r * 40;
    float swing = sin(t * (4.2 + r * 2) + r * 30) * 1.15;
    float3 heli = normalize(float3(cos(spin), 0.45, sin(spin)));
    float3 wave = normalize(float3(right.x * sin(swing), cos(swing), right.y * sin(swing)));
    float3 still = float3(0, 1, 0);
    float3 stream = motion > 1.5 ? heli : motion > 0.5 ? wave : still;
    float3 across = motion > 1.5 ? normalize(cross(stream, float3(0, 1, 0)) * 0.5 + float3(0, 0.85, 0)) : normalize(float3(right.x, 0, right.y));
    // The free end flutters.
    float flutter = sin(t * 13 + r * 70 + i.uv.y * 4) * 0.05 * i.uv.y;
    float3 world = hand + stream * (i.uv.y * 0.46 * size) + across * ((i.uv.x - 0.5) * 0.34 * size + flutter);
    world = lerp(i.pos, world, shown);
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    o.uv = i.uv;
    o.light = HouseLight(i.pos);
    float2 gap = i.pos.xz - _BmGap.xy;
    // Nor right at the lens, where a flat picture of a person would show.
    if (dot(gap, gap) < _BmGap.z || dot(to.xz, to.xz) < 2.2) o.pos = float4(0, 0, -9, 1);
    return o;
}
float4 TowelFrag(TowelOut i) : SV_Target
{
    // Terry cloth, gathered at the hand and loose at the other end, with the club's band across it.
    float half0 = lerp(0.12, 0.40, smoothstep(0, 0.45, i.uv.y)) + 0.03 * sin(i.uv.y * 9 + i.light * 90);
    float x = (i.uv.x - 0.5 - 0.05 * sin(i.uv.y * 5 + i.light * 170)) / half0;
    clip(1 - abs(x));
    float band = smoothstep(0.42, 0.45, i.uv.y) * smoothstep(0.62, 0.59, i.uv.y);
    float folds = 0.66 + 0.34 * sin(x * 6 + i.uv.y * 4 + i.light * 60) * (1 - 0.4 * i.uv.y);
    float3 c = lerp(lerp(dot(_BmTowel.rgb, 0.33).xxx, _BmTowel.rgb, 0.8) * 0.8, _TeamB.rgb, band * 0.85) * folds * i.light;
    return float4(BM_OUT(Film(c)), 1);
}
