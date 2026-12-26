#include "Light.hlsl"
sampler2D _CourtTex, _WoodTex, _Letters, _LogoTex;
float4 _TeamA, _TeamB;
struct FloorIn { float3 pos : POSITION; float2 uv : TEXCOORD0; };
struct FloorOut { float4 pos : SV_POSITION; float3 world : TEXCOORD0; float2 uv : TEXCOORD1; };
FloorOut FloorVert(FloorIn i)
{
    FloorOut o;
    o.world = i.pos;
    o.pos = mul(UNITY_MATRIX_VP, float4(i.pos, 1));
    o.uv = i.uv;
    return o;
}

/// What the varnish sees sideways: the boards round the floor, the dark crowd above them, the ribbon board above that.
float3 Room(float3 world, float3 r, float blur)
{
    float2 way = abs(r.xz) + 1e-4;
    float2 lower = (r.x > 0 ? 17.2 - world.x : world.x + 17.2) / way.x, side = (r.z > 0 ? 10.9 - world.z : world.z + 13.4) / way.y;
    float wall = min(lower.x, side.x), y = world.y + r.y * wall, soft = 0.06 + blur * wall * 0.22;
    float3 hit = world + r * wall;
    float along = lower.x < side.x ? hit.z : hit.x;
    float band = frac((along + _BmHouse.w * 0.7) * 0.03);
    float3 board = lerp(_TeamA.rgb, _TeamB.rgb, smoothstep(0.42, 0.5, band) * smoothstep(1, 0.92, band)) * 0.6;
    float3 c = float3(0.030, 0.028, 0.032) * (0.4 + 0.6 * _BmShow.x);
    c += board * smoothstep(0.95 + soft, 0.95 - soft, y);
    float far = min(lower.x + 20.3 / way.x, side.x + 20.3 / way.y), high = r.y * far;
    c += board * smoothstep(10.4 - soft * 2, 10.4 + soft * 2, high) * smoothstep(11.5 + soft * 2, 11.5 - soft * 2, high) * 0.8;
    return c;
}

// The mirrored players are already on screen underneath; the floor lets some of them through, more at a glance.
float4 FloorFrag(FloorOut i) : SV_Target
{
    float3 to = _WorldSpaceCameraPos - i.world, v = normalize(to);
    float4 paint = tex2D(_CourtTex, i.uv);
    float3 wood = tex2D(_WoodTex, i.world.xz / 3.65).rgb;
    // The tile is laid again, turned and stretched, very faintly, so that it is never seen to repeat.
    float broad = tex2Dbias(_WoodTex, float4(i.world.zx / 41 + 0.37, 0, 3)).g;
    float3 maple = lerp(float3(0.62, 0.375, 0.185), float3(0.66, 0.345, 0.140), saturate(wood.b * 1.6 - 0.3)) * (wood.r * wood.r * 1.38) * lerp(0.80, 1.16, broad);
    // The club's logo fills the centre circle. It has a picture of its own, because the court's is too coarse for its letters.
    // Red is the mark and the letters, green the club's second colour.
    float2 spot = i.world.xz / 3.6;
    float4 logo = tex2D(_LogoTex, spot + 0.5);
    float inLogo = saturate((0.5 - length(spot)) / max(fwidth(spot.x) + fwidth(spot.y), 0.002));
    float3 ink = dot(_TeamA.rgb, float3(0.3, 0.6, 0.1)) > 0.5 ? 0.03 : 0.88;
    paint = lerp(paint, float4(lerp(lerp(_TeamA.rgb, _TeamB.rgb, logo.g), ink, logo.r), 0.95), inLogo);
    // Paint sits on the grain and keeps a hint of it.
    paint.rgb = lerp(dot(paint.rgb, float3(0.3, 0.6, 0.1)).xxx, paint.rgb, 0.86) * 0.9;
    float3 c = lerp(maple, paint.rgb * lerp(1, wood.r * 1.2, 0.45), paint.a);
    float close = saturate(1.4 - dot(to, to) * 0.004);
    float3 n = normalize(float3((wood.b - 0.5) * 0.020 * close, 1, (wood.g - 0.5) * 0.016 * close));
    float shade = FloorShadow(i.world);
    float court = CourtLight(i.world);
    float3 light = (shade * 1.10 + float3(0.28, 0.29, 0.32)) * court;
    float f = 0.055 + 0.70 * pow(1 - saturate(v.y), 5);
    float3 r = reflect(-v, n);
    float rough = 0.13 + (wood.g - 0.5) * 0.22 + paint.a * 0.03;
    float3 shine = (Ceiling(i.world, r, rough) * 0.62 * lerp(0.6, 1, shade) + Room(i.world, r, rough) * lerp(2.4, 1.0, paint.a)) * f * max(court, 0.15);
    c = Air(c * light, i.world) + shine;
    float through = saturate(0.11 + f * 0.85);
    return float4(BM_OUT(Film(c)), 1 - through * 0.8);
}

// Draws the markings once into a texture. Metres from centre court.
float4 _CourtSize;          // half extents drawn
float4 _PaintKey, _PaintLine, _PaintApron, _PaintLogo;
struct BlitOut { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
float Stroke(float d, float w, float aa) { return saturate((w * 0.5 - abs(d)) / aa + 0.5); }
float Fill(float d, float aa) { return saturate(-d / aa + 0.5); }
float Box(float2 p, float2 h) { float2 q = abs(p) - h; return max(q.x, q.y); }
void Over(inout float4 c, float3 col, float a) { c = float4(lerp(c.rgb, col, a / max(1e-4, a + c.a * (1 - a))), a + c.a * (1 - a)); }
float4 CourtFrag(BlitOut i) : SV_Target
{
    float2 p = (i.uv * 2 - 1) * _CourtSize.xy;
    float aa = 0.018;
    float4 c = float4(_PaintLogo.rgb, 0);
    float court = Box(p, float2(14.326, 7.62));
    Over(c, _PaintApron.rgb, Fill(-court, aa));
    float x = 14.326 - abs(p.x), y = p.y;                       // from the nearer baseline
    float key = Box(float2(x - 2.896, y), float2(2.896, 2.438));
    Over(c, _PaintKey.rgb, Fill(key, aa) * 0.94);
    // A darker band inside the arc gives the half court some shape.
    float2 hoop = float2(x - 1.6, y);
    float arc = max(length(hoop) - 7.24, abs(y) - 6.706);
    arc = x < 4.27 ? abs(y) - 6.706 : arc;
    if (key > 0) Over(c, _PaintLogo.rgb, Fill(arc, aa) * Fill(court, aa) * 0.16);
    float mark = 0, w = 0.0508;
    mark = max(mark, Stroke(court + w * 0.5, w * 1.6, aa));
    float inside = Fill(court, aa);
    mark = max(mark, Stroke(p.x, w, aa) * inside);
    mark = max(mark, Stroke(key + w * 0.5, w, aa) * inside);
    mark = max(mark, Stroke(arc + w * 0.5, w, aa) * inside * step(0, x));
    float ft = length(float2(x - 5.79, y)) - 1.829;
    mark = max(mark, Stroke(ft, w, aa) * (x > 5.79 ? 1 : step(0.5, frac(atan2(y, x - 5.79) * 4.2))) );
    mark = max(mark, Stroke(length(hoop) - 1.219, w, aa) * step(1.219, x));
    mark = max(mark, Stroke(abs(y) - 1.219, w, aa) * step(1.219, x) * step(x, 1.6));
    // Lane marks.
    float side = abs(abs(y) - 2.438 - 0.09) - 0.09;
    mark = max(mark, Fill(side, aa) * max(max(Stroke(x - 2.13, 0.3, aa), Stroke(x - 3.35, w, aa)), max(Stroke(x - 4.27, w, aa), Stroke(x - 5.18, w, aa))));
    mark = max(mark, Stroke(length(p) - 1.829, w, aa));
    Over(c, _PaintLine.rgb, mark * 0.96);
    return c;
}
