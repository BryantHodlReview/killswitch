"use client";

import { useEffect, useRef } from "react";
import { canvasDpr, prefersReducedMotion, startCanvasLoop } from "@/lib/canvasMotion";

export function SentinelEye({ compact = false }: { compact?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let lookX = 0;
    let lookY = 0;
    let targetX = 0;
    let targetY = 0;
    let lastPointer = 0;
    let locked = false;
    const reduce = prefersReducedMotion();

    const resize = () => {
      const size = Math.max(compact ? 88 : 180, Math.round(canvas.clientWidth || (compact ? 112 : 280)));
      const dpr = canvasDpr();
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const aimAt = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      targetX = Math.max(-1, Math.min(1, (clientX - cx) / (rect.width * 1.15)));
      targetY = Math.max(-1, Math.min(1, (clientY - cy) / (rect.height * 1.15)));
      lastPointer = performance.now();
    };

    const onPointer = (event: PointerEvent) => {
      aimAt(event.clientX, event.clientY);
    };

    const drawRing = (
      cx: number,
      cy: number,
      radius: number,
      rotation: number,
      teeth: number,
      color: string,
      width: number,
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotation);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < teeth; i += 1) {
        const angle = (i / teeth) * Math.PI * 2;
        const inner = radius - (i % 3 === 0 ? radius * 0.12 : radius * 0.07);
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
        ctx.lineTo(Math.cos(angle) * (radius + width + 1), Math.sin(angle) * (radius + width + 1));
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawBrackets = (cx: number, cy: number, span: number, pulse: number) => {
      const arm = span * 0.28;
      const inset = span * (0.92 - pulse * 0.06);
      ctx.strokeStyle = locked ? "rgba(255, 30, 46, 0.95)" : "rgba(255, 80, 90, 0.7)";
      ctx.lineWidth = locked ? 2.2 : 1.5;
      const corners: Array<[number, number, number, number]> = [
        [cx - inset, cy - inset, 1, 1],
        [cx + inset, cy - inset, -1, 1],
        [cx - inset, cy + inset, 1, -1],
        [cx + inset, cy + inset, -1, -1],
      ];
      for (const [x, y, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(x, y + sy * arm);
        ctx.lineTo(x, y);
        ctx.lineTo(x + sx * arm, y);
        ctx.stroke();
      }
    };

    const draw = (now: number) => {
      const size = canvas.clientWidth || (compact ? 112 : 280);
      const cx = size / 2;
      const cy = size / 2;
      const t = now / 1000;
      ctx.clearRect(0, 0, size, size);

      if (!reduce && now - lastPointer > 1600) {
        const hunt = Math.sin(t * 0.85);
        const snap = hunt > 0.78;
        targetX = Math.cos(t * 0.62) * (snap ? 0.08 : 0.55);
        targetY = Math.sin(t * 0.47) * (snap ? 0.06 : 0.38);
      }
      lookX += (targetX - lookX) * (reduce ? 1 : 0.12);
      lookY += (targetY - lookY) * (reduce ? 1 : 0.12);
      locked = Math.hypot(targetX - lookX, targetY - lookY) < 0.045;

      const housing = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.5);
      housing.addColorStop(0, "rgba(28, 10, 14, 0.95)");
      housing.addColorStop(0.55, "rgba(10, 12, 16, 0.92)");
      housing.addColorStop(1, "rgba(4, 5, 7, 0)");
      ctx.fillStyle = housing;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.5, 0, Math.PI * 2);
      ctx.fill();

      const chrome = ctx.createLinearGradient(cx - size * 0.46, cy - size * 0.46, cx + size * 0.46, cy + size * 0.46);
      chrome.addColorStop(0, "#d7dee8");
      chrome.addColorStop(0.35, "#6d7684");
      chrome.addColorStop(0.7, "#c5ced8");
      chrome.addColorStop(1, "#3d4550");
      ctx.strokeStyle = chrome;
      ctx.lineWidth = Math.max(3, size * 0.028);
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
      ctx.stroke();

      drawRing(cx, cy, size * 0.4, reduce ? 0.25 : t * 0.55, 40, "rgba(196, 206, 218, 0.92)", 2);
      drawRing(cx, cy, size * 0.32, reduce ? -0.5 : -t * 0.82, 28, "rgba(132, 142, 156, 0.95)", 2.2);
      drawRing(cx, cy, size * 0.24, reduce ? 0.9 : t * 1.15, 18, "rgba(225, 29, 72, 0.88)", 1.8);

      const dilation = reduce ? 0.16 : 0.145 + Math.sin(t * 2.4) * 0.035 + (locked ? 0.02 : 0);
      const iris = size * dilation;
      const pupilX = cx + lookX * size * 0.09;
      const pupilY = cy + lookY * size * 0.09;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(reduce ? 0.2 : t * 0.28);
      for (let i = 0; i < 8; i += 1) {
        ctx.rotate((Math.PI * 2) / 8);
        ctx.fillStyle = i % 2 === 0 ? "rgba(48, 54, 64, 0.92)" : "rgba(22, 26, 32, 0.94)";
        ctx.beginPath();
        ctx.moveTo(iris * 0.92, -size * 0.018);
        ctx.lineTo(size * 0.22, -size * 0.055);
        ctx.lineTo(size * 0.22, size * 0.055);
        ctx.lineTo(iris * 0.92, size * 0.018);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      const irisGlow = ctx.createRadialGradient(pupilX, pupilY, 2, pupilX, pupilY, iris * 1.7);
      irisGlow.addColorStop(0, "#ffe4e7");
      irisGlow.addColorStop(0.22, "#ff1e2e");
      irisGlow.addColorStop(0.62, "#e11d48");
      irisGlow.addColorStop(1, "rgba(70, 6, 14, 0.15)");
      ctx.fillStyle = irisGlow;
      ctx.beginPath();
      ctx.arc(pupilX, pupilY, iris, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#140306";
      ctx.beginPath();
      ctx.arc(pupilX, pupilY, iris * (locked ? 0.28 : 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff4f5";
      ctx.beginPath();
      ctx.arc(pupilX - iris * 0.14, pupilY - iris * 0.16, iris * 0.11, 0, Math.PI * 2);
      ctx.fill();

      if (!reduce) {
        const sweep = ((t * 0.72) % 1) * Math.PI * 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(sweep);
        const beam = ctx.createLinearGradient(0, 0, size * 0.44, 0);
        beam.addColorStop(0, "rgba(255, 30, 46, 0)");
        beam.addColorStop(0.7, "rgba(255, 30, 46, 0.18)");
        beam.addColorStop(1, "rgba(255, 70, 82, 0.72)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, size * 0.44, -0.16, 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.strokeStyle = "rgba(255, 30, 46, 0.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - size * 0.44, cy);
      ctx.lineTo(cx + size * 0.44, cy);
      ctx.moveTo(cx, cy - size * 0.44);
      ctx.lineTo(cx, cy + size * 0.44);
      ctx.stroke();

      drawBrackets(cx, cy, size * 0.23, reduce ? 0 : (Math.sin(t * 3.2) + 1) / 2);
    };

    resize();
    const stop = startCanvasLoop(draw, reduce);
    const onResize = () => {
      resize();
      draw(performance.now());
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });

    return () => {
      stop();
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [compact]);

  return (
    <div className={`sentinel-eye${compact ? " sentinel-eye-compact" : ""}`} aria-hidden="true">
      <canvas ref={canvasRef} />
      <div className="sentinel-eye-label">{compact ? "OPTIC · LIVE" : "OPTIC CORE · TRACKING"}</div>
    </div>
  );
}
