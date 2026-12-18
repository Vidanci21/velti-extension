import type {
  GuardAutoExitEvent,
  GuardFireArmedExitEvent,
  GuardPrepareArmedExitEvent,
  GuardServerEvent,
  GuardSubscribeMessage,
} from "../../../shared-contracts/api-types";
import {
  DEFAULT_MAX_SELL_PROTOCOL_FEE_LAMPORTS,
  type GuardExecution,
  isFeeBreakdown,
  isWalletPreferences,
  MAX_PROTOCOL_TIER_BPS,
  type SignedTxResult,
} from "../shared/messages";
import { signSerializedVersionedTx } from "../wallet/crypto";
import {
  JITO_TIP_ACCOUNTS,
  VELTI_TREASURY_WALLET,
  validateVersionedTxPolicy,
} from "../wallet/txPolicy";
import type { ApiProxy } from "./apiProxy";
import type { ConfirmationStore } from "./confirmationStore";
import { CONFIRM_RETRY_ALARM_NAME, WS_WATCHDOG_ALARM_NAME } from "./constants";
import type { PaperEngine } from "./paperEngine";
import type { PositionStore } from "./positionStore";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { TradeExecutor } from "./tradeExecutor";
import type { BackgroundDependencies, PendingBuild } from "./types";

const EMERGENCY_SLIPPAGE_LADDER = [2000, 2800, 3500] as const;
export class GuardManager {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly positions: PositionStore,
    private readonly api: ApiProxy,
    private readonly confirmations: ConfirmationStore,
    private readonly trades: TradeExecutor,
    private readonly paper?: PaperEngine,
  ) {}

  async onAlarm(name: string): Promise<void> {
    await this.session.ensureHydrated();
    if (this.session.checkAutoLock() || !this.state.keypair) return;
    await this.positions.pruneDust();
    if (name === WS_WATCHDOG_ALARM_NAME && this.state.positions.size > 0)
      this.state.guard.pingOrReconnect?.();
    if (name === WS_WATCHDOG_ALARM_NAME) {
      if (
        this.state.positions.size > 0 &&
        this.deps.getSolPriceUsd?.() === undefined
      ) {
        // The wire price tick is USD-only. Obtain a real SOL quote outside the
        // execution path, including after a cold service-worker wake.
        try {
          const wallet = this.session.identity();
          const balances = await this.api.authenticated((token) =>
            this.deps.api.getBalances(wallet, [], token),
          );
          const native = balances.balances.find((balance) => balance.isNative);
          if (native && Number.isFinite(native.priceUsd) && native.priceUsd > 0)
            this.state.solPriceUsd = native.priceUsd;
          await this.positions.pruneDust();
        } catch {
          /* Missing quotes must not guess a dust value. */
        }
      }
      await this.confirmations.retryConfirmations();
    } else if (name === CONFIRM_RETRY_ALARM_NAME) {
      await this.confirmations.retryConfirmations();
    }
  }

  private async prepareArmedExit(
    event: GuardPrepareArmedExitEvent,
  ): Promise<void> {
    await this.paper?.ensureHydrated();
    if (this.paper?.isEnabled() || this.state.paperGuardMints.has(event.mint))
      return;
    const position = this.state.positions.get(event.mint);
    const keypair = this.session.requireWallet(event.wallet);
    const generation = this.state.generation;
    if (
      !position ||
      position.platform !== event.platform ||
      position.armedExitEnabled === false ||
      this.state.inFlightTxByMint.has(event.mint)
    )
      return;
    const revision = Symbol(event.armId);
    this.state.preparingExits.set(event.mint, revision);
    const preferences = await this.deps.keystore.getPreferences();
    if (
      !isWalletPreferences(preferences) ||
      !isFeeBreakdown(event.feeBreakdown)
    )
      throw new Error("Invalid armed exit fee breakdown");
    const expiresAt = Date.parse(event.expiresAt);
    if (
      !Number.isFinite(expiresAt) ||
      expiresAt <= this.state.now() ||
      expiresAt > this.state.now() + 90_000 ||
      event.sellPct !== 100 ||
      !Number.isInteger(event.slippageBps) ||
      event.slippageBps < 1 ||
      event.slippageBps > (position.emergencySlippageBps ?? 3500)
    )
      throw new Error("Invalid armed exit lifetime or slippage");
    const f = event.feeBreakdown;
    const maxProtocol = BigInt(
      preferences.maxSellProtocolFeeLamports ??
        DEFAULT_MAX_SELL_PROTOCOL_FEE_LAMPORTS,
    );
    const tip = BigInt(position.jitoTipLamports ?? preferences.jitoTipLamports);
    const priority = BigInt(
      position.priorityFeeLamports ?? preferences.priorityFeeLamports,
    );
    if (
      f.appliedTierBps > MAX_PROTOCOL_TIER_BPS ||
      BigInt(f.protocolFeeLamports) > maxProtocol ||
      BigInt(f.jitoTipLamports) > tip
    )
      throw new Error("Armed exit fees exceed approved limits");
    const approvedTip = BigInt(f.jitoTipLamports);
    const protocolFeeRecipients = new Set<string>([VELTI_TREASURY_WALLET]);
    if (
      f.referrerWallet &&
      BigInt(f.referrerFeeLamports) > 0n &&
      BigInt(f.referrerFeeLamports) <= BigInt(f.protocolFeeLamports)
    )
      protocolFeeRecipients.add(f.referrerWallet);
    const tx = validateVersionedTxPolicy({
      unsignedTxBase64: event.unsignedTxBase64,
      expectedFeePayer: event.wallet,
      maxSolOutflowLamports:
        BigInt(f.protocolFeeLamports) + approvedTip + priority,
      maxPriorityFeeLamports: priority,
      maxProtocolFeeLamports: BigInt(f.protocolFeeLamports),
      maxJitoTipLamports: approvedTip,
      maxSwapFundingLamports: 0n,
      protocolFeeRecipients,
      jitoTipRecipients: JITO_TIP_ACCOUNTS,
      allowedSwapFundingDestinations: new Set<string>([event.wallet]),
      requireKnownSystemDestinations: true,
    });
    if (tx.message.recentBlockhash !== event.recentBlockhash)
      throw new Error("Armed exit blockhash mismatch");
    const mode = await this.api.resolveMode();
    this.session.assertSession(generation, keypair);
    if (
      this.state.preparingExits.get(event.mint) !== revision ||
      this.state.positions.get(event.mint) !== position ||
      this.state.inFlightTxByMint.has(event.mint) ||
      expiresAt <= this.state.now()
    )
      return;
    const signedTxBase64 = signSerializedVersionedTx(
      event.unsignedTxBase64,
      keypair,
    );
    const pending: PendingBuild = {
      body: {
        wallet: event.wallet,
        mint: event.mint,
        platform: event.platform,
        side: "sell",
        sellPct: 100,
        slippageBps: event.slippageBps,
      },
      build: {
        requestId: event.armId,
        mint: event.mint,
        platform: event.platform,
        side: "sell",
        unsignedTxBase64: event.unsignedTxBase64,
        recentBlockhash: event.recentBlockhash,
        estimatedOutAmount: "0",
        priceImpactPct: 0,
        feeBreakdown: f,
        mode,
      },
      expiresAt,
    };
    this.state.armedExits.set(event.mint, {
      armId: event.armId,
      signedTxBase64,
      expiresAt,
      slippageBps: event.slippageBps,
      mode,
      confirmation: this.trades.confirmation(pending, ""),
    });
    this.state.preparingExits.delete(event.mint);
  }

  private async liveExit(
    position: GuardSubscribeMessage,
    sellPct: number,
    emergency: boolean,
  ): Promise<SignedTxResult> {
    const keypair = this.session.requireWallet(position.wallet);
    const generation = this.state.generation;
    const preferences = await this.deps.keystore.getPreferences();
    this.session.assertSession(generation, keypair);
    if (!isWalletPreferences(preferences))
      throw new Error("Invalid stored preferences");
    const ladder = emergency
      ? EMERGENCY_SLIPPAGE_LADDER
      : [position.slippageBps ?? preferences.slippageBps];
    let failure: unknown = new Error("Auto-exit failed");
    for (const slippageBps of ladder) {
      this.session.assertSession(generation, keypair);
      if (this.state.positions.get(position.mint) !== position)
        throw new Error("Guard position changed");
      try {
        const build = await this.trades.build({
          wallet: position.wallet,
          mint: position.mint,
          platform: position.platform,
          side: "sell",
          sellPct,
          slippageBps,
          priorityFeeLamports:
            position.priorityFeeLamports ?? preferences.priorityFeeLamports,
          jitoTipLamports:
            position.jitoTipLamports ?? preferences.jitoTipLamports,
          ...(preferences.referralCode
            ? { referralCode: preferences.referralCode }
            : {}),
        });
        this.session.assertSession(generation, keypair);
        if (this.state.positions.get(position.mint) !== position)
          throw new Error("Guard position changed");
        return await this.trades.signPending({
          type: "SIGN_AND_SEND_TX",
          requestId: build.requestId,
          unsignedTxBase64: build.unsignedTxBase64,
        });
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  }

  private async executeExit(
    event: GuardAutoExitEvent | GuardFireArmedExitEvent,
  ): Promise<SignedTxResult> {
    const position = this.state.positions.get(event.mint);
    if (!position || position.platform !== event.platform)
      throw new Error("No matching guard position");
    const armed = this.state.armedExits.get(event.mint);
    return this.trades.withMintExecution(event.mint, async () => {
      const keypair = this.session.requireWallet(event.wallet);
      const generation = this.state.generation;
      let result: SignedTxResult;
      const sellPct = event.type === "FIRE_ARMED_EXIT" ? 100 : event.sellPct;
      if (this.paper) {
        await this.paper.ensureHydrated();
      }
      const paperEnabled = Boolean(this.paper?.isEnabled());
      const paperOriginated = this.state.paperGuardMints.has(event.mint);
      if (paperEnabled || paperOriginated) {
        if (paperEnabled && this.paper?.hasPosition(event.mint)) {
          const paperRes = await this.paper.executeTrade({
            mint: event.mint,
            side: "sell",
            platform: event.platform,
            sellPct,
            slippageBps: position.emergencySlippageBps ?? 1500,
            priorityFeeLamports: position.priorityFeeLamports ?? 0,
            jitoTipLamports: position.jitoTipLamports ?? 0,
            priceUsd: event.currentPriceUsd,
          });
          await this.positions.afterSell(event.mint, sellPct, event.reason);
          return {
            signature: paperRes.signature,
            signedTxBase64: "",
            mode: "mock",
          };
        }
        // Paper mode or paper-originated guard MUST NEVER fall through to real on-chain signing.
        await this.positions.removePosition(event.mint);
        throw new Error(
          paperEnabled
            ? "Paper mode active — no paper position to exit"
            : "Paper guard ignored in live mode",
        );
      }
      if (event.type === "FIRE_ARMED_EXIT") {
        if (
          armed &&
          armed.armId === event.armId &&
          armed.expiresAt > this.state.now()
        ) {
          try {
            result = await this.trades.relaySigned(
              armed.signedTxBase64,
              armed.mode,
              "dual",
              armed.confirmation,
            );
          } catch {
            this.session.assertSession(generation, keypair);
            result = await this.liveExit(position, 100, true);
          }
        } else result = await this.liveExit(position, 100, true);
      } else {
        const preferences = await this.deps.keystore.getPreferences();
        this.session.assertSession(generation, keypair);
        if (!isWalletPreferences(preferences))
          throw new Error("Invalid stored preferences");
        const priority = BigInt(
          position.priorityFeeLamports ?? preferences.priorityFeeLamports,
        );
        const tip = position.jitoTipLamports ?? preferences.jitoTipLamports;
        let valid = false;
        try {
          const timestamp = Date.parse(event.timestamp);
          if (
            !Number.isFinite(timestamp) ||
            timestamp > this.state.now() + 5000 ||
            this.state.now() - timestamp >= 90_000
          )
            throw new Error("Expired auto-exit transaction");
          const maxProtocol = BigInt(
            preferences.maxSellProtocolFeeLamports ??
              DEFAULT_MAX_SELL_PROTOCOL_FEE_LAMPORTS,
          );
          const tipLamports = BigInt(tip);
          let approvedProtocol = maxProtocol;
          let approvedTip = tipLamports;
          const protocolFeeRecipients = new Set<string>([
            VELTI_TREASURY_WALLET,
          ]);
          if (event.feeBreakdown !== undefined) {
            if (!isFeeBreakdown(event.feeBreakdown))
              throw new Error("Invalid auto-exit fee breakdown");
            const f = event.feeBreakdown;
            if (
              f.appliedTierBps > MAX_PROTOCOL_TIER_BPS ||
              BigInt(f.protocolFeeLamports) > maxProtocol ||
              BigInt(f.jitoTipLamports) > tipLamports
            )
              throw new Error("Auto-exit fees exceed approved limits");
            approvedProtocol = BigInt(f.protocolFeeLamports);
            approvedTip = BigInt(f.jitoTipLamports);
            if (
              f.referrerWallet &&
              BigInt(f.referrerFeeLamports) > 0n &&
              BigInt(f.referrerFeeLamports) <= approvedProtocol
            )
              protocolFeeRecipients.add(f.referrerWallet);
          }
          const tx = validateVersionedTxPolicy({
            unsignedTxBase64: event.unsignedTxBase64,
            expectedFeePayer: event.wallet,
            maxSolOutflowLamports: approvedProtocol + approvedTip + priority,
            maxPriorityFeeLamports: priority,
            maxProtocolFeeLamports: approvedProtocol,
            maxJitoTipLamports: approvedTip,
            maxSwapFundingLamports: 0n,
            protocolFeeRecipients,
            jitoTipRecipients: JITO_TIP_ACCOUNTS,
            allowedSwapFundingDestinations: new Set<string>([event.wallet]),
            requireKnownSystemDestinations: true,
          });
          if (tx.message.recentBlockhash !== event.recentBlockhash)
            throw new Error("Auto-exit blockhash mismatch");
          valid = true;
        } catch {
          /* Rebuild only invalid or expired event transactions. */
        }
        if (valid) {
          const mode = await this.api.resolveMode();
          this.session.assertSession(generation, keypair);
          if (this.state.positions.get(event.mint) !== position)
            throw new Error("Guard position changed");
          try {
            result = await this.trades.relaySigned(
              signSerializedVersionedTx(event.unsignedTxBase64, keypair),
              mode,
              tip ? "dual" : "rpc",
            );
          } catch (error) {
            // A fresh event timestamp cannot prove that its blockhash is live.
            // Only a definitive expiry permits rebuilding this direct exit.
            if (
              !(error instanceof Error) ||
              !/blockhash.*(?:not found|expired)|transaction.*expired|block height exceeded/i.test(
                error.message,
              )
            )
              throw error;
            this.session.assertSession(generation, keypair);
            result = await this.liveExit(
              position,
              sellPct,
              event.reason !== "TAKE_PROFIT",
            );
          }
        } else
          result = await this.liveExit(
            position,
            sellPct,
            event.reason !== "TAKE_PROFIT",
          );
      }
      this.session.assertSession(generation, keypair);
      await this.positions.afterSell(event.mint, sellPct, event.reason);
      void this.paper
        ?.recordLiveTrade({
          wallet: event.wallet,
          mint: event.mint,
          side: "sell",
          platform: event.platform,
          sellPct,
          priceUsd: event.currentPriceUsd,
          signature: result.signature,
        })
        .catch(() => undefined);
      return result;
    });
  }

  async onGuardEvent(event: GuardServerEvent): Promise<void> {
    await this.session.ensureHydrated();
    this.session.checkAutoLock();
    if ("wallet" in event && event.wallet !== this.state.sessionWallet) return;
    if ("mint" in event && event.mint && !this.state.positions.has(event.mint))
      return;
    let execution: GuardExecution | undefined;
    if (event.type === "PRICE_TICK") {
      this.state.prices.set(event.mint, event.priceUsd);
      await this.positions.pruneDust();
    }
    if (event.type === "PREPARE_ARMED_EXIT" && this.state.keypair) {
      try {
        await this.prepareArmedExit(event);
      } catch {
        /* A rejected rolling candidate never replaces a valid signature. */
      }
    }
    const exit =
      event.type === "EXECUTE_AUTO_EXIT" || event.type === "FIRE_ARMED_EXIT";
    if (exit) {
      if (this.state.executedAlerts.has(event.alertId)) return;
      this.state.executedAlerts.add(event.alertId);
      if (this.state.executedAlerts.size > 500)
        this.state.executedAlerts.delete(
          this.state.executedAlerts.values().next().value ?? "",
        );
      try {
        const result = await this.executeExit(event);
        execution = {
          status: "signed",
          mode: result.mode,
          signature: result.signature,
        };
      } catch (error) {
        execution = {
          status: this.state.keypair ? "failed" : "locked",
          mode: this.state.backendMode,
          error: error instanceof Error ? error.message : "Auto-exit failed",
        };
      }
    }
    if (exit || event.type === "GUARD_WARNING") {
      this.state.alerts.unshift(event);
      this.state.alerts.splice(50);
      try {
        await this.deps.notify(
          event.type === "GUARD_WARNING"
            ? event.message
            : `${event.reason}: ${execution?.status ?? "failed"}`,
        );
      } catch {
        /* Notification errors must not suppress execution status. */
      }
    }
    await this.deps.broadcast(event, execution);
  }
}
