// Mascots: a suit of long fur, foam and felt, with a uniform over it. The fur is the same skin drawn several times, each time a
// little further out, and what is left of it on every layer is cut across the hairs.
#include "Person.hlsl"

float4 _Shell;              // how far out this layer is, from 0 (the skin) to 1 (the tips); how many layers there are

struct PlushIn
{
    float3 pos : POSITION;
    float3 nrm : NORMAL;
    float4 col : COLOR;         // colour, how much light gets in; on the uniform metres from the side seam and inside the hem
    float2 uv : TEXCOORD0;
    float4 hold : TEXCOORD1;    // two bones, the first one's share, what it is made of (Show/Costume.cs)
    float2 coat : TEXCOORD2;    // length of the fur in metres, how freely it swings
};
struct PlushOut
{
    float4 pos : SV_POSITION;
    float4 col : COLOR;
    float2 uv : TEXCOORD0;
    float3 world : TEXCOORD1;
    float3 nrm : TEXCOORD2;
    float3 rest : TEXCOORD3;
    float3 way : TEXCOORD4;     // which way the hairs lie
    float fur : TEXCOORD5;      // its length
    nointerpolation float what : TEXCOORD6;     // what it is made of
};

void Suit(PlushIn i, float layer, out float3 world, out float3 nrm, out float3 way)
{
    int a = (int)(i.hold.x + 0.5) * 3, b = (int)(i.hold.y + 0.5) * 3;
    float w = i.hold.z;
    float4 r0 = _Bones[a] * w + _Bones[b] * (1 - w), r1 = _Bones[a + 1] * w + _Bones[b + 1] * (1 - w), r2 = _Bones[a + 2] * w + _Bones[b + 2] * (1 - w), p = float4(i.pos, 1);
    world = float3(dot(r0, p), dot(r1, p), dot(r2, p)) + _Sway.xyz * i.coat.y;
    nrm = normalize(float3(dot(r0.xyz, i.nrm), dot(r1.xyz, i.nrm), dot(r2.xyz, i.nrm)));
    // Hairs start out straight and hang over more the longer they are, and trail behind when he moves.
    float3 hang = float3(0, -0.62, 0) + _Sway.xyz * 2.2;
    hang -= nrm * dot(hang, nrm);
    way = normalize(nrm + hang * (0.25 + layer * 1.3));
    world += normalize(nrm + hang * layer * 0.8) * (i.coat.x * layer);
}

PlushOut PlushVert(PlushIn i)
{
    PlushOut o;
    Suit(i, _Shell.x, o.world, o.nrm, o.way);
    if (_Pass.x > 0.5) { o.world.y = -o.world.y; o.nrm.y = -o.nrm.y; o.way.y = -o.way.y; }
    o.pos = mul(UNITY_MATRIX_VP, float4(o.world, 1));
    o.col = i.col;
    o.uv = i.uv;
    o.rest = i.pos;
    o.fur = i.coat.x;
    o.what = i.hold.w;
    return o;
}

/// Like Seen, but a tuft is always a few pixels wide: single pixels of fur would sparkle when he moves.
float Tuft(float3 world, float grain)
{
    float pixel = distance(_WorldSpaceCameraPos, world) * 2 / (abs(UNITY_MATRIX_P[1][1]) * _ScreenParams.y);
    return grain * exp2(-max(0, ceil(log2(grain * pixel / 0.45))));
}

/// Hairs seen from above: 1 in the middle of a tuft, 0 between two. Never finer than a pixel.
float Hairs(float3 rest, float3 world)
{
    float fine = Noise3(rest * Tuft(world, 620)), tuft = Noise3(rest * Tuft(world, 170) + 7);
    return saturate((fine * 0.62 + tuft * 0.38 - 0.5) * 1.35 + 0.5);
}

float4 PlushFrag(PlushOut i) : SV_Target
{
    if (_Pass.x > 0.5) clip(-i.world.y);
    int what = (int)(i.what + 0.5);
    float3 n = normalize(i.nrm), way = normalize(i.way), eye = _WorldSpaceCameraPos;
    i.col = max(i.col, 0);          // at an edge the smoothing may ask for a colour just outside the triangle
    if (_Pass.x > 0.5) { n.y = -n.y; way.y = -way.y; i.world.y = -i.world.y; eye.y = -eye.y; }
    float3 v = normalize(eye - i.world), c = i.col.rgb;
    bool inside = dot(n, v) < -0.4;
    n = Facing(n, v);
    float ao = i.col.a, width = length(fwidth(i.rest)), layer = _Shell.x, rough = 0.8, spec = 0.05, wrap = 1;
    if (what == 0 || layer > 0)
    {
        clip(i.fur - 0.0008 * step(0.001, layer));
        float hair = Hairs(i.rest, i.world);
        // Fewer hairs reach each layer; the longest carry the tips.
        clip(hair - layer * 0.66 - 0.14 * step(0.001, layer));
        float deep = lerp(0.48, 1.12, _Shell.y < 1.5 ? 0.75 : pow(max(layer, 0.02), 0.7)), patch = Noise3(i.rest * 21);
        // Short pile is felt: hardly any depth, so hardly any shade in it.
        deep = lerp(0.92, deep, saturate(i.fur / 0.012));
        // From across the floor fur is one soft tone with a rough outline, not a pattern.
        float blur = saturate(log2(max(1, 1400 * width)) * 0.4);
        c *= lerp(deep * lerp(0.80, 1.16, hair), 0.82, blur * 0.75) * lerp(0.93, 1.07, patch);
        c /= 1 + 0.27 * dot(c, float3(0.3, 0.59, 0.11));
        float3 lay = normalize(way + (float3(hair, Noise3(i.rest * Seen(i.world, 300) + 5), patch) - 0.5) * 0.9 * (1 - 0.7 * blur));
        c = LitHair(c, n, lay, v, i.world, (0.30 + 0.70 * ao) * lerp(0.72, 1, max(layer, blur * 0.8)), (hair - 0.5) * 0.5 * (1 - blur), 0.55);
        // Light from behind catches in the tips and draws a soft bright edge.
        c += i.col.rgb * pow(1 - saturate(dot(n, v)), 3) * (0.10 + 0.30 * layer) * ao * CourtLight(i.world);
        return float4(BM_OUT(Film(c)), 1);
    }
    if (what == 1 || what == 8)
    {
        // The club's road uniform, big enough to go over the suit.
        float seam = i.col.r * 0.25, hem = i.col.g, px = max(fwidth(hem), 0.0004), ps = max(fwidth(seam), 0.0004);
        float4 kit = tex2D(_KitTex, i.uv);
        float stripe = 1 - smoothstep(0.030 - ps, 0.030 + ps, seam), line2 = 1 - smoothstep(0.0035 - ps, 0.0035 + ps, abs(seam - 0.042));
        // Down the outside only: not between the legs, not over the shoulder.
        float outside = what == 8 ? step(0.13, abs(i.rest.x)) : step(i.rest.y, 1.66);
        c = lerp(_Kit.rgb, _Trim.rgb, max(stripe, line2) * outside);
        if (what == 1) c = lerp(c, kit.rgb, kit.a);
        c = lerp(c, _Trim.rgb, 1 - smoothstep(0.021 - px, 0.021 + px, hem));
        c = lerp(c, _Kit.rgb, (1 - smoothstep(0.0085 - px, 0.0085 + px, hem)) * smoothstep(0.004 - px, 0.004 + px, hem));
        c /= 1 + 0.27 * dot(c, float3(0.3, 0.59, 0.11));
        float fold = Noise3(i.rest * float3(15, 5, 15) + 3) * 0.6 + Noise3(i.rest * float3(34, 11, 34)) * 0.4, sewn = 1 - smoothstep(0.0006, 0.0018, abs(hem - 0.0235));
        float2 weave = float2(i.rest.x + i.rest.z * 0.6, i.rest.y) / float2(0.0044, 0.0038);
        weave.x += 0.5 * fmod(abs(floor(weave.y)), 2);
        float hole = (1 - smoothstep(0.16, 0.34, length(frac(weave) - 0.5))) * saturate(1.5 - width * 800) * smoothstep(0.022, 0.026, hem) * (1 - (what == 1 ? kit.a : 0));
        c *= (1 - 0.32 * hole) * (1 - 0.3 * sewn * saturate(1.5 - width * 400)) * lerp(0.84, 1.08, fold);
        n = normalize(lerp(n, Bumped(n, i.world, fold * 0.014 + (1 - smoothstep(0.018, 0.024, hem)) * 0.001), saturate(1.5 - width * 60)));
        ao = 0.3 + 0.7 * ao;
        rough = 0.8; spec = 0.05;
        if (inside) { c *= 0.35; spec = 0; }
    }
    else if (what == 2) { rough = 0.07; spec = 0.75; }
    else if (what == 3) { rough = 0.42; spec = 0.22; c *= lerp(0.93, 1.05, Noise3(i.rest * 60)); c /= 1 + 0.35 * dot(c, float3(0.3, 0.59, 0.11)); }
    else if (what == 4)
    {
        // Leather panels with a stitched toe cap.
        float cap = i.rest.z - 0.165 + abs(abs(i.rest.x) - 0.25) * 0.5, sewn = smoothstep(0.004, 0.0015, abs(cap)) + smoothstep(0.003, 0.001, abs(i.rest.y - 0.105 - i.rest.z * 0.12));
        float laces = step(abs(abs(i.rest.x) - 0.25), 0.032) * step(0.02, i.rest.z) * step(i.rest.z, 0.15) * step(0.09, i.rest.y) * smoothstep(0.35, 0.5, abs(frac(i.rest.z * 42) - 0.5) * 2);
        c = lerp(_Kit.rgb, _Trim.rgb, max(laces, smoothstep(-0.002, 0.002, cap)));
        c *= 1 - 0.45 * saturate(sewn) * saturate(1.5 - width * 300);
        c /= 1 + 0.27 * dot(c, float3(0.3, 0.59, 0.11));
        n = normalize(lerp(n, Bumped(n, i.world, laces * 0.003), saturate(1.5 - width * 200)));
        rough = 0.42; spec = 0.22;
    }
    else if (what == 6) { rough = 0.5; spec = 0.10; ao *= ao; }
    else if (what == 7) { rough = 0.25; spec = 1.0; }
    else
    {
        // Felt: a mat of short fibres without any shine.
        float mat = Grain(i.rest * 900, width * 900), patch = Noise3(i.rest * 45);
        c *= (0.80 + 0.32 * mat) * lerp(0.92, 1.06, patch);
        c /= 1 + 0.45 * dot(c, float3(0.3, 0.59, 0.11));
        n = normalize(lerp(n, Bumped(n, i.world, mat * 0.0006 + patch * 0.0015), saturate(1.5 - width * 400)));
        rough = 0.95; spec = 0.01;
    }
    float3 tone = c, sheen = 0.10 * (c * 1.5 + 0.10) * (what == 5 ? 2 : 1);
    c = LitAs(c, n, n, v, i.world, rough, what == 7 ? spec * 0.6 : spec, wrap, 0.12, ao, what == 2 ? 0.8 : 0, sheen);
    if (what == 7) c += tone * Ceiling(i.world, reflect(-v, n), 0.2) * 0.5 * ao;
    if (what == 2)
    {
        float3 lamp = normalize(v * 0.75 + float3(0, 0.62, 0) + cross(v, float3(0, 1, 0)) * 0.22), h = normalize(lamp + v);
        c += (pow(saturate(dot(n, h)), 700) * 1.6 + pow(saturate(dot(n, h)), 40) * 0.05) * CourtLight(i.world);
    }
    return float4(BM_OUT(Film(c)), 1);
}

ShadowOut PlushShadowVert(PlushIn i)
{
    ShadowOut o;
    float3 world, n, way;
    Suit(i, 0.5, world, n, way);
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    o.depth = mul(_BmShadowMatrix, float4(world, 1)).z;
    return o;
}
