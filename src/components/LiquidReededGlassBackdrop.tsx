import React, { useEffect, useRef } from 'react';

const VERTEX_SHADER_SRC = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

// Colorless transparent liquid-glass shader: pure clear water ripples & vertical cylindrical glass refraction (0% color)
const FRAGMENT_SHADER_SRC = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_dpr;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

// Pure colorless transparent liquid height/refraction field (returns vec2: x = optical shadow depth, y = specular caustic)
vec2 sampleClearLiquid(vec2 uv, float t) {
  vec2 p = uv;

  // Smooth organic domain-warped water/liquid motion
  float warp1 = fbm(vec2(p.x * 2.0 + t * 0.09, p.y * 1.8 - t * 0.07));
  float warp2 = fbm(vec2(p.x * 2.9 - t * 0.06 + warp1 * 1.4, p.y * 2.3 + t * 0.08));

  // Sweeping transparent liquid ripples & refraction folds
  float waveA = sin((p.x * 4.2 - p.y * 2.3) + warp1 * 3.8 + t * 0.24);
  float waveB = cos((p.x * 3.0 + p.y * 2.7) - warp2 * 3.2 - t * 0.19);
  float surface = waveA * 0.6 + waveB * 0.4;

  // Optical refraction fold shadow (pure neutral light bending, zero color)
  float centerWeight = 0.35 + 0.65 * exp(-pow((p.x - 0.50 + 0.10 * sin(p.y * 2.6 + t * 0.2)) * 2.1, 2.0));
  float refractionDepth = smoothstep(-0.2, 0.88, (0.5 - 0.5 * surface) * centerWeight);

  // Crisp bright liquid specular caustic crests
  float caustic = pow(smoothstep(0.35, 0.98, 0.5 + 0.5 * sin((p.x * 6.0 - p.y * 3.1) + warp2 * 4.5 + t * 0.28)), 2.2);

  return vec2(refractionDepth, caustic);
}

void main() {
  vec2 uv = v_uv;

  // Vertical transparent cylindrical glass reeds (~18 CSS px each)
  float reedWidthPx = 18.0 * max(1.0, u_dpr);
  float reedCount = max(30.0, floor(u_resolution.x / reedWidthPx));

  float reedId = floor(uv.x * reedCount);
  float reedLocal = fract(uv.x * reedCount);

  // Cylindrical glass lens normal
  float nx = (reedLocal - 0.5) * 2.0;
  float nz = sqrt(max(0.05, 1.0 - nx * nx * 0.82));

  // Physical cylindrical refraction bending the clear liquid behind the glass
  float refractOffsetX = (nx / nz) * (2.15 / reedCount);
  float refractOffsetY = (nx * nx - 0.35) * 0.038 + nx * 0.012;

  vec2 sampleCoord = clamp(vec2((reedId + 0.5) / reedCount, uv.y) + vec2(refractOffsetX, refractOffsetY), 0.002, 0.998);
  vec2 liquid = sampleClearLiquid(sampleCoord, u_time);

  float depth = liquid.x;
  float caustic = liquid.y;

  // Clear cylindrical glass edge specular highlights & subtle neutral optical seam
  float leftSpecular = pow(max(0.0, 1.0 - abs(reedLocal - 0.16) * 5.8), 2.6);
  float rightGlint   = pow(max(0.0, 1.0 - abs(reedLocal - 0.85) * 6.8), 3.0);
  float jointCrease  = 1.0 - smoothstep(0.0, 0.075, min(reedLocal, 1.0 - reedLocal));

  // Pure achromatic transparent glass output (R == G == B strictly, zero color!)
  float shadowAlpha = depth * 0.16 + jointCrease * 0.11;
  float lightAlpha  = leftSpecular * 0.42 + rightGlint * 0.18 + caustic * 0.34;

  float outAlpha = clamp(shadowAlpha + lightAlpha, 0.0, 0.62);
  float whiteness = clamp(lightAlpha / max(0.001, shadowAlpha + lightAlpha), 0.0, 1.0);
  float gray = mix(0.08, 1.0, whiteness);

  // Premultiplied alpha for crisp WebGL transparency over the clear page
  gl_FragColor = vec4(vec3(gray) * outAlpha, outAlpha);
}
`;

export function LiquidReededGlassBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'low-power',
    });

    if (!gl) return;

    function compile(type: number, source: string): WebGLShader | null {
      if (!gl) return null;
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    }

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const positionLoc = gl.getAttribLocation(program, 'a_position');
    const resolutionLoc = gl.getUniformLocation(program, 'u_resolution');
    const timeLoc = gl.getUniformLocation(program, 'u_time');
    const dprLoc = gl.getUniformLocation(program, 'u_dpr');

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    const startTime = performance.now();

    function resize() {
      if (!canvas || !gl) return 1;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      return dpr;
    }

    function render(now: number) {
      if (!canvas || !gl) return;
      const dpr = resize();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(positionLoc);
      gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

      const elapsed = prefersReducedMotion ? 4.2 : (now - startTime) * 0.001 + 4.2;
      gl.uniform2f(resolutionLoc, canvas.width, canvas.height);
      gl.uniform1f(timeLoc, elapsed);
      gl.uniform1f(dprLoc, dpr);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(render);
      }
    }

    render(performance.now());
    const onResize = () => {
      if (prefersReducedMotion) render(performance.now());
    };
    window.addEventListener('resize', onResize);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full block pointer-events-none"
    />
  );
}
