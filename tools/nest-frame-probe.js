// Frame rate of the NestJS viewer while its view is zoomed or panned.
//
// Runs in the viewer's page (nest.html), not under Node: paste it into the browser's
// console, or inject it (Playwright: context.addInitScript({ path })). It sends one step
// per frame, as a hand would, and counts the frames that came. The steps:
//   "pan"     dragging the background with the mouse
//   "scroll"  two fingers on a trackpad (wheel events)
//   "zoom"    a pinch (wheel events with ctrlKey, which is how Chrome reports a pinch)
//
//   await nestProbe.fit()              // the whole picture on screen
//   await nestProbe.run("pan")         // or "scroll", "zoom"; 2.5 s by default
//   await nestProbe.unfoldAll()        // then run again
//
// Measure on a production build (npm run web:build, npm run web:preview), with the
// page in front: a hidden or covered page is throttled by the browser.
window.nestProbe = {
  async run(kind = "pan", ms = 2500) {
    const pane = document.querySelector(".react-flow__pane");
    const r = pane.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const frames = [];
    let last = performance.now();
    const start = last;
    let i = 0;
    if (kind === "pan") pane.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons: 1, view: window }));
    await new Promise((resolve) => {
      const step = (t) => {
        frames.push(t - last);
        last = t;
        i++;
        if (kind === "zoom") {
          // In for half a second, out for half a second, around the middle of the screen.
          const direction = Math.floor(i / 30) % 2 === 0 ? -1 : 1;
          pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: cx, clientY: cy, deltaY: direction * 2, ctrlKey: true, view: window }));
        } else if (kind === "scroll") {
          pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: cx, clientY: cy, deltaX: 15 * Math.cos(i / 20), deltaY: -7.5 * Math.sin(i / 25), view: window }));
        } else {
          window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true, clientX: cx + 300 * Math.sin(i / 20), clientY: cy + 150 * Math.cos(i / 25), button: 0, buttons: 1, view: window }));
        }
        if (t - start < ms) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    if (kind === "pan") window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: cx, clientY: cy, view: window }));
    frames.shift();
    const sorted = [...frames].sort((a, b) => a - b);
    const at = (q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] * 10) / 10;
    const total = frames.reduce((a, b) => a + b, 0);
    return {
      kind,
      fps: Math.round((frames.length * 1000) / total),
      p50Ms: at(0.5),
      p95Ms: at(0.95),
      cards: document.querySelectorAll(".react-flow__node").length,
      edges: document.querySelectorAll(".react-flow__edge").length,
      pixelRatio: devicePixelRatio,
      size: `${innerWidth}x${innerHeight}`,
    };
  },
  async fit() {
    document.querySelector(".react-flow__controls-fitview").click();
    await new Promise((r) => setTimeout(r, 800));
  },
  async unfoldAll() {
    [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Unfold all").click();
    await new Promise((r) => setTimeout(r, 4000));
    return document.querySelector(".nest-stats")?.textContent;
  },
};
