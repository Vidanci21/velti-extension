import { Keypair } from "@solana/web3.js";
import { Buffer } from "buffer";
import { isPublicKey, isWalletPreferences, record } from "../shared/messages";
import { zeroize, zeroizeKeypair } from "../wallet/crypto";
import { HARD_AUTO_LOCK_CEILING_MS } from "./constants";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies, WorkerSession } from "./types";

interface SessionLifecycle {
  restorePositions(saved: unknown, wallet: string): void;
  restoreConfirmations(receipts: unknown): void;
  startGuards(): void;
  scheduleConfirmations(): void;
}

export class SessionManager {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly lifecycle: SessionLifecycle,
  ) {}

  requireWallet(wallet?: string): Keypair {
    if (!this.state.keypair)
      throw new Error("Wallet is locked. Unlock in Velti popup first.");
    if (
      wallet !== undefined &&
      wallet !== this.state.keypair.publicKey.toBase58()
    )
      throw new Error("Wallet mismatch");
    return this.state.keypair;
  }

  assertSession(generation: number, keypair: Keypair): void {
    if (generation !== this.state.generation || keypair !== this.state.keypair)
      throw new Error("Wallet session changed");
  }

  broadcastSession(): Promise<void> {
    const unlocked = Boolean(this.state.keypair);
    return Promise.resolve(
      this.deps.broadcastSessionState?.({
        unlocked,
        activeHudTabId: unlocked ? this.state.activeHudTabId : null,
      }),
    ).catch(() => undefined);
  }

  persistSession(): Promise<void> {
    let session: WorkerSession | null = null;
    if (this.state.keypair && this.state.unlockedAt !== null) {
      const secretBuf = Buffer.from(this.state.keypair.secretKey);
      const secretKeyBase64 = secretBuf.toString("base64");
      secretBuf.fill(0);
      session = {
        secretKeyBase64,
        unlockedAt: this.state.unlockedAt,
        lastActivityAt: this.state.lastActivityAt,
        activeHudTabId: this.state.activeHudTabId,
        autoLockMinutes: this.state.autoLockMinutes,
      };
    }
    this.state.sessionPersistence = this.state.sessionPersistence
      .catch(() => undefined)
      .then(() => this.deps.saveSession?.(session));
    return this.state.sessionPersistence;
  }

  scheduleLock(): void {
    if (this.state.unlockedAt === null) return;
    const hardRemaining =
      HARD_AUTO_LOCK_CEILING_MS - (this.state.now() - this.state.unlockedAt);
    const remaining =
      this.state.autoLockMinutes > 0 && this.state.positions.size === 0
        ? Math.min(
            hardRemaining,
            this.state.autoLockMinutes * 60_000 -
              (this.state.now() - this.state.lastActivityAt),
          )
        : hardRemaining;
    void this.deps.scheduleAutoLock?.(Math.max(1, remaining));
  }

  touchActivity(): void {
    if (!this.state.keypair) return;
    this.state.lastActivityAt = this.state.now();
    this.scheduleLock();
    void this.persistSession().catch(() => undefined);
  }

  checkAutoLock(): boolean {
    // Also runs during hydration, before constructing a signing keypair.
    if (this.state.unlockedAt === null) return false;
    if (
      this.state.now() - this.state.unlockedAt >= HARD_AUTO_LOCK_CEILING_MS ||
      (this.state.positions.size === 0 &&
        this.state.autoLockMinutes > 0 &&
        this.state.now() - this.state.lastActivityAt >=
          this.state.autoLockMinutes * 60_000)
    ) {
      this.lock();
      return true;
    }
    this.scheduleLock();
    return false;
  }

  ensureHydrated(): Promise<void> {
    this.state.hydration ??= this.hydrate();
    return this.state.hydration;
  }

  private async hydrate(): Promise<void> {
    try {
      const [session, positions, receipts] = await Promise.all([
        this.deps.loadSession?.(),
        this.deps.loadSubscriptions(),
        this.deps.loadConfirmations?.(),
      ]);
      this.lifecycle.restoreConfirmations(receipts);
      if (!record(session)) return;
      if (
        typeof session.secretKeyBase64 !== "string" ||
        !/^[A-Za-z0-9+/]{86}==$/.test(session.secretKeyBase64) ||
        typeof session.unlockedAt !== "number" ||
        !Number.isFinite(session.unlockedAt) ||
        session.unlockedAt < 0 ||
        session.unlockedAt > this.state.now() ||
        typeof session.lastActivityAt !== "number" ||
        !Number.isFinite(session.lastActivityAt) ||
        session.lastActivityAt < session.unlockedAt ||
        session.lastActivityAt > this.state.now() ||
        typeof session.autoLockMinutes !== "number" ||
        !Number.isSafeInteger(session.autoLockMinutes) ||
        session.autoLockMinutes < 0 ||
        session.autoLockMinutes > 1440 ||
        !(
          session.activeHudTabId === null ||
          (typeof session.activeHudTabId === "number" &&
            Number.isSafeInteger(session.activeHudTabId) &&
            session.activeHudTabId >= 0)
        )
      )
        throw new Error("Invalid saved session");
      const vault = await this.deps.keystore.getWallet();
      if (!vault || !isPublicKey(vault.publicKey))
        throw new Error("Missing local vault");
      this.lifecycle.restorePositions(positions, vault.publicKey);
      this.state.unlockedAt = session.unlockedAt;
      this.state.lastActivityAt = session.lastActivityAt;
      this.state.autoLockMinutes = session.autoLockMinutes;
      if (this.checkAutoLock()) {
        await this.state.sessionPersistence;
        return;
      }
      const secret = Buffer.from(session.secretKeyBase64, "base64");
      let restored: Keypair | undefined;
      try {
        restored = Keypair.fromSecretKey(Uint8Array.from(secret));
        if (restored.publicKey.toBase58() !== vault.publicKey)
          throw new Error("Saved session wallet mismatch");
        this.state.keypair = restored;
        restored = undefined;
      } finally {
        zeroize(secret);
        if (restored) zeroizeKeypair(restored);
      }
      this.state.sessionWallet = this.identity();
      this.state.activeHudTabId = session.activeHudTabId;
      this.lifecycle.startGuards();
      this.lifecycle.scheduleConfirmations();
    } catch {
      this.lock();
      await this.state.sessionPersistence.catch(() => undefined);
    }
  }

  async onIdleStateChanged(state: string): Promise<void> {
    await this.ensureHydrated();
    if (state === "locked") {
      this.lock();
      await this.state.sessionPersistence;
    } else this.checkAutoLock();
  }

  async onTabRemoved(tabId: number): Promise<void> {
    await this.ensureHydrated();
    this.checkAutoLock();
    if (this.state.activeHudTabId === tabId) {
      this.state.activeHudTabId = null;
      await this.persistSession();
    }
  }

  async onTabNavigatedAway(tabId: number): Promise<void> {
    await this.onTabRemoved(tabId);
    await this.broadcastSession();
  }

  lock(broadcast = true): void {
    this.state.generation++;
    if (this.state.keypair) zeroizeKeypair(this.state.keypair);
    this.state.keypair = null;
    this.state.activeHudTabId = null;
    this.state.lastActivityAt = 0;
    this.state.unlockedAt = null;
    this.state.armedExits.clear();
    this.state.preparingExits.clear();
    this.state.inFlightTxByMint.clear();
    this.state.prices.clear();
    this.state.solPriceUsd = undefined;
    void this.persistSession().catch(() => undefined);
    this.state.pendingSolTransfers.clear();
    this.state.tokens.clear();
    this.state.authPending.clear();
    clearTimeout(this.state.refreshTimer);
    clearTimeout(this.state.confirmationTimer);
    this.state.guard.stop();
    this.state.pendingBuilds.clear();
    this.state.executedAlerts.clear();
    void this.deps.clearAutoLock?.();
    void this.deps.clearWatchdog?.();
    if (broadcast) void this.broadcastSession();
  }

  identity(wallet?: string): string {
    return this.requireWallet(wallet).publicKey.toBase58();
  }

  assertIdentity(generation: number, wallet: string): void {
    if (generation !== this.state.generation)
      throw new Error("Wallet session changed");
    this.identity(wallet);
  }

  async activate(keypair: Keypair, generation: number): Promise<void> {
    if (generation !== this.state.generation) {
      if (keypair) zeroizeKeypair(keypair);
      throw new Error("Wallet session changed");
    }
    this.lock(false);
    generation = this.state.generation;
    clearTimeout(this.state.refreshTimer);
    this.state.keypair = keypair;
    this.state.sessionWallet = keypair?.publicKey.toBase58();
    this.state.tokens.clear();
    this.state.authPending.clear();
    this.state.guard.stop();
    this.state.positions.clear();
    this.state.pendingBuilds.clear();
    this.state.pendingSolTransfers.clear();
    const saved = await this.deps.loadSubscriptions();
    this.assertSession(generation, keypair);
    this.lifecycle.restorePositions(saved, this.identity());
    const receipts = await this.deps.loadConfirmations?.();
    this.assertSession(generation, keypair);
    this.lifecycle.restoreConfirmations(receipts);
    const preferences = await this.deps.keystore.getPreferences();
    this.assertSession(generation, keypair);
    if (!isWalletPreferences(preferences))
      throw new Error("Invalid stored preferences");
    this.state.autoLockMinutes = preferences.autoLockMinutes ?? 15;
    this.state.unlockedAt = this.state.now();
    this.state.lastActivityAt = this.state.now();
    this.state.activeHudTabId =
      (await this.deps.getActiveSupportedTabId?.()) ?? null;
    this.assertSession(generation, keypair);
    await this.persistSession();
    this.assertSession(generation, keypair);
    this.lifecycle.startGuards();
    this.lifecycle.scheduleConfirmations();
    void this.broadcastSession();
  }
}
