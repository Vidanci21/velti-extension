import {
  TRADING_PLATFORMS,
  type TradingPlatform,
} from "../../../../shared-contracts/api-types";

export type OdometerTempo = "fast" | "bam-bam" | "cinema";
export type VeltiLanguage = "EN" | "RU";

export interface VeltiUiSettings {
  readonly odometerTempo: OdometerTempo;
  readonly soundEffects: boolean;
  readonly language: VeltiLanguage;
  readonly quickBuyPresets: readonly [number, number, number];
  readonly enabledTerminals: Readonly<Record<TradingPlatform, boolean>>;
}

const STORAGE_KEY = "velti_ui_settings_v1";

export function createDefaultEnabledTerminals(): Readonly<
  Record<TradingPlatform, boolean>
> {
  const map = {} as Record<TradingPlatform, boolean>;
  for (const platform of TRADING_PLATFORMS) {
    map[platform] = true;
  }
  return map;
}

export const DEFAULT_VELTI_UI_SETTINGS: VeltiUiSettings = {
  odometerTempo: "bam-bam",
  soundEffects: true,
  language: "EN",
  quickBuyPresets: [0.5, 1, 2],
  enabledTerminals: createDefaultEnabledTerminals(),
};

function sanitizeSettings(raw: unknown): VeltiUiSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_VELTI_UI_SETTINGS;
  const obj = raw as Record<string, unknown>;

  const tempo =
    obj.odometerTempo === "fast" ||
    obj.odometerTempo === "bam-bam" ||
    obj.odometerTempo === "cinema"
      ? obj.odometerTempo
      : DEFAULT_VELTI_UI_SETTINGS.odometerTempo;

  const soundEffects =
    typeof obj.soundEffects === "boolean"
      ? obj.soundEffects
      : DEFAULT_VELTI_UI_SETTINGS.soundEffects;

  const language: VeltiLanguage = obj.language === "RU" ? "RU" : "EN";

  let quickBuyPresets: readonly [number, number, number] =
    DEFAULT_VELTI_UI_SETTINGS.quickBuyPresets;
  if (
    Array.isArray(obj.quickBuyPresets) &&
    obj.quickBuyPresets.length === 3 &&
    obj.quickBuyPresets.every(
      (n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1000,
    )
  ) {
    quickBuyPresets = [
      Number(obj.quickBuyPresets[0]),
      Number(obj.quickBuyPresets[1]),
      Number(obj.quickBuyPresets[2]),
    ];
  }

  const enabledTerminals = { ...createDefaultEnabledTerminals() };
  if (obj.enabledTerminals && typeof obj.enabledTerminals === "object") {
    const rawMap = obj.enabledTerminals as Record<string, unknown>;
    for (const platform of TRADING_PLATFORMS) {
      if (typeof rawMap[platform] === "boolean") {
        enabledTerminals[platform] = rawMap[platform];
      }
    }
  }

  return {
    odometerTempo: tempo,
    soundEffects,
    language,
    quickBuyPresets,
    enabledTerminals,
  };
}

export function loadVeltiUiSettingsSync(): VeltiUiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VELTI_UI_SETTINGS;
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_VELTI_UI_SETTINGS;
  }
}

export async function loadVeltiUiSettings(): Promise<VeltiUiSettings> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
      const result = await chrome.storage.local.get(STORAGE_KEY);
      if (result && STORAGE_KEY in result) {
        return sanitizeSettings(result[STORAGE_KEY]);
      }
    }
  } catch {}
  return loadVeltiUiSettingsSync();
}

export async function saveVeltiUiSettings(
  next: VeltiUiSettings,
): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local?.set) {
      await chrome.storage.local.set({ [STORAGE_KEY]: next });
    }
  } catch {}
}
