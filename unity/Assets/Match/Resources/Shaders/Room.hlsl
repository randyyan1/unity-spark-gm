// The locker room. Its light was worked out beforehand and lies on the corners; what things are made of is drawn here.
#include "Light.hlsl"
sampler2D _LogoTex, _MuralTex;
float4 _TeamA, _TeamB, _RoomLogo;      // _RoomLogo.x: how far the club's logo reaches over the carpet; none in a visitors' room. y: a film room, whose carpet has stripes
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
        // Veneer, grain upright. It is laid out along whichever way the panel runs, to the nearest eighth of a turn.
        float turn = floor(atan2(n.x, n.z) / 0.7853982 + 0.5) * 0.7853982;
        float2 g = abs(n.y) > 0.7 ? i.world.zx : float2(i.world.x * cos(turn) - i.world.z * sin(turn), i.world.y);
        // Leaves of veneer, each cut from another part of the tree, with a hairline where two meet.
        float leaf = g.x / 0.19, id = floor(leaf), tone = Hash(float2(id, 3 + floor(turn * 2))), edge = abs(frac(leaf) - 0.5) * 2;
        float2 q = float2(g.x + (Noise(float2(g.x * 3 + id * 7, g.y * 0.7)) - 0.5) * 0.045, g.y + tone * 9);
        // Growth rings: narrow dark lines bunched on one side. Then streaks, then pores, which only show close by.
        float ring = frac(q.x * (24 + 16 * tone) + Noise(float2(q.x * 9, q.y * 0.55)) * 1.7), late = smoothstep(0.35, 0.92, ring) * smoothstep(1, 0.95, ring);
        float streak = Noise(float2(q.x * 90, q.y * 1.3)), fibre = 0.5, pore = 0;
        // Fibres and pores are finer than a pixel from the middle of the room, where they would only cost time and shimmer.
        float fade = saturate(1.6 - length(_WorldSpaceCameraPos - i.world) * 0.32);
        if (fade > 0)
        {
            fibre = Noise(float2(q.x * 420, q.y * 7));
            pore = smoothstep(0.70, 0.86, Noise(float2(q.x * 620, q.y * 16)));
        }
        c *= 0.90 + 0.22 * (tone - 0.5) + 0.26 * (streak - 0.5) + 0.20 * (fibre - 0.5) * fade;
        c = lerp(c, c * float3(0.56, 0.50, 0.46), late * 0.62);
        c *= 1 - 0.50 * pore * fade - 0.55 * smoothstep(0.965, 0.995, edge);
        rough = saturate(rough + (streak - 0.5) * 0.16 + late * 0.08);
        spec = 0.045;
    }
    else if (kind < 2.5)
    {
        // Leather: soft pebbles that catch the lamps.
        float3 p = i.world * 260;
        float a = Noise(p.xy + p.z), b = Noise(p.zy + 17 - p.x);
        // Smaller than a pixel they would only sparkle, so there they make it duller instead.
        float seen = saturate(1.5 - length(fwidth(i.world)) * 260);
        n = normalize(n + (float3(a, b, a * b * 2) - 0.5) * 0.16 * near * seen);
        rough = saturate(rough + 0.12 * (1 - seen));
        c *= 0.86 + 0.28 * Noise(i.world.xz * 9 + i.world.y * 7);
        spec = 0.06;
    }
    else if (kind < 3.5)
    {
        // Carpet: tufts up close, broad mottling further off.
        // The club's logo is woven into the middle of it.
        float2 spot = i.world.xz / max(_RoomLogo.x * 2, 0.01);
        float4 logo = tex2D(_LogoTex, spot + 0.5);
        float woven = _RoomLogo.x > 0 ? saturate((0.5 - length(spot)) / max(fwidth(spot.x) + fwidth(spot.y), 0.004)) : 0;
        float3 ink = dot(_TeamA.rgb, float3(0.3, 0.6, 0.1)) > 0.5 ? 0.03 : 0.62;
        c = lerp(c, lerp(lerp(_TeamA.rgb, _TeamB.rgb, logo.g) * 0.55 + 0.01, ink * 0.8, logo.r), woven);
        float tuft = Noise(i.world.xz * 170), patch = Noise(i.world.xz * 6) * 0.5 + Noise(i.world.xz * 23) * 0.5;
        c *= 1 + _RoomLogo.y * 0.9 * smoothstep(0.42, 0.47, abs(frac(i.world.x * 2.4) - 0.5));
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
    else if (kind < 5.5) { spec = 0.55; c *= 0.35; }
    else if (kind < 6.5)
    {
        // The club's mark on leather or wood, in a round patch of its colours. Its place on the logo came with the colour.
        float2 spot = c.xy - 0.5;
        float4 logo = tex2D(_LogoTex, c.xy);
        clip(0.5 - length(spot));
        float3 ink = dot(_TeamA.rgb, float3(0.3, 0.6, 0.1)) > 0.5 ? 0.03 : 0.62;
        c = lerp(lerp(_TeamA.rgb, _TeamB.rgb, logo.g) * 0.7 + 0.008, ink * 0.8, logo.r);
        spec = 0.03;
    }
    else
    {
        // A photograph printed on the wall.
        c = tex2D(_MuralTex, c.xy).rgb * 0.85;
        spec = 0.02;
    }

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
