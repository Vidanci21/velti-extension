(() => {
  const W = window as unknown as Record<string, unknown>;
  if (W.__agAxHook) return;
  W.__agAxHook = 1;
  const P = CanvasRenderingContext2D.prototype,
    orig = P.fillText,
    R = Math.round,
    U: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 },
    buf = new Map<HTMLCanvasElement, [DOMRect, [number, number][]]>();
  let raf = 0,
    sig = "",
    msg: unknown = 0;

  const pv = (t: string) => {
    let c = t
      .trim()
      .replace(/^[$€£+\s]+/, "")
      .replaceAll(",", "");
    if (!c || c.length > 22 || /[:/%]/.test(c)) return 0;
    const k = U[c.at(-1)?.toUpperCase() ?? ""] ?? 1;
    if (k > 1) c = c.slice(0, -1);
    const g = /^0\.0(?:([₀-₉]+)|\((\d{1,2})\))(\d+)$/.exec(c);
    if (g?.[3]) {
      const n = g[2]
        ? +g[2]
        : +[...(g[1] ?? "")].map((x) => x.charCodeAt(0) - 8320).join("");
      if (n > 0 && n <= 18) c = `0.${"0".repeat(n)}${g[3]}`;
    }
    const v = /^\d+(?:\.\d+)?$/.test(c) ? +c * k : 0;
    return Number.isFinite(v) && v > 0 ? v : 0;
  };

  const flush = () => {
    raf = 0;
    let best: [number, number][] = [],
      br: DOMRect | null = null;
    for (const [r, pts] of buf.values()) {
      pts.sort((a, b) => a[0] - b[0]);
      const d = pts.filter((p, i) => !i || p[0] - pts[i - 1]![0] >= 2);
      for (let st = 0; st < 2 && st < d.length; st++) {
        const m = [d[st]!];
        for (let i = st + 1; i < d.length; i++)
          if (d[i]![1] < m.at(-1)![1]) m.push(d[i]!);
        if (
          m.length >= 2 &&
          (m.length > 2 || m.at(-1)![0] - m[0]![0] >= r.height * 0.15) &&
          m.length > best.length
        ) {
          best = m;
          br = r;
        }
      }
    }
    buf.clear();
    if (!br) return;
    const t = best.slice(0, 48),
      r = [R(br.top), R(br.left), R(br.width), R(br.height)],
      ns = `${r}|${t}`;
    if (ns === sig) return;
    sig = ns;
    msg = { __agAx: 1, r, t };
    try {
      top?.postMessage(msg, "*");
    } catch {}
  };

  P.fillText = function (t: string, x: number, y: number, w?: number) {
    try {
      const v = typeof t === "string" ? pv(t) : 0,
        c = v > 0 ? this.canvas : null;
      if (c && c.height >= 80 && c.width >= 20) {
        let b = buf.get(c);
        if (!b) {
          b = [c.getBoundingClientRect(), []];
          buf.set(c, b);
        }
        const r = b[0];
        if (r.height >= 100 && r.width >= 24) {
          const m = this.getTransform(),
            cx = (m.a * x + m.c * y + m.e) * (r.width / c.width),
            cy = (m.b * x + m.d * y + m.f) * (r.height / c.height);
          if (
            cy >= 0 &&
            cy <= r.height &&
            (r.width <= 180 || cx >= r.width - 140)
          ) {
            b[1].push([cy, v]);
            if (!raf) raf = requestAnimationFrame(flush);
          }
        }
      }
    } catch {}
    return w === undefined
      ? orig.call(this, t, x, y)
      : orig.call(this, t, x, y, w);
  };

  addEventListener("message", (e) => {
    if ((e.data as { __agAxReq?: number } | null)?.__agAxReq === 1 && msg)
      try {
        top?.postMessage(msg, "*");
      } catch {}
  });
})();
