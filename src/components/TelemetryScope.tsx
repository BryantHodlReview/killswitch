"use client";

import { useEffect, useRef } from "react";
import { canvasDpr, prefersReducedMotion, startCanvasLoop } from "@/lib/canvasMotion";

function heartbeat(t: number): number {
  const cycle = ((t * 1.35) % 1 + 1) % 1;
  if (cycle < 0.08) return 0.5 + Math.sin((cycle / 0.08) * Math.PI) * 0.08;
  if (cycle < 0.14) return 0.5;
  if (cycle < 0.18) return 0.5 - (cycle - 0.14) * 2.2;
  if (cycle < 0.22) return 0.18 + (cycle - 0.18) * 18;
  if (cycle < 0.26) return 0.9 - (cycle - 0.22) * 16;
  if (cycle < 0.34) return 0.42 + Math.sin(((cycle - 0.26) / 0.08) * Math.PI) * 0.12;
  return 0.5 + Math.sin(t * 9) * 0.025;
}

export function TelemetryScope({ label = "Live telemetry" }: { label?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reduce = prefersReducedMotion();
    const samples = 120;
    const values = Array.from({ length: samples }, (_, index) => heartbeat(index / 28));

    const resize = () => {
      const width = Math.max(240, Math.round(canvas.clientWidth || 320));
      const height = Math.max(64, Math.round(canvas.clientHeight || 84));
      const dpr = canvasDpr();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      const width = canvas.clientWidth || 320;
      const height = canvas.clientHeight || 84;
      const t = now / 1000;
      ctx.clearRect(0, 0, width, height);

      ctx.strokeStyle = "rgba(225, 29, 72, 0.18)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x < width; x += 18) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = 0; y < height; y += 18) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      ctx.beginPath();
      values.forEach((value, index) => {
        const x = (index / (samples - 1)) * width;
        const y = height - value * (height - 12) - 6;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = "rgba(255, 30, 46, 0.28)";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = "#ff1e2e";
      ctx.lineWidth = 2;
      ctx.stroke();

      if (!reduce) {
        const cursor = ((t * 0.55) % 1) * width;
        ctx.fillStyle = "rgba(255, 80, 90, 0.18)";
        ctx.fillRect(cursor, 0, 10, height);
        ctx.strokeStyle = "rgba(255, 210, 214, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cursor, 0);
        ctx.lineTo(cursor, height);
        ctx.stroke();
        values.shift();
        values.push(heartbeat(t));
      }
    };

    resize();
    const stop = startCanvasLoop(draw, reduce);
    const onResize = () => {
      resize();
      draw(performance.now());
    };
    window.addEventListener("resize", onResize);
    return () => {
      stop();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div className="telemetry-scope card">
      <div className="row">
        <div className="kicker">{label}</div>
        <span className="telemetry-live">LIVE</span>
      </div>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
