import { useEffect, useRef } from 'react';

export function BackgroundVideo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    canvas.width = 960;
    canvas.height = 540;

    let rafId = 0;
    let startTime = performance.now();

    const particles = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 137.5) % 960),
      y: ((i * 89.3) % 540),
      vx: ((i % 5) - 2) * 0.25 + 0.15,
      vy: ((i % 3) - 1) * 0.2 - 0.1,
      r: 1.5 + (i % 3) * 0.8,
    }));

    const drawFrame = (now: number) => {
      const t = (now - startTime) * 0.001;
      const w = canvas.width;
      const h = canvas.height;

      const bgGrad = ctx.createLinearGradient(0, 0, w, h);
      bgGrad.addColorStop(0, '#050814');
      bgGrad.addColorStop(0.5, '#081024');
      bgGrad.addColorStop(1, '#060913');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Volumetric glowing waves
      const orbs = [
        { cx: w * (0.25 + Math.sin(t * 0.22) * 0.08), cy: h * (0.3 + Math.cos(t * 0.18) * 0.08), r: 280, color: 'rgba(37, 99, 235, 0.16)' },
        { cx: w * (0.75 + Math.cos(t * 0.19) * 0.08), cy: h * (0.65 + Math.sin(t * 0.24) * 0.08), r: 300, color: 'rgba(99, 102, 241, 0.14)' },
        { cx: w * (0.5 + Math.sin(t * 0.14) * 0.12), cy: h * (0.18 + Math.cos(t * 0.21) * 0.06), r: 220, color: 'rgba(14, 165, 233, 0.10)' },
      ];
      for (const orb of orbs) {
        const g = ctx.createRadialGradient(orb.cx, orb.cy, 0, orb.cx, orb.cy, orb.r);
        g.addColorStop(0, orb.color);
        g.addColorStop(1, 'rgba(6, 9, 19, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      // Flowing signal waves
      for (let line = 0; line < 3; line++) {
        ctx.beginPath();
        ctx.strokeStyle =
          line === 0
            ? 'rgba(59, 130, 246, 0.18)'
            : line === 1
            ? 'rgba(99, 102, 241, 0.14)'
            : 'rgba(56, 189, 248, 0.10)';
        ctx.lineWidth = 1.4;
        for (let x = 0; x <= w; x += 24) {
          const y =
            h * (0.35 + line * 0.16) +
            Math.sin(x * 0.008 + t * (0.7 + line * 0.2) + line) * 34 +
            Math.cos(x * 0.004 - t * 0.5) * 18;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Subtle floating nodes
      ctx.fillStyle = 'rgba(147, 197, 253, 0.35)';
      for (const p of particles) {
        if (!reducedMotion) {
          p.x = (p.x + p.vx + w) % w;
          p.y = (p.y + p.vy + h) % h;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(startTime);

    // Pipe live canvas stream into the HTML5 <video> element
    const canvasWithStream = canvas as HTMLCanvasElement & {
      captureStream?: (fps?: number) => MediaStream;
    };
    if (video && typeof canvasWithStream.captureStream === 'function' && !reducedMotion) {
      try {
        const stream = canvasWithStream.captureStream(24);
        video.srcObject = stream;
        void video.play().catch(() => {});
      } catch {
        // Canvas remains visible directly if captureStream is restricted
      }
    }

    return () => {
      cancelAnimationFrame(rafId);
      if (video && video.srcObject) {
        const tracks = (video.srcObject as MediaStream).getTracks();
        tracks.forEach((tr) => tr.stop());
        video.srcObject = null;
      }
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="h-full w-full object-cover opacity-80" />
      <video
        ref={videoRef}
        autoPlay
        muted
        loop
        playsInline
        className="absolute inset-0 h-full w-full object-cover opacity-85"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#060913]/40 via-[#060913]/65 to-[#060913]/95" />
    </div>
  );
}
