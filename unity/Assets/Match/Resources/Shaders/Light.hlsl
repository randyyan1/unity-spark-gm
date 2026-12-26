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
float _BmIndoor;            // 1 in the locker room, which has a ceiling of its own
float4 _BmLook;             // 1 when a finishing pass follows, which then does the tone mapping; unused

float ShadowTap(float2 uv, float depth) { return tex2Dlod(_BmShadowTex, float4(uv, 0, 0)).r < depth ? 0.0 : 1.0; }

/// soft is how many shadow texels one step of the 3 by 3 patch takes: 1 is crisp, 4 is what a ceiling full of lamps leaves.
float SoftShadow(float3 world, float3 normal, float soft)
{
    float3 p = mul(_BmShadowMatrix, float4(world + normal * 0.025, 1)).xyz;
    if (p.x < 0.01 || p.y < 0.01 || p.x > 0.99 || p.y > 0.99) return 1;
    float d = p.z - _BmShadowSize.w * soft, t = _BmShadowSize.y * soft;
    // Bilinear over a 3 by 3 patch keeps the edge soft without a comparison sampler.
    float2 uv = p.xy / t - 0.5, f = frac(uv);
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
float Shadow(float3 world, float3 normal) { return SoftShadow(world, normal, 1.6); }
/// On the floor no lamp is ever fully hidden: dozens of panels hang over it, so a shadow is wide, soft and half filled.
float FloorShadow(float3 world) { return lerp(0.46, 1, SoftShadow(world, float3(0, 1, 0), 3.5)); }

/// How brightly the court lights reach a point: full over the floor, falling away into the stands.
float CourtLight(float3 world)
{
    float2 out2 = max(abs(world.xz) - float2(15.5, 9.0), 0);
    float2 off = world.xz - _BmShow.yz;
    // The spot's edge is soft, and it fades above head height where its beam would be.
    float spot = _BmShow.w * smoothstep(5.2, 1.6, dot(off, off)) * smoothstep(7, 3.5, world.y);
    return (1 / (1 + dot(out2, out2) * 0.045) + 0.02) * _BmShow.x + spot;
}

/// The air of a full building: far things lose contrast and take the colour of the light.
float3 Air(float3 c, float3 world)
{
    float far = length(_WorldSpaceCameraPos - world);
    return lerp(c, float3(0.030, 0.034, 0.046) * (0.25 + 0.75 * _BmShow.x), 1 - exp2(-max(far - 9, 0) * 0.0105));
}

/// The lit ceiling as a surface would reflect it: rows of panels over the court, darkness round them.
float3 Ceiling(float3 world, float3 r, float blur)
{
    if (r.y < 0.02) return float3(0.05, 0.045, 0.045) * _BmHouse.x;
    if (_BmIndoor > 0.5)
    {
        // One soft light in the middle of a dark ceiling.
        float2 on = world.xz + r.xz * (max(3.1 - world.y, 0.3) / r.y);
        return float3(1.0, 0.95, 0.87) * (smoothstep(1.9 + blur * 2, 1.2 - blur, length(on)) * 2.2 * _BmShow.x) + 0.03;
    }
    float2 at = world.xz + r.xz * ((17.0 - world.y) / r.y);
    float2 inside = smoothstep(float2(19, 13) + 6 * blur, float2(15, 9) - 6 * blur, abs(at));
    float2 cell = abs(frac(at / float2(4.4, 3.6)) - 0.5) * 2;
    float w = 0.12 + blur;
    float2 panel = smoothstep(0.55 + w, 0.55 - w, cell);
    float glow = lerp(panel.x * panel.y, 0.3, saturate(blur * 1.6));
    return float3(1.0, 0.97, 0.92) * (glow * inside.x * inside.y * 6.0 * _BmShow.x) + float3(0.03, 0.033, 0.045);
}

/// soft is the shape without its finest grain: red light travels furthest under skin, so it follows the shape and not the pores.
/// film is a thin wet or oily layer over the surface, sheen the light that catches on its edge: things with none of their own
/// colour in it look like plastic, so it takes the colour of what it lies on.
float3 LitAs(float3 albedo, float3 n, float3 soft, float3 v, float3 world, float rough, float spec, float wrap, float3 bleed, float ao, float film, float3 sheen)
{
    float court = CourtLight(world);
    // The shadow picture is too coarse for a nose or a chin, so a body stands clear of its own and the baked shade does that part.
    float shade = film > 0 ? SoftShadow(world + soft * 0.035, soft, 2.6) : Shadow(world, soft);
    float3 l = normalize(_BmKeyDir.xyz);
    float nl = dot(n, l), ns = dot(soft, l);
    float3 turn = float3(lerp(nl, ns, 0.8), lerp(nl, ns, 0.3), nl);
    // Light creeping round the terminator: a little for cloth, more and redder for skin.
    float3 key = lerp(saturate(turn), saturate((turn + bleed) / (1 + bleed)), wrap) * lerp(0.25 + 0.75 * shade, shade, saturate(nl * 3));
    float up = n.y * 0.5 + 0.5;
    float3 sky = float3(0.50, 0.54, 0.62) * up * up, bounce = float3(0.42, 0.29, 0.17) * (1 - up) * lerp(0.6, 1, shade) * saturate(1.6 - world.y * 0.35);
    float3 light = (key * float3(1.62, 1.54, 1.42) + (sky + bounce + 0.09) * ao) * court;
    float3 h = normalize(l + v);
    float power = exp2(10 * (1 - rough) + 1);
    float facing = 1 - saturate(dot(n, v)), fres = pow(facing, 5), nh = saturate(dot(n, h));
    float gloss = pow(nh, power) * (power + 8) * 0.04;
    gloss += film * pow(nh, power * 6) * (power * 6 + 8) * 0.04;
    gloss *= saturate(nl * 4) * shade;
    float3 env = Ceiling(world, reflect(-v, n), rough) * court;
    float3 shine = (gloss * float3(1.2, 1.15, 1.05) * court + env * 0.32 * ao) * spec * (1 + fres * 6 * (1 - rough));
    // Rim from the lights behind the far stands lifts bodies off the background.
    return albedo * light + shine + pow(facing, 3) * saturate(n.y * 0.6 + 0.5) * court * ao * sheen;
}

/// Hair is thousands of thin fibres, not a surface. Lit like skin or cloth it turns into clay, so the light is worked out from
/// which way the strands run (Kajiya and Kay): a sharp white shine across them, and further along a broad one in the hair's own
/// colour. shift moves the shine from strand to strand.
float AcrossStrand(float3 way, float3 h, float power)
{
    float along = dot(way, h);
    return smoothstep(-1, 0, along) * pow(max(0, 1 - along * along), power * 0.5);
}
float3 LitHair(float3 albedo, float3 n, float3 way, float3 v, float3 world, float ao, float shift, float gloss)
{
    float court = CourtLight(world), shade = Shadow(world, n), up = n.y * 0.5 + 0.5;
    float3 l = normalize(_BmKeyDir.xyz), h = normalize(l + v), back = normalize(float3(-l.x, 0.35, -l.z) + v);
    float side = saturate((dot(n, l) + 0.3) / 1.3) * (0.25 + 0.75 * shade), run = dot(way, l);
    float3 sky = float3(0.50, 0.54, 0.62) * up * up, bounce = float3(0.42, 0.29, 0.17) * (1 - up) * 0.6;
    float3 light = side * lerp(1, sqrt(max(0, 1 - run * run)), 0.6) * float3(1.62, 1.54, 1.42) + (sky + bounce + 0.09) * ao;
    float3 first = normalize(way + n * (shift + 0.10)), second = normalize(way + n * (shift - 0.16)), own = albedo * 0.55 + 0.004;
    float3 shine = side * (AcrossStrand(first, h, 90) * 0.030 + AcrossStrand(second, h, 18) * own) * float3(1.62, 1.54, 1.42);
    // The lamps behind the far stands and the ceiling run along the strands too.
    shine += (AcrossStrand(first, back, 60) * 0.012 + AcrossStrand(second, back, 14) * own * 0.5) * (0.4 + 0.6 * up);
    return (albedo * light + shine * gloss * ao) * court;
}

float3 Lit(float3 albedo, float3 n, float3 v, float3 world, float rough, float spec, float wrap, float3 bleed, float ao)
{
    return LitAs(albedo, n, n, v, world, rough, spec, wrap, bleed, ao, 0, 0.26 * float3(0.75, 0.85, 1.0));
}

float3 Film(float3 c)
{
    c *= 0.92 + _BmHouse.y;
    if (_BmLook.x > 0.5) return c;
    c = saturate((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14));
    return c;
}
#endif
