import { Buffer } from "buffer";
import type {
  AuthChallengeResponse,
  AuthVerifyRequest,
  AuthVerifyResponse,
  BuildSolanaTransferRequest,
  BuildSolanaTransferResponse,
  BuildTxRequest,
  BuildTxResponse,
  ChainBalancesResponse,
  ConfirmTxRequest,
  ConfirmTxResponse,
  HealthResponse,
  RegisterUserRequest,
  RelayTxRequest,
  RelayTxResponse,
  SimulateRugRequest,
  SimulateRugResponse,
  TokenAnalysisResponse,
  UserStatsResponse,
  WsTicketResponse,
} from "../../../shared-contracts/api-types";
import { TRADING_PLATFORMS } from "../../../shared-contracts/constants";
import {
  isBase64Transaction,
  isFeeBreakdown,
  isPublicKey,
  record,
} from "./messages";

export const DEFAULT_API_BASE_URL = (
  import.meta.env.VITE_API_URL ?? "https://api.velti.fun"
).replace(/\/+$/, "");
const API_BASE_URL = DEFAULT_API_BASE_URL;
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const lamports = (v: unknown): v is string =>
  typeof v === "string" && /^\d{1,20}$/.test(v);
export function sameWalletIdentity(a: unknown, b: string): boolean {
  return isPublicKey(a) && a === b;
}
export function isBuildTxResponse(v: unknown): v is BuildTxResponse {
  if (!record(v)) return false;
  return (
    typeof v.requestId === "string" &&
    v.requestId.length > 0 &&
    v.requestId.length <= 128 &&
    isPublicKey(v.mint) &&
    (v.side === "buy" || v.side === "sell") &&
    TRADING_PLATFORMS.some((platform) => platform === v.platform) &&
    isBase64Transaction(v.unsignedTxBase64) &&
    isPublicKey(v.recentBlockhash) &&
    lamports(v.estimatedOutAmount) &&
    finite(v.priceImpactPct) &&
    (v.mode === "mock" || v.mode === "live") &&
    isFeeBreakdown(v.feeBreakdown)
  );
}
const timestamp = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 64 && Number.isFinite(Date.parse(v));
const safeInteger = (v: unknown): v is number =>
  finite(v) && Number.isSafeInteger(v);
const pct = (v: unknown): v is number => finite(v) && v <= 100;
export function isTokenAnalysisResponse(
  v: unknown,
): v is TokenAnalysisResponse {
  return (
    record(v) &&
    isPublicKey(v.mint) &&
    typeof v.symbol === "string" &&
    v.symbol.length <= 128 &&
    typeof v.name === "string" &&
    v.name.length <= 256 &&
    isPublicKey(v.creatorWallet) &&
    safeInteger(v.creationSlot) &&
    Array.isArray(v.analyzedSlots) &&
    v.analyzedSlots.length === 2 &&
    safeInteger(v.analyzedSlots[0]) &&
    safeInteger(v.analyzedSlots[1]) &&
    v.analyzedSlots[0] <= v.analyzedSlots[1] &&
    pct(v.bundleSharePct) &&
    safeInteger(v.bundledWalletsCount) &&
    Array.isArray(v.clusters) &&
    v.clusters.every(
      (cluster: unknown) =>
        record(cluster) &&
        isPublicKey(cluster.funderWallet) &&
        Array.isArray(cluster.wallets) &&
        cluster.wallets.every(isPublicKey) &&
        finite(cluster.totalBoughtSol) &&
        pct(cluster.supplySharePct) &&
        Array.isArray(cluster.slotsObserved) &&
        cluster.slotsObserved.every(safeInteger),
    ) &&
    Array.isArray(v.watchWallets) &&
    v.watchWallets.every(isPublicKey) &&
    (v.riskLevel === "LOW" ||
      v.riskLevel === "MEDIUM" ||
      v.riskLevel === "HIGH") &&
    finite(v.liquidityUsd) &&
    finite(v.marketCapUsd) &&
    finite(v.priceUsd) &&
    typeof v.cached === "boolean" &&
    timestamp(v.analyzedAt) &&
    (v.mode === "mock" || v.mode === "live") &&
    (v.analysisScope === undefined ||
      v.analysisScope === "creation" ||
      v.analysisScope === "recent_fallback" ||
      v.analysisScope === "metadata_only")
  );
}
export function isWsTicketResponse(v: unknown): v is WsTicketResponse {
  return (
    record(v) &&
    typeof v.ticket === "string" &&
    /^[A-Za-z0-9_-]{16,512}$/.test(v.ticket) &&
    timestamp(v.expiresAt) &&
    Date.parse(v.expiresAt) > Date.now()
  );
}
export function isRelayTxResponse(v: unknown): v is RelayTxResponse {
  return (
    record(v) &&
    typeof v.txSignature === "string" &&
    /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(v.txSignature) &&
    (v.channel === "jito" || v.channel === "rpc" || v.channel === "dual") &&
    (v.bundleId === undefined ||
      (typeof v.bundleId === "string" &&
        v.bundleId.length > 0 &&
        v.bundleId.length <= 256)) &&
    typeof v.confirmed === "boolean" &&
    (v.mode === "mock" || v.mode === "live") &&
    timestamp(v.timestamp)
  );
}
export function isSolanaTransferBuildResponse(
  v: unknown,
): v is BuildSolanaTransferResponse {
  if (!record(v)) return false;
  return (
    typeof v.requestId === "string" &&
    v.requestId.length > 0 &&
    v.requestId.length <= 128 &&
    v.chain === "solana" &&
    isPublicKey(v.wallet) &&
    isPublicKey(v.recipient) &&
    (v.tokenMint === undefined || isPublicKey(v.tokenMint)) &&
    (v.tokenProgramId === undefined || isPublicKey(v.tokenProgramId)) &&
    typeof v.decimals === "number" &&
    Number.isInteger(v.decimals) &&
    v.decimals >= 0 &&
    v.decimals <= 18 &&
    typeof v.amountHuman === "string" &&
    /^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/.test(v.amountHuman) &&
    lamports(v.rawAmount) &&
    BigInt(v.rawAmount) > 0n &&
    BigInt(v.rawAmount) <= 0xffff_ffff_ffff_ffffn &&
    v.protocolFeeLamports === "0" &&
    lamports(v.estimatedNetworkFeeLamports) &&
    lamports(v.priorityFeeLamports) &&
    typeof v.createsRecipientAta === "boolean" &&
    isBase64Transaction(v.unsignedTxBase64) &&
    isPublicKey(v.recentBlockhash) &&
    (v.mode === "mock" || v.mode === "live")
  );
}
export function jwtExpiry(
  token: string,
  wallet: string,
  expiresAt: string,
  now = Date.now(),
): number {
  try {
    const segments = token.split(".");
    if (
      segments.length !== 3 ||
      !segments[1] ||
      !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)
    )
      throw new Error();
    const decoded: unknown = JSON.parse(
      Buffer.from(
        segments[1].replaceAll("-", "+").replaceAll("_", "/"),
        "base64",
      ).toString("utf8"),
    );
    if (
      !record(decoded) ||
      !sameWalletIdentity(decoded.sub, wallet) ||
      typeof decoded.iat !== "number" ||
      !Number.isSafeInteger(decoded.iat) ||
      decoded.iat * 1000 > now ||
      typeof decoded.exp !== "number" ||
      !Number.isSafeInteger(decoded.exp) ||
      decoded.exp * 1000 <= now + 60_000 ||
      decoded.exp <= decoded.iat ||
      decoded.exp * 1000 !== Date.parse(expiresAt)
    )
      throw new Error();
    return decoded.exp * 1000;
  } catch {
    throw new Error("Invalid authentication token expiry");
  }
}
export function createApiClient(
  baseUrl = API_BASE_URL,
  fetcher: typeof fetch = fetch,
) {
  if (
    import.meta.env.VITE_REQUIRE_TLS === "true" &&
    new URL(baseUrl).protocol !== "https:"
  )
    throw new Error("HTTPS API endpoint required");
  async function request<T>(
    path: string,
    init: RequestInit = {},
    token?: string,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const response = await fetcher(`${baseUrl}${path}`, { ...init, headers });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(
        response.status,
        record(payload) && typeof payload.message === "string"
          ? payload.message
          : record(payload) && typeof payload.error === "string"
            ? payload.error
            : `API ${response.status}`,
      );
    if (payload === null) throw new Error("Invalid API response");
    return payload as T;
  }
  const post = <T>(path: string, body: unknown, token?: string) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) }, token);
  const getTokenAnalysis = async (mint: string, refresh = false) => {
    const query = new URLSearchParams();
    if (refresh) query.set("refresh", "true");
    const qs = query.toString();
    const value: unknown = await request(
      `/api/v1/tokens/${encodeURIComponent(mint)}/analysis${qs ? `?${qs}` : ""}`,
    );
    if (!isTokenAnalysisResponse(value) || value.mint !== mint)
      throw new Error("Invalid token analysis response");
    return value;
  };
  return {
    baseUrl,
    health: () => request<HealthResponse>("/health"),
    analysis: getTokenAnalysis,
    getTokenAnalysis,
    getBalances: (
      wallet: string,
      customTokens: readonly string[] = [],
      token?: string,
    ) => {
      const query = new URLSearchParams();
      if (customTokens.length) query.set("tokens", customTokens.join(","));
      return request<ChainBalancesResponse>(
        `/api/v1/balances/${encodeURIComponent(wallet)}${query.size ? `?${query}` : ""}`,
        {},
        token,
      );
    },
    authChallenge: async (wallet: string) => {
      const v: unknown = await post("/api/v1/auth/challenge", { wallet });
      if (
        !record(v) ||
        typeof v.wallet !== "string" ||
        !sameWalletIdentity(v.wallet, wallet) ||
        typeof v.nonce !== "string" ||
        !/^([a-f0-9]{64})$/.test(v.nonce) ||
        v.message !== `Velti Auth\nWallet: ${v.wallet}\nNonce: ${v.nonce}` ||
        typeof v.expiresAt !== "string" ||
        Date.parse(v.expiresAt) <= Date.now() ||
        !Number.isFinite(Date.parse(v.expiresAt))
      )
        throw new Error("Invalid authentication challenge");
      return v as unknown as AuthChallengeResponse;
    },
    authVerify: async (body: AuthVerifyRequest) => {
      const v: unknown = await post("/api/v1/auth/verify", body);
      if (
        !record(v) ||
        !sameWalletIdentity(v.wallet, body.wallet) ||
        typeof v.token !== "string" ||
        v.token.length > 2048 ||
        !/^[-\w]+\.[-\w]+\.[-\w]+$/.test(v.token) ||
        typeof v.expiresAt !== "string" ||
        !Number.isFinite(Date.parse(v.expiresAt)) ||
        Date.parse(v.expiresAt) <= Date.now()
      )
        throw new Error("Invalid authentication token");
      jwtExpiry(v.token, body.wallet, v.expiresAt);
      return v as unknown as AuthVerifyResponse;
    },
    fetchWsTicket: async (authToken: string) => {
      const value: unknown = await post(
        "/api/v1/auth/ws-ticket",
        {},
        authToken,
      );
      if (!isWsTicketResponse(value))
        throw new Error("Invalid WebSocket ticket response");
      return value;
    },
    buildTx: async (body: BuildTxRequest, token?: string) => {
      const v: unknown = await post("/api/v1/tx/build", body, token);
      if (
        !isBuildTxResponse(v) ||
        v.mint !== body.mint ||
        v.side !== body.side ||
        v.platform !== body.platform
      )
        throw new Error("Invalid transaction build response");
      return v;
    },
    buildSolanaTransfer: async (
      body: BuildSolanaTransferRequest,
      token?: string,
    ) => {
      const v: unknown = await post("/api/v1/tx/transfer", body, token);
      if (
        !isSolanaTransferBuildResponse(v) ||
        v.wallet !== body.wallet ||
        v.recipient !== body.recipient ||
        v.tokenMint !== body.tokenMint ||
        v.amountHuman !== body.amountHuman.trim()
      )
        throw new Error("Invalid Solana transfer build response");
      return v;
    },
    relaySolanaTx: async (body: RelayTxRequest, token?: string) => {
      const value: unknown = await post("/api/v1/tx/relay", body, token);
      if (!isRelayTxResponse(value))
        throw new Error("Invalid transaction relay response");
      return value;
    },
    confirmTx: (body: ConfirmTxRequest, token?: string) =>
      post<ConfirmTxResponse>("/api/v1/tx/confirm", body, token),
    stats: (wallet: string, token?: string) =>
      request<UserStatsResponse>(
        `/api/v1/users/${encodeURIComponent(wallet)}/stats`,
        {},
        token,
      ),
    register: (body: RegisterUserRequest, token?: string) =>
      post<UserStatsResponse>("/api/v1/users/register", body, token),
    simulateRug: (body: SimulateRugRequest, token?: string) =>
      post<SimulateRugResponse>("/api/v1/debug/simulate-rug", body, token),
  };
}
export const apiClient = createApiClient();
