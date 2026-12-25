#include "Light.hlsl"
sampler2D _CourtTex, _WoodTex, _Letters;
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
// The mirrored players are already on screen underneath; the floor lets some of them through, more at a glance.
float4 FloorFrag(FloorOut i) : SV_Target
{
    float3 v = normalize(_WorldSpaceCameraPos - i.world);
    float4 paint = tex2D(_CourtTex, i.uv);
    float4 wood = tex2D(_WoodTex, i.world.xz / 1.9);
    float3 maple = float3(0.70, 0.40, 0.17) * wood.r * lerp(0.86, 1.08, tex2D(_WoodTex, i.world.xz / 23).g);
    // Paint sits on the grain and keeps a hint of it.
    float3 c = lerp(maple, paint.rgb * lerp(1, wood.r * 1.15, 0.45), paint.a);
    float3 n = normalize(float3((wood.b - 0.5) * 0.012, 1, (wood.g - 0.5) * 0.010));
    float shade = Shadow(i.world, float3(0, 1, 0));
    float court = CourtLight(i.world);
    float3 light = (shade * 1.05 + float3(0.34, 0.36, 0.40)) * court;
    float f = 0.045 + 0.75 * pow(1 - saturate(v.y), 5);
    float3 shine = Ceiling(i.world, reflect(-v, n), 0.16 + (wood.g - 0.5) * 0.12) * f * 0.55 * lerp(0.55, 1, shade) * court;
    c = c * light + shine;
    float through = saturate(0.055 + f * 0.75);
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
    Over(c, _PaintLogo.rgb, Fill(length(p) - 1.80, aa) * 0.92);
    Over(c, _PaintLine.rgb, Stroke(length(p) - 1.55, 0.03, aa));
    Over(c, _PaintLine.rgb, mark * 0.96);
    return c;
}
