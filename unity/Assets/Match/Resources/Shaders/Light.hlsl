// The arena's light, shared by everything in it: a bank of white panels over the court, warm bounce off the
// maple, dark stands beyond. Tone mapping happens here, so no full-screen passes are needed.
#ifndef BM_LIGHT
#define BM_LIGHT

float4x4 _BmShadowMatrix;
sampler2D _BmShadowTex;
float4 _BmShadowSize;       // texels, 1 / texels, strength, bias
float4 _BmKeyDir;           // towards the light
float4 _BmShow;             // court lights 0 to 1, then a follow spot: x, z, strength
float4 _BmHouse;            // crowd light, lightning flash, crowd excitement, time

float ShadowTap(float2 uv, float depth) { return tex2Dlod(_BmShadowTex, float4(uv, 0, 0)).r < depth ? 0.0 : 1.0; }

float Shadow(float3 world, float3 normal)
{
    float3 p = mul(_BmShadowMatrix, float4(world + normal * 0.025, 1)).xyz;
    if (p.x < 0.01 || p.y < 0.01 || p.x > 0.99 || p.y > 0.99) return 1;
    float d = p.z - _BmShadowSize.w, t = _BmShadowSize.y;
    // Bilinear over a 3 by 3 patch keeps the edge soft without a comparison sampler.
    float2 uv = p.xy * _BmShadowSize.x - 0.5, f = frac(uv);
    uv = (floor(uv) + 0.5) * t;
    float s = 0;
    s += ShadowTap(uv + float2(-t, -t), d) * (1 - f.x) * (1 - f.y) + ShadowTap(uv + float2(2 * t, -t), d) * f.x * (1 - f.y);
    s += ShadowTap(uv + float2(-t, 2 * t), d) * (1 - f.x) * f.y + ShadowTap(uv + float2(2 * t, 2 * t), d) * f.x * f.y;
    s += ShadowTap(uv + float2(0, -t), d) * (1 - f.y) + ShadowTap(uv + float2(t, -t), d) * (1 - f.y);
    s += ShadowTap(uv + float2(0, 2 * t), d) * f.y + ShadowTap(uv + float2(t, 2 * t), d) * f.y;
    s += ShadowTap(uv + float2(-t, 0), d) * (1 - f.x) + ShadowTap(uv + float2(-t, t), d) * (1 - f.x);
    s += ShadowTap(uv + float2(2 * t, 0), d) * f.x + ShadowTap(uv + float2(2 * t, t), d) * f.x;
    s += ShadowTap(uv, d) + ShadowTap(uv + float2(t, 0), d) + ShadowTap(uv + float2(0, t), d) + ShadowTap(uv + float2(t, t), d);
    s /= 9;
    float2 edge = abs(p.xy * 2 - 1);
    return lerp(lerp(1, s, _BmShadowSize.z), 1, smoothstep(0.85, 0.98, max(edge.x, edge.y)));
}

/// How brightly the court lights reach a point: full over the floor, falling away into the stands.
float CourtLight(float3 world)
{
    float2 out2 = max(abs(world.xz) - float2(15.5, 9.0), 0);
    float2 off = world.xz - _BmShow.yz;
    // The spot's edge is soft, and it fades above head height where its beam would be.
    float spot = _BmShow.w * smoothstep(5.2, 1.6, dot(off, off)) * smoothstep(7, 3.5, world.y);
    return (1 / (1 + dot(out2, out2) * 0.028) + 0.03) * _BmShow.x + spot;
}

/// The lit ceiling as a surface would reflect it: rows of panels over the court, darkness round them.
float3 Ceiling(float3 world, float3 r, float blur)
{
    if (r.y < 0.02) return float3(0.05, 0.045, 0.045) * _BmHouse.x;
    float2 at = world.xz + r.xz * ((17.0 - world.y) / r.y);
    float2 inside = smoothstep(float2(19, 13) + 6 * blur, float2(15, 9) - 6 * blur, abs(at));
    float2 cell = abs(frac(at / float2(4.4, 3.6)) - 0.5) * 2;
    float w = 0.12 + blur;
    float2 panel = smoothstep(0.55 + w, 0.55 - w, cell);
    float glow = lerp(panel.x * panel.y, 0.3, saturate(blur * 1.6));
    return float3(1.0, 0.97, 0.92) * (glow * inside.x * inside.y * 6.0 * _BmShow.x) + float3(0.03, 0.033, 0.045);
}

float3 Lit(float3 albedo, float3 n, float3 v, float3 world, float rough, float spec, float wrap, float3 bleed, float ao)
{
    float court = CourtLight(world);
    float shade = Shadow(world, n);
    float3 l = normalize(_BmKeyDir.xyz);
    float nl = dot(n, l);
    // Light creeping round the terminator: a little for cloth, more and redder for skin.
    float3 key = lerp(saturate(nl).xxx, saturate((nl + bleed) / (1 + bleed)), wrap) * lerp(0.25 + 0.75 * shade, shade, saturate(nl * 3));
    float up = n.y * 0.5 + 0.5;
    float3 sky = float3(0.66, 0.70, 0.78) * up * up, bounce = float3(0.42, 0.29, 0.17) * (1 - up) * lerp(0.6, 1, shade) * saturate(1.6 - world.y * 0.35);
    float3 light = (key * float3(1.42, 1.36, 1.26) + (sky + bounce + 0.09) * ao) * court;
    float3 h = normalize(l + v);
    float power = exp2(10 * (1 - rough) + 1);
    float fres = pow(1 - saturate(dot(n, v)), 5);
    float gloss = pow(saturate(dot(n, h)), power) * (power + 8) * 0.04 * saturate(nl * 4) * shade;
    float3 env = Ceiling(world, reflect(-v, n), rough) * court;
    float3 shine = (gloss * float3(1.2, 1.15, 1.05) * court + env * 0.32 * ao) * spec * (1 + fres * 6 * (1 - rough));
    // Rim from the lights behind the far stands lifts bodies off the background.
    float rim = pow(1 - saturate(dot(n, v)), 3) * saturate(n.y * 0.6 + 0.5) * 0.20 * court * ao;
    return albedo * light + shine + rim * float3(0.75, 0.85, 1.0);
}

float3 Film(float3 c)
{
    c *= 0.92 + _BmHouse.y;
    c = saturate((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14));
    return c;
}
#endif
