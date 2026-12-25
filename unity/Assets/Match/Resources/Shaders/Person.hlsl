// Skinned people. One mesh holds the whole outfit; a part number on each corner picks its surface.
#include "Light.hlsl"

float4 _Bones[69];
float4 _SkinTint, _HairTint, _Kit, _Trim, _Shoe;
float4 _Look;               // beard, sleeve, clipped scalp, sweat
float4 _Pass;               // mirrored below the floor, wristbands (1 left, 2 right), hair alpha cut
float4 _Sway;               // how far loose cloth trails, in world space
float4 _Age;                // for people with a face of their own: lines, grey hair, grey beard, contrast
float4 _Style;              // curl, cornrows, comb, beard curl
sampler2D _SkinTex, _KitTex, _ShoeTex, _EyeTex, _HairTex, _OldTex;

float Hash3(float3 p) { p = frac(p * 0.1031); p += dot(p, p.zyx + 31.32); return frac((p.x + p.y) * p.z); }
float Noise3(float3 p)
{
    float3 i = floor(p), f = frac(p);
    f = f * f * (3 - 2 * f);
    return lerp(lerp(lerp(Hash3(i), Hash3(i + float3(1, 0, 0)), f.x), lerp(Hash3(i + float3(0, 1, 0)), Hash3(i + float3(1, 1, 0)), f.x), f.y),
                lerp(lerp(Hash3(i + float3(0, 0, 1)), Hash3(i + float3(1, 0, 1)), f.x), lerp(Hash3(i + float3(0, 1, 1)), Hash3(i + float3(1, 1, 1)), f.x), f.y), f.z);
}
/// Noise that settles to its middle when its grain is finer than a pixel.
float Grain(float3 p, float width) { return lerp(Noise3(p), 0.5, saturate(width * 1.6 - 0.5)); }
/// The grain to draw something this fine at: never finer than a pixel, which would sparkle, and only halved or doubled, so it
/// stays still while the camera moves.
float Seen(float3 world, float grain)
{
    float pixel = distance(_WorldSpaceCameraPos, world) * 2 / (abs(UNITY_MATRIX_P[1][1]) * _ScreenParams.y);
    return grain * exp2(-max(0, ceil(log2(grain * pixel / 0.9))));
}
/// Bends a normal by the slope of a height, measured between neighbouring pixels.
float3 Bumped(float3 n, float3 at, float h)
{
    float3 sx = ddx(at), sy = ddy(at), r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1);
    return normalize(abs(det) * n - sign(det) * (ddx(h) * r1 + ddy(h) * r2));
}

struct PersonIn
{
    float3 pos : POSITION;
    float3 nrm : NORMAL;
    float2 uv : TEXCOORD0;
    float4 bone : TEXCOORD1;
    float4 weight : TEXCOORD2;
    float4 part : TEXCOORD3;    // part, beard area (below zero: scalp), sleeve area, occlusion
                                // 10 a person's own skin: part, inside the hair (-4 below the neck), inside the beard (sleeve on the arms), occlusion
                                // 14 jersey and 15 shorts: part, centimetres inside the cut edge, and below the waistband, metres from the side seam
                                // 1 eyes: part, centimetres from their middle; 12 locs: part, how freely they swing; 16 sneakers
                                // 11 hair and 13 beard: part, layer, centimetres inside the edge, thickness; uv is the root in metres
};

struct PersonOut
{
    float4 pos : SV_POSITION;
    float2 uv : TEXCOORD0;
    float3 world : TEXCOORD1;
    float3 nrm : TEXCOORD2;
    float4 part : TEXCOORD3;
    float3 rest : TEXCOORD4;
};

void Skin(PersonIn i, out float3 world, out float3 nrm)
{
    float4 p = float4(i.pos, 1);
    world = 0;
    nrm = 0;
    for (int k = 0; k < 4; k++)
    {
        int b = (int)(i.bone[k] + 0.5) * 3;
        float w = i.weight[k];
        world += w * float3(dot(_Bones[b], p), dot(_Bones[b + 1], p), dot(_Bones[b + 2], p));
        nrm += w * float3(dot(_Bones[b].xyz, i.nrm), dot(_Bones[b + 1].xyz, i.nrm), dot(_Bones[b + 2].xyz, i.nrm));
    }
    // Shorts swing from the waist, a jersey billows above it, long hair swings from the neck.
    float loose = 0;
    if ((i.part.x > 2.5 && i.part.x < 6.5) || (i.part.x > 13.5 && i.part.x < 15.5)) loose = i.pos.y < 1.2 ? saturate((1.14 - i.pos.y) / 0.36) : 0.35 * saturate((i.pos.y - 1.24) / 0.1) * saturate((1.62 - i.pos.y) / 0.2);
    else if (i.part.x > 8.5 && i.part.x < 9.5) loose = saturate((1.98 - i.pos.y) / 0.4) * (1 - i.part.z);
    else if (i.part.x > 11.5 && i.part.x < 12.5) loose = i.part.y;
    if (loose > 0)
    {
        // Cloth can swing away from the body but not through it.
        float side = dot(nrm, _Sway.xyz) / max(1e-4, length(nrm) * length(_Sway.xyz));
        world += _Sway.xyz * loose * (0.18 + 0.82 * saturate(side * 0.7 + 0.45));
    }
}

PersonOut PersonVert(PersonIn i)
{
    PersonOut o;
    Skin(i, o.world, o.nrm);
    if (_Pass.x > 0.5) { o.world.y = -o.world.y; o.nrm.y = -o.nrm.y; }
    o.pos = mul(UNITY_MATRIX_VP, float4(o.world, 1));
    // A person's own long hair and kit win from the skin just under them, whatever the shape of the body.
    if ((i.part.x > 8.5 && i.part.x < 9.5 && i.part.z > 0.5 && i.part.y > -0.01) || (i.part.x > 13.5 && i.part.x < 15.5))
    {
        float4 nearer = mul(UNITY_MATRIX_VP, float4(o.world + normalize(_WorldSpaceCameraPos * float3(1, _Pass.x > 0.5 ? -1 : 1, 1) - o.world) * 0.007, 1));
        o.pos.z = nearer.z / nearer.w * o.pos.w;
    }
    o.uv = i.uv;
    o.part = i.part;
    o.rest = i.pos;
    return o;
}

// Where a beard grows, from the face's own measures: along the jaw from the ears, round the mouth, never on the lips.
float Beard(float3 rest)
{
    float3 h = rest - float3(0, 2.037, 0.04);
    float x = abs(h.x);
    float top = lerp(0.012, -0.047, smoothstep(0.015, 0.095, h.z));
    float jaw = smoothstep(top + 0.006, top - 0.008, h.y) * smoothstep(-0.112, -0.09, h.y) * smoothstep(-0.004, 0.012, h.z);
    float around = length(float2(x / 0.041, (h.y + 0.040) / 0.027));
    float mouth = smoothstep(1.06, 0.88, around) * smoothstep(0.07, 0.09, h.z);
    float lips = smoothstep(0.92, 1.12, length(float2(x / 0.031, (h.y + 0.0385) / 0.0125)));
    return max(jaw, mouth) * lips;
}

// The inside of cloth is lit from its own side. A smooth normal that only just looks away, as under a chin, is brought round instead.
float3 Facing(float3 n, float3 v)
{
    float d = dot(n, v);
    return d < -0.4 ? -n : d < 0 ? normalize(n - v * (d - 0.02)) : n;
}

float4 PersonFrag(PersonOut i) : SV_Target
{
    int part = (int)(i.part.x + 0.5);
    if (_Pass.x > 0.5) clip(-i.world.y);
    float4 kit = tex2D(_KitTex, i.uv);
    float3 skin = tex2D(_SkinTex, i.uv).rgb, eye = tex2D(_EyeTex, i.uv).rgb, shoe = tex2D(_ShoeTex, i.uv).rgb;
    float3 n = normalize(i.nrm), v = normalize((_Pass.x > 0.5 ? float3(1, -1, 1) : float3(1, 1, 1)) * _WorldSpaceCameraPos - i.world * float3(1, 1, 1));
    if (_Pass.x > 0.5) { n.y = -n.y; i.world.y = -i.world.y; v = normalize(_WorldSpaceCameraPos * float3(1, -1, 1) - i.world); }
    bool inside = dot(n, v) < -0.4;
    n = Facing(n, v);
    float3 c, bleed = 0.12;
    float rough = 0.75, spec = 0.12, wrap = 1, ao = i.part.w;
    if (part == 0)
    {
        c = skin * _SkinTint.rgb;
        // Stubble and beards from the face's own shape, a sleeve on the shooting arm.
        float grain = frac(sin(dot(floor(i.uv * 900), float2(12.9898, 78.233))) * 43758.5453);
float beard = Beard(i.rest) * step(0.02, saturate(i.rest.y - 1.9));
        c = lerp(c, c * 0.12 + _HairTint.rgb * 0.6, saturate(beard * 1.25 - 0.12 + (grain - 0.5) * 0.5 * step(0.01, beard)) * _Look.x * 0.94);
        c = lerp(c, _HairTint.rgb * 0.9, saturate(-i.part.y * 1.3 - 0.1 + (grain - 0.5) * 0.3) * _Look.z * step(i.part.y, -0.02));
        float sleeve = step(0.5, i.part.z) * _Look.y;
        c = lerp(c, _Trim.rgb * 0.8, sleeve);
        // Socks in the shoe's colour, and wristbands.
        float2 arm = float2(abs(i.rest.x) - 0.46, i.rest.y - 1.55);
        float down = dot(arm, float2(0.16, -0.16)) / 0.0512;
        float band = step(0.66, down) * step(down, 0.86) * step(1.2, i.rest.y) * step(0.5, fmod(floor((_Pass.y + 0.1) / (i.rest.x < 0 ? 1 : 2)), 2));
        float sock = step(i.rest.y, 0.40) * step(_Look.y * i.part.z, 0.5);
        sleeve = max(sleeve, max(band, sock));
        c = lerp(c, sock > 0.5 ? min(_Shoe.rgb, 0.8) * (0.86 + 0.14 * step(0.3, frac(i.rest.y * 90))) : _Trim.rgb * 0.8, max(band, sock));
        rough = lerp(0.60 - _Look.w * 0.14, 0.8, sleeve);
        spec = lerp(0.14 + _Look.w * 0.22, 0.1, sleeve);
        bleed = lerp(float3(0.35, 0.17, 0.115), 0.12, sleeve);
    }
    else if (part == 10)
    {
        // The pictures hold how each spot differs from the man's own tone, young and old.
        float3 sheet = pow(max(lerp(skin, tex2D(_OldTex, i.uv).rgb, _Age.x) / 0.4, 0.001), _Age.w * (1 + 0.4 * _Age.x * step(1.7, i.rest.y)));
        float width = length(fwidth(i.rest)), close = saturate(1.4 - width * 900), arm = step(0.26, abs(i.rest.x));
        float hollow = lerp(1, max(ao, 0.55), 0.38), follicle = Noise3(i.rest * Seen(i.world, 1500));
        c = _SkinTint.rgb * sheet * float3(hollow, hollow * hollow, hollow * hollow);
        float scalp = saturate(i.part.y + (Noise3(i.rest * Seen(i.world, 900)) - 0.5) * 0.8) * _Look.z * (0.62 + 0.5 * follicle) * (1 - arm);
        c = lerp(c, lerp(_HairTint.rgb, 0.42, _Age.y * lerp(step(follicle, 0.5), 0.6, saturate(length(fwidth(i.rest)) * 1800 - 0.4))), min(scalp, 0.94));
        float jaw = saturate(i.part.z + (follicle - 0.5) * 0.5) * _Look.x * (1 - arm) * step(-3.5, i.part.y);
        // Dark under a full beard, so its edge fades into the face.
        c = lerp(c, c * lerp(0.45, 0.22, _Look.x) + lerp(_HairTint.rgb, 0.3, _Age.z * 0.6) * lerp(0.3, 0.7, _Look.x), saturate(jaw * (0.5 + 0.6 * follicle)));
        float sleeve = step(0.5, i.part.z) * _Look.y * arm;
        // Wristbands. Socks are part of the shoes.
        float down = dot(float2(abs(i.rest.x) - 0.46, i.rest.y - 1.55), float2(0.16, -0.16)) / 0.0512;
        float band = step(0.66, down) * step(down, 0.86) * step(1.2, i.rest.y) * step(0.5, fmod(floor((_Pass.y + 0.1) / (i.rest.x < 0 ? 1 : 2)), 2));
        c = lerp(c, _Trim.rgb * 0.8, max(sleeve, band));
        sleeve = max(sleeve, band);
        if (close > 0)
        {
            float height = dot(sheet, float3(0.3, 0.5, 0.2)) * lerp(0.0003, 0.0011, _Age.x) + Noise3(i.rest * 1900) * lerp(0.00003, 0.00006, _Age.x);
            n = normalize(lerp(n, Bumped(n, i.world, height), close * (1 - sleeve)));
        }
        rough = lerp(0.66 + 0.06 * _Age.x - _Look.w * 0.16, 0.8, sleeve);
        spec = lerp(0.10 + _Look.w * 0.20, 0.1, sleeve);
        bleed = lerp(float3(0.35, 0.17, 0.115), 0.12, sleeve);
        ao = lerp(0.35 + 0.65 * ao, 1, sleeve);
    }
    else if (part == 14 || part == 15)
    {
        bool shirt = part == 14;
        c = shirt ? lerp(_Kit.rgb, kit.rgb, kit.a) : _Kit.rgb;
        float width = length(fwidth(i.rest)), px = max(0.02, fwidth(i.part.y)), edge = i.part.y;
        ao = shirt ? 1 : 0.75 + 0.25 * smoothstep(0.05, 0.16, abs(i.rest.x));
        // A stripe down each side under the print, a double line of piping at every edge, and the elastic of the shorts.
        float seam = i.part.w, ps = min(fwidth(seam), 0.006);
        float stripe = max(1 - smoothstep(0.024 - ps, 0.024 + ps, seam), 1 - smoothstep(0.002 - ps, 0.002 + ps, abs(seam - 0.031)));
        c = lerp(shirt ? lerp(_Kit.rgb, _Trim.rgb, stripe) : lerp(c, _Trim.rgb, stripe), kit.rgb, shirt ? kit.a : 0);
        float piping = (1 - smoothstep(1.2 - px, 1.2 + px, edge)) * (1 - smoothstep(0.42 - px, 0.42 + px, edge) * (1 - smoothstep(0.82 - px, 0.82 + px, edge)));
        c = lerp(c, _Trim.rgb, piping);
        c = lerp(c, _Kit.rgb, (1 - smoothstep(1.2 - px, 1.2 + px, edge)) * (1 - piping));
        float elastic = shirt ? 0 : 1 - smoothstep(4.0, 4.15, i.part.z);
        c = lerp(c, _Trim.rgb * (1 - 0.25 * smoothstep(0.55, 1, sin(i.part.z * 14)) * saturate(1.5 - width * 400)), elastic);
        // Mesh weave and soft folds, only where the camera is close enough to see them.
        float2 knit = frac(float2(i.rest.x + i.rest.z, i.rest.y) * 420) - 0.5;
        c *= 1 - 0.07 * saturate(1.3 - width * 900) * (1 - smoothstep(0.12, 0.3, length(knit)));
        float folds = Noise3(i.rest * float3(16, 5.5, 16) + 3) * 0.7 + Noise3(i.rest * float3(34, 12, 34)) * 0.3;
        n = normalize(lerp(n, Bumped(n, i.world, folds * 0.006), saturate(1.5 - width * 160)));
        rough = 0.82; spec = 0.06;
        // Dark inside the leg openings. A fold between the legs shows its other side too, and keeps its colour.
        if (inside) { c *= lerp(0.35, 0.85, smoothstep(5, 12, edge)); spec = 0; }
    }
    else if (part == 16)
    {
        // The picture holds shade, how much of the second colour, and how much of the white sole.
        c = lerp(lerp(_Shoe.rgb, _Trim.rgb, shoe.g), 0.72, shoe.b) * shoe.r * shoe.r;
        n = normalize(lerp(n, Bumped(n, i.world, shoe.r * 0.002), saturate(1.4 - length(fwidth(i.rest)) * 500)));
        rough = 0.5; spec = 0.25;
    }
    else if (part == 1)
    {
        c = eye; rough = 0.08; spec = 0.8;
        if (_Age.w > 0)
        {
            // Whites are not white: they sit in the shade of the lid, and darken into the corners.
            float2 off = i.part.yz * 0.01;
            float white = smoothstep(0.0055, 0.0075, length(off));
            float lid = lerp(1, 0.36, smoothstep(-0.001, 0.0062, off.y)) * lerp(1, 0.72, smoothstep(-0.003, -0.0065, off.y)) * lerp(1, 0.5, smoothstep(0.007, 0.0135, abs(off.x)));
            c = lerp(lerp(eye, dot(eye, float3(0.33, 0.5, 0.17)), 0.3) * 0.8, eye * 0.7, white) * lid;
        }
    }
    else if (part == 2) { c = lerp(shoe, shoe * _Shoe.rgb * 1.5, 0.85); rough = 0.45; spec = 0.35; }
    else if (part == 3)
    {
        c = lerp(_Kit.rgb, kit.rgb, kit.a);
        // Mesh weave, only where the camera is close enough to see it.
        float2 w = i.uv * float2(360, 520);
        float fade = saturate(1 - max(fwidth(w.x), fwidth(w.y)) * 0.9);
        c *= 1 - 0.13 * fade * step(0.72, frac(w.x)) * step(0.6, frac(w.y + step(1, frac(w.x * 0.5) * 2) * 0.5));
        rough = 0.62; spec = 0.2;
    }
    else if (part == 5) { c = _Kit.rgb; rough = 0.6; spec = 0.2; }
    else if (part == 7) { c = lerp(kit.rgb, 0.8, _Look.y) * (i.rest.y > 1.24 ? _Kit.rgb : _Shoe.rgb); rough = 0.8; spec = 0.08; }
    else if (part == 8) { c = shoe * 0.4; rough = 0.25; spec = 0.5; }
    else { c = _Trim.rgb; rough = 0.6; spec = 0.2; }
    c = Lit(c, n, v, i.world, rough, spec, wrap, bleed, ao);
    if (_Pass.x > 0.5) return float4(BM_OUT(Film(c)), 1);
    return float4(BM_OUT(Film(c)), 1);
}

float4 HairFrag(PersonOut i) : SV_Target
{
    if (_Pass.x > 0.5) clip(-i.world.y);
    int part = (int)(i.part.x + 0.5);
    float4 t = tex2D(_HairTex, i.uv);
    float3 tone = _HairTint.rgb;
    float rough = 0.72, spec = 0.05, ao = i.part.w, solid = 1;
    if (part == 11 || part == 13)
    {
        // One layer of short hair: a strand is here if it is long enough to reach this layer.
        float layer = i.part.y, width = length(fwidth(i.rest)), curly = part == 13 ? _Style.w : _Style.x;
        float grain = Seen(i.world, 2600), melt = saturate(1.4 - grain / 1100);
        float fine = Noise3(float3(i.uv * lerp(grain, float2(grain, grain * 0.4), saturate(part == 13 ? 1 - curly : abs(_Style.z))), layer * 0.8));
        float curl = Noise3(i.rest * Seen(i.world, 230)) * 0.62 + Noise3(i.rest * Seen(i.world, 560)) * 0.38;
        float clump = lerp(fine, curl, curly), row = 1, edge = saturate((i.part.z + 0.3 + (Noise3(i.rest * Seen(i.world, 260)) - 0.5) * 0.5) / (part == 13 ? 1.7 : 1.3));
        if (_Style.y > 0 && part == 11)
        {
            // Cornrows: ridges from the forehead to the nape, with skin showing in the partings.
            float across = atan2(i.rest.x, max(0.001, i.rest.y - 2.038)) * _Style.y, ridge = abs(frac(across) - 0.5) * 2;
            row = smoothstep(0.98, 0.55, ridge) * (0.74 + 0.26 * (0.5 + 0.5 * sin((i.rest.z - i.rest.y * 0.4) * 1000 + (frac(across) > 0.5 ? 3.14 : 0))));
            edge *= step(ridge, 0.86);
        }
        float need = lerp(0.1, lerp(0.8, 0.72, curly), pow(layer, lerp(1.25, 0.9, curly)));
        // How much of the pixel the strands cover. Further away they melt together instead of breaking up.
        float cover = smoothstep(-0.05 - 0.14 * melt, 0.09 + 0.14 * melt, clump * row - need) * smoothstep(-0.12 - 0.28 * melt, 0.12 + 0.28 * melt, edge * i.part.w * 1.15 - saturate((fine - 0.2) / 0.6));
        clip(cover - 0.04);
        solid = cover;
        float grey = part == 13 ? _Age.z : _Age.y, salt = Noise3(float3(i.uv * float2(2600, 900), part));
        float silver = smoothstep(-0.3, 0.3, grey * 1.15 - salt) * smoothstep(0, 0.12, grey);
        // Single grey hairs blend into one shade once they are finer than a pixel.
        silver = lerp(silver, saturate(grey * 1.1), saturate(width * 1800 - 0.4));
        tone = lerp(tone * (0.75 + 0.6 * fine), float3(0.30, 0.29, 0.28) * (0.7 + 0.5 * fine), silver * 0.6) * lerp(0.4, 1.15, pow(layer, 0.8)) * lerp(1, row, 0.5) * lerp(1, 0.7 + 0.6 * clump, curly);
        ao = 0.45 + 0.55 * layer;
        t = 0.4545;
    }
    else if (part == 12) { tone = lerp(tone, float3(0.18, 0.165, 0.15), _Age.y * 0.7); t = 0.4545; }
    else
    {
        float a = t.a;
        // Sharpen the cut with distance, so hair keeps its volume when it is small on screen.
        a = (a - (i.part.y < -0.5 ? 0.55 : i.part.y < 0 ? 0.4 : _Pass.z)) / max(fwidth(a), 0.02) + 0.5;
        // Brows break up into single hairs up close.
        float hairs = Noise3(float3(i.uv.x * 520 + i.uv.y * 260, i.uv.y * 110, 0)), brow = step(i.part.y, -0.001) * step(-0.5, i.part.y);
        clip(a - 0.5 - brow * (hairs * 1.9 - 0.75) * saturate(1.6 - length(fwidth(i.rest)) * 1200));
        tone = lerp(tone, 0.3, _Age.y * 0.7) * (1 + i.part.y) * lerp(1, 0.7 + 0.8 * hairs, brow) + brow * 0.006;
        if (i.part.y < 0) t = 0.4545;
    }
    float3 n = normalize(i.nrm), v = normalize(_WorldSpaceCameraPos - i.world);
    if (_Pass.x > 0.5) { n.y = -n.y; i.world.y = -i.world.y; v = normalize(_WorldSpaceCameraPos * float3(1, -1, 1) - i.world); }
    n = Facing(n, v);
    float3 c = tone * (0.5 + 1.1 * dot(t.rgb, 0.333));
    c = Lit(c, n, v, i.world, rough, spec, 1, 0.3, ao);
    return float4(BM_OUT(Film(c)), solid);
}

struct ShadowOut { float4 pos : SV_POSITION; float depth : TEXCOORD0; };
ShadowOut PersonShadowVert(PersonIn i)
{
    ShadowOut o;
    float3 world, n;
    Skin(i, world, n);
    float3 p = mul(_BmShadowMatrix, float4(world, 1)).xyz;
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    o.depth = p.z;
    return o;
}
float4 PersonShadowFrag(ShadowOut i) : SV_Target { return float4(i.depth, 0, 0, 1); }
