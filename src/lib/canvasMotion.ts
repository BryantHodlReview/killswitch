export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function canvasDpr(): number {
  return Math.min(window.devicePixelRatio || 1, 2);
}

export function startCanvasLoop(
  draw: (now: number) => void,
  reduce: boolean,
): () => void {
  let frame = 0;
  let running = true;

  const loop = (now: number) => {
    if (!running) return;
    if (!document.hidden) draw(now);
    if (!reduce) frame = requestAnimationFrame(loop);
  };

  draw(performance.now());
  if (!reduce) frame = requestAnimationFrame(loop);

  const onVisibility = () => {
    if (!document.hidden && running) draw(performance.now());
  };
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    running = false;
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
