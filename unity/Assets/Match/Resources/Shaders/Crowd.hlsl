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
float4 _BmSolid;            // fans within this many metres of the lens (x), and lower than this (y), are bodies; 0 when there are none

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
    return 0.055 * _BmHouse.x + 0.80 / (1 + dot(near, near) * 0.07) * lerp(0.12, 1, saturate(_BmHouse.x)) + _BmCrowd2.w * spot * 1.4;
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
    // On their feet, the courtside rows step clear of their chairs.
    world.xz += facing * 0.30 * d.stand * d.fan * step(i.pos.y, 0.5);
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
    if (dot(gap, gap) < _BmGap.z || dot(to.xz, to.xz) < 2.2 || (i.pos.y < _BmSolid.y && dot(to.xz, to.xz) < _BmSolid.x * _BmSolid.x)) o.pos = float4(0, 0, -9, 1);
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
    float3 world = hand + stream * (i.uv.y * 0.40 * size) + across * ((i.uv.x - 0.5) * 0.28 * size + flutter);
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

// ---- bodies ----------------------------------------------------------------------------
// On the high setting the fans near the lens are real shapes (Show/SolidFans.cs). Every corner has six poses in a texture:
// sitting back, leaning in, hands apart, hands together, arms up, standing. A fan is always somewhere between them.
Texture2D<float4> _FanMoves, _FanList;
sampler2D _FanTex;
float4 _FanFrom;            // the first fan in the list, this person's first corner
static const uint FanRow = 2040;
struct SolidIn { float3 uv : TEXCOORD0; float2 corner : TEXCOORD1; uint which : SV_InstanceID; };     // uv: place in the picture, kind
struct SolidOut { float4 pos : SV_POSITION; float3 uv : TEXCOORD0; float3 col : TEXCOORD1; float3 world : TEXCOORD2; float3 nrm : TEXCOORD3; float4 light : TEXCOORD4; float3 rest : TEXCOORD5; };

float4 FanCorner(int corner, int slot) { uint at = (uint)(corner * 12 + slot); return _FanMoves.Load(int3(at % FanRow, at / FanRow, 0)); }
float4 FanFact(int fan, int slot) { uint at = (uint)(fan * 3 + slot); return _FanList.Load(int3(at % 1024u, at / 1024u, 0)); }
/// A choice that holds for a while and then changes over in a second or so. Between 0 and 1.
float Mood(float r, float t, float often, float k)
{
    float at = t * often + r * 9, n = floor(at), f = frac(at);
    return lerp(Hash(r + n * 0.0137, k), Hash(r + (n + 1) * 0.0137, k), smoothstep(1 - saturate(often * 1.2), 1, f));
}

SolidOut SolidVert(SolidIn i)
{
    SolidOut o;
    int fan = (int)i.which + (int)_FanFrom.x, corner = (int)i.corner.x + (int)_FanFrom.y;
    float4 a = FanFact(fan, 0), b = FanFact(fan, 1), shirt = FanFact(fan, 2);
    float r = b.x, t = _BmHouse.w;
    Doing d = Decide(float4(0, a.w, r, b.y), a.xyz);
    // The same decisions as the flat fans, but eased: nobody jumps from sitting to standing.
    float mood = saturate((_BmHouse.z * 1.25 - r) * 5);
    float cheer = smoothstep(0.35, 0.75, mood + 0.12 * sin(t * 0.7 + r * 50));
    float stand = max(max(cheer, d.stand * (1 - d.cheer)), d.distract);
    float up = max(max(d.towel, d.distract), cheer * smoothstep(0.62, 0.72, Mood(r, t, 0.3, 17.3)) * step(_BmCrowd2.z, 0.3));
    float claps = stand * (1 - up) * max(step(0.3, _BmHouse.z) * smoothstep(0.75, 0.6, Mood(r, t, 0.2, 53.1)), step(0.3, _BmCrowd2.z));
    float beat = _BmCrowd2.z > 0.3 ? t * 1.9 * 6.283 : t * (13 + r * 8) + r * 60, hit = 0.5 + 0.5 * sin(beat);
    float lean = smoothstep(0.4, 0.75, Mood(r, t, 0.07, 29.7)) * (1 - stand);
    float w[6] = { (1 - stand) * (1 - lean), (1 - stand) * lean, claps * hit, claps * (1 - hit), stand * up, max(stand * (1 - up) - claps, 0) };
    float3 p = 0, n = 0;
    float all = 0;
    for (int k = 0; k < 6; k++)
    {
        if (w[k] < 0.004) continue;
        p += FanCorner(corner, k * 2).xyz * w[k];
        n += FanCorner(corner, k * 2 + 1).xyz * w[k];
        all += w[k];
    }
    p /= max(all, 0.01);
    float hop = cheer * up * abs(sin(t * (5 + r * 3) + r * 40)) * 0.09;
    // Breathing, looking about, swaying: more the higher up the body.
    float high = saturate(p.y * 0.7 - 0.25);
    float turn = (Mood(r, t, 0.13, 71.9) - 0.5) * 0.7 * smoothstep(0.8, 1.5, p.y / max(0.6 + stand * 0.5, 0.6)) + a.w;
    p.x += (sin(t * (0.8 + r) + r * 20) * 0.02 + up * sin(t * (3 + d.distract * 2) + r * 30) * 0.06) * high;
    p.y += sin(t * 1.4 + r * 33) * 0.004 * high;
    float2 c = float2(cos(turn), sin(turn));
    p *= b.y;
    float3 world = a.xyz + float3(p.x * c.x + p.z * c.y, p.y + hop, p.z * c.x - p.x * c.y);
    // A seated body sits back in its seat; on their feet they step clear of it.
    world.xz += float2(sin(a.w), cos(a.w)) * lerp(-0.10, a.y < 0.5 ? 0.30 : 0.08, stand);
    o.world = world;
    o.nrm = float3(n.x * c.x + n.z * c.y, n.y, n.z * c.x - n.x * c.y);
    o.rest = p;
    o.uv = i.uv;
    o.col = lerp(shirt.rgb, _BmGiveaway.rgb, d.fan * (1 - step(a.y, 0.5)) * step(Hash(r, 5.53), _BmCrowd.w));
    o.light = float4(sin(a.w), cos(a.w), HouseLight(a.xyz), lerp(0.42, 1, smoothstep(0.2, 1.35, p.y)));
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    float2 gap = a.xz - _BmGap.xy;
    if (d.gone > 0.5 || dot(gap, gap) < _BmGap.z) o.pos = float4(0, 0, -9, 1);
    return o;
}
float4 SolidFrag(SolidOut i) : SV_Target
{
    float4 t = tex2D(_FanTex, i.uv.xy);
    int kind = (int)(i.uv.z + 0.5);
    float edge = kind == 3 ? saturate((t.a - 0.45) / max(fwidth(t.a), 0.02) + 0.5) : 1;
    clip(edge - 0.2);
    float3 v = normalize(_WorldSpaceCameraPos - i.world), n = normalize(i.nrm);
    if (dot(n, v) < 0) n = -n;
    float3 c = t.rgb;
    float gloss = kind == 0 ? 0.045 : 0.006;
    if (kind == 1)
    {
        // Undyed cloth keeps only its weave and creases. Shirts hang: soft folds run down and pull towards the arms.
        float3 q = i.rest * float3(26, 7, 26) + i.col.x * 40;
        float fold = sin(q.x + sin(q.y * 1.3) * 1.4) * sin(q.z * 0.8 + q.y) * 0.5;
        n = normalize(n + float3(fold, 0.2 * fold, -fold) * 0.34);
        c = i.col * 0.66 * (0.90 + 0.22 * fold);
    }
    else c *= 1 + 0.9 * saturate(1 - dot(c, 1.6)) * step(kind, 0.5);
    // The court is the lamp: light comes from above and in front of the seats, as it does on the flat fans.
    float3 l = normalize(float3(i.light.x * 3.4, 5, i.light.y * 3.4));
    float nl = dot(n, l), wrap = kind == 0 ? 0.25 : 0.1;
    float3 light = lerp(float3(0.045, 0.035, 0.028), float3(0.30, 0.32, 0.37), n.y * 0.5 + 0.5) + float3(0.88, 0.84, 0.77) * saturate((nl + wrap) / (1 + wrap));
    float3 h = normalize(l + v);
    float shine = pow(saturate(dot(n, h)), 28) * gloss * 3 + pow(1 - saturate(dot(n, v)), 4) * (kind == 0 ? 0.05 : 0.025) * saturate(n.y + 0.4);
    c = (c * light + shine) * i.light.z * i.light.w;
    return float4(BM_OUT(Film(Air(c, i.world))), edge);
}
