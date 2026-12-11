import { isWalletPreferences } from "../shared/messages";
import type { WalletPreferences } from "../shared/popupProtocol";
import type { EncryptedVault } from "./crypto";

export type { WalletPreferences };
export const WALLET_STORAGE_KEY = "axiom_guard_encrypted_wallet";
export const PREFERENCES_STORAGE_KEY = "axiom_guard_preferences";
export interface StorageAdapter {
  get(key: string): Promise<unknown>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}
const chromeStorage: StorageAdapter = {
  async get(key) {
    return (await chrome.storage.local.get(key))[key];
  },
  async set(items) {
    await chrome.storage.local.set(items);
  },
  async remove(key) {
    await chrome.storage.local.remove(key);
  },
};
export class Keystore {
  private preferencesQueue: Promise<void> = Promise.resolve();

  constructor(private readonly storage: StorageAdapter = chromeStorage) {}

  private serializePreferences<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.preferencesQueue.then(operation);
    this.preferencesQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  async getWallet(): Promise<EncryptedVault | null> {
    return (
      ((await this.storage.get(WALLET_STORAGE_KEY)) as
        | EncryptedVault
        | undefined) ?? null
    );
  }
  async saveWallet(payload: EncryptedVault): Promise<void> {
    await this.storage.set({ [WALLET_STORAGE_KEY]: payload });
  }
  async deleteWallet(): Promise<void> {
    await this.storage.remove(WALLET_STORAGE_KEY);
  }
  getPreferences(): Promise<WalletPreferences> {
    return this.serializePreferences(() => this.readPreferences());
  }

  private async readPreferences(): Promise<WalletPreferences> {
    const stored = await this.storage.get(PREFERENCES_STORAGE_KEY);
    if (
      stored !== undefined &&
      (typeof stored !== "object" || stored === null || Array.isArray(stored))
    )
      throw new Error("Invalid wallet preferences");
    const retained: Record<string, unknown> = {
      ...(stored as Record<string, unknown> | undefined),
    };
    let migrated = Object.hasOwn(retained, "selectedChain");
    delete retained.selectedChain;
    if (
      typeof retained.customTokens === "object" &&
      retained.customTokens !== null &&
      !Array.isArray(retained.customTokens)
    ) {
      const legacyTokens = retained.customTokens as Record<string, unknown>;
      if (
        !Object.keys(legacyTokens).every((chain) =>
          ["solana", "ethereum", "robinhood"].includes(chain),
        )
      )
        throw new Error("Invalid wallet preferences");
      retained.customTokens =
        legacyTokens.solana === undefined ? [] : legacyTokens.solana;
      migrated = true;
    }
    const preferences = {
      slippageBps: 100,
      priorityFeeLamports: 0,
      jitoTipLamports: 0,
      ...retained,
    };
    if (!isWalletPreferences(preferences))
      throw new Error("Invalid wallet preferences");
    if (migrated)
      await this.storage.set({ [PREFERENCES_STORAGE_KEY]: preferences });
    return preferences;
  }
  savePreferences(preferences: WalletPreferences): Promise<void> {
    return this.serializePreferences(() =>
      this.storage.set({ [PREFERENCES_STORAGE_KEY]: preferences }),
    );
  }
}
