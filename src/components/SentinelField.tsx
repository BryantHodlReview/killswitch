"use client";

import { useEffect, useRef } from "react";
import { canvasDpr, prefersReducedMotion, startCanvasLoop } from "@/lib/canvasMotion";

export function SentinelField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reduce = prefersReducedMotion();

    const resize = () => {
      const dpr = canvasDpr();
      const width = window.innerWidth;
      const height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const t = now / 1000;
      ctx.clearRect(0, 0, width, height);

      const offset = reduce ? 0 : (t * 52) % 36;
      ctx.strokeStyle = "rgba(225, 29, 72, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -36 + offset; x < width + 36; x += 36) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = -36 + offset; y < height + 36; y += 36) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      const cx = width * 0.84;
      const cy = height * 0.16;
      const radius = Math.max(width, height) * 0.48;
      ctx.strokeStyle = "rgba(255, 30, 46, 0.18)";
      for (let ring = 1; ring <= 5; ring += 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, (radius / 5) * ring, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.stroke();

      if (!reduce) {
        const sweep = t * 0.95;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sweep);
        const beam = ctx.createLinearGradient(0, 0, radius, 0);
        beam.addColorStop(0, "rgba(255, 30, 46, 0)");
        beam.addColorStop(0.55, "rgba(255, 30, 46, 0.08)");
        beam.addColorStop(1, "rgba(255, 40, 54, 0.42)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, -0.2, 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 70, 82, 0.7)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(radius, 0);
        ctx.stroke();
        ctx.restore();

        const scanY = ((t * 90) % (height + 80)) - 40;
        const scan = ctx.createLinearGradient(0, scanY - 28, 0, scanY + 28);
        scan.addColorStop(0, "rgba(255, 30, 46, 0)");
        scan.addColorStop(0.5, "rgba(255, 30, 46, 0.16)");
        scan.addColorStop(1, "rgba(255, 30, 46, 0)");
        ctx.fillStyle = scan;
        ctx.fillRect(0, scanY - 28, width, 56);

        for (let i = 0; i < 5; i += 1) {
          const bx = ((t * (18 + i * 7) + i * 140) % (width + 40)) - 20;
          const by = (height * (0.18 + i * 0.15) + Math.sin(t * 0.8 + i) * 18) % height;
          ctx.fillStyle = `rgba(255, 30, 46, ${0.18 + (i % 2) * 0.12})`;
          ctx.beginPath();
          ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    resize();
    const stop = startCanvasLoop(draw, reduce);
    const onResize = () => {
      resize();
      draw(performance.now());
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      stop();
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="sentinel-field" aria-hidden="true" />;
}
