import type { Keypair } from "@solana/web3.js";
import type {
  BuildSolanaTransferRequest,
  BuildSolanaTransferResponse,
  ConfirmTxRequest,
  GuardServerEvent,
  GuardSubscribeMessage,
} from "../../../shared-contracts/api-types";
import type { GuardTransport, PendingBuild } from "./types";

/** Shared worker state. Managers use the same maps and generation so locking
 * invalidates every pending signer synchronously. Constructed only by the facade. */
export class BackgroundState {
  keypair: Keypair | null = null;
  generation = 0;
  readonly tokens = new Map<string, { value: string; expiresAt: number }>();
  readonly authPending = new Map<string, Promise<string>>();
  preferencePersistence: Promise<void> = Promise.resolve();
  readonly pendingSolTransfers = new Map<
    string,
    {
      body: BuildSolanaTransferRequest;
      build: BuildSolanaTransferResponse;
      expiresAt: number;
    }
  >();
  refreshTimer?: ReturnType<typeof setTimeout>;
  busy = false;
  walletDone?: Promise<void>;
  finishWallet?: () => void;
  positionPersistence: Promise<void> = Promise.resolve();
  receiptPersistence: Promise<void> = Promise.resolve();
  readonly pendingConfirmations = new Map<
    string,
    { body: ConfirmTxRequest; mode: "mock" | "live" }
  >();
  confirmationTimer?: ReturnType<typeof setTimeout>;
  sessionWallet?: string;
  activeHudTabId: number | null = null;
  lastActivityAt = 0;
  unlockedAt: number | null = null;
  hydration?: Promise<void>;
  sessionPersistence: Promise<void> = Promise.resolve();
  readonly armedExits = new Map<
    string,
    {
      armId: string;
      signedTxBase64: string;
      expiresAt: number;
      slippageBps: number;
      mode: "mock" | "live";
      confirmation: ConfirmTxRequest;
    }
  >();
  readonly preparingExits = new Map<string, symbol>();
  readonly inFlightTxByMint = new Map<string, symbol>();
  readonly prices = new Map<string, number>();
  solPriceUsd?: number;
  autoLockMinutes = 15;
  backendMode: "mock" | "live" = "mock";
  modeKnown = false;
  readonly pendingBuilds = new Map<string, PendingBuild>();
  readonly positions = new Map<string, GuardSubscribeMessage>();
  readonly paperGuardMints = new Set<string>();
  readonly alerts: GuardServerEvent[] = [];
  readonly executedAlerts = new Set<string>();
  guard!: GuardTransport;
  constructor(readonly now: () => number) {}
}
