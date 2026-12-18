import type { TradingTerminalAdapter } from "../adapters/types";

export interface ObservedTarget {
  readonly address: string;
  readonly chain: "solana";
}

const PATCH = Symbol.for("ag.hp"),
  EV = ["ag-nav", "popstate", "hashchange"] as const;
type HP = {
  count: number;
  push: History["pushState"];
  rep: History["replaceState"];
};
type HWP = History & { [PATCH]?: HP };

export function resolveObservedTarget(
  ad: TradingTerminalAdapter,
  url: URL,
  doc: Document,
): ObservedTarget | null {
  if (ad.extractTarget) {
    const t = ad.extractTarget(url, doc);
    if (t || (ad.matchesHost(url.hostname) && url.protocol === "https:"))
      return t;
  }
  const m = ad.extractMint(url, doc);
  return m ? { address: m, chain: "solana" } : null;
}

function observe<T>(
  ex: (u: URL) => T,
  ser: (u: string, v: T) => string,
  on: (v: T, u: string) => void,
): () => void {
  const hr = history as HWP;
  let p = hr[PATCH];
  if (!p) {
    p = hr[PATCH] = { count: 0, push: hr.pushState, rep: hr.replaceState };
    const w = <F extends History["pushState"]>(o: F): F =>
      function (this: History, ...a: Parameters<F>) {
        o.apply(this, a);
        dispatchEvent(new Event(EV[0]));
      } as F;
    hr.pushState = w(p.push);
    hr.replaceState = w(p.rep);
  }
  p.count++;
  let last = "",
    lastU = location.href,
    act = true,
    tm: ReturnType<typeof setTimeout> | undefined;
  const emit = () => {
    if (!act) return;
    const u = location.href;
    lastU = u;
    const v = ex(new URL(u)),
      k = ser(u, v);
    if (k !== last) {
      last = k;
      on(v, u);
    }
  };
  const ev = (on: boolean) =>
    EV.map((e) => (on ? addEventListener : removeEventListener)(e, emit));
  ev(true);
  const iv = setInterval(() => location.href !== lastU && emit(), 400),
    ob = new MutationObserver(() => {
      tm ??= setTimeout(() => {
        tm = undefined;
        emit();
      }, 150);
    });
  ob.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "data-mint",
      "data-token-mint",
      "data-token-address",
      "data-chain",
      "href",
    ],
  });
  emit();
  return () => {
    if (!act) return;
    act = false;
    clearTimeout(tm);
    clearInterval(iv);
    ob.disconnect();
    ev(false);
    if (--p.count === 0) {
      hr.pushState = p.push;
      hr.replaceState = p.rep;
      delete hr[PATCH];
    }
  };
}

export const observeTargetNavigation = (
  ad: TradingTerminalAdapter,
  cb: (t: ObservedTarget | null, u: string) => void,
) =>
  observe(
    (u) => resolveObservedTarget(ad, u, document),
    (u, t) => `${u}|${t?.address}`,
    cb,
  );

export const observeSpaNavigation = (
  ad: TradingTerminalAdapter,
  cb: (m: string | null, u: string) => void,
) =>
  observe(
    (u) => ad.extractMint(u, document),
    (u, m) => `${u}|${m}`,
    cb,
  );
