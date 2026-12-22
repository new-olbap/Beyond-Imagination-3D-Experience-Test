/**
 * Somebody curious: moves, strikes when asked not to, holds when asked to, lets go now and then. Returns a function to call before every frame.
 * Self-contained: play.mjs sends its source to the browser, the tests call it directly. lazy: does nothing at all.
 */
export function visitor(W, director, lazy = false) {
  const i = W.input, spots = [[.12, .08], [-.45, -.25], [.38, -.12]]; let t = 0, down = 0, rest = 0, struck = 0;
  return dt => {
    t += dt; const a = director.act, n = director.n; if (lazy) return; i.idle = 0; if (n) i.seen = true;
    if (!i.down) { i.x = .38 * Math.sin(t * .53); i.y = -.05 + .30 * Math.sin(t * .37 + 1); }
    const tap = () => { i.press(); i.release(); };
    if (n === 0) { const k = a.page.touches.length; if (k < 3 && !a.busy && t - struck > [1.5, 3.4, 3.2][k]) { struck = t; [i.x, i.y] = spots[k]; i.seen = true; tap(); } }
    else if ((n === 5 && a.asked && !a.given) || (n === 6 && a.ready && !a.opened)) { rest += dt; if (rest > 2.4) { rest = 0; i.x = .05; i.y = .1; tap(); } }
    else if (n === 7) { const c = t % 14; if (c < dt) tap(); if (c > 5 && c < 11) { if (!i.down) i.press(); } else if (i.down) i.release(); }
    else if (W.canHold) { if (!i.down && (rest -= dt) <= 0) { i.press(); down = 0; } else if (i.down && (down += dt) > 7) { i.release(); rest = .5; } }
    else if (i.down) i.release();
  };
}
