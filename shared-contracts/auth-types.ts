/**
 * Axiom Guard v2 — Auth, Health, Metrics, Helius Webhook & Debug Contracts
 */

import type { GuardExitTriggerReason } from "./hud-types.js";

export interface RegisterUserRequest {
  readonly wallet: string;
  readonly referralCodeUsed?: string;
}

export interface AuthChallengeRequest {
  readonly wallet: string;
}

export interface AuthChallengeResponse {
  readonly wallet: string;
  readonly nonce: string;
  readonly message: string;
  readonly expiresAt: string;
}

export interface AuthVerifyRequest {
  readonly wallet: string;
  readonly nonce: string;
  readonly signatureBase58: string;
}

export interface AuthVerifyResponse {
  readonly token: string;
  readonly wallet: string;
  readonly expiresAt: string;
}

export interface WsTicketResponse {
  readonly ticket: string;
  readonly expiresAt: string;
}

export interface SimulateRugRequest {
  readonly mint: string;
  readonly wallet?: string;
  readonly dumpPct?: number;
  readonly triggerReason?: GuardExitTriggerReason;
}

export interface SimulateRugResponse {
  readonly triggered: boolean;
  readonly mint: string;
  readonly notifiedSessions: number;
  readonly triggerReason: GuardExitTriggerReason;
  readonly dumpPct: number;
  readonly timestamp: string;
}

export interface HealthResponse {
  readonly status: "ok" | "degraded";
  readonly service: string;
  readonly version: string;
  readonly mode: "mock" | "live";
  readonly uptimeSec: number;
  readonly postgres: "connected" | "error";
  readonly redis: "connected" | "error";
  readonly activeWsSessions: number;
  readonly timestamp: string;
}

export interface HeliusWebhookTokenTransfer {
  readonly mint: string;
  readonly fromUserAccount?: string | null;
  readonly toUserAccount?: string | null;
  readonly tokenAmount?: number | null;
}

export interface HeliusWebhookEvent {
  readonly signature?: string;
  readonly slot?: number;
  readonly feePayer?: string | null;
  readonly type?: string;
  readonly tokenTransfers?: readonly HeliusWebhookTokenTransfer[];
}

export interface HeliusWebhookAckResponse {
  readonly received: number;
  readonly triggeredExits: number;
  readonly ignored: number;
  readonly timestamp: string;
}

export interface MetricsResponse {
  readonly service: string;
  readonly version: string;
  readonly mode: "mock" | "live";
  readonly uptimeSec: number;
  readonly requestsTotal: number;
  readonly errorsTotal: number;
  readonly avgLatencyMs: number;
  readonly activeWsSessions: number;
  readonly webhookEventsProcessed: number;
  readonly relaySubmittedTotal: number;
  readonly timestamp: string;
}
