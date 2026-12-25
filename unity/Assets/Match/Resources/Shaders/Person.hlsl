// Skinned people. One mesh holds the whole outfit; a part number on each corner picks its surface.
#include "Light.hlsl"

float4 _Bones[69];
float4 _SkinTint, _HairTint, _Kit, _Trim, _Shoe;
float4 _Look;               // beard, sleeve, clipped scalp, sweat
float4 _Pass;               // mirrored below the floor, wristbands (1 left, 2 right), hair alpha cut
float4 _Sway;               // how far loose cloth trails, in world space
sampler2D _SkinTex, _KitTex, _ShoeTex, _EyeTex, _HairTex;

struct PersonIn
{
    float3 pos : POSITION;
    float3 nrm : NORMAL;
    float2 uv : TEXCOORD0;
    float4 bone : TEXCOORD1;
    float4 weight : TEXCOORD2;
    float4 part : TEXCOORD3;    // part, beard area (below zero: scalp), sleeve area, occlusion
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
    if (i.part.x > 2.5 && i.part.x < 6.5) loose = i.pos.y < 1.2 ? saturate((1.14 - i.pos.y) / 0.36) : 0.35 * saturate((i.pos.y - 1.24) / 0.1) * saturate((1.62 - i.pos.y) / 0.2);
    else if (i.part.x > 8.5) loose = saturate((1.98 - i.pos.y) / 0.4);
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

float4 PersonFrag(PersonOut i) : SV_Target
{
    int part = (int)(i.part.x + 0.5);
    if (_Pass.x > 0.5) clip(-i.world.y);
    float4 kit = tex2D(_KitTex, i.uv);
    float3 skin = tex2D(_SkinTex, i.uv).rgb, eye = tex2D(_EyeTex, i.uv).rgb, shoe = tex2D(_ShoeTex, i.uv).rgb;
    float3 n = normalize(i.nrm), v = normalize((_Pass.x > 0.5 ? float3(1, -1, 1) : float3(1, 1, 1)) * _WorldSpaceCameraPos - i.world * float3(1, 1, 1));
    if (_Pass.x > 0.5) { n.y = -n.y; i.world.y = -i.world.y; v = normalize(_WorldSpaceCameraPos * float3(1, -1, 1) - i.world); }
    if (dot(n, v) < 0) n = -n;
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
        bleed = lerp(float3(0.42, 0.16, 0.10), 0.12, sleeve);
    }
    else if (part == 1) { c = eye; rough = 0.08; spec = 0.8; }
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
    float4 t = tex2D(_HairTex, i.uv);
    float a = t.a;
    // Sharpen the cut with distance, so hair keeps its volume when it is small on screen.
    a = (a - _Pass.z) / max(fwidth(a), 0.02) + 0.5;
    clip(a - 0.5);
    float3 n = normalize(i.nrm), v = normalize(_WorldSpaceCameraPos - i.world);
    if (_Pass.x > 0.5) { n.y = -n.y; i.world.y = -i.world.y; v = normalize(_WorldSpaceCameraPos * float3(1, -1, 1) - i.world); }
    if (dot(n, v) < 0) n = -n;
    float3 c = _HairTint.rgb * (0.5 + 1.1 * dot(t.rgb, 0.333));
    c = Lit(c, n, v, i.world, 0.72, 0.05, 1, 0.3, i.part.w);
    return float4(BM_OUT(Film(c)), 1);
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
