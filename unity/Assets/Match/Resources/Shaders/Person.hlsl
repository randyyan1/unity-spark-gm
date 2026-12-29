// Skinned people. One mesh holds the whole outfit; a part number on each corner picks its surface.
#include "Light.hlsl"

float4 _Bones[105];
float4 _SkinTint, _HairTint, _Kit, _Trim, _Shoe;
float4 _Look;               // beard, sleeve, clipped scalp, sweat
float4 _Pass;               // mirrored below the floor, wristbands (1 left, 2 right), hair alpha cut, how clearly muscles show
float4 _Sway;               // how far loose cloth trails, in world space
float4 _Age;                // for people with a face of their own: lines, grey hair, grey beard, contrast
float4 _Worn[4];            // left arm, right arm, left leg, right leg: from, to, thickness, padded
float4 _GearTint, _LegTint;
float4 _Style;              // curl, cornrows, comb, beard curl
float4 _ShoeAccent, _ShoeSole, _Sock;     // sock: colour, and how far up it the shoe's knit collar runs
float4 _Cut;                // collar, side panels, whether the club's logo is on the shorts, body hair
sampler2D _MarkTex;
sampler2D _SkinTex, _KitTex, _ShoeTex, _EyeTex, _HairTex, _OldTex, _ReliefTex, _HeadReliefTex;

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

/// The sculpt's muscles, tendons, creases and nails (scripts/player-models/README.md): slopes along the skin sheet, turned into
/// the way the surface faces. The page of the match holds the head rotated, the body small and one hand large; head relief lives on its own sheet.
float3 Sculpted(float3 n, float3 at, float2 uv, float much)
{
    float2 p0 = float2(uv.x, 1 - uv.y) * float2(2048, 1024);
    bool onHead = p0.x < 1408;
    float2 p = onHead ? float2(2048 - p0.y, p0.x + 352) : (p0.y > 641 ? (p0 - float2(1412, 642)) * 1.75 + float2(1351, 600) : (p0 - float2(1410, 2)) * 3.22013);
    float4 t = onHead ? tex2D(_HeadReliefTex, float2((p.x - 1296) / 752.0, 1 - (p.y - 352) / 1408.0)) : tex2D(_ReliefTex, float2(p.x, 2048 - p.y) / 2048);
    t.x *= t.w;                 // Unity may keep the first slope in the alpha
    float2 s = t.xy * 2 - 1;
    s *= much / max(sqrt(saturate(1 - dot(s, s))), 0.3);
    float3 sx = ddx(at), sy = ddy(at), r1 = cross(sy, n), r2 = cross(n, sx);
    float2 a = ddx(p) * float2(1, -1), b = ddy(p) * float2(1, -1);
    float3 along = r1 * a.x + r2 * b.x, up = r1 * a.y + r2 * b.y;
    float k = rsqrt(max(max(dot(along, along), dot(up, up)), 1e-20)) * sign(dot(sx, r1));
    return normalize(n + (along * s.x + up * s.y) * k);
}

/// How sharply a surface curves in. Creases and hollows catch less light; without that a body reads as one smooth lump.
float Sunk(float3 n, float3 at, float from, float to)
{
    float3 ax = ddx(at), ay = ddy(at);
    return smoothstep(from, to, -(dot(ddx(n), ax) / max(dot(ax, ax), 1e-10) + dot(ddy(n), ay) / max(dot(ay, ay), 1e-10)) * 0.5);
}

struct PersonIn
{
    float3 pos : POSITION;
    float3 nrm : NORMAL;
    float2 uv : TEXCOORD0;
    float4 bone : TEXCOORD1;
    float4 weight : TEXCOORD2;
    float4 part : TEXCOORD3;    // part, beard area (below zero: scalp), sleeve area, occlusion
                                // 10 a person's own skin: part, inside the hair (below the neck -4 and then how far along the limb), inside the beard (below the neck the limb, 1 to 4), occlusion
                                // 4 towelling: part, 1 on the wrist; 17 a slim or tied headband: part, how freely it swings
                                // 14 jersey and 15 shorts: part, centimetres inside the cut edge, how open its folds are or centimetres below the waistband, metres from the side seam; the shorts keep their folds in uv.x
                                // 18 a lock of hair: part, its number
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
    float3 way : TEXCOORD5;     // which way hair runs
};

/// Plaits and locks hang on the head alone. Their other three weights say which way the hairs run.
bool OneBone(float part) { return (part > 11.5 && part < 12.5) || (part > 17.5 && part < 18.5); }

void Skin(PersonIn i, out float3 world, out float3 nrm)
{
    float4 p = float4(i.pos, 1);
    world = 0;
    nrm = 0;
    for (int k = 0; k < 4; k++)
    {
        int b = (int)(i.bone[k] + 0.5) * 3;
        if (k > 0 && OneBone(i.part.x)) break;
        float w = i.weight[k];
        world += w * float3(dot(_Bones[b], p), dot(_Bones[b + 1], p), dot(_Bones[b + 2], p));
        nrm += w * float3(dot(_Bones[b].xyz, i.nrm), dot(_Bones[b + 1].xyz, i.nrm), dot(_Bones[b + 2].xyz, i.nrm));
    }
    // Shorts swing from the waist, a jersey billows above it, long hair swings from the neck.
    float loose = 0;
    if ((i.part.x > 2.5 && i.part.x < 6.5) || (i.part.x > 13.5 && i.part.x < 15.5)) loose = i.pos.y < 1.2 ? saturate((1.14 - i.pos.y) / 0.36) : 0.35 * saturate((i.pos.y - 1.24) / 0.1) * saturate((1.62 - i.pos.y) / 0.2);
    else if (i.part.x > 8.5 && i.part.x < 9.5) loose = saturate((1.98 - i.pos.y) / 0.4) * (1 - i.part.z);
    else if ((i.part.x > 11.5 && i.part.x < 12.5) || (i.part.x > 16.5 && i.part.x < 17.5)) loose = i.part.y;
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
    o.way = o.nrm;
    if (OneBone(i.part.x))
    {
        int b = (int)(i.bone.x + 0.5) * 3;
        o.way = float3(dot(_Bones[b].xyz, i.weight.yzw), dot(_Bones[b + 1].xyz, i.weight.yzw), dot(_Bones[b + 2].xyz, i.weight.yzw));
    }
    if (_Pass.x > 0.5) { o.world.y = -o.world.y; o.nrm.y = -o.nrm.y; o.way.y = -o.way.y; }
    o.pos = mul(UNITY_MATRIX_VP, float4(o.world, 1));
    // A person's own long hair and kit win from the skin just under them, whatever the shape of the body.
    if ((i.part.x > 8.5 && i.part.x < 9.5 && i.part.z > 0.5 && i.part.y > -0.01) || (i.part.x > 17.5 && i.part.x < 18.5) || (i.part.x > 13.5 && i.part.x < 15.5) || (i.part.x > 19.5 && i.part.y < 0.5))
    {
        float4 nearer = mul(UNITY_MATRIX_VP, float4(o.world + normalize(_WorldSpaceCameraPos * float3(1, _Pass.x > 0.5 ? -1 : 1, 1) - o.world) * 0.007, 1));
        o.pos.z = nearer.z / nearer.w * o.pos.w;
    }
    o.uv = i.uv;
    o.part = i.part;
    o.rest = i.pos;
    return o;
}

/// Short hairs on the forearms and shins, lying down the limb, each with its own place, slant and length. Finer than a pixel
/// they become the faint shade they would leave. From the resting body, so they never crawl. Metres in, cover out.
float Hairs(float2 at, float px)
{
    float cover = 0;
    for (int k = 0; k < 3; k++)
    {
        float2 q = at / float2(0.0120, 0.0032) + float2(k * 5.37, k * 0.41);
        q.x += 0.5 * frac(floor(q.y) * 0.618);
        float2 id = floor(q), f = frac(q);
        float a = Hash3(float3(id, k + 0.5)), b = Hash3(float3(id.yx, k + 7.5));
        float off = abs(f.y - 0.5 - (a - 0.5) * 0.5 - (f.x - 0.5) * (b - 0.35) * 0.9) * 0.0032;
        float thick = 0.00026 * smoothstep(0.0, 0.15, f.x) * smoothstep(1.0, 0.45 + 0.4 * b, f.x), soft = max(px, 0.00005);
        cover += step(0.2, a) * saturate((thick + soft * 0.5 - off) / soft) * min(1, thick / soft + 0.25 * step(soft, 0.0004));
    }
    return min(cover, 1);
}
/// How hairy this spot is: x along the limb, y round it, z how much grows there. `down` is 1 at the elbow or knee, 2 at the wrist or ankle.
float3 HairAt(float3 rest, float limb, float down)
{
    bool leg = limb > 2.5;
    float3 q = float3(abs(rest.x), rest.yz) - (leg ? float3(0.174, 0.654, 0.006) : float3(0.476, 1.55, 0.0));
    float3 way = leg ? float3(0.119, -0.992, -0.045) : float3(0.494, -0.482, 0.720);
    float3 e1 = normalize(cross(way, float3(0, 0.6, 0.8))), e2 = cross(way, e1);
    float grows = leg ? smoothstep(0.55, 1.2, down) : smoothstep(0.7, 1.1, down) * smoothstep(2.02, 1.85, down);
    return float3(dot(q, way), atan2(dot(q, e2), dot(q, e1)) * (leg ? 0.052 : 0.040), grows * (0.75 + 0.5 * Noise3(rest * 31)));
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
    float3 c, bleed = 0.12, smooth = n;
    float rough = 0.75, spec = 0.12, wrap = 1, ao = i.part.w, film = 0, edge0 = 0.10, tinted = 0.8;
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
        bleed = lerp(float3(0.24, 0.15, 0.115), 0.12, sleeve);
    }
    else if (part == 10)
    {
        // The pictures hold how each spot differs from the man's own tone, young and old.
        float3 paint = lerp(skin, tex2D(_OldTex, i.uv).rgb, _Age.x) / 0.4;
        float wrist = 0;
        if (i.part.y < -4.02 && i.part.z < 2.5)
        {
            // Forearm and hand have pictures of their own. They meet in one plain tone round the wrist, or a line shows there.
            float2 spot = float2(0.9218, 0.8975);
            wrist = smoothstep(0.17, 0.03, abs(-6.01 - i.part.y));
            paint = lerp(paint, lerp(tex2Dlod(_SkinTex, float4(spot, 0, 4)).rgb, tex2Dlod(_OldTex, float4(spot, 0, 4)).rgb, _Age.x) / 0.4, wrist);
            // The palms in the pictures are nearly white.
            float bright = dot(paint, float3(0.3, 0.59, 0.11));
            paint *= bright > 1.5 ? (1.5 + (bright - 1.5) * 0.35) / bright : 1;
        }
        float3 sheet = pow(max(paint, 0.001), _Age.w * (1 + 0.4 * _Age.x * step(1.7, i.rest.y)));
        float width = length(fwidth(i.rest)), close = saturate(1.4 - width * 900), arm = step(0.26, abs(i.rest.x));
        float hollow = lerp(1, max(ao, 0.55), 0.38), follicle = Noise3(i.rest * Seen(i.world, 1500));
        c = _SkinTint.rgb * sheet * float3(hollow, pow(hollow, 1.5), pow(hollow, 1.6));
        // The warm arena light pushes brown skin towards orange, so it starts a little less colourful.
        c = lerp(dot(c, float3(0.3, 0.59, 0.11)), c, 0.84);
        // Blood shows through where skin is thin and warm: nose, cheeks and ears are redder, the jaw and brow cooler. Most on fair skin.
        float3 h = i.rest - float3(0, 2.037, 0.04);
        float fair = saturate(dot(_SkinTint.rgb, 0.333) * 3.2) * step(-3.5, i.part.y);
        float cheeks = exp(-dot(float2(abs(h.x) - 0.040, h.y - 0.002) / float2(0.021, 0.020), float2(abs(h.x) - 0.040, h.y - 0.002) / float2(0.021, 0.020))) * smoothstep(0.04, 0.08, h.z);
        float nose = exp(-dot(float2(h.x, h.y - 0.006) / float2(0.018, 0.018), float2(h.x, h.y - 0.006) / float2(0.018, 0.018))) * smoothstep(0.09, 0.115, h.z);
        float ears = smoothstep(0.076, 0.088, abs(h.x)) * smoothstep(-0.05, -0.02, h.y);
        c *= lerp(1, float3(1.05, 0.88, 0.86), fair * saturate(cheeks * 0.55 + nose * 0.6 + ears * 0.8));
        c *= lerp(1, float3(0.99, 1.0, 1.0), fair * smoothstep(-0.02, -0.07, h.y) * (1 - arm));
        // Roots cover the scalp wherever hair grows, also where it is clipped short, so no bare skin shows between the strands.
        float scalp = saturate(i.part.y * 2.1 + (Noise3(i.rest * Seen(i.world, 900)) - 0.5) * 0.5) * saturate(_Look.z * 1.15) * (0.80 + 0.24 * follicle) * (1 - arm);
        c = lerp(c, lerp(_HairTint.rgb, float3(0.150, 0.144, 0.138), saturate(_Age.y * 1.2)), min(scalp, 0.94));
        float jaw = saturate(i.part.z + (follicle - 0.5) * 0.3) * _Look.x * (1 - arm) * step(-3.5, i.part.y);
        // Dark under a full beard, so its edge fades into the face.
        c = lerp(c, c * lerp(0.45, 0.22, _Look.x) + lerp(_HairTint.rgb, 0.3, _Age.z * 0.6) * lerp(0.3, 0.7, _Look.x), saturate(jaw * (0.62 + 0.36 * follicle)));
        if (i.part.y < -4.02 && _Cut.w > 0 && (i.uv.y > 0.374 || i.uv.x < 0.6876))
        {
            // On dark skin the same hair hardly shows, as in life.
            float3 fuzz = HairAt(i.rest, i.part.z, -4 - i.part.y);
            float hairs = Hairs(fuzz.xy, width) * saturate(fuzz.z) * _Cut.w;
            if (i.part.z < 2.5) hairs *= saturate((1.94 + 4 + i.part.y) * 3); // thins out before the wrist, where the hand's own skin begins
            c = lerp(c, c * 0.25 + _HairTint.rgb * 0.35, hairs * 0.8);
        }
        // Sleeves, pads and tights (Show/Gear.cs). Places run along the limb: 0 at the shoulder or hip, 1 at the joint, 2 at the end.
        float down = -4 - i.part.y, sleeve = 0;
        int limb = i.part.y < -4.02 ? (int)(i.part.z + 0.5) : 0;
        // Under the sock the foot has its colour, so nothing shows where the plainer model leaves a gap above the shoe.
        if (limb > 2 && down > 1.84) { c = _Sock.w > 0 ? _Shoe.rgb * 0.75 : _Sock.rgb * 0.88; sleeve = 1; }
        if (limb > 0 && _Worn[limb - 1].y > 0)
        {
            float4 piece = _Worn[limb - 1];
            float hem = min(down - piece.x, piece.y - down), soften = max(fwidth(down), 0.003);
            sleeve = smoothstep(-soften, soften, hem);
            // Tight knit: fine ribs along the limb, small creases gathered at the joint, a sewn hem at both ends.
            float round = atan2(n.z, n.x), bent = down - 1;
            float knit = 0.5 + 0.5 * sin((i.rest.x - i.rest.z) * 2600), gather = Noise3(float3(down * 26, i.rest.z * 26, limb * 3)) * exp(-bent * bent * 9);
            float3 tint = limb > 2 ? _LegTint.rgb : _GearTint.rgb;
            float pad = piece.w * smoothstep(0.19, 0.17, abs(bent)) * smoothstep(-0.1, 0.1, limb > 2 ? i.rest.z - 0.02 : 1);
            float line2 = smoothstep(0.012, 0.0, abs(hem - 0.075)) + piece.w * smoothstep(0.012, 0.003, abs(abs(bent) - 0.18));
            float3 worn = tint * (1 - 0.14 * knit * saturate(1.4 - width * 900)) * (1 - 0.30 * gather * (1 - pad)) * (1 - 0.35 * line2 * saturate(1.5 - width * 500));
            // Padding is pressed foam in small cells.
            float2 cells = float2(bent * 16, (i.rest.x + i.rest.z) * 60);
            cells.x += 0.5 * fmod(abs(floor(cells.y)), 2);
            float cell = smoothstep(0.5, 0.36, length(frac(cells) - 0.5));
            worn *= 1 - 0.25 * pad * (1 - cell) * saturate(1.5 - width * 400);
            // Dark cloth still shows its stretch: it is a little lighter where it is pulled over a muscle.
            worn += 0.012 * saturate(n.y * 0.5 + 0.5) * (1 - 0.6 * gather);
            c = lerp(c, worn, sleeve);
            n = normalize(lerp(n, Bumped(n, i.world, gather * 0.003 + pad * cell * 0.0016), sleeve * saturate(1.5 - width * 300)));
        }
        // Creases are measured between pixels, so only while a crease is wider than one.
        c *= 1 - 0.28 * Sunk(n, i.world, 5, 45) * saturate(1.6 - width * 300) * (1 - sleeve);
        float bodyMuch = _Pass.w * (1 - sleeve) * (1 - 0.8 * wrist), headMuch = (0.68 + 0.25 * _Pass.w) * (1 - saturate(max(scalp, jaw * 0.75)));
        n = Sculpted(n, i.world, i.uv, lerp(bodyMuch, headMuch, smoothstep(1.90, 1.97, i.rest.y)));
        float oily = 0;
        if (close > 0)
        {
            // Skin is never one even colour or shine: blotches a few centimetres across, oilier and drier patches, and grain.
            float blotch = Noise3(i.rest * 34), grain = Noise3(i.rest * 210);
            c *= lerp(1, lerp(float3(0.94, 0.985, 1.0), float3(1.05, 0.975, 0.955), blotch) * (0.95 + 0.1 * grain), close * (1 - sleeve));
            oily = ((blotch - 0.5) * 0.18 + (grain - 0.5) * 0.14) * close;
            float height = grain * 0.0003 + dot(sheet, float3(0.3, 0.5, 0.2)) * lerp(0.0003, 0.0011, _Age.x) + Noise3(i.rest * 1900) * lerp(0.00004, 0.00007, _Age.x);
            n = normalize(lerp(n, Bumped(n, i.world, height), close * (1 - sleeve)));
        }
        // The face is oilier than the arms and legs, which looked like polished plastic.
        // The forehead, the nose and the chin are oiliest.
        float t = i.part.y > -3.5 ? saturate(nose + smoothstep(0.045, 0.02, abs(h.x)) * (smoothstep(0.05, 0.075, h.y) + smoothstep(-0.065, -0.08, h.y)) * smoothstep(0.05, 0.08, h.z)) : 0;
        // Fair skin gives back about half the light, not all of it.
        c /= 1 + 0.42 * dot(c, float3(0.3, 0.59, 0.11));
        // Broadcast skin response: warmer subsurface wrap, arena rim catch, and fatigue-driven sweat sheen.
        rough = lerp((i.part.y > -3.5 ? 0.70 - 0.06 * t : 0.75) + 0.04 * _Age.x - _Look.w * 0.16 + oily, 0.92, sleeve);
        spec = lerp((i.part.y > -3.5 ? 0.048 + 0.018 * t : 0.045) + _Look.w * 0.14, 0.015, sleeve);
        film = (0.16 + 0.30 * t + _Look.w * 0.68) * (1 - sleeve);
        edge0 = 0.105;
        bleed = lerp(float3(0.30, 0.165, 0.115), 0.12, max(sleeve, saturate(scalp)));
        ao = lerp(0.18 + 0.72 * ao, 0.9, sleeve);
        // Where the picture is dark, as between the lips, no light gets in to shine back.
        float open = lerp(1, smoothstep(0.1, 0.45, dot(sheet, 0.333)), step(1.7, i.rest.y));
        ao *= open; spec *= open;
    }
    else if (part == 14 || part == 15)
    {
        bool shirt = part == 14;
        c = shirt ? lerp(_Kit.rgb, kit.rgb, kit.a) : _Kit.rgb;
        float width = length(fwidth(i.rest)), px = max(0.02, fwidth(i.part.y)), edge = i.part.y;
        float open = saturate(shirt ? i.part.z : i.uv.x);
        ao = 0.25 + 0.7 * open;
        // A stripe down each side under the print, a double line of piping at every edge, and the elastic of the shorts.
        float seam = i.part.w, ps = min(fwidth(seam), 0.006);
        float panel = 1 - smoothstep(0.024 - ps, 0.024 + ps, seam), thin = 1 - smoothstep(0.002 - ps, 0.002 + ps, abs(seam - 0.031));
        // A panel with a line at each edge, a plain panel, two thin stripes, or nothing.
        float stripe = _Cut.y < 0.5 ? max(panel, thin) : _Cut.y < 1.5 ? panel : _Cut.y < 2.5 ? max(thin, 1 - smoothstep(0.004 - ps, 0.004 + ps, abs(seam - 0.016))) : 0;
        float paneled = step(_Cut.y, 1.5);
        c = lerp(shirt ? lerp(_Kit.rgb, _Trim.rgb, stripe) : lerp(c, _Trim.rgb, stripe), kit.rgb, shirt ? kit.a : 0);
        // The club's logo on the left leg.
        float2 spot = float2(-i.rest.x - 0.172, edge * 0.01 - 0.085) / 0.088;
        float2 mark = tex2D(_MarkTex, saturate(spot + 0.5)).rg * ((shirt ? 0 : 1) * _Cut.z * step(0, i.rest.z) * step(15, i.part.z) * step(max(abs(spot.x), abs(spot.y)), 0.5));
        c = lerp(c, _Trim.rgb, saturate(mark.r + mark.g * 0.6));
        // Two lines of piping, one broad band, or one thin line.
        float broad = _Cut.x > 1.5 ? 0.48 : 1.2;
        float piping = (1 - smoothstep(broad - px, broad + px, edge)) * (1 - (_Cut.x < 0.5 ? 1 : 0) * smoothstep(0.42 - px, 0.42 + px, edge) * (1 - smoothstep(0.82 - px, 0.82 + px, edge)));
        c = lerp(c, _Trim.rgb, piping);
        c = lerp(c, _Kit.rgb, (1 - smoothstep(1.2 - px, 1.2 + px, edge)) * (1 - piping));
        float elastic = shirt ? 0 : 1 - smoothstep(4.0, 4.15, i.part.z);
        c = lerp(c, _Trim.rgb * (1 - 0.25 * smoothstep(0.55, 1, sin(i.part.z * 14)) * saturate(1.5 - width * 400)), elastic);
        // White cloth is not a lamp: it gives back about four fifths of the light, so its folds can still be seen.
        c /= 1 + 0.27 * dot(c, float3(0.3, 0.59, 0.11));
        // Game cloth is a mesh, rows of small holes with every other row shifted. Collars and hems are ribbed and sewn down, and
        // letters and stripes are sewn on, a little proud of the cloth.
        float trimmed = 1 - smoothstep(1.14, 1.26, edge), near = saturate(1.5 - width * 1100);
        float letter = shirt ? kit.a : mark.r, plain = max(max(trimmed, letter), elastic);
        float2 weave = float2(i.rest.x + i.rest.z * 0.6, i.rest.y) / float2(0.0034, 0.0029);
        weave.x += 0.5 * fmod(floor(weave.y), 2);
        float hole = (1 - smoothstep(0.16, 0.34, length(frac(weave) - 0.5))) * (1 - plain);
        c *= 1 - lerp(0.1 * (1 - plain), 0.45 * hole, near);
        c *= 1 + 0.08 * sin(edge * 52) * trimmed * near;
        float sewn = min(1, smoothstep(0.11, 0.05, abs(edge - 1.36)) + smoothstep(0.0011, 0.0005, abs(seam - 0.0365)) * paneled);
        c *= 1 - 0.3 * sewn * saturate(1.5 - width * 500);
        float raise = trimmed * 0.0012 + letter * 0.0009 - hole * 0.0003 * near - 0.0005 * sewn;
        // The folds are real: the cloth simulation made them, and measured how much light gets into each. All that is left to add
        // is the fine crumple of thin cloth, too small for the shape, and only where it hangs free.
        float crumple = Noise3(i.rest * float3(64, 15, 64) + 3) * 0.7 + Noise3(i.rest * float3(140, 45, 140)) * 0.3;
        c *= lerp(0.45, 1, open);
        float drape = shirt ? 0 : (Noise3(i.rest * float3(24, 4, 24) + 9) - 0.5) * 0.0055 * smoothstep(6, 16, i.part.z);
        // Sharper polyester mesh micro-folds + distinct twill letter sheen under arena spotlights.
        n = normalize(lerp(n, Bumped(n, i.world, drape + crumple * 0.0022 * smoothstep(0.4, 5, edge) * (1 - elastic) + raise * saturate(1.5 - width * 500)), saturate(1.6 - width * 70)));
        rough = lerp(0.76, 0.62, letter); spec = lerp(0.085, 0.14, letter);
        // Dark inside the leg openings. A fold between the legs shows its other side too, and keeps its colour.
        if (inside) { c *= lerp(0.35, 0.85, smoothstep(5, 12, edge)); spec = 0; }
    }
    else if (part == 16)
    {
        // The picture holds shade, how much of the second colour, and how much of the white sole.
        // Laces and socks share the last strip of it: laces on the left, a ribbed sock that a high shoe's knit collar covers.
        bool cord = i.uv.y > 0.915, sock = cord && i.uv.x > 0.15;
        // Inside the shoe a wide foot would push the sock through its side.
        if (sock) { clip(i.uv.y - 0.9452); shoe.r = 0.9; }
        float ribs = 0.88 + 0.12 * sin(i.rest.x * 1500 + i.rest.z * 1500) * saturate(1.4 - length(fwidth(i.rest)) * 700);
        c = lerp(lerp(_Shoe.rgb, _ShoeAccent.rgb, shoe.g), _ShoeSole.rgb, shoe.b) * shoe.r * shoe.r;
        if (cord) c = lerp(_ShoeAccent.rgb, 0.72, step(dot(abs(_ShoeAccent.rgb - _Shoe.rgb), 1), 0.25) * step(0.1, dot(_ShoeAccent.rgb + _Shoe.rgb, 0.5))) * shoe.r;
        if (sock) c = i.uv.y < _Sock.w ? _Shoe.rgb * ribs * 0.85 : _Sock.rgb * ribs;
        n = normalize(lerp(n, Bumped(n, i.world, shoe.r * 0.002), saturate(1.4 - length(fwidth(i.rest)) * 500)));
        rough = sock ? 0.95 : 0.68; spec = sock ? 0.015 : 0.09;
    }
    else if (part == 1)
    {
        c = eye; rough = 0.08; spec = 0.8;
        if (_Age.w > 0)
        {
            // Whites are not white: they sit in the shade of the lid, and darken into the corners.
            float2 off = i.part.yz * 0.01;
            float white = smoothstep(0.0055, 0.0075, length(off));
            float lid = lerp(1, 0.36, smoothstep(-0.001, 0.0062, off.y)) * lerp(1, 0.45, smoothstep(-0.002, -0.0060, off.y)) * lerp(1, 0.5, smoothstep(0.007, 0.0135, abs(off.x)));
            // The brown of the picture leans to red.
            float3 iris = lerp(eye, dot(eye, float3(0.33, 0.5, 0.17)) * float3(1.12, 0.95, 0.72), 0.6);
            c = lerp(iris, eye * 0.78, white) * lid;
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
        rough = 0.86; spec = 0.05;
    }
    else if (part == 5) { c = _Kit.rgb; rough = 0.6; spec = 0.2; }
    else if (part == 7)
    {
        // The photographed knees and calves do not belong on trousers that hang straight.
        float leg = smoothstep(0.98, 0.84, i.rest.y);
        c = lerp(lerp(kit.rgb, 0.0232, leg), 0.8, _Look.y) * (i.rest.y > 1.24 ? _Kit.rgb : _Shoe.rgb);
        float width = length(fwidth(i.rest)), falls = Noise3(float3(i.rest.x * 34, i.rest.y * 3, i.rest.z * 34)), gathers = Noise3(float3(i.rest.x * 9, i.rest.y * 52 + i.rest.z * 14, i.rest.z * 9)) * smoothstep(0.36, 0.2, i.rest.y);
        c *= 1 + leg * ((falls - 0.5) * 0.3 + (gathers - 0.3) * 0.16 * smoothstep(0.36, 0.26, i.rest.y));
        n = normalize(lerp(n, Bumped(n, i.world, leg * (falls * 0.005 + gathers * 0.003)), saturate(1.5 - width * 160)));
        // Wool, not leather: no gloss, and even black wool gives a little light back.
        c += 0.007 * (0.6 + 0.8 * falls);
        rough = 0.95; spec = 0.02;
    }
    else if (part == 20)
    {
        // A coach's clothes, as tailored() in src/figure/figureMaterials.js draws them. The picture holds shade, tie and shirt; the corner whether it is below the belt, and wool or cotton.
        float lower = step(0.5, i.part.y), wool = i.part.z, leg = lower * smoothstep(0.98, 0.83, i.rest.y);
        float3 cut = kit.rgb;
        cut.gb = smoothstep(0.1, 0.62, cut.gb);
        cut.r = lerp(min(cut.r, 0.53), cut.r, max(1 - wool, min(1, 2 * max(cut.g, cut.b))));
        cut = lerp(cut, float3(0.5, 0, 0), max(leg, lower * wool));
        // Without a tie the shirt buttons up where the tie would be.
        float placket = 1 - 0.22 * (1 - smoothstep(0.0006, 0.0018, abs(i.rest.x + 0.013)));
        cut = lerp(cut, float3(0.5 * placket, 0, 1), step(0.5, cut.g * _GearTint.w));
        c = lerp(lerp(lerp(_Kit.rgb, _LegTint.rgb, lower), _GearTint.rgb, cut.b), _Trim.rgb, cut.g);
        float width = length(fwidth(i.rest));
        float falls = Noise3(float3(i.rest.x * 34, i.rest.y * 3, i.rest.z * 34)), gathers = Noise3(float3(i.rest.x * 9, i.rest.y * 52 + i.rest.z * 14, i.rest.z * 9)) * smoothstep(0.36, 0.2, i.rest.y);
        float folds = Noise3(i.rest * float3(26, 11, 26) + 5) * 0.7 + Noise3(i.rest * float3(60, 26, 60)) * 0.3, weave = Grain(i.rest * float3(900, 260, 900), width * 900) * 0.5 + Grain(i.rest * float3(260, 900, 260), width * 900) * 0.5;
        c *= pow(max(cut.r * 2, 0.02), 1.5) * (1 + (weave - 0.5) * 0.3 * wool) * (1 + leg * ((falls - 0.5) * 0.3 + (gathers - 0.3) * 0.16 * smoothstep(0.36, 0.26, i.rest.y)));
        if (inside) c *= 0.4;
        c = min(c, 0.78) + 0.004 * wool;
        n = normalize(lerp(n, Bumped(n, i.world, folds * 0.0022 + cut.r * 0.006 * (1 - wool) + leg * (falls * 0.005 + gathers * 0.003)), saturate(1.5 - width * 160)));
        rough = lerp(0.92, 0.55, cut.g); spec = lerp(0.03, 0.12, cut.g);
    }
    else if (part == 8) { c = min(shoe * 0.4, 0.035); rough = 0.44; spec = 0.14; }
    else
    {
        // Headbands and cuffs are terry cloth: loops that swallow light and leave a soft, dull edge.
        float loops = Grain(i.rest * 1400, length(fwidth(i.rest)) * 1400), ribs = Noise3(i.rest * float3(70, 160, 70));
        bool plain = part == 17;
        float3 dye = lerp(_Trim.rgb, _GearTint.rgb, step(0.5, _GearTint.w));     // the plain bodies have no gear of their own
        if (plain) { loops = 0.7; ribs = 0.5 + 0.5 * sin(i.rest.y * 2400) * saturate(1.4 - length(fwidth(i.rest)) * 900); }
        c = dye * (0.62 + 0.30 * loops + 0.12 * ribs);
        n = normalize(lerp(n, Bumped(n, i.world, loops * 0.0011 + ribs * 0.0007), saturate(1.5 - length(fwidth(i.rest)) * 500)));
        rough = 0.95; spec = 0.012;
    }
    float3 sheen = edge0 * lerp(1, c * 1.6 + 0.12, tinted) * float3(0.85, 0.92, 1.0);
    c = LitAs(c, n, smooth, v, i.world, rough, spec, wrap, bleed, ao, film, sheen);
    if (part == 1)
    {
        // The lights of the bowl, mirrored in the wet of the eye. This small spark is what makes it alive.
        float3 lamp = normalize(v * 0.75 + float3(0, 0.62, 0) + cross(v, float3(0, 1, 0)) * 0.22);
        c += (pow(saturate(dot(n, normalize(lamp + v))), 900) * 1.7 + pow(saturate(dot(n, normalize(lamp + v))), 60) * 0.035) * CourtLight(i.world);
    }
    if (_Pass.x > 0.5) return float4(BM_OUT(Film(c)), 1);
    return float4(BM_OUT(Film(c)), 1);
}

float4 HairFrag(PersonOut i) : SV_Target
{
    if (_Pass.x > 0.5) clip(-i.world.y);
    int part = (int)(i.part.x + 0.5);
    float4 t = tex2D(_HairTex, i.uv);
    float3 tone = _HairTint.rgb;
    float ao = i.part.w, solid = 1, shift = 0, gloss = 0.7, stray = 0;
    if (part == 11 || part == 13)
    {
        // One layer of short hair: a strand is here if it is long enough to reach this layer.
        float layer = i.part.y, width = length(fwidth(i.rest)), curly = part == 13 ? _Style.w : _Style.x;
        float grain = Seen(i.world, 2600) * 0.85, melt = max(saturate(1.4 - grain / 1100), part == 13 ? 1.0 : 0.6);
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
        tone = lerp(tone * (0.82 + 0.4 * fine), float3(0.30, 0.29, 0.28) * (0.7 + 0.5 * fine), silver * 0.6) * lerp(part == 13 ? 0.62 : 0.4, 1.15, pow(layer, 0.8)) * lerp(1, row, 0.5) * lerp(1, 0.7 + 0.6 * clump, curly);
        // Light gets into the gaps between tufts, so even black hair is never one flat black.
        float tuft = lerp(0.5, curl, saturate(1.5 - width * 250));
        tone = (tone + 0.0145) * (part == 13 ? 0.72 + 0.56 * tuft : 0.45 + 1.1 * tuft);
        ao = 0.45 + 0.55 * layer;
        // Curls turn every way, straight hair stands or lies one way.
        shift = (clump - 0.5) * 0.5;
        stray = lerp(0.7, 3.2, curly);
        gloss = lerp(0.8, 0.55, curly) * smoothstep(0.1, 0.9, layer);
        t = 0.4545;
    }
    else if (part == 12)
    {
        // A plait or a loc is twisted strands, not a smooth tube: the grooves between them run round it at a slant.
        float near = saturate(1.5 - length(fwidth(i.rest)) * 700), twist = frac(i.uv.y * 0.29 + i.uv.x * 2);
        float strand = lerp(0.75, smoothstep(0, 0.18, twist) * smoothstep(1, 0.7, twist), near), wisp = Noise3(i.rest * float3(900, 260, 900));
        tone = lerp(tone, float3(0.18, 0.165, 0.15), _Age.y * 0.7) * (0.30 + 0.70 * strand) * lerp(1, 0.55 + 0.9 * wisp, near);
        float3 along = normalize(i.way), round = normalize(cross(along, i.nrm));
        i.way = along + round * (lerp(-0.9, 0.9, strand) + wisp - 0.5) * near;
        shift = (wisp - 0.5) * 0.4 * near;
        gloss = 0.9;
        t = 0.4545;
    }
    else if (part == 18)
    {
        // A lock is a few dozen hairs that thin out towards the tip. Hairs finer than a pixel melt together.
        float one = i.part.y, across = i.uv.x, far = smoothstep(0.00025, 0.0009, length(fwidth(i.rest)) * 0.7);
        float hair = lerp(Noise3(float3(across * 34 + one * 7.3, i.uv.y * 2.2, one * 3.1)), Noise3(float3(across * 8 + one * 5.1, i.uv.y * 1.2, one)), far);
        float need = lerp(0.02, 0.86, i.uv.y * i.uv.y * i.uv.y) + 0.55 * pow(abs(across - 0.5) * 2, 5);
        solid = smoothstep(need - 0.16, need + 0.16, hair);
        clip(solid - 0.06);
        float silver = smoothstep(-0.15, 0.15, _Age.y * 1.1 - Noise3(float3(across * 34 + one * 7.3, one, 3))) * smoothstep(0, 0.1, _Age.y);
        tone = lerp(tone * (0.85 + 0.3 * Noise3(float3(one * 1.7, 0.5, 2))), float3(0.30, 0.29, 0.28), silver * 0.8) + 0.004;
        tone *= (0.35 + 1.05 * hair) * lerp(0.45, 1.1, smoothstep(0, 0.4, i.uv.y));
        shift = (hair - 0.5) * 0.45 + (Noise3(float3(one * 2.3, 1, 1)) - 0.5) * 0.25;
        gloss = lerp(1, 0.7, saturate(_Style.x));
        t = 0.4545;
    }
    else
    {
        float a = t.a;
        // Sharpen the cut with distance, so hair keeps its volume when it is small on screen.
        a = (a - (i.part.y < -0.5 ? 0.55 : i.part.y < 0 ? 0.4 : _Pass.z)) / max(fwidth(a), 0.02) + 0.5;
        // Brows break up into single hairs up close.
        float hairs = Noise3(float3(i.uv.x * 520 + i.uv.y * 260, i.uv.y * 110, 0)), brow = step(i.part.y, -0.001) * step(-0.5, i.part.y);
        // Brows and lashes are thin: they cover part of a pixel instead of cutting it out.
        if (i.part.y < 0)
        {
            solid = i.part.y < -0.5 ? saturate(t.a * 1.5 - 0.42) * 0.7 : saturate((t.a - 0.22) * 1.9 - (hairs - 0.35) * 0.5) * 0.92;
            clip(solid - 0.04);
        }
        else clip(a - 0.5);
        tone = lerp(tone, 0.3, _Age.y * 0.7) * (1 + i.part.y) * lerp(1, 0.7 + 0.8 * hairs, brow) + brow * 0.006;
        if (i.part.y < 0) t = 0.4545;
    }
    float3 n = normalize(i.nrm), v = normalize(_WorldSpaceCameraPos - i.world);
    if (_Pass.x > 0.5) { n.y = -n.y; i.world.y = -i.world.y; v = normalize(_WorldSpaceCameraPos * float3(1, -1, 1) - i.world); }
    n = Facing(n, v);
    float3 c = tone * (0.5 + 1.1 * dot(t.rgb, 0.333));
    float3 way = i.way;
    if (_Pass.x > 0.5) way.y = -way.y;
    if (stray > 0) way = normalize(way) + (float3(Noise3(i.rest * 310), Noise3(i.rest * 310 + 21), Noise3(i.rest * 310 + 43)) - 0.5) * stray;
    c = LitHair(c, n, normalize(way), v, i.world, ao, shift, gloss);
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
