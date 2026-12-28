import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export interface LiquidBackdropProps {
  theme: 'dark' | 'light';
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Lightweight GPU-friendly refractive caustics / liquid aurora fragment shader
const FRAGMENT_SHADER = /* glsl */ `
  precision mediump float;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uPointer;
  uniform float uIsDark;

  varying vec2 vUv;

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);

    float a = hash33(vec3(i, 0.0)).x;
    float b = hash33(vec3(i + vec2(1.0, 0.0), 0.0)).x;
    float c = hash33(vec3(i + vec2(0.0, 1.0), 0.0)).x;
    float d = hash33(vec3(i + vec2(1.0, 1.0), 0.0)).x;

    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float val = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      val += amp * noise(p);
      p = rot * p * 1.9 + vec2(1.7, 9.2);
      amp *= 0.5;
    }
    return val;
  }

  void main() {
    vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    vec2 p = (vUv - 0.5) * aspect;
    vec2 pointerOffset = (uPointer - 0.5) * 0.28 * aspect;

    float t = uTime * 0.11;

    // Gentle liquid domain warping
    vec2 q = vec2(
      fbm(p * 1.35 + vec2(t * 0.6, -t * 0.4) - pointerOffset * 0.6),
      fbm(p * 1.35 + vec2(5.2 - t * 0.5, 1.3 + t * 0.55) + pointerOffset * 0.5)
    );

    float field = fbm(p * 1.55 + q * 1.35 + vec2(t * 0.35, t * 0.2));

    // Soft refractive caustic ribbons
    vec2 orbA = vec2(-0.55 + sin(t * 1.1) * 0.16, 0.32 + cos(t * 0.9) * 0.14) + pointerOffset * 0.55;
    vec2 orbB = vec2(0.52 + cos(t * 0.8) * 0.18, -0.26 + sin(t * 1.05) * 0.16) - pointerOffset * 0.45;

    float glowA = exp(-dot(p - orbA, p - orbA) * 2.4);
    float glowB = exp(-dot(p - orbB, p - orbB) * 2.7);

    // Subtle specular wave crest
    float ribbon = smoothstep(0.46, 0.78, field);

    // Dark pure #000000 base with ultra-subtle obsidian-black refractive caustics (<= 0.14 intensity)
    vec3 darkBase = vec3(0.0, 0.0, 0.0);
    vec3 darkIndigo = vec3(0.09, 0.08, 0.14);
    vec3 darkCyan = vec3(0.02, 0.09, 0.12);
    vec3 darkViolet = vec3(0.08, 0.05, 0.13);

    vec3 darkCol = darkBase;
    darkCol += darkIndigo * glowA * 0.45;
    darkCol += darkCyan * glowB * 0.40;
    darkCol += mix(darkIndigo, darkViolet, q.x) * ribbon * 0.30;
    darkCol = min(darkCol, vec3(0.075, 0.078, 0.10));

    // Gentle vignette keeps edges strictly pure #000000
    float vig = 1.0 - smoothstep(0.38, 1.35, length(p * 0.96));
    darkCol *= vig;

    // Light pure #ffffff base with ultra-subtle tinted light caustic wisps (<= 0.08 blend)
    vec3 lightBase = vec3(1.0, 1.0, 1.0);
    vec3 lightIndigo = vec3(0.76, 0.80, 0.99);
    vec3 lightCyan = vec3(0.72, 0.91, 0.98);
    vec3 lightRose = vec3(0.90, 0.84, 0.99);

    vec3 lightCol = lightBase;
    lightCol = mix(lightCol, lightIndigo, glowA * 0.055);
    lightCol = mix(lightCol, lightCyan, glowB * 0.050);
    lightCol = mix(lightCol, lightRose, ribbon * 0.032);
    lightCol = max(lightCol, vec3(0.96, 0.968, 0.988));

    vec3 finalCol = mix(lightCol, darkCol, uIsDark);
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

export function LiquidBackdrop({ theme }: LiquidBackdropProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<number>(theme === 'dark' ? 1 : 0);
  const targetThemeRef = useRef<number>(theme === 'dark' ? 1 : 0);

  useEffect(() => {
    targetThemeRef.current = theme === 'dark' ? 1 : 0;
  }, [theme]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery?.matches ?? false;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: 'low-power',
        depth: false,
        stencil: false,
      });
    } catch {
      // Gracefully fall back to CSS ambient gradient if WebGL is unavailable
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const pointerTarget = new THREE.Vector2(0.5, 0.5);
    const pointerCurrent = new THREE.Vector2(0.5, 0.5);

    const uniforms = {
      uTime: { value: 2.4 },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uPointer: { value: pointerCurrent },
      uIsDark: { value: themeRef.current },
    };

    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      depthWrite: false,
      depthTest: false,
    });

    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    let rafId: number | null = null;
    let disposed = false;
    const clockStart = performance.now();

    const renderFrame = (timeSec: number) => {
      if (!renderer || disposed) return;
      pointerCurrent.lerp(pointerTarget, 0.04);
      themeRef.current += (targetThemeRef.current - themeRef.current) * 0.12;
      uniforms.uTime.value = timeSec;
      uniforms.uIsDark.value = themeRef.current;
      renderer.render(scene, camera);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      if (disposed || reducedMotion || document.hidden) {
        rafId = null;
        return;
      }
      renderFrame(2.4 + (now - clockStart) * 0.001);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (reducedMotion || document.hidden || rafId !== null || disposed) {
        renderFrame(2.4);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    const handleResize = () => {
      if (!renderer || disposed) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(w, h);
      uniforms.uResolution.value.set(w, h);
      if (reducedMotion) renderFrame(2.4);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      pointerTarget.set(
        e.clientX / Math.max(window.innerWidth, 1),
        1.0 - e.clientY / Math.max(window.innerHeight, 1),
      );
    };

    const handleVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopLoop();
        renderFrame(2.4);
      } else {
        startLoop();
      }
    };

    // Initial render frame
    renderFrame(2.4);
    startLoop();

    window.addEventListener('resize', handleResize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery?.addEventListener?.('change', handleMotionChange);

    return () => {
      disposed = true;
      stopLoop();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery?.removeEventListener?.('change', handleMotionChange);
      geometry.dispose();
      material.dispose();
      renderer?.dispose();
      if (renderer?.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="rt-liquid-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden bg-white dark:bg-black"
    />
  );
}
