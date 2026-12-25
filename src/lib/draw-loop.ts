/**
 * Calls `draw` about `fps` times a second while the page can be seen. It sleeps between drawings instead of asking for
 * every screen frame and skipping most: on a fast screen, the asking alone keeps the graphics chip awake.
 * Returns a function that stops it.
 */
export function drawLoop(fps: number, draw: (t: number) => void): () => void {
  let raf = 0;
  let timer = 0;
  const frame = (t: number) => {
    draw(t);
    timer = window.setTimeout(() => (raf = requestAnimationFrame(frame)), 1000 / fps - 8);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(raf);
  };
}
