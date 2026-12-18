import { ApiError, jwtExpiry, sameWalletIdentity } from "../shared/apiClient";
import {
  type HudTokenPosition,
  isWalletPreferences,
  type RuntimeRequest,
} from "../shared/messages";
import { signAuthMessage } from "../wallet/crypto";
import type { PaperEngine } from "./paperEngine";
import type { SessionManager } from "./sessionManager";
import type { BackgroundState } from "./state";
import type { BackgroundDependencies } from "./types";

export class ApiProxy {
  constructor(
    private readonly state: BackgroundState,
    private readonly deps: BackgroundDependencies,
    private readonly session: SessionManager,
    private readonly paper?: PaperEngine,
  ) {}

  async authenticate(requestedWallet?: string): Promise<string> {
    const wallet = this.session.identity(requestedWallet);
    const generation = this.state.generation;
    const cached = this.state.tokens.get(wallet);
    if (cached && cached.expiresAt > this.state.now() + 60_000)
      return cached.value;
    const existing = this.state.authPending.get(wallet);
    if (existing) return existing;
    const pending = (async () => {
      const challenge = await this.deps.api.authChallenge(wallet);
      this.session.assertIdentity(generation, wallet);
      if (
        !sameWalletIdentity(challenge.wallet, wallet) ||
        !/^([a-f0-9]{64})$/.test(challenge.nonce) ||
        challenge.message !==
          `Velti Auth\nWallet: ${challenge.wallet}\nNonce: ${challenge.nonce}` ||
        !Number.isFinite(Date.parse(challenge.expiresAt)) ||
        Date.parse(challenge.expiresAt) <= this.state.now()
      )
        throw new Error("Invalid authentication challenge");
      const signatureBase58 = signAuthMessage(
        challenge.message,
        this.session.requireWallet(wallet),
      );
      this.session.assertIdentity(generation, wallet);
      const verified = await this.deps.api.authVerify({
        wallet,
        nonce: challenge.nonce,
        signatureBase58,
      });
      this.session.assertIdentity(generation, wallet);
      const expiresAt = jwtExpiry(
        verified.token,
        wallet,
        verified.expiresAt,
        this.state.now(),
      );
      if (
        !sameWalletIdentity(verified.wallet, wallet) ||
        !Number.isFinite(expiresAt) ||
        expiresAt <= this.state.now() + 60_000
      )
        throw new Error("Invalid authentication expiry");
      this.state.tokens.set(wallet, { value: verified.token, expiresAt });
      if (wallet === this.state.keypair?.publicKey.toBase58()) {
        clearTimeout(this.state.refreshTimer);
        this.state.refreshTimer = setTimeout(
          () => {
            if (generation === this.state.generation) {
              this.state.tokens.delete(wallet);
              this.state.guard.stop();
              for (const position of this.state.positions.values())
                this.state.guard.subscribe(position);
              if (this.state.positions.size > 0) this.state.guard.start();
            }
          },
          Math.min(2_147_483_647, expiresAt - this.state.now() - 60_000),
        );
      }
      return verified.token;
    })();
    this.state.authPending.set(wallet, pending);
    try {
      return await pending;
    } finally {
      if (this.state.authPending.get(wallet) === pending)
        this.state.authPending.delete(wallet);
    }
  }

  async authenticated<T>(
    operation: (token: string) => Promise<T>,
    requestedWallet?: string,
  ): Promise<T> {
    const wallet = this.session.identity(requestedWallet);
    const generation = this.state.generation;
    const run = async () => {
      const token = await this.authenticate(wallet);
      this.session.assertIdentity(generation, wallet);
      const result = await operation(token);
      this.session.assertIdentity(generation, wallet);
      return result;
    };
    try {
      return await run();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.session.assertIdentity(generation, wallet);
        this.state.tokens.delete(wallet);
        return run();
      }
      throw error;
    }
  }

  async resolveMode(): Promise<"mock" | "live"> {
    if (!this.state.modeKnown) {
      const health = await this.deps.api.health();
      if (health.mode !== "mock" && health.mode !== "live")
        throw new Error("Invalid backend mode");
      this.state.backendMode = health.mode;
      this.state.modeKnown = true;
    }
    return this.state.backendMode;
  }

  async getBalances(
    message: Extract<RuntimeRequest, { type: "API_BALANCES" }>,
  ): Promise<unknown> {
    const wallet = this.session
      .requireWallet(message.wallet)
      .publicKey.toBase58();
    if (this.paper) {
      await this.paper.ensureHydrated();
      if (this.paper.isEnabled()) {
        return this.paper.getPaperBalances(wallet);
      }
    }
    const preferences = await this.deps.keystore.getPreferences();
    if (!isWalletPreferences(preferences))
      throw new Error("Invalid stored preferences");
    const balances = await this.authenticated(
      (token) =>
        this.deps.api.getBalances(
          wallet,
          preferences.customTokens ?? [],
          token,
        ),
      wallet,
    );
    const native = balances.balances.find((balance) => balance.isNative);
    if (native && Number.isFinite(native.priceUsd) && native.priceUsd > 0)
      this.state.solPriceUsd = native.priceUsd;
    return balances;
  }

  async getTokenPosition(mint: string): Promise<HudTokenPosition> {
    if (this.paper) {
      await this.paper.ensureHydrated();
      if (this.paper.isEnabled()) {
        return this.paper.getPaperTokenPosition(mint);
      }
    }
    const wallet = this.session.requireWallet().publicKey.toBase58();
    const balances = await this.authenticated(
      (token) => this.deps.api.getBalances(wallet, [mint], token),
      wallet,
    );
    const native = balances.balances.find((b) => b.isNative);
    if (native && Number.isFinite(native.priceUsd) && native.priceUsd > 0)
      this.state.solPriceUsd = native.priceUsd;
    const solPriceUsd =
      (native && Number.isFinite(native.priceUsd) && native.priceUsd > 0
        ? native.priceUsd
        : undefined) ?? this.state.solPriceUsd;
    const tok = balances.balances.find(
      (b) => !b.isNative && b.address === mint,
    );
    const sol = Number(native?.uiBalance ?? 0);
    const token = Number(tok?.uiBalance ?? 0);
    const tokenUsd = tok?.valueUsd ?? 0;
    const basis = this.paper
      ? await this.paper.getLiveCostBasis(wallet, mint)
      : undefined;
    return {
      sol: Number.isFinite(sol) && sol >= 0 ? sol : 0,
      token: Number.isFinite(token) && token >= 0 ? token : 0,
      tokenUsd: Number.isFinite(tokenUsd) && tokenUsd >= 0 ? tokenUsd : 0,
      ...(solPriceUsd !== undefined &&
      Number.isFinite(solPriceUsd) &&
      solPriceUsd > 0
        ? { solPriceUsd }
        : {}),
      ...(basis && token > 0
        ? {
            investedSol: basis.investedSol,
            entryPriceUsd: basis.entryPriceUsd,
          }
        : {}),
      paper: false,
    };
  }

  async getStats(wallet: string): Promise<unknown> {
    this.session.identity(wallet);
    if (this.paper) {
      await this.paper.ensureHydrated();
      if (this.paper.isEnabled()) {
        return this.paper.getPaperStats(wallet);
      }
    }
    return this.authenticated(
      (token) => this.deps.api.stats(wallet, token),
      wallet,
    );
  }

  async health(): Promise<unknown> {
    const health = await this.deps.api.health();
    if (health.mode !== "mock" && health.mode !== "live")
      throw new Error("Invalid backend mode");
    this.state.backendMode = health.mode;
    this.state.modeKnown = true;
    return health;
  }
}
