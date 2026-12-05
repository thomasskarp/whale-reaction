import { useEffect, useRef } from "react";
import { initWhaleWebGL, type WhaleWebGLRenderer } from "../lib/ocean/whaleWebGL";

interface OceanWhaleBackdropProps {
  enabled?: boolean;
}

interface PassConfig {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationSec: number;
  scale: number;
  alpha: number;
  depthFog: number;
  flipX: boolean;
  swarmFocusT: number;
}

interface CoinEntity {
  kind: "coin" | "plankton";
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number; // 0.35 = deeper, 1.0 = foreground
  homeAngle: number;
  homeRadiusX: number;
  homeRadiusY: number;
  orbitSpeed: number;
  size: number;
  alpha: number;
  hue: string;
  phase: number;
  tumbleSpeed: number;
  eaten: boolean;
  canBeEaten: boolean; // ~20% stay floating behind/around as whale finishes eating
  suctionBoost: number;
}

interface BubbleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

const PASSES: PassConfig[] = [
  {
    startX: -0.35,
    startY: 0.62,
    endX: 1.35,
    endY: 0.3,
    durationSec: 32,
    scale: 1.02,
    alpha: 0.94,
    depthFog: 0.08,
    flipX: false,
    swarmFocusT: 0.5,
  },
  {
    startX: 1.35,
    startY: 0.28,
    endX: -0.35,
    endY: 0.58,
    durationSec: 35,
    scale: 0.9,
    alpha: 0.86,
    depthFog: 0.2,
    flipX: true,
    swarmFocusT: 0.5,
  },
  {
    startX: -0.34,
    startY: 0.84,
    endX: 1.34,
    endY: 0.2,
    durationSec: 36,
    scale: 1.08,
    alpha: 0.95,
    depthFog: 0.05,
    flipX: false,
    swarmFocusT: 0.5,
  },
  {
    startX: 1.34,
    startY: 0.22,
    endX: -0.34,
    endY: 0.8,
    durationSec: 34,
    scale: 0.86,
    alpha: 0.82,
    depthFog: 0.24,
    flipX: true,
    swarmFocusT: 0.48,
  },
  {
    startX: -0.36,
    startY: 0.42,
    endX: 1.36,
    endY: 0.46,
    durationSec: 33,
    scale: 0.96,
    alpha: 0.9,
    depthFog: 0.14,
    flipX: false,
    swarmFocusT: 0.52,
  },
  {
    startX: 1.36,
    startY: 0.74,
    endX: -0.36,
    endY: 0.26,
    durationSec: 37,
    scale: 0.8,
    alpha: 0.75,
    depthFog: 0.32,
    flipX: true,
    swarmFocusT: 0.5,
  },
];

const COIN_COUNT = 320;
const PLANKTON_COUNT = 450;
const PLANKTON_COLORS = [
  "rgba(56, 189, 248, 0.38)",
  "rgba(20, 241, 149, 0.34)",
  "rgba(186, 230, 253, 0.32)",
];
const PAUSE_SEC = 1.6;

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Slow, deliberate feeding sequence:
 * 1) 0.00..0.18: enters slowly with mouth closed
 * 2) 0.18..0.44: opens mouth slowly and wide
 * 3) 0.44..0.58: swallows most of the Solana coin school while leaving strays
 * 4) 0.58..0.82: closes mouth slowly and gently
 * 5) 0.82..1.00: glides away calmly with mouth closed
 */
function computeJawOpen(t: number): number {
  const openSlowly = smoothstep(0.18, 0.44, t);
  const closeSlowly = 1 - smoothstep(0.58, 0.82, t);
  return 0.02 + openSlowly * closeSlowly * 1.08;
}

// Official Solana logomark (viewBox 0 0 397.7 311.7) and its brand gradient.
const SOLANA_MARK_PATH =
  "M64.6,237.9c2.4-2.4,5.7-3.8,9.2-3.8h317.4c5.8,0,8.7,7,4.6,11.1l-62.7,62.7c-2.4,2.4-5.7,3.8-9.2,3.8H6.5c-5.8,0-8.7-7-4.6-11.1L64.6,237.9z" +
  "M64.6,3.8C67.1,1.4,70.4,0,73.8,0h317.4c5.8,0,8.7,7,4.6,11.1l-62.7,62.7c-2.4,2.4-5.7,3.8-9.2,3.8H6.5c-5.8,0-8.7-7-4.6-11.1L64.6,3.8z" +
  "M333.1,120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8,0-8.7,7-4.6,11.1l62.7,62.7c2.4,2.4,5.7,3.8,9.2,3.8h317.4c5.8,0,8.7-7,4.6-11.1L333.1,120.1z";
const SOLANA_MARK_W = 397.7;
const SOLANA_MARK_H = 311.7;

/**
 * Glassy orb sprites ("bubbles" of money): a dark translucent sphere with a rim light,
 * a soft inner glow and a specular highlight, carrying either the official Solana mark
 * or a dollar sign. Drawn once at 2x and downscaled, so they stay crisp.
 */
function createOrbSprite(kind: "sol" | "usd"): HTMLCanvasElement {
  const size = 192;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.4;
  const tint = kind === "sol" ? [20, 241, 149] : [56, 189, 248];
  const rgba = (a: number) => `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, ${a})`;

  // Outer halo in the water
  const halo = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, size * 0.5);
  halo.addColorStop(0, rgba(0.16));
  halo.addColorStop(1, rgba(0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.5, 0, Math.PI * 2);
  ctx.fill();

  // Sphere body: lit from the top-left, deep at the bottom-right
  const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  body.addColorStop(0, "rgba(40, 62, 92, 0.95)");
  body.addColorStop(0.55, "rgba(10, 20, 38, 0.95)");
  body.addColorStop(1, "rgba(3, 7, 16, 0.98)");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Inner glow rising from the bottom (light passing through the glass)
  const inner = ctx.createRadialGradient(cx, cy + r * 0.55, r * 0.05, cx, cy + r * 0.3, r * 0.9);
  inner.addColorStop(0, rgba(0.35));
  inner.addColorStop(1, rgba(0));
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Rim light
  ctx.lineWidth = r * 0.07;
  const rim = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  if (kind === "sol") {
    rim.addColorStop(0, "#9945FF");
    rim.addColorStop(0.5, "#19FB9B");
    rim.addColorStop(1, "#00D1FF");
  } else {
    rim.addColorStop(0, "#2775CA");
    rim.addColorStop(1, "#7dd3fc");
  }
  ctx.strokeStyle = rim;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.965, 0, Math.PI * 2);
  ctx.stroke();

  // Mark
  ctx.save();
  ctx.shadowColor = rgba(0.55);
  ctx.shadowBlur = 14;
  if (kind === "sol") {
    const markW = r * 0.95;
    const scale = markW / SOLANA_MARK_W;
    const markH = SOLANA_MARK_H * scale;
    ctx.translate(cx - markW / 2, cy - markH / 2);
    ctx.scale(scale, scale);
    const g = ctx.createLinearGradient(360.9, -37.5, 141.2, 383.3);
    g.addColorStop(0, "#00FFA3");
    g.addColorStop(1, "#DC1FFF");
    ctx.fillStyle = g;
    ctx.fill(new Path2D(SOLANA_MARK_PATH));
  } else {
    ctx.fillStyle = "#e0f2fe";
    ctx.font = `700 ${Math.round(r * 1.15)}px "Geist", "Inter", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("$", cx, cy + r * 0.04);
  }
  ctx.restore();

  // Specular highlight + small glint: what makes it read as a ball, not a disc
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const spec = ctx.createRadialGradient(cx - r * 0.38, cy - r * 0.48, 0, cx - r * 0.38, cy - r * 0.48, r * 0.62);
  spec.addColorStop(0, "rgba(255, 255, 255, 0.42)");
  spec.addColorStop(0.5, "rgba(255, 255, 255, 0.08)");
  spec.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = spec;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.42, cy - r * 0.52, r * 0.13, r * 0.07, -Math.PI / 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return c;
}

export function OceanWhaleBackdrop({ enabled = true }: OceanWhaleBackdropProps) {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const bgCanvas = bgCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const fgCanvas = fgCanvasRef.current;
    if (!bgCanvas || !glCanvas || !fgCanvas) return;

    const bgCtx = bgCanvas.getContext("2d");
    const fgCtx = fgCanvas.getContext("2d");
    if (!bgCtx || !fgCtx) return;

    const orbSprites = { sol: createOrbSprite("sol"), usd: createOrbSprite("usd") };

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let webglRenderer: WhaleWebGLRenderer | null = null;

    const sizeCanvases = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (const c of [bgCanvas, fgCanvas]) {
        c.width = Math.floor(width * dpr);
        c.height = Math.floor(height * dpr);
        c.style.width = `${width}px`;
        c.style.height = `${height}px`;
      }
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      webglRenderer?.resize(width, height, dpr);
    };
    sizeCanvases();
    window.addEventListener("resize", sizeCanvases);

    const bodyImg = new Image();
    const jawImg = new Image();
    bodyImg.src = "/assets/whale-body@2x.webp";
    jawImg.src = "/assets/whale-jaw@2x.webp";

    let bodyLoaded = false;
    let jawLoaded = false;

    const tryInitWebGL = () => {
      if (bodyLoaded && jawLoaded && !webglRenderer) {
        webglRenderer = initWhaleWebGL(glCanvas, bodyImg, jawImg);
        webglRenderer?.resize(width, height, dpr);
      }
    };

    bodyImg.onload = () => {
      bodyLoaded = true;
      tryInitWebGL();
    };
    jawImg.onload = () => {
      jawLoaded = true;
      tryInitWebGL();
    };

    // Start near 0.22 so Tomy sees the whale glide in slowly & begin opening its mouth toward the Solana coins
    let passIdx = 0;
    let passElapsed = PASSES[0].durationSec * 0.22;
    let pauseRemaining = 0;
    let prevJawOpen = computeJawOpen(0.22);

    const entities: CoinEntity[] = [];
    const bubbles: BubbleParticle[] = [];

    const getSwarmCenter = (pass: PassConfig) => {
      const t = pass.swarmFocusT;
      return {
        cx: (pass.startX + (pass.endX - pass.startX) * t) * width,
        cy: (pass.startY + (pass.endY - pass.startY) * t) * height,
      };
    };

    const spawnSwarmForPass = (pass: PassConfig) => {
      entities.length = 0;
      const { cx, cy } = getSwarmCenter(pass);
      const spreadX = Math.max(width * 0.29, 270);
      const spreadY = Math.max(height * 0.22, 160);

      // Fewer coins on small screens so they never bury the text.
      const coinCount = width < 640 ? Math.round(COIN_COUNT * 0.22) : width < 1024 ? Math.round(COIN_COUNT * 0.55) : COIN_COUNT;
      for (let i = 0; i < coinCount; i++) {
        const rNorm = Math.pow(Math.random(), 0.7);
        const angle = Math.random() * Math.PI * 2;
        const rx = rNorm * spreadX * (0.65 + Math.random() * 0.6);
        const ry = rNorm * spreadY * (0.65 + Math.random() * 0.6);
        const z = 0.35 + Math.random() * 0.65;
        // ~20% of coins (mostly outer/stray) stay drifting after the whale eats
        const canBeEaten = rNorm < 0.84 && Math.random() < 0.84;

        entities.push({
          kind: "coin",
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
          vx: (Math.random() - 0.5) * 10,
          vy: (Math.random() - 0.5) * 6,
          z,
          homeAngle: angle,
          homeRadiusX: rx,
          homeRadiusY: ry,
          orbitSpeed: (0.05 + Math.random() * 0.09) * (i % 6 === 0 ? -1 : 1),
          size: (18 + Math.random() * 12) * (0.62 + z * 0.52),
          alpha: 0.45 + z * 0.5,
          hue: Math.random() < 0.72 ? "sol" : "usd",
          phase: Math.random() * Math.PI * 2,
          tumbleSpeed: 0.8 + Math.random() * 1.1,
          eaten: false,
          canBeEaten,
          suctionBoost: 0.72 + Math.random() * 0.55,
        });
      }

      for (let i = 0; i < PLANKTON_COUNT; i++) {
        const z = 0.3 + Math.random() * 0.7;
        entities.push({
          kind: "plankton",
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 6,
          vy: (Math.random() - 0.5) * 5,
          z,
          homeAngle: Math.random() * Math.PI * 2,
          homeRadiusX: 30,
          homeRadiusY: 20,
          orbitSpeed: 0.04,
          size: 1.1 + Math.random() * 1.5,
          alpha: 0.16 + Math.random() * 0.22,
          hue: PLANKTON_COLORS[i % PLANKTON_COLORS.length],
          phase: Math.random() * Math.PI * 2,
          tumbleSpeed: 0.5,
          eaten: false,
          canBeEaten: false,
          suctionBoost: 0.5,
        });
      }
    };

    spawnSwarmForPass(PASSES[passIdx]);
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const timeSec = now / 1000;

      bgCtx.clearRect(0, 0, width, height);
      fgCtx.clearRect(0, 0, width, height);

      const rayShift = Math.sin(timeSec * 0.11) * 55;
      const grad = bgCtx.createLinearGradient(
        width * 0.48 + rayShift,
        0,
        width * 0.52 - rayShift,
        height * 0.85,
      );
      grad.addColorStop(0, "rgba(56, 189, 248, 0.06)");
      grad.addColorStop(0.5, "rgba(20, 241, 149, 0.02)");
      grad.addColorStop(1, "rgba(6, 10, 18, 0)");
      bgCtx.fillStyle = grad;
      bgCtx.fillRect(0, 0, width, height);

      const pass = PASSES[passIdx];

      if (pauseRemaining > 0) {
        pauseRemaining -= dt;
        if (pauseRemaining <= 0) {
          passIdx = (passIdx + 1) % PASSES.length;
          passElapsed = 0;
          prevJawOpen = computeJawOpen(0);
          spawnSwarmForPass(PASSES[passIdx]);
        }
      } else {
        passElapsed += dt;
        if (passElapsed >= pass.durationSec) {
          pauseRemaining = PAUSE_SEC;
        }
      }

      const rawT = Math.min(passElapsed / pass.durationSec, 1);
      const t = 0.08 * rawT + 0.92 * easeInOutSine(rawT);
      const jawOpen = computeJawOpen(rawT);
      const closingSlowly = prevJawOpen - jawOpen > 0.0015;
      prevJawOpen = jawOpen;

      const lungeLift = smoothstep(0.22, 0.5, rawT) * (1 - smoothstep(0.58, 0.82, rawT));
      const whaleX = (pass.startX + (pass.endX - pass.startX) * t) * width;
      const whaleY =
        (pass.startY + (pass.endY - pass.startY) * t) * height +
        Math.sin(timeSec * 0.4) * 14 -
        lungeLift * 16;

      const dx = (pass.endX - pass.startX) * width;
      const dy = (pass.endY - pass.startY) * height;
      const heading = Math.atan2(dy, dx);
      const pitchShift = -lungeLift * 0.04 * (pass.flipX ? -1 : 1);
      const angle = (pass.flipX ? heading - Math.PI : heading) + pitchShift;

      const whaleW = Math.min(Math.max(width * 0.88, 740), 1380) * pass.scale;
      const aspect = bodyLoaded ? bodyImg.naturalHeight / bodyImg.naturalWidth : 496 / 1254;
      const whaleH = whaleW * aspect;

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const localToWorld = (lx: number, ly: number) => {
        const sx = pass.flipX ? -lx : lx;
        return {
          x: whaleX + sx * cosA - ly * sinA,
          y: whaleY + sx * sinA + ly * cosA,
        };
      };

      const mouthWorld = localToWorld(whaleW * 0.37, -whaleH * (0.14 - jawOpen * 0.05));
      const throatWorld = localToWorld(whaleW * 0.25, -whaleH * 0.11);
      const bowWorld = localToWorld(whaleW * 0.48, -whaleH * 0.02);
      const tailWorld = localToWorld(-whaleW * 0.46, -whaleH * 0.08);

      const { cx: swarmCx, cy: swarmCy } = getSwarmCenter(pass);
      const suctionRadius = whaleW * (0.08 + jawOpen * 0.24);
      const gulpRadius = whaleW * 0.062;
      const pushRadius = whaleW * 0.22;
      const fadeAtPause =
        pauseRemaining > 0 ? Math.max(0, pauseRemaining / PAUSE_SEC) : 1;

      for (let i = 0; i < entities.length; i++) {
        const p = entities[i];
        if (p.eaten) continue;

        if (p.kind === "plankton") {
          p.x = (p.x + p.vx * dt + width) % width;
          p.y = (p.y + p.vy * dt + height) % height;
          bgCtx.globalAlpha = p.alpha * fadeAtPause;
          bgCtx.fillStyle = p.hue;
          bgCtx.beginPath();
          bgCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          bgCtx.fill();
          continue;
        }

        p.homeAngle += p.orbitSpeed * dt;
        const targetX = swarmCx + Math.cos(p.homeAngle) * p.homeRadiusX;
        const targetY = swarmCy + Math.sin(p.homeAngle) * p.homeRadiusY;

        const mdx = mouthWorld.x - p.x;
        const mdy = mouthWorld.y - p.y;
        const mDist = Math.hypot(mdx, mdy);

        const tdx = throatWorld.x - p.x;
        const tdy = throatWorld.y - p.y;
        const tDist = Math.hypot(tdx, tdy);

        // Whale eats most coins inside the forward cone while keeping stray coins floating
        if (
          p.canBeEaten &&
          pauseRemaining <= 0 &&
          jawOpen > 0.38 &&
          rawT < 0.72 &&
          mDist < suctionRadius
        ) {
          const pull =
            Math.pow(1 - mDist / suctionRadius, 1.08) * 460 * p.suctionBoost * jawOpen;
          const nx = tdx / (tDist || 1);
          const ny = tdy / (tDist || 1);
          p.vx += (nx * pull - ny * pull * 0.16) * dt * 2.4;
          p.vy += (ny * pull + nx * pull * 0.16) * dt * 2.4;
          p.vx *= 0.935;
          p.vy *= 0.935;

          if (tDist < gulpRadius) {
            p.eaten = true;
            if (bubbles.length < 85 && Math.random() < 0.08) {
              bubbles.push({
                x: mouthWorld.x + (Math.random() - 0.5) * 34,
                y: mouthWorld.y + (Math.random() - 0.5) * 34,
                vx: (Math.random() - 0.5) * 16,
                vy: -12 - Math.random() * 20,
                r: 1.2 + Math.random() * 2.2,
                life: 0,
                maxLife: 1.9 + Math.random() * 1.4,
              });
            }
            continue;
          }
        } else {
          // Gentle passive underwater drift + soft current push for stray coins that stay floating
          const springX = (targetX - p.x) * 0.35;
          const springY = (targetY - p.y) * 0.35;
          p.vx = p.vx * 0.96 + (springX + Math.sin(timeSec * 1.1 + p.phase) * 5) * dt;
          p.vy = p.vy * 0.96 + (springY + Math.cos(timeSec * 0.9 + p.phase) * 4) * dt;

          if (!p.canBeEaten && pauseRemaining <= 0) {
            const bdx = p.x - bowWorld.x;
            const bdy = p.y - bowWorld.y;
            const bDist = Math.hypot(bdx, bdy);
            if (bDist > 1 && bDist < pushRadius) {
              const push = Math.pow(1 - bDist / pushRadius, 1.4) * 140;
              p.vx += (bdx / bDist) * push * dt;
              p.vy += (bdy / bDist) * push * dt;
            }
          }
        }

        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const beingSwallowed =
          p.canBeEaten && pauseRemaining <= 0 && mDist < suctionRadius * 0.65 && jawOpen > 0.38;
        const targetCtx = !beingSwallowed && p.z >= 0.62 ? fgCtx : bgCtx;

        // Orbs don't flip: a gentle breathing scale and a slow sway instead
        const tumble = 0.96 + 0.04 * Math.cos(timeSec * p.tumbleSpeed + p.phase);
        const tilt = Math.sin(timeSec * 0.7 + p.phase) * 0.12;

        targetCtx.save();
        targetCtx.translate(p.x, p.y);
        targetCtx.rotate(tilt);
        targetCtx.scale(tumble, tumble);
        targetCtx.globalAlpha = p.alpha * fadeAtPause;
        targetCtx.drawImage(p.hue === "usd" ? orbSprites.usd : orbSprites.sol, -p.size * 0.5, -p.size * 0.5, p.size, p.size);
        targetCtx.restore();
      }

      if (webglRenderer) {
        if (pauseRemaining > 0) {
          webglRenderer.clear();
        } else {
          const edgeFade = Math.min(rawT / 0.08, (1 - rawT) / 0.08, 1);
          webglRenderer.render({
            width,
            height,
            whaleX,
            whaleY,
            whaleW,
            whaleH,
            angle,
            flipX: pass.flipX,
            timeSec,
            jawOpen,
            alpha: pass.alpha * Math.max(0, edgeFade),
            depthFog: pass.depthFog,
          });
        }
      }

      if (pauseRemaining <= 0 && closingSlowly && bubbles.length < 85 && Math.random() < 0.55) {
        bubbles.push({
          x: mouthWorld.x + (Math.random() - 0.5) * 60,
          y: mouthWorld.y + (Math.random() - 0.5) * 38,
          vx: (pass.flipX ? 1 : -1) * (14 + Math.random() * 22),
          vy: -12 - Math.random() * 20,
          r: 1.2 + Math.random() * 2.2,
          life: 0,
          maxLife: 1.7 + Math.random() * 1.2,
        });
      }

      if (pauseRemaining <= 0 && bubbles.length < 85 && Math.random() < 0.28) {
        bubbles.push({
          x: tailWorld.x + (Math.random() - 0.5) * 38,
          y: tailWorld.y + (Math.random() - 0.5) * 32,
          vx: (Math.random() - 0.5) * 14,
          vy: -10 - Math.random() * 16,
          r: 1.1 + Math.random() * 2.1,
          life: 0,
          maxLife: 2.3 + Math.random() * 1.4,
        });
      }

      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          bubbles.splice(i, 1);
          continue;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        const fade = Math.sin((b.life / b.maxLife) * Math.PI);
        fgCtx.globalAlpha = 0.32 * fade;
        fgCtx.fillStyle = "rgba(186, 230, 253, 0.86)";
        fgCtx.beginPath();
        fgCtx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        fgCtx.fill();
      }

      bgCtx.globalAlpha = 1;
      fgCtx.globalAlpha = 1;
      animId = window.requestAnimationFrame(frame);
    };

    animId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", sizeCanvases);
      webglRenderer?.destroy();
    };
  }, [enabled]);

  if (!enabled) {
    return <div className="ocean-backdrop-static" aria-hidden="true" />;
  }

  return (
    <div className="ocean-backdrop" aria-hidden="true">
      <div className="ocean-photo-layer" />
      <canvas ref={bgCanvasRef} className="ocean-canvas" />
      <canvas ref={glCanvasRef} className="ocean-canvas" />
      <canvas ref={fgCanvasRef} className="ocean-canvas" />
      <div className="ocean-vignette" />
    </div>
  );
}
