import {
  type BuildSolanaTransferRequest,
  type BuildSolanaTransferResponse,
  SOLANA_CANONICAL_STABLECOINS,
  SOLANA_CHAIN_CONFIG,
} from "../../../shared-contracts/api-types";
import { isSolanaTransferBuildResponse } from "../shared/apiClient";
import type { SignedSolanaTransferResult } from "../shared/messages";
import {
  extractFirstSignatureBase58,
  signSerializedVersionedTx,
} from "../wallet/crypto";
import { validateSolanaTransferPolicy } from "../wallet/txPolicy";
import type { ApiProxy } from "./apiProxy";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies } from "./types";

export class SolanaTransferExecutor {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly api: ApiProxy,
  ) {}

  private parseExactSolanaAmount(
    amountHuman: string,
    decimals: number,
  ): bigint {
    const trimmed = amountHuman.trim();
    if (
      !Number.isInteger(decimals) ||
      decimals < 0 ||
      decimals > 18 ||
      !/^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/.test(trimmed) ||
      !/[1-9]/.test(trimmed)
    )
      throw new Error("Invalid transfer amount");
    const [whole = "0", fraction = ""] = trimmed.split(".");
    if (fraction.length > decimals)
      throw new Error(`Amount exceeds ${decimals} decimal places`);
    const raw = BigInt(`${whole}${fraction.padEnd(decimals, "0")}`);
    if (raw <= 0n || raw > 0xffff_ffff_ffff_ffffn)
      throw new Error("Transfer amount out of bounds");
    return raw;
  }

  private validateSolanaTransferBuild(
    body: BuildSolanaTransferRequest,
    build: BuildSolanaTransferResponse,
  ): void {
    if (
      !isSolanaTransferBuildResponse(build) ||
      build.wallet !== body.wallet ||
      build.recipient !== body.recipient ||
      build.tokenMint !== body.tokenMint ||
      build.amountHuman !== body.amountHuman.trim() ||
      build.protocolFeeLamports !== "0"
    )
      throw new Error("Invalid Solana transfer build response");
    if (!body.tokenMint) {
      if (build.decimals !== 9)
        throw new Error("Native SOL transfer must use 9 decimals");
    } else {
      const canonical = SOLANA_CANONICAL_STABLECOINS.find(
        (item) => item.address === body.tokenMint,
      );
      if (canonical && build.decimals !== canonical.decimals)
        throw new Error("Unexpected decimals for canonical Solana token");
    }
    const expectedRaw = this.parseExactSolanaAmount(
      body.amountHuman,
      build.decimals,
    );
    if (BigInt(build.rawAmount) !== expectedRaw)
      throw new Error("Transfer raw amount mismatch");
    const maxPriority = BigInt(body.priorityFeeLamports ?? 0);
    if (BigInt(build.priorityFeeLamports) > maxPriority)
      throw new Error("Priority fee exceeds approved request");
    validateSolanaTransferPolicy({
      unsignedTxBase64: build.unsignedTxBase64,
      expectedFeePayer: body.wallet,
      expectedRecipient: body.recipient,
      expectedRawAmount: expectedRaw,
      expectedTokenMint: body.tokenMint,
      expectedTokenProgramId: build.tokenProgramId,
      expectedDecimals: build.decimals,
      maxPriorityFeeLamports: maxPriority,
      allowCreateRecipientAta: build.createsRecipientAta,
    });
  }

  async buildSolanaTransfer(
    request: BuildSolanaTransferRequest,
  ): Promise<BuildSolanaTransferResponse> {
    const keypair = this.session.requireWallet(request.wallet);
    const generation = this.state.generation;
    const body: BuildSolanaTransferRequest = {
      ...request,
      wallet: keypair.publicKey.toBase58(),
      amountHuman: request.amountHuman.trim(),
    };
    const response = await this.api.authenticated(
      (token) => this.deps.api.buildSolanaTransfer(body, token),
      body.wallet,
    );
    this.session.assertSession(generation, keypair);
    const build = structuredClone(response);
    this.validateSolanaTransferBuild(body, build);
    for (const [id, pending] of this.state.pendingSolTransfers)
      if (pending.expiresAt <= this.state.now())
        this.state.pendingSolTransfers.delete(id);
    if (this.state.pendingSolTransfers.has(build.requestId))
      throw new Error("Duplicate Solana transfer build id");
    if (this.state.pendingSolTransfers.size >= 100)
      this.state.pendingSolTransfers.delete(
        this.state.pendingSolTransfers.keys().next().value ?? "",
      );
    this.state.pendingSolTransfers.set(build.requestId, {
      body,
      build,
      expiresAt: this.state.now() + 90_000,
    });
    return structuredClone(build);
  }

  async signSolanaTransfer(
    requestId: string,
  ): Promise<SignedSolanaTransferResult> {
    const keypair = this.session.requireWallet();
    const generation = this.state.generation;
    const pending = this.state.pendingSolTransfers.get(requestId);
    if (
      !pending ||
      pending.expiresAt <= this.state.now() ||
      pending.body.wallet !== keypair.publicKey.toBase58()
    )
      throw new Error("Transfer does not match a fresh trusted build");
    const { body, build } = pending;
    this.validateSolanaTransferBuild(body, build);
    // Consume synchronously before signing or relaying can yield.
    this.state.pendingSolTransfers.delete(requestId);
    this.session.assertSession(generation, keypair);
    const signedTxBase64 = signSerializedVersionedTx(
      build.unsignedTxBase64,
      keypair,
    );
    const expectedSignature = extractFirstSignatureBase58(signedTxBase64);
    const relayed = await this.api.authenticated(
      (token) =>
        this.deps.api.relaySolanaTx(
          {
            wallet: body.wallet,
            signedTxBase64,
            channel: "rpc",
            awaitConfirmation: true,
          },
          token,
        ),
      body.wallet,
    );
    this.session.assertSession(generation, keypair);
    if (
      relayed.txSignature !== expectedSignature ||
      relayed.mode !== build.mode ||
      typeof relayed.confirmed !== "boolean"
    )
      throw new Error("Invalid Solana relay response");
    return {
      txSignature: relayed.txSignature,
      confirmed: relayed.confirmed,
      explorerUrl: `${SOLANA_CHAIN_CONFIG.explorerTxUrl}${relayed.txSignature}`,
      mode: relayed.mode,
    };
  }
}
