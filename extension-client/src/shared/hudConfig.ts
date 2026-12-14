export const HUD_LAYOUT_KEY = "velti_hud_layout_v1";
export const HUD_SETTINGS_KEY = "velti_hud_settings_v1";
export const HUD_MIN_WIDTH = 320;
export const HUD_DEFAULT_WIDTH = 380;
export const HUD_MAX_WIDTH = 520;

export type HudPriorityFee = "fast" | "turbo" | "ultra";
export type HudGasTier = "low" | "fast" | "max";

export interface HudLayoutState {
  readonly x: number | null;
  readonly y: number | null;
  readonly width: number;
  readonly pinned: boolean;
  readonly minimized: boolean;
  readonly resetNonce?: number;
}

export interface HudTradeSettings {
  readonly buyPresets: readonly [number, number, number, number];
  readonly sellPresets: readonly [number, number, number, number];
  readonly slippagePct: number;
  readonly priorityFee: HudPriorityFee;
  readonly gas: HudGasTier;
  readonly mevProtect: boolean;
  readonly autoRetry: boolean;
  readonly instantSell: boolean;
  readonly antiRugEnabled: boolean;
}

export const DEFAULT_HUD_LAYOUT: HudLayoutState = {
  x: null,
  y: null,
  width: HUD_DEFAULT_WIDTH,
  pinned: false,
  minimized: false,
};

export const DEFAULT_HUD_SETTINGS: HudTradeSettings = {
  buyPresets: [0.01, 0.1, 1, 10],
  sellPresets: [10, 25, 50, 100],
  slippagePct: 2.5,
  priorityFee: "turbo",
  gas: "fast",
  mevProtect: true,
  autoRetry: true,
  instantSell: true,
  antiRugEnabled: true,
};

const M = Math,
  F = Number.isFinite,
  B = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d),
  N = (v: unknown): v is number => typeof v === "number" && F(v),
  O = (v: unknown) =>
    v && typeof v === "object" ? (v as Record<string, unknown>) : null;

export const clampHudWidth = (w: number): number =>
  M.min(
    HUD_MAX_WIDTH,
    M.max(HUD_MIN_WIDTH, M.round(F(w) ? w : HUD_DEFAULT_WIDTH)),
  );

export const sanitizeHudLayout = (raw: unknown): HudLayoutState => {
  const o = O(raw);
  if (!o) return DEFAULT_HUD_LAYOUT;
  return {
    x: N(o.x) ? M.round(o.x) : null,
    y: N(o.y) ? M.round(o.y) : null,
    width: clampHudWidth(N(o.width) ? o.width : HUD_DEFAULT_WIDTH),
    pinned: B(o.pinned, false),
    minimized: B(o.minimized, false),
    ...(N(o.resetNonce) ? { resetNonce: o.resetNonce } : {}),
  };
};

const q4 = (
  v: unknown,
  fb: readonly [number, number, number, number],
  lo: number,
  hi: number,
): readonly [number, number, number, number] => {
  if (!Array.isArray(v) || v.length !== 4) return fb;
  const a = v.map(Number);
  return a.every((n) => F(n) && n >= lo && n <= hi)
    ? (a as unknown as readonly [number, number, number, number])
    : fb;
};

export const sanitizeHudSettings = (raw: unknown): HudTradeSettings => {
  const o = O(raw),
    d = DEFAULT_HUD_SETTINGS;
  if (!o) return d;
  const sl = Number(o.slippagePct);
  const pf = o.priorityFee;
  const gs = o.gas;
  return {
    buyPresets: q4(o.buyPresets, d.buyPresets, 1e-4, 1e3),
    sellPresets: q4(o.sellPresets, d.sellPresets, 1, 100),
    slippagePct:
      F(sl) && sl >= 0.1 && sl <= 99 ? M.round(sl * 100) / 100 : d.slippagePct,
    priorityFee:
      pf === "fast" || pf === "turbo" || pf === "ultra" ? pf : d.priorityFee,
    gas: gs === "low" || gs === "fast" || gs === "max" ? gs : d.gas,
    mevProtect: B(o.mevProtect, d.mevProtect),
    autoRetry: B(o.autoRetry, d.autoRetry),
    instantSell: B(o.instantSell, d.instantSell),
    antiRugEnabled: B(o.antiRugEnabled, d.antiRugEnabled),
  };
};

export const slippagePctToBps = (p: number) =>
  M.min(5000, M.max(10, M.round(p * 100)));
export const priorityFeeToLamports = (t: HudPriorityFee) =>
  t === "fast" ? 5e4 : t === "ultra" ? 5e5 : 15e4;

const cs = () => (typeof chrome < "u" ? chrome.storage?.local : undefined);
const rd = async <T>(k: string, f: (v: unknown) => T): Promise<T> => {
  try {
    const r = await cs()?.get(k);
    if (r && k in r) return f(r[k]);
  } catch {}
  try {
    const s = localStorage.getItem(k);
    if (s) return f(JSON.parse(s));
  } catch {}
  return f(null);
};
const wr = async <T>(k: string, v: T) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
  try {
    await cs()?.set({ [k]: v });
  } catch {}
};

export const loadHudLayout = () => rd(HUD_LAYOUT_KEY, sanitizeHudLayout);
export const saveHudLayout = (n: HudLayoutState) =>
  wr(HUD_LAYOUT_KEY, sanitizeHudLayout(n));
export const loadHudSettings = () => rd(HUD_SETTINGS_KEY, sanitizeHudSettings);
export const saveHudSettings = (n: HudTradeSettings) =>
  wr(HUD_SETTINGS_KEY, sanitizeHudSettings(n));
