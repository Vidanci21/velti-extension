import type {
  GuardExitTriggerReason,
  GuardSubscribeMessage,
} from "../../../shared-contracts/api-types";
import {
  isGuardSubscription,
  isWalletPreferences,
  type RuntimeRequest,
} from "../shared/messages";
import type { PaperEngine } from "./paperEngine";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies } from "./types";

export class PositionStore {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly paper?: PaperEngine,
  ) {}

  restorePositions(saved: unknown, wallet: string): void {
    this.state.positions.clear();
    if (Array.isArray(saved)) {
      for (const value of saved) {
        if (isGuardSubscription(value) && value.wallet === wallet)
          this.state.positions.set(value.mint, value);
      }
    }
  }

  startGuards(): void {
    if (this.state.positions.size > 0 && this.state.keypair) {
      for (const position of this.state.positions.values())
        this.state.guard.subscribe(position);
      this.state.guard.start();
      void this.deps.scheduleWatchdog?.();
    } else {
      void this.deps.clearWatchdog?.();
    }
    this.session.scheduleLock();
  }

  async savePositions(): Promise<void> {
    const snapshot = [...this.state.positions.values()];
    this.state.positionPersistence = this.state.positionPersistence
      .catch(() => undefined)
      .then(() => this.deps.saveSubscriptions(snapshot));
    await this.state.positionPersistence;
  }

  async removePosition(mint: string): Promise<void> {
    const position = this.state.positions.get(mint);
    this.state.paperGuardMints.delete(mint);
    if (!position) return;
    this.state.positions.delete(mint);
    this.state.armedExits.delete(mint);
    this.state.preparingExits.delete(mint);
    this.state.prices.delete(mint);
    this.state.guard.unsubscribe({
      type: "UNSUBSCRIBE_POSITION",
      wallet: position.wallet,
      mint,
    });
    if (this.state.positions.size === 0) {
      this.state.guard.stop();
      void this.deps.clearWatchdog?.();
      this.session.touchActivity();
    }
    await this.savePositions();
    await this.state.sessionPersistence;
  }

  async clearPaperPositions(): Promise<void> {
    const mints = [...this.state.paperGuardMints];
    for (const mint of mints) {
      await this.removePosition(mint);
    }
    this.state.paperGuardMints.clear();
  }

  async afterSell(
    mint: string,
    sellPct: number,
    reason?: GuardExitTriggerReason,
  ): Promise<void> {
    if (sellPct >= 100) return this.removePosition(mint);
    this.state.armedExits.delete(mint);
    const position = this.state.positions.get(mint);
    if (!position) return;
    // An old token quantity must not be used by the next rolling signature.
    if (reason === "TAKE_PROFIT") {
      // Preserve backend's one-shot tpTriggered latch by not re-sending SUBSCRIBE_POSITION.
      const {
        positionTokens: _positionTokens,
        takeProfitPct: _takeProfitPct,
        ...updated
      } = position;
      this.state.positions.set(mint, updated);
      await this.state.guard.restoreSubscriptions?.([
        ...this.state.positions.values(),
      ]);
      await this.savePositions();
      return;
    }
    const updated: GuardSubscribeMessage = {
      ...position,
      positionTokens: undefined,
    };
    this.state.positions.set(mint, updated);
    this.state.guard.subscribe(updated);
    await this.savePositions();
  }

  async pruneDust(): Promise<void> {
    if (!this.state.keypair) return;
    const solPriceUsd = this.deps.getSolPriceUsd?.() ?? this.state.solPriceUsd;
    for (const [mint, position] of this.state.positions) {
      if (this.state.inFlightTxByMint.has(mint)) continue;
      const tokens = Number(position.positionTokens);
      const price = this.state.prices.get(mint);
      if (
        !Number.isFinite(tokens) ||
        tokens <= 0 ||
        price === undefined ||
        !Number.isFinite(price) ||
        price <= 0
      )
        continue;
      const valueUsd = tokens * price;
      if (
        Number.isFinite(valueUsd) &&
        (valueUsd < 1 ||
          (solPriceUsd !== undefined &&
            Number.isFinite(solPriceUsd) &&
            solPriceUsd > 0 &&
            valueUsd / solPriceUsd < 0.005))
      ) {
        await this.removePosition(mint);
      }
    }
  }

  async subscribe(
    message: Extract<RuntimeRequest, { type: "SUBSCRIBE_GUARD" }>,
  ): Promise<void> {
    const keypair = this.session.requireWallet(message.subscription.wallet);
    const generation = this.state.generation;
    await this.paper?.ensureHydrated();
    const isPaper = Boolean(this.paper?.isEnabled());
    const preferences = await this.deps.keystore.getPreferences();
    this.session.assertSession(generation, keypair);
    if (!isWalletPreferences(preferences))
      throw new Error("Invalid stored preferences");
    const subscription: GuardSubscribeMessage = {
      ...message.subscription,
      ...(isPaper ? { armedExitEnabled: false } : {}),
      ...(message.subscription.priorityFeeLamports === undefined &&
      preferences.priorityFeeLamports > 0
        ? { priorityFeeLamports: preferences.priorityFeeLamports }
        : {}),
      ...(message.subscription.jitoTipLamports === undefined &&
      preferences.jitoTipLamports > 0
        ? { jitoTipLamports: preferences.jitoTipLamports }
        : {}),
    };
    if (isPaper) this.state.paperGuardMints.add(subscription.mint);
    else this.state.paperGuardMints.delete(subscription.mint);
    this.state.armedExits.delete(subscription.mint);
    this.state.preparingExits.delete(subscription.mint);
    this.state.positions.set(subscription.mint, subscription);
    await this.savePositions();
    this.session.assertSession(generation, keypair);
    this.state.guard.subscribe(subscription);
    this.state.guard.start();
    void this.deps.scheduleWatchdog?.();
    this.session.scheduleLock();
    return undefined;
  }

  async unsubscribe(
    message: Extract<RuntimeRequest, { type: "UNSUBSCRIBE_GUARD" }>,
  ): Promise<void> {
    const keypair = this.session.requireWallet(message.subscription.wallet);
    const generation = this.state.generation;
    await this.removePosition(message.subscription.mint);
    this.session.assertSession(generation, keypair);
    return undefined;
  }

  async updateLevels(
    message: Extract<RuntimeRequest, { type: "UPDATE_GUARD_LEVELS" }>,
  ): Promise<void> {
    const update = message.subscription;
    this.session.requireWallet(update.wallet);
    const position = this.state.positions.get(update.mint);
    if (!position) throw new Error("No matching guard position");
    const { type: _type, ...levels } = update;
    const updated = {
      ...position,
      ...levels,
      takeProfitPct:
        update.takeProfitPct === null
          ? undefined
          : (update.takeProfitPct ?? position.takeProfitPct),
      stopLossPriceUsd:
        update.stopLossPriceUsd === null
          ? undefined
          : (update.stopLossPriceUsd ?? position.stopLossPriceUsd),
    };
    this.state.positions.set(update.mint, updated);
    this.state.armedExits.delete(update.mint);
    this.state.preparingExits.delete(update.mint);
    this.state.guard.updateLevels?.(update);
    await this.savePositions();
    return undefined;
  }
}
