import type { Connection } from "@solana/web3.js";
import type {
  BuildTxRequest,
  BuildTxResponse,
  ConfirmTxRequest,
  GuardServerEvent,
  GuardSubscribeMessage,
  GuardUpdatePositionLevelsMessage,
} from "../../../shared-contracts/api-types";
import type { apiClient } from "../shared/apiClient";
import type { GuardExecution } from "../shared/messages";
import type { Keystore } from "../wallet/keystore";

export interface WorkerSession {
  readonly secretKeyBase64: string;
  readonly unlockedAt: number;
  readonly lastActivityAt: number;
  readonly activeHudTabId: number | null;
  readonly autoLockMinutes: number;
}

export interface RequestSender {
  id?: string;
  url?: string;
  tab?: { id?: number; url?: string };
}

export interface GuardTransport {
  clearSubscriptions?(): Promise<void>;
  restoreSubscriptions?(
    positions: readonly GuardSubscribeMessage[],
  ): Promise<void>;
  start(): void;
  stop(): void;
  isConnected(): boolean;
  pingOrReconnect?(): void;
  updateLevels?(message: GuardUpdatePositionLevelsMessage): void;
  subscribe(message: GuardSubscribeMessage): void;
  unsubscribe(message: {
    type: "UNSUBSCRIBE_POSITION";
    wallet: string;
    mint: string;
  }): void;
}

export interface BackgroundDependencies {
  extensionId: string;
  popupUrl: string;
  keystore: Keystore;
  api: typeof apiClient;
  rpc: {
    sendRawTransaction: Connection["sendRawTransaction"];
    confirmTransaction: (
      ...args: Parameters<Connection["confirmTransaction"]>
    ) => ReturnType<Connection["confirmTransaction"]>;
  };
  guardFactory: (
    onEvent: (event: GuardServerEvent) => void,
    getToken: (refresh?: boolean) => Promise<string>,
  ) => GuardTransport;
  loadSubscriptions: () => Promise<unknown>;
  saveSubscriptions: (
    positions: readonly GuardSubscribeMessage[],
  ) => Promise<void>;
  broadcast: (
    event: GuardServerEvent,
    execution?: GuardExecution,
  ) => Promise<void>;
  notify: (message: string) => Promise<void>;
  loadConfirmations?: () => Promise<unknown>;
  saveConfirmations?: (
    receipts: readonly { body: ConfirmTxRequest; mode: "mock" | "live" }[],
  ) => Promise<void>;
  getActiveSupportedTabId?: () => Promise<number | null>;
  broadcastSessionState?: (state: {
    readonly unlocked: boolean;
    readonly activeHudTabId: number | null;
  }) => Promise<void>;
  scheduleAutoLock?: (delayMs: number) => Promise<void> | void;
  clearAutoLock?: () => Promise<void> | void;
  loadSession?: () => Promise<unknown>;
  saveSession?: (session: WorkerSession | null) => Promise<void>;
  scheduleWatchdog?: () => Promise<void> | void;
  clearWatchdog?: () => Promise<void> | void;
  scheduleConfirmationRetry?: (delayMs: number) => Promise<void> | void;
  getSolPriceUsd?: () => number | undefined;
  now?: () => number;
}

export interface PendingBuild {
  body: BuildTxRequest;
  build: BuildTxResponse;
  expiresAt: number;
}
