const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 a_uv;
out vec2 v_uv;

uniform vec2 u_resolution;
uniform vec2 u_whalePos;
uniform vec2 u_whaleSize;
uniform float u_angle;
uniform float u_flipX;
uniform float u_time;
uniform float u_jawOpen;
uniform float u_isJaw;

float smoothstep01(float edge0, float edge1, float x) {
  float t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

float waveOffset(float u, float whaleH, float t) {
  float tail = pow(max(0.0, 1.0 - u), 1.85);
  float amp = whaleH * 0.14 * tail;
  return sin(tail * 3.6 - t * 1.25) * amp;
}

void main() {
  float u = a_uv.x;
  float v = a_uv.y;

  float w = u_whaleSize.x;
  float h = u_whaleSize.y;

  float lx = (u - 0.5) * w;
  float ly = (v - 0.5) * h;

  float pivotU = 0.642;
  float pivotV = 0.399;
  float pivotX = (pivotU - 0.5) * w;
  float pivotY = (pivotV - 0.5) * h + waveOffset(pivotU, h, u_time);

  if (u_isJaw > 0.5) {
    // Articulated elastic lower mandible + inflatable pleated throat pouch
    float tJaw = clamp((u - 0.625) / 0.375, 0.0, 1.0);
    float bend = smoothstep01(0.0, 1.0, tJaw);

    // Base wave at jaw start blends smoothly into hinged jaw trajectory
    float baseWave = waveOffset(u, h, u_time) * (1.0 - bend) + waveOffset(pivotU, h, u_time) * bend;
    ly += baseWave;

    float jawDeg = -(1.0 - u_jawOpen) * 33.0 * bend;
    float jawRad = jawDeg * 0.01745329;

    float rx = lx - pivotX;
    float ry = ly - pivotY;
    float cj = cos(jawRad);
    float sj = sin(jawRad);
    lx = pivotX + rx * cj - ry * sj;
    ly = pivotY + rx * sj + ry * cj;

    // Gular pouch tuck when closed, elastic balloon expansion on wide gulp
    float pleat = smoothstep01(0.41, 0.64, v) * sin(tJaw * 3.14159);
    float pouchShift = mix(-0.075, 0.105, clamp(u_jawOpen / 1.1, 0.0, 1.0)) * h * pleat;
    ly += pouchShift;
  } else {
    float wY = waveOffset(u, h, u_time);
    ly += wY;

    // Subtle upper rostrum counter-lift during wide lunge feeding
    float snoutWeight = smoothstep01(0.68, 1.0, u) * (1.0 - smoothstep01(0.28, 0.44, v));
    ly -= u_jawOpen * h * 0.035 * snoutWeight;
  }

  if (u_flipX > 0.5) {
    lx = -lx;
  }

  float ca = cos(u_angle);
  float sa = sin(u_angle);
  float worldX = u_whalePos.x + lx * ca - ly * sa;
  float worldY = u_whalePos.y + lx * sa + ly * ca;

  vec2 clip = vec2(
    (worldX / u_resolution.x) * 2.0 - 1.0,
    1.0 - (worldY / u_resolution.y) * 2.0
  );

  gl_Position = vec4(clip, 0.0, 1.0);
  v_uv = a_uv;
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform float u_alpha;
uniform float u_time;
uniform float u_depthFog;
uniform float u_isJaw;

float causticPattern(vec2 uv, float t) {
  vec2 p = uv * vec2(7.0, 3.2);
  float c1 = sin(p.x * 2.1 + t * 0.9 + sin(p.y * 2.4 - t * 0.6));
  float c2 = sin(p.y * 3.1 - t * 0.7 + cos(p.x * 1.8 + t * 0.8));
  float v = pow(max(0.0, (c1 * c2 + 1.0) * 0.5), 3.0);
  return v;
}

void main() {
  vec4 texel = texture(u_tex, v_uv);
  if (texel.a < 0.01) discard;

  vec3 color = texel.rgb;

  // Underwater caustic sunlight shimmering gently across upper back & head
  float dorsalMask = smoothstep(0.68, 0.12, v_uv.y);
  float caustic = causticPattern(v_uv, u_time) * dorsalMask;
  color += vec3(0.24, 0.62, 0.82) * caustic * 0.18;

  // Gentle depth-based pelagic color absorption (tail & deeper passes absorb warm tones)
  float tailDepth = smoothstep(0.45, 0.0, v_uv.x) * 0.25;
  float fogAmt = clamp(u_depthFog + tailDepth, 0.0, 0.65);
  vec3 waterTint = vec3(0.035, 0.105, 0.185);
  color = mix(color, waterTint, fogAmt);

  // Subtle rim highlight along upper jaw & dorsal ridge
  float rim = smoothstep(0.18, 0.03, v_uv.y) * smoothstep(0.25, 0.9, v_uv.x);
  color += vec3(0.10, 0.28, 0.36) * rim * (1.0 - u_isJaw);

  outColor = vec4(color, texel.a * u_alpha);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createGridMesh(
  gl: WebGL2RenderingContext,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
  cols: number,
  rows: number,
): { vao: WebGLVertexArrayObject; count: number } | null {
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = vMin + (vMax - vMin) * (r / rows);
    for (let c = 0; c <= cols; c++) {
      const u = uMin + (uMax - uMin) * (c / cols);
      uvs.push(u, v);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = r * stride + c;
      const tr = tl + 1;
      const bl = (r + 1) * stride + c;
      const br = bl + 1;
      indices.push(tl, bl, tr, tr, bl, br);
    }
  }

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  const ibo = gl.createBuffer();
  if (!vao || !vbo || !ibo) return null;

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, count: indices.length };
}

function loadTexture(gl: WebGL2RenderingContext, img: HTMLImageElement): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

export interface WhaleWebGLRenderer {
  resize: (width: number, height: number, dpr: number) => void;
  render: (params: {
    width: number;
    height: number;
    whaleX: number;
    whaleY: number;
    whaleW: number;
    whaleH: number;
    angle: number;
    flipX: boolean;
    timeSec: number;
    jawOpen: number;
    alpha: number;
    depthFog: number;
  }) => void;
  clear: () => void;
  destroy: () => void;
}

export function initWhaleWebGL(
  canvas: HTMLCanvasElement,
  bodyImg: HTMLImageElement,
  jawImg: HTMLImageElement,
): WhaleWebGLRenderer | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: false,
    antialias: true,
  });
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  if (!program) return null;
  gl.bindAttribLocation(program, 0, "a_uv");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  const bodyMesh = createGridMesh(gl, 0.0, 1.0, 0.0, 1.0, 72, 18);
  const jawMesh = createGridMesh(gl, 0.625, 1.0, 0.31, 0.72, 40, 18);
  const bodyTex = loadTexture(gl, bodyImg);
  const jawTex = loadTexture(gl, jawImg);
  if (!bodyMesh || !jawMesh || !bodyTex || !jawTex) return null;

  const loc = {
    resolution: gl.getUniformLocation(program, "u_resolution"),
    whalePos: gl.getUniformLocation(program, "u_whalePos"),
    whaleSize: gl.getUniformLocation(program, "u_whaleSize"),
    angle: gl.getUniformLocation(program, "u_angle"),
    flipX: gl.getUniformLocation(program, "u_flipX"),
    time: gl.getUniformLocation(program, "u_time"),
    jawOpen: gl.getUniformLocation(program, "u_jawOpen"),
    isJaw: gl.getUniformLocation(program, "u_isJaw"),
    alpha: gl.getUniformLocation(program, "u_alpha"),
    depthFog: gl.getUniformLocation(program, "u_depthFog"),
    tex: gl.getUniformLocation(program, "u_tex"),
  };

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  return {
    resize(width, height, dpr) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    clear() {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    render(p) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (p.alpha <= 0.005) return;

      gl.useProgram(program);
      gl.uniform2f(loc.resolution, p.width, p.height);
      gl.uniform2f(loc.whalePos, p.whaleX, p.whaleY);
      gl.uniform2f(loc.whaleSize, p.whaleW, p.whaleH);
      gl.uniform1f(loc.angle, p.angle);
      gl.uniform1f(loc.flipX, p.flipX ? 1.0 : 0.0);
      gl.uniform1f(loc.time, p.timeSec);
      gl.uniform1f(loc.jawOpen, p.jawOpen);
      gl.uniform1f(loc.alpha, p.alpha);
      gl.uniform1f(loc.depthFog, p.depthFog);
      gl.uniform1i(loc.tex, 0);
      gl.activeTexture(gl.TEXTURE0);

      // Draw body + upper head + baleen + fins
      gl.uniform1f(loc.isJaw, 0.0);
      gl.bindTexture(gl.TEXTURE_2D, bodyTex);
      gl.bindVertexArray(bodyMesh.vao);
      gl.drawElements(gl.TRIANGLES, bodyMesh.count, gl.UNSIGNED_SHORT, 0);

      // Draw articulated elastic lower jaw & inflatable pleated throat on top
      gl.uniform1f(loc.isJaw, 1.0);
      gl.bindTexture(gl.TEXTURE_2D, jawTex);
      gl.bindVertexArray(jawMesh.vao);
      gl.drawElements(gl.TRIANGLES, jawMesh.count, gl.UNSIGNED_SHORT, 0);
      gl.bindVertexArray(null);
    },
    destroy() {
      gl.deleteTexture(bodyTex);
      gl.deleteTexture(jawTex);
      gl.deleteProgram(program);
    },
  };
}
