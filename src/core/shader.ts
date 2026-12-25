// One SkSL program with three effects. `camera` is already turned, mirrored and cropped (see
// geometry.ts), so the shader only knows output pixels. Every distance is a fraction of `size`,
// which is why a 576 px wide photo gets the same picture as a 1080 px wide preview.

export const SHADER = `
uniform shader camera;
uniform float2 size;
uniform float2 point;
uniform float amount;
uniform float effect;

float luma(float2 p) {
  return dot(camera.eval(p).rgb, half3(0.299, 0.587, 0.114));
}

half3 heat(float t) {
  half3 cold = half3(0.02, 0.0, 0.22);
  half3 violet = half3(0.55, 0.0, 0.65);
  half3 red = half3(1.0, 0.18, 0.1);
  half3 yellow = half3(1.0, 0.85, 0.1);
  half3 white = half3(1.0, 1.0, 0.92);
  if (t < 0.25) return mix(cold, violet, half(t / 0.25));
  if (t < 0.5) return mix(violet, red, half((t - 0.25) / 0.25));
  if (t < 0.75) return mix(red, yellow, half((t - 0.5) / 0.25));
  return mix(yellow, white, half((t - 0.75) / 0.25));
}

half3 thermal(float2 p) {
  float contrast = mix(0.6, 2.6, amount);
  return heat(clamp((luma(p) - 0.45) * contrast + 0.5, 0.0, 1.0));
}

half3 edgeGlow(float2 p) {
  float d = size.x * 0.004;
  float a = luma(p + float2(-d, -d));
  float b = luma(p + float2(0.0, -d));
  float c = luma(p + float2(d, -d));
  float e = luma(p + float2(-d, 0.0));
  float f = luma(p + float2(d, 0.0));
  float g = luma(p + float2(-d, d));
  float h = luma(p + float2(0.0, d));
  float i = luma(p + float2(d, d));
  float2 slope = float2(c + 2.0 * f + i - a - 2.0 * e - g, g + 2.0 * h + i - a - 2.0 * b - c);
  float edge = clamp(length(slope) * mix(0.6, 4.0, amount), 0.0, 1.0);
  half3 neon = mix(half3(1.0, 0.1, 0.75), half3(0.1, 1.0, 0.95), half(p.y / size.y));
  return camera.eval(p).rgb * 0.12 + neon * half(edge);
}

half3 lens(float2 p) {
  float radius = size.x * 0.36;
  float2 centre = point * size;
  float2 away = p - centre;
  float r = length(away) / radius;
  if (r >= 1.0) return camera.eval(p).rgb * 0.55;
  float zoom = mix(1.0, 1.0 - 0.8 * amount, 1.0 - r * r);
  half3 inside = camera.eval(centre + away * zoom).rgb;
  float rim = smoothstep(0.93, 1.0, r);
  return mix(inside, half3(0.1, 1.0, 0.95), half(rim));
}

half4 main(float2 p) {
  if (effect > 1.5) return half4(lens(p), 1.0);
  float line = point.x * size.x;
  if (abs(p.x - line) < size.x * 0.005) return half4(1.0);
  if (p.x < line) return half4(camera.eval(p).rgb, 1.0);
  return half4(effect < 0.5 ? thermal(p) : edgeGlow(p), 1.0);
}
`;
