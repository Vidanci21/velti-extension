import type { ConfirmTxRequest } from "../../../shared-contracts/api-types";
import { isPublicKey, record } from "../shared/messages";
import type { ApiProxy } from "./apiProxy";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies } from "./types";

export class ConfirmationStore {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly api: ApiProxy,
  ) {}

  restoreConfirmations(receipts: unknown): void {
    if (!Array.isArray(receipts)) return;
    for (const receipt of receipts) {
      if (
        !record(receipt) ||
        !record(receipt.body) ||
        (receipt.mode !== "mock" && receipt.mode !== "live")
      )
        continue;
      const b = receipt.body;
      if (
        isPublicKey(b.wallet) &&
        isPublicKey(b.mint) &&
        typeof b.txSignature === "string" &&
        b.txSignature.length > 0 &&
        b.txSignature.length <= 88 &&
        (b.side === "buy" || b.side === "sell") &&
        typeof b.platform === "string" &&
        [
          b.grossVolumeUsd,
          b.appliedTierBps,
          b.feeUsd,
          b.referrerFeeUsd ?? 0,
        ].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)
      ) {
        this.state.pendingConfirmations.set(b.txSignature, {
          body: b as unknown as ConfirmTxRequest,
          mode: receipt.mode,
        });
      }
    }
  }

  async persistConfirmations(): Promise<void> {
    const snapshot = [...this.state.pendingConfirmations.values()];
    this.state.receiptPersistence = this.state.receiptPersistence
      .then(async () => {
        await this.deps.saveConfirmations?.(snapshot);
      })
      .catch(() => undefined);
    await this.state.receiptPersistence;
  }

  scheduleConfirmations(): void {
    clearTimeout(this.state.confirmationTimer);
    if (!this.state.keypair || this.state.pendingConfirmations.size === 0)
      return;
    this.state.confirmationTimer = setTimeout(
      () => void this.retryConfirmations(),
      5_000,
    );
    void this.deps.scheduleConfirmationRetry?.(15_000);
  }

  async retryConfirmations(): Promise<void> {
    if (!this.state.keypair) return;
    for (const [signature, pending] of this.state.pendingConfirmations) {
      const wallet = pending.body.wallet;
      try {
        this.session.identity(wallet);
        await this.api.authenticated(
          (token) => this.deps.api.confirmTx(pending.body, token),
          wallet,
        );
        this.state.pendingConfirmations.delete(signature);
      } catch {
        /* Retry ledger confirmation without signing or broadcasting again. */
      }
    }
    await this.persistConfirmations();
    this.scheduleConfirmations();
  }
}
