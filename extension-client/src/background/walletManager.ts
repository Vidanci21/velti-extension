import type { Keypair } from "@solana/web3.js";
import { isWalletPreferences, type RuntimeRequest } from "../shared/messages";
import {
  decryptSecretKey,
  decryptWalletMaterial,
  encryptSecretKey,
  encryptWalletMaterial,
  generateWalletMnemonic,
  importWalletMaterial,
  parsePrivateKeyInput,
  type WalletMaterial,
  zeroize,
  zeroizeKeypair,
} from "../wallet/crypto";
import type { ConfirmationStore } from "./confirmationStore";
import type { PaperEngine } from "./paperEngine";
import type { PositionStore } from "./positionStore";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies, RequestSender } from "./types";

export class WalletManager {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly positions: PositionStore,
    private readonly confirmations: ConfirmationStore,
    private readonly paper?: PaperEngine,
  ) {}

  async getWalletStatus(sender: RequestSender): Promise<unknown> {
    const wallet = await this.deps.keystore.getWallet();
    const unlocked = Boolean(this.state.keypair);
    const hudActive =
      sender.tab?.id !== undefined
        ? unlocked && this.state.activeHudTabId === sender.tab.id
        : unlocked && this.state.activeHudTabId !== null;
    return {
      exists: Boolean(wallet),
      unlocked,
      hudActive,
      activeHudTabId: unlocked ? this.state.activeHudTabId : null,
      autoLockMinutes: this.state.autoLockMinutes,
      autoLockState:
        !unlocked || this.state.autoLockMinutes === 0
          ? "disabled"
          : this.state.positions.size > 0
            ? "paused_active_guards"
            : "armed",
      activeGuardCount: this.state.positions.size,
      unlockedAt: this.state.unlockedAt,
      hasMnemonic:
        wallet !== null && wallet.version !== 1 && wallet.hasMnemonic,
      publicKey:
        this.state.keypair?.publicKey.toBase58() ?? wallet?.publicKey ?? null,
      wsConnected: this.state.guard.isConnected(),
    };
  }

  async deleteWallet(): Promise<void> {
    this.session.lock();
    this.state.positions.clear();
    this.state.paperGuardMints.clear();
    this.state.sessionWallet = undefined;
    this.state.pendingConfirmations.clear();
    await this.state.walletDone;
    await this.deps.keystore.deleteWallet();
    await this.state.guard.clearSubscriptions?.();
    await this.positions.savePositions();
    await this.confirmations.persistConfirmations();
    await this.paper?.clearLiveWalletState();
    return undefined;
  }

  async openWallet(
    message: Extract<RuntimeRequest, { password: string }>,
  ): Promise<unknown> {
    if (this.state.busy) throw new Error("Wallet operation in progress");
    this.state.busy = true;
    this.state.walletDone = new Promise((resolve) => {
      this.state.finishWallet = resolve;
    });
    const generation = this.state.generation;
    let candidate: Keypair | undefined;
    try {
      const wallet = await this.deps.keystore.getWallet();
      if (message.type === "CREATE_WALLET" && wallet)
        throw new Error("Wallet already exists");
      if (message.type === "IMPORT_WALLET" && wallet && !message.overwrite)
        throw new Error("Explicit overwrite confirmation required");
      let material: WalletMaterial;
      if (message.type === "UNLOCK_WALLET") {
        if (!wallet) throw new Error("No local wallet found");
        material = await decryptWalletMaterial(wallet, message.password);
        if (wallet.version === 2) {
          const migrated = await encryptWalletMaterial(
            material,
            message.password,
            {
              allowLegacyPassword: true,
            },
          );
          if (generation !== this.state.generation)
            throw new Error("Wallet session changed");
          await this.deps.keystore.saveWallet(migrated);
        }
        if (
          wallet.version === 1 &&
          wallet.aadBound !== true &&
          message.password.length >= 8
        ) {
          const secret = await decryptSecretKey(wallet, message.password, {
            allowLegacy: true,
          });
          try {
            const migrated = await encryptSecretKey(secret, message.password, {
              allowLegacyPassword: true,
            });
            if (generation !== this.state.generation)
              throw new Error("Wallet session changed");
            await this.deps.keystore.saveWallet(migrated);
          } finally {
            zeroize(secret);
          }
        }
      } else {
        material = await importWalletMaterial(
          message.type === "CREATE_WALLET"
            ? generateWalletMnemonic()
            : message.type === "IMPORT_WALLET"
              ? message.input
              : "",
        );
        const encrypted = await encryptWalletMaterial(
          material,
          message.password,
        );
        if (generation !== this.state.generation)
          throw new Error("Wallet session changed");
        await this.deps.keystore.saveWallet(encrypted);
      }
      candidate = parsePrivateKeyInput(material.solanaSecretBase58);
      const publicKey = candidate.publicKey.toBase58();
      try {
        await this.session.activate(candidate, generation);
      } catch (error) {
        if (this.state.keypair === candidate) this.session.lock();
        throw error;
      }
      candidate = undefined;
      return {
        publicKey,
        ...(message.type === "CREATE_WALLET"
          ? { mnemonic: material.mnemonic }
          : {}),
      };
    } finally {
      if (candidate) zeroizeKeypair(candidate);
      this.state.busy = false;
      this.state.finishWallet?.();
      this.state.walletDone = undefined;
      this.state.finishWallet = undefined;
    }
  }

  async exportWallet(
    message: Extract<RuntimeRequest, { password: string }>,
  ): Promise<unknown> {
    const generation = this.state.generation;
    const wallet = await this.deps.keystore.getWallet();
    if (!wallet) throw new Error("No local wallet found");
    const material = await decryptWalletMaterial(wallet, message.password);
    if (generation !== this.state.generation)
      throw new Error("Wallet session changed");
    const value =
      message.type === "EXPORT_MNEMONIC"
        ? material.mnemonic
        : material.solanaSecretBase58;
    if (!value)
      throw new Error("Requested key material is unavailable in this wallet");
    return value;
  }

  async updatePreferences(
    message: Extract<
      RuntimeRequest,
      {
        type: "ADD_CUSTOM_TOKEN" | "REMOVE_CUSTOM_TOKEN";
      }
    >,
  ): Promise<unknown> {
    const pending = this.state.preferencePersistence
      .catch(() => undefined)
      .then(async () => {
        const preferences = await this.deps.keystore.getPreferences();
        if (!isWalletPreferences(preferences))
          throw new Error("Invalid stored preferences");
        let tokens = [...(preferences.customTokens ?? [])];
        if (message.type === "ADD_CUSTOM_TOKEN") {
          if (!tokens.includes(message.address)) tokens.push(message.address);
          if (tokens.length > 20) throw new Error("At most 20 custom tokens");
        } else {
          tokens = tokens.filter((token) => token !== message.address);
        }
        preferences.customTokens = tokens;
        await this.deps.keystore.savePreferences(preferences);
        return preferences;
      });
    this.state.preferencePersistence = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }
}
