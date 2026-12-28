// The dancers: skin, a top and a pleated skirt in the club's colours, white trainers and foil pom-poms. Hair is drawn by Hair.shader.
#include "Person.hlsl"

struct SquadOut
{
    float4 pos : SV_POSITION;
    float2 uv : TEXCOORD0;
    float3 world : TEXCOORD1;
    float3 nrm : TEXCOORD2;
    float2 more : TEXCOORD3;    // how freely it swings, and per part: centimetres inside the edge, or which foil
    float3 rest : TEXCOORD4;
    nointerpolation float what : TEXCOORD5;     // Show/Squad.cs
};

void Drape(PersonIn i, out float3 world, out float3 nrm)
{
    float4 p = float4(i.pos, 1);
    world = 0;
    nrm = 0;
    for (int k = 0; k < 4; k++)
    {
        int b = (int)(i.bone[k] + 0.5) * 3;
        world += i.weight[k] * float3(dot(_Bones[b], p), dot(_Bones[b + 1], p), dot(_Bones[b + 2], p));
        nrm += i.weight[k] * float3(dot(_Bones[b].xyz, i.nrm), dot(_Bones[b + 1].xyz, i.nrm), dot(_Bones[b + 2].xyz, i.nrm));
    }
    nrm = normalize(nrm);
    world += _Sway.xyz * i.part.y * (i.part.x > 4.5 ? 1 : 0.35 + 0.65 * saturate(dot(nrm, normalize(_Sway.xyz + 1e-5)) + 0.5));
}

SquadOut SquadVert(PersonIn i)
{
    SquadOut o;
    Drape(i, o.world, o.nrm);
    if (_Pass.x > 0.5) { o.world.y = -o.world.y; o.nrm.y = -o.nrm.y; }
    o.pos = mul(UNITY_MATRIX_VP, float4(o.world, 1));
    o.uv = i.uv;
    o.rest = i.pos;
    o.more = i.part.yz;
    o.what = i.part.x;
    return o;
}

float4 SquadFrag(SquadOut i) : SV_Target
{
    if (_Pass.x > 0.5) clip(-i.world.y);
    int what = (int)(i.what + 0.5);
    float3 skin = tex2D(_SkinTex, i.uv).rgb, eyes = tex2D(_EyeTex, i.uv).rgb, n = normalize(i.nrm), from = _WorldSpaceCameraPos;
    float4 kit = tex2D(_KitTex, i.uv);
    if (_Pass.x > 0.5) { n.y = -n.y; i.world.y = -i.world.y; from.y = -from.y; }
    float3 v = normalize(from - i.world), c, bleed = 0.12;
    bool inside = dot(n, v) < -0.4;
    n = Facing(n, v);
    float width = length(fwidth(i.rest)), near = saturate(1.5 - width * 500), rough = 0.8, spec = 0.06, ao = 1, film = 0;
    float3 soft = n;
    if (what == 0)
    {
        c = skin * _SkinTint.rgb;
        // Ankle socks above the trainers.
        float sock = 1 - smoothstep(0.182 - 0.001, 0.182 + 0.001, i.rest.y);
        c = lerp(c, 0.70 * (0.9 + 0.1 * sin(i.rest.y * 1500) * near), sock);
        // The first short hairs at the edge of her hair, over the skin.
        float strand = Noise3(i.rest * float3(420, 90, 420)) * near + 0.5 * (1 - near);
        c = lerp(c, _HairTint.rgb * 0.8, smoothstep(0.62, 0.96, i.more.y + (strand - 0.5) * 0.22) * 0.92);
        c /= 1 + 0.42 * dot(c, float3(0.3, 0.59, 0.11));
        c *= 1 - 0.13 * Sunk(n, i.world, 5, 45) * saturate(1.6 - width * 300);
        // Under the chin and the jaw, and up under the skirt, less light gets in.
        ao = lerp(1, 0.55, smoothstep(2.06, 1.98, i.rest.y) * smoothstep(1.86, 1.93, i.rest.y) * step(abs(i.rest.x), 0.12)) * lerp(0.62, 1, smoothstep(0.0, 0.16, abs(i.rest.y - 1.06)));
        rough = lerp(0.70, 0.95, sock); spec = lerp(0.045, 0.01, sock); film = 0.16 * (1 - sock);
        bleed = lerp(float3(0.24, 0.15, 0.115), 0.12, sock);
    }
    else if (what == 1) { c = eyes * 0.85; rough = 0.08; spec = 0.7; ao = 0.8; }
    else if (what == 2)
    {
        // The top: the club's name across the chest, a panel down each side, a band round every edge.
        float edge = i.more.y * 25, px = max(fwidth(edge), 0.03), side = abs(i.rest.x) - 0.165 - 0.30 * abs(i.rest.z - 0.02) + 0.02, ps = max(fwidth(side), 0.0006);
        float panel = smoothstep(-ps, ps, side) * smoothstep(1.86, 1.80, i.rest.y), piped = 1 - smoothstep(0.0035 - ps, 0.0035 + ps, abs(side + 0.004));
        c = lerp(_Kit.rgb, _Trim.rgb, panel);
        c = lerp(c, 0.8, piped * smoothstep(1.86, 1.80, i.rest.y));
        c = lerp(c, kit.rgb, kit.a * (1 - panel));
        float band = 1 - smoothstep(1.5 - px, 1.5 + px, edge);
        c = lerp(c, lerp(_Trim.rgb, 0.8, smoothstep(0.75 - px, 0.75 + px, edge)), band);
        float fold = Noise3(i.rest * float3(26, 9, 26));
        c *= lerp(0.90, 1.06, fold);
        n = normalize(lerp(n, Bumped(n, i.world, fold * 0.004 + band * 0.0008), saturate(1.5 - width * 120)));
        rough = 0.62; spec = 0.12;      // stretch satin: a dull sheen
        ao = lerp(0.72, 1, smoothstep(1.24, 1.36, i.rest.y));
    }
    else if (what == 3)
    {
        // The skirt: the second colour inside the pleats, a double line above the hem.
        float turn = abs(frac(i.uv.x) - 0.5) * 2, pu = max(fwidth(i.uv.x) * 2, 0.02), f = i.uv.y, pf = max(fwidth(f), 0.004);
        float inner = 1 - smoothstep(0.42 - pu, 0.42 + pu, turn);
        c = lerp(_Kit.rgb, _Trim.rgb, inner * smoothstep(0.16, 0.20, f));
        float lines = 1 - smoothstep(0.022 - pf, 0.022 + pf, abs(f - 0.90)), thin = 1 - smoothstep(0.010 - pf, 0.010 + pf, abs(f - 0.835));
        c = lerp(c, 0.8, max(lines, thin));
        c = lerp(c, lerp(_Trim.rgb, 0.8, step(0.045, f)), 1 - smoothstep(0.085 - pf, 0.085 + pf, f));
        ao = lerp(1, lerp(0.45, 1, turn), smoothstep(0.1, 0.4, f));
        rough = 0.62; spec = 0.10;
        if (inside) { c = _Kit.rgb * 0.35; spec = 0; ao = 0.6; }
    }
    else if (what == 9) { c = _Kit.rgb * 0.75; ao = 0.5; rough = 0.7; }
    else if (what == 4)
    {
        // White trainers with the club's colour at the heel, the laces and the tongue, over white socks.
        float up = i.rest.y, along = i.rest.z;
        float sole = 1 - smoothstep(0.030 - 0.001, 0.030 + 0.001, up), sock = smoothstep(0.128, 0.130, up - max(0, -along) * 0.15);
        float heel = smoothstep(-0.018, -0.022, along) * smoothstep(0.115, 0.112, up), laces = step(abs(abs(i.rest.x) - 0.155), 0.028) * step(0.055, along) * step(along, 0.135) * step(0.35, frac(along * 75));
        c = lerp(0.74, _Kit.rgb, max(heel, laces * 0.0) * (1 - sole));
        c *= lerp(1, 0.78, laces * near) * lerp(1, 0.9 + 0.1 * sin(up * 1500) * near, sock);
        c /= 1 + 0.30 * dot(c, float3(0.3, 0.59, 0.11));
        ao = lerp(0.6, 1, smoothstep(0, 0.05, up));
        rough = lerp(0.5, 0.95, sock); spec = lerp(0.16, 0.01, sock);
    }
    else
    {
        // Foil: every strip is a small mirror, so its light changes with the smallest turn.
        float3 dye = i.more.y < 0.25 ? _Kit.rgb : i.more.y < 0.75 ? _Trim.rgb : float3(0.62, 0.64, 0.68);
        float3 r = reflect(-v, n);
        float court = CourtLight(i.world), deep = lerp(0.30, 1, i.uv.y);
        c = dye * (0.35 + 0.75 * saturate(dot(n, normalize(_BmKeyDir.xyz)) * 0.5 + 0.5)) * deep * court;
        c += (dye * 0.8 + 0.12) * Ceiling(i.world, r, 0.10) * 0.55 * deep * court;
        return float4(BM_OUT(Film(c)), 1);
    }
    c = LitAs(c, n, soft, v, i.world, rough, spec, 1, bleed, ao, film, 0.09 * lerp(1, c * 1.6 + 0.12, 0.8));
    if (what == 1)
    {
        float3 lamp = normalize(v * 0.75 + float3(0, 0.62, 0) + cross(v, float3(0, 1, 0)) * 0.22);
        c += pow(saturate(dot(n, normalize(lamp + v))), 900) * 1.7 * CourtLight(i.world);
    }
    return float4(BM_OUT(Film(c)), 1);
}

ShadowOut SquadShadowVert(PersonIn i)
{
    ShadowOut o;
    float3 world, n;
    Drape(i, world, n);
    o.pos = mul(UNITY_MATRIX_VP, float4(world, 1));
    o.depth = mul(_BmShadowMatrix, float4(world, 1)).z;
    return o;
}
