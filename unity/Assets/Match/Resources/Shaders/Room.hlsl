// The locker room. Its light was worked out beforehand and lies on the corners; what things are made of is drawn here.
#include "Light.hlsl"
struct RoomIn { float3 pos : POSITION; float3 nrm : NORMAL; float2 uv : TEXCOORD0; float4 col : COLOR; };
struct RoomOut { float4 pos : SV_POSITION; float3 world : TEXCOORD0; float3 nrm : TEXCOORD1; float4 col : COLOR; float2 uv : TEXCOORD2; };
RoomOut RoomVert(RoomIn i)
{
    RoomOut o;
    o.world = i.pos;
    o.nrm = i.nrm;
    o.pos = mul(UNITY_MATRIX_VP, float4(i.pos, 1));
    o.col = i.col;
    o.uv = i.uv;
    return o;
}

float Hash(float2 p) { p = frac(p * float2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return frac((p.x + p.y) * p.x); }
float Noise(float2 p)
{
    float2 i = floor(p), f = frac(p);
    f = f * f * (3 - 2 * f);
    return lerp(lerp(Hash(i), Hash(i + float2(1, 0)), f.x), lerp(Hash(i + float2(0, 1)), Hash(i + float2(1, 1)), f.x), f.y);
}

/// What a glossy surface sees overhead: the lit disc, the lamps round it, and warm wood.
float3 Overhead(float3 world, float3 r, float blur)
{
    float3 dim = float3(0.050, 0.036, 0.026);
    if (r.y < 0.05) return dim * 0.8;
    float2 at = world.xz + r.xz * ((3.0 - world.y) / r.y);
    float far = length(at), w = 0.08 + blur * 1.1;
    float disc = smoothstep(1.12 + w, 1.12 - w, far) * 1.5;
    float ring = smoothstep(0.10 + w, 0, abs(far - 2.98)) * 0.55 / (1 + blur * 5);
    return dim + float3(1, 0.92, 0.82) * (disc + ring);
}

// uv.x: what it is made of, then how rough. uv.y above zero is a lamp; below, how warm the light on it is. col.a is how much.
float4 RoomFrag(RoomOut i) : SV_Target
{
    if (i.uv.y > 0.01) return float4(BM_OUT(Film(i.col.rgb * i.uv.y * 4 * _BmShow.x)), 1);
    float kind = floor(i.uv.x), rough = i.uv.x - kind;
    float3 v = normalize(_WorldSpaceCameraPos - i.world), n = normalize(i.nrm), c = i.col.rgb;
    if (dot(n, v) < 0) n = -n;
    float near = saturate(1.35 - length(_WorldSpaceCameraPos - i.world) * 0.16), spec = 0.04, sheen = 0;
    if (kind < 0.5) { }
    else if (kind < 1.5)
    {
        // Walnut, grain upright: long streaks, pores along them, and every board cut from another part of the tree.
        float along = atan2(i.world.x, i.world.z) * 4.3 + length(i.world.xz) * 0.9, board = floor(along / 0.33), tone = Hash(float2(board, floor(i.world.y / 1.2)));
        float2 g = float2(along, i.world.y);
        float wave = Noise(g * float2(5, 0.9) + board * 7) * 2.2;
        float streak = Noise(float2(g.x * 34 + wave * 3, g.y * 1.1 + board * 3)), fine = Noise(float2(g.x * 150 + wave * 4, g.y * 5));
        float cathedral = 0.5 + 0.5 * sin(g.x * 42 + wave * 7 + Noise(g * float2(2, 1.3)) * 6);
        c *= 0.62 + 0.34 * tone + 0.42 * (streak - 0.4) + 0.20 * (cathedral - 0.5) + 0.34 * (fine - 0.5) * near;
        c = lerp(c, c * float3(1.12, 0.95, 0.82), streak);
        rough += (fine - 0.5) * 0.2;
        n = normalize(n + (streak - 0.5) * 0.05);
        spec = 0.05;
    }
    else if (kind < 2.5)
    {
        // Leather: soft pebbles that catch the lamps.
        float3 p = i.world * 260;
        float a = Noise(p.xy + p.z), b = Noise(p.zy + 17 - p.x);
        n = normalize(n + (float3(a, b, a * b * 2) - 0.5) * 0.22 * near);
        c *= 0.86 + 0.28 * Noise(i.world.xz * 9 + i.world.y * 7);
        spec = 0.06;
    }
    else if (kind < 3.5)
    {
        // Carpet: tufts up close, broad mottling further off.
        float tuft = Noise(i.world.xz * 170), patch = Noise(i.world.xz * 6) * 0.5 + Noise(i.world.xz * 23) * 0.5;
        c *= 0.78 + 0.24 * patch + 0.55 * (tuft - 0.5) * near * near + 0.10;
        spec = 0;
    }
    else if (kind < 4.5)
    {
        float2 weave = float2(i.world.x + i.world.z, i.world.y) * 520;
        c *= 0.95 + 0.10 * sin(weave.x) * sin(weave.y) * saturate(near * 2 - 1);
        spec = 0.012;
        sheen = 0.10;
    }
    else { spec = 0.55; c *= 0.35; }

    float warm = saturate(-i.uv.y), light = i.col.a;
    // People stand in the light too.
    if (i.world.y < 1.2) light *= lerp(0.55, 1, SoftShadow(i.world, n, 4.5));
    float3 fall = lerp(float3(0.93, 0.97, 1.08), float3(1.22, 0.94, 0.62), warm) * light * _BmShow.x;
    float facing = 1 - saturate(dot(n, v)), fres = spec + (1 - spec) * pow(facing, 5) * (1 - rough) * 0.7;
    float3 shine = Overhead(i.world, reflect(-v, n), rough * rough) * fres * _BmShow.x * saturate(light * 1.6 + 0.12);
    if (spec > 0.5) shine *= float3(1, 0.97, 0.93);
    float3 lit = c * fall + shine + sheen * pow(facing, 3) * fall * (c + 0.03);
    return float4(BM_OUT(Film(lit)), 1);
}
