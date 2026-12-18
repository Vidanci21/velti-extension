import type {
  BuildTxRequest,
  BuildTxResponse,
  ConfirmTxRequest,
} from "../../../shared-contracts/api-types";
import { isBuildTxResponse } from "../shared/apiClient";
import {
  DEFAULT_MAX_SELL_PROTOCOL_FEE_LAMPORTS,
  isWalletPreferences,
  MAX_PROTOCOL_TIER_BPS,
  type RuntimeRequest,
  type SignedTxResult,
} from "../shared/messages";
import {
  extractFirstSignatureBase58,
  signSerializedVersionedTx,
} from "../wallet/crypto";
import {
  deriveWsolAta,
  JITO_TIP_ACCOUNTS,
  VELTI_TREASURY_WALLET,
  validateVersionedTxPolicy,
} from "../wallet/txPolicy";
import type { ApiProxy } from "./apiProxy";
import type { ConfirmationStore } from "./confirmationStore";
import type { PaperEngine } from "./paperEngine";
import type { PositionStore } from "./positionStore";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies, PendingBuild } from "./types";

export class TradeExecutor {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly api: ApiProxy,
    private readonly positions: PositionStore,
    private readonly confirmations: ConfirmationStore,
    private readonly paper?: PaperEngine,
  ) {}

  async build(body: BuildTxRequest): Promise<BuildTxResponse> {
    this.session.requireWallet(body.wallet);
    const build = await this.api.authenticated((token) =>
      this.deps.api.buildTx(body, token),
    );
    if (
      !isBuildTxResponse(build) ||
      build.mint !== body.mint ||
      build.side !== body.side ||
      build.platform !== body.platform
    )
      throw new Error("Invalid transaction build response");
    this.state.backendMode = build.mode;
    this.state.modeKnown = true;
    for (const [id, p] of this.state.pendingBuilds)
      if (p.expiresAt <= this.state.now()) this.state.pendingBuilds.delete(id);
    if (this.state.pendingBuilds.size >= 100)
      this.state.pendingBuilds.delete(
        this.state.pendingBuilds.keys().next().value ?? "",
      );
    this.state.pendingBuilds.set(build.requestId, {
      body: { ...body },
      build,
      expiresAt: this.state.now() + 90_000,
    });
    return build;
  }

  confirmation(p: PendingBuild, signature: string): ConfirmTxRequest {
    const f = p.build.feeBreakdown;
    const protocol = BigInt(f.protocolFeeLamports);
    return {
      wallet: p.body.wallet,
      txSignature: signature,
      mint: p.body.mint,
      side: p.body.side,
      platform: p.body.platform,
      grossVolumeUsd: f.grossVolumeUsd,
      appliedTierBps: f.appliedTierBps,
      feeUsd: f.protocolFeeUsd,
      referrerFeeUsd:
        protocol === 0n
          ? 0
          : (f.protocolFeeUsd * Number(BigInt(f.referrerFeeLamports))) /
            Number(protocol),
    };
  }

  async sign(
    message: Extract<RuntimeRequest, { type: "SIGN_AND_SEND_TX" }>,
  ): Promise<SignedTxResult> {
    const pending = this.state.pendingBuilds.get(message.requestId);
    if (!pending)
      throw new Error("Transaction does not match a fresh trusted build");
    return this.withMintExecution(pending.body.mint, async () => {
      const keypair = this.session.requireWallet();
      const generation = this.state.generation;
      const result = await this.signPending(message);
      this.session.assertSession(generation, keypair);
      if (pending.body.side === "sell")
        await this.positions.afterSell(
          pending.body.mint,
          pending.body.sellPct ?? 0,
        );
      const fb = pending.build.feeBreakdown;
      await this.paper?.recordLiveTrade({
        wallet: pending.body.wallet,
        mint: pending.body.mint,
        side: pending.body.side,
        platform: pending.body.platform,
        amountSol: pending.body.amountSol,
        sellPct: pending.body.sellPct,
        grossVolumeUsd: fb.grossVolumeUsd,
        appliedTierBps: fb.appliedTierBps,
        feeUsd: fb.protocolFeeUsd,
        savedUsd: fb.savedVsPlatformUsd,
        signature: result.signature,
      });
      return result;
    });
  }

  async withMintExecution<T>(
    mint: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    if (this.state.inFlightTxByMint.has(mint))
      throw new Error("Transaction already in progress for mint");
    const owner = Symbol(mint);
    this.state.inFlightTxByMint.set(mint, owner);
    // Any trade invalidates pre-signed amounts, including partial/manual sells.
    this.state.armedExits.delete(mint);
    this.state.preparingExits.delete(mint);
    try {
      return await operation();
    } finally {
      if (this.state.inFlightTxByMint.get(mint) === owner)
        this.state.inFlightTxByMint.delete(mint);
    }
  }

  async signPending(
    message: Extract<RuntimeRequest, { type: "SIGN_AND_SEND_TX" }>,
  ): Promise<SignedTxResult> {
    const keypair = this.session.requireWallet();
    const generation = this.state.generation;
    const pending = this.state.pendingBuilds.get(message.requestId);
    if (
      !pending ||
      pending.expiresAt <= this.state.now() ||
      pending.build.unsignedTxBase64 !== message.unsignedTxBase64
    )
      throw new Error("Transaction does not match a fresh trusted build");
    this.session.requireWallet(pending.body.wallet);
    if (message.mode !== undefined && message.mode !== pending.build.mode)
      throw new Error("Backend mode mismatch");
    const confirm = this.confirmation(pending, "");
    for (const field of [
      "mint",
      "side",
      "platform",
      "grossVolumeUsd",
      "appliedTierBps",
      "feeUsd",
      "referrerFeeUsd",
    ] as const) {
      if (message[field] !== undefined && message[field] !== confirm[field])
        throw new Error("Trade metadata mismatch");
    }
    const f = pending.build.feeBreakdown;
    const amountLamports = BigInt(
      Math.ceil((pending.body.amountSol ?? 0) * 1e9),
    );
    const preferences = await this.deps.keystore.getPreferences();
    if (!isWalletPreferences(preferences))
      throw new Error("Invalid stored preferences");
    const maximumProtocolFee =
      pending.body.side === "buy"
        ? (amountLamports * BigInt(MAX_PROTOCOL_TIER_BPS) + 9999n) / 10000n
        : BigInt(
            preferences.maxSellProtocolFeeLamports ??
              DEFAULT_MAX_SELL_PROTOCOL_FEE_LAMPORTS,
          );
    if (f.appliedTierBps > MAX_PROTOCOL_TIER_BPS)
      throw new Error(
        `Protocol fee tier (${f.appliedTierBps} bps) exceeds local safety limit (${MAX_PROTOCOL_TIER_BPS} bps).`,
      );
    if (BigInt(f.protocolFeeLamports) > maximumProtocolFee)
      throw new Error(
        pending.body.side === "sell"
          ? "Protocol fee exceeds local safety limit. Increase the sell fee limit in the popup if intended."
          : "Protocol fee exceeds local safety limit.",
      );
    if (BigInt(f.jitoTipLamports) !== BigInt(pending.body.jitoTipLamports ?? 0))
      throw new Error("Jito tip differs from approved request");
    let cap =
      BigInt(Math.ceil((pending.body.amountSol ?? 0) * 1e9)) +
      BigInt(f.protocolFeeLamports) +
      BigInt(f.jitoTipLamports) +
      BigInt(pending.body.priorityFeeLamports ?? 0);
    if (message.maxSolOutflowLamports !== undefined) {
      const callerCap = BigInt(message.maxSolOutflowLamports);
      if (callerCap < cap) cap = callerCap;
    }
    const protocolFeeRecipients = new Set<string>([VELTI_TREASURY_WALLET]);
    if (
      f.referrerWallet &&
      BigInt(f.referrerFeeLamports) > 0n &&
      BigInt(f.referrerFeeLamports) <= BigInt(f.protocolFeeLamports)
    )
      protocolFeeRecipients.add(f.referrerWallet);
    const allowedSwapFundingDestinations =
      pending.body.side === "buy"
        ? new Set<string>([
            deriveWsolAta(pending.body.wallet),
            pending.body.wallet,
          ])
        : new Set<string>([pending.body.wallet]);
    validateVersionedTxPolicy({
      unsignedTxBase64: message.unsignedTxBase64,
      expectedFeePayer: pending.body.wallet,
      maxSolOutflowLamports: cap,
      maxPriorityFeeLamports: BigInt(pending.body.priorityFeeLamports ?? 0),
      maxProtocolFeeLamports: BigInt(f.protocolFeeLamports),
      maxJitoTipLamports: BigInt(f.jitoTipLamports),
      maxSwapFundingLamports: pending.body.side === "buy" ? amountLamports : 0n,
      protocolFeeRecipients,
      jitoTipRecipients: JITO_TIP_ACCOUNTS,
      allowedSwapFundingDestinations,
      requireKnownSystemDestinations: true,
    });
    this.session.assertSession(generation, keypair);
    if (this.state.pendingBuilds.get(message.requestId) !== pending)
      throw new Error("Transaction build already consumed");
    this.state.pendingBuilds.delete(message.requestId);
    const signedTxBase64 = signSerializedVersionedTx(
      message.unsignedTxBase64,
      keypair,
    );
    return this.relaySigned(
      signedTxBase64,
      pending.build.mode,
      pending.body.jitoTipLamports ? "dual" : "rpc",
      this.confirmation(pending, ""),
    );
  }

  async relaySigned(
    signedTxBase64: string,
    mode: "mock" | "live",
    channel: "rpc" | "dual",
    receipt?: ConfirmTxRequest,
  ): Promise<SignedTxResult> {
    const keypair = this.session.requireWallet();
    const generation = this.state.generation;
    const wallet = this.session.identity();
    const signature = extractFirstSignatureBase58(signedTxBase64);
    const relayed = await this.api.authenticated((token) =>
      this.deps.api.relaySolanaTx(
        {
          wallet,
          signedTxBase64,
          channel,
          awaitConfirmation: true,
        },
        token,
      ),
    );
    this.session.assertSession(generation, keypair);
    if (
      relayed.txSignature !== signature ||
      relayed.mode !== mode ||
      typeof relayed.confirmed !== "boolean"
    )
      throw new Error("Invalid Solana relay response");
    if (!receipt)
      return {
        signature,
        signedTxBase64,
        mode,
        ...(!relayed.confirmed ? { confirmationPending: true } : {}),
      };
    const confirmation = { ...receipt, txSignature: signature };
    this.state.pendingConfirmations.set(signature, {
      body: confirmation,
      mode,
    });
    await this.confirmations.persistConfirmations();
    try {
      this.session.assertSession(generation, keypair);
      await this.api.authenticated((token) =>
        this.deps.api.confirmTx(confirmation, token),
      );
      this.state.pendingConfirmations.delete(signature);
      await this.confirmations.persistConfirmations();
      return { signature, signedTxBase64, mode };
    } catch (error) {
      // A relay receipt must never cause a second signature or broadcast on retry.
      this.confirmations.scheduleConfirmations();
      return {
        signature,
        signedTxBase64,
        mode,
        confirmationPending: true,
        confirmationError:
          error instanceof Error ? error.message : "Confirmation pending",
      };
    }
  }
}
