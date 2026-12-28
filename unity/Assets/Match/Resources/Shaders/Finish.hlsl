// The last pass of the high setting: light spills from bright things, then film, colour and lens. The other shaders hand
// over plain light when _BmLook.x is 1, so nothing here is applied twice.
// entry GlowFirst:frag
// entry GlowDown:frag
// entry GlowUp:frag
// entry FinishFrag:frag
sampler2D _MainTex, _GlowTex;
float4 _Step;               // 1 / width and height of the picture being read, strength, unused
float4 _Lens;               // aspect, time, vignette, grain
struct FinishIn { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };

float3 Read(float2 uv) { return max(tex2D(_MainTex, uv).rgb, 0); }
float Bright(float3 c) { return max(c.r, max(c.g, c.b)); }

/// Halves the picture and keeps what glows. Weighting by brightness stops single hot pixels from flickering.
float4 GlowFirst(FinishIn i) : SV_Target
{
    float3 sum = 0;
    float all = 0;
    for (int k = 0; k < 4; k++)
    {
        float3 c = Read(i.uv + (float2(k & 1, k >> 1) * 2 - 1) * _Step.xy);
        float w = 1 / (1 + Bright(c));
        sum += c * w;
        all += w;
    }
    float3 c = sum / all;
    float b = Bright(c), knee = saturate((b - 0.55) / 0.9);
    return float4(min(c * knee * knee, 6), 1);
}
float4 GlowDown(FinishIn i) : SV_Target
{
    float2 s = _Step.xy;
    float3 c = Read(i.uv) * 4 + Read(i.uv + s) + Read(i.uv - s) + Read(i.uv + float2(s.x, -s.y)) + Read(i.uv + float2(-s.x, s.y));
    return float4(c / 8, 1);
}
float4 GlowUp(FinishIn i) : SV_Target
{
    float2 s = _Step.xy;
    float3 c = Read(i.uv + float2(-2 * s.x, 0)) + Read(i.uv + float2(2 * s.x, 0)) + Read(i.uv + float2(0, 2 * s.y)) + Read(i.uv + float2(0, -2 * s.y));
    c += 2 * (Read(i.uv + s) + Read(i.uv - s) + Read(i.uv + float2(s.x, -s.y)) + Read(i.uv + float2(-s.x, s.y)));
    return float4(c / 12 + tex2D(_GlowTex, i.uv).rgb, 1);
}

float4 FinishFrag(FinishIn i) : SV_Target
{
    float3 c = Read(i.uv);
    // A touch of sharpening, from the difference with the four neighbours, the way a broadcast camera does it.
    float3 round4 = (Read(i.uv + float2(_Step.x, 0)) + Read(i.uv - float2(_Step.x, 0)) + Read(i.uv + float2(0, _Step.y)) + Read(i.uv - float2(0, _Step.y))) / 4;
    float3 edge = (c - round4) / (1 + Bright(round4) * 2);
    c = max(c + clamp(edge, -0.06, 0.06) * 0.35, 0);
    c += tex2D(_GlowTex, i.uv).rgb * _Step.z;
    float2 q = (i.uv - 0.5) * float2(_Lens.x / 1.78, 1);
    c *= 1 - _Lens.z * smoothstep(0.12, 0.62, dot(q, q));
    c = saturate((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14));
    // Grade: cool, slightly lifted shadows, warm lights, and a little less colour in the brightest and darkest parts.
    float l = dot(c, float3(0.2126, 0.7152, 0.0722));
    c = lerp(l.xxx, c, 1.05 - 0.22 * smoothstep(0.55, 1, l) - 0.15 * smoothstep(0.06, 0, l));
    c *= lerp(float3(0.95, 0.99, 1.07), float3(1.025, 1.0, 0.965), smoothstep(0.0, 0.42, l));
    float grain = frac(sin(dot(i.uv * 917 + frac(_Lens.y) * 7, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
    c += grain * _Lens.w * (0.3 + sqrt(l)) * 0.12;
    return float4(saturate(c), 1);
}
