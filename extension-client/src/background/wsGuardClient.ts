import type {
  GuardClientMessage,
  GuardServerEvent,
  GuardSubscribeMessage,
  GuardUnsubscribeMessage,
  GuardUpdatePositionLevelsMessage,
  WsTicketResponse,
} from "../../../shared-contracts/api-types";
import {
  isGuardLevelsUpdate,
  isGuardServerEvent,
  isGuardSubscription,
} from "../shared/messages";

const WS_BASE_URL = (
  import.meta.env.VITE_WS_URL ?? "wss://api.velti.fun"
).replace(/\/+$/, "");
const HEARTBEAT_INTERVAL_MS = 18_000;
const PONG_TIMEOUT_MS = 45_000;
const AUTH_TIMEOUT_MS = 10_000;
export interface SocketLike {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  send(data: string): void;
  close(): void;
}
export class WsGuardClient {
  private socket: SocketLike | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private authTimeout?: ReturnType<typeof setTimeout>;
  private connecting = false;
  private authenticated = false;
  private refreshAuthentication = false;
  private attempts = 0;
  private stopped = true;
  private generation = 0;
  private lastPongAt = 0;
  private readonly positions = new Map<string, GuardSubscribeMessage>();
  constructor(
    private readonly onEvent: (event: GuardServerEvent) => void,
    private readonly getToken: (refresh?: boolean) => Promise<string>,
    private readonly socketFactory: (url: string) => SocketLike = (url) =>
      new WebSocket(url),
    private readonly now: () => number = Date.now,
    private readonly getTicket?: (
      authToken: string,
    ) => Promise<WsTicketResponse>,
  ) {}
  isConnected(): boolean {
    return this.socket?.readyState === 1 && this.authenticated;
  }
  start(): void {
    if (!this.stopped && this.socket && this.socket.readyState < 2) return;
    if (!this.stopped && this.connecting) return;
    this.clearTimers();
    const old = this.socket;
    this.socket = null;
    this.authenticated = false;
    this.stopped = false;
    const generation = ++this.generation;
    old?.close();
    void this.connect(generation);
  }
  stop(clearPositions = true): void {
    this.stopped = true;
    this.connecting = false;
    this.authenticated = false;
    this.generation++;
    this.clearTimers();
    const old = this.socket;
    this.socket = null;
    old?.close();
    if (clearPositions) this.positions.clear();
  }
  /** The service worker owns the single persisted subscription record. */
  async restoreSubscriptions(
    positions: readonly GuardSubscribeMessage[],
  ): Promise<void> {
    this.positions.clear();
    for (const position of positions) {
      if (isGuardSubscription(position))
        this.positions.set(`${position.wallet}:${position.mint}`, position);
    }
  }
  async clearSubscriptions(): Promise<void> {
    this.positions.clear();
  }
  subscribe(message: GuardSubscribeMessage): void {
    if (!isGuardSubscription(message))
      throw new Error("Invalid guard subscription");
    this.positions.set(`${message.wallet}:${message.mint}`, message);
    this.send(message);
  }
  unsubscribe(message: GuardUnsubscribeMessage): void {
    this.positions.delete(`${message.wallet}:${message.mint}`);
    this.send(message);
  }
  updateLevels(message: GuardUpdatePositionLevelsMessage): void {
    if (!isGuardLevelsUpdate(message))
      throw new Error("Invalid guard levels update");
    const key = `${message.wallet}:${message.mint}`;
    const current = this.positions.get(key);
    if (!current) throw new Error("Guard position is not subscribed");
    const updated = { ...current };
    if (message.antiRugEnabled !== undefined)
      updated.antiRugEnabled = message.antiRugEnabled;
    if (message.trailingStopEnabled !== undefined)
      updated.trailingStopEnabled = message.trailingStopEnabled;
    if (message.trailingStopPct !== undefined)
      updated.trailingStopPct = message.trailingStopPct;
    if (message.tpSellPct !== undefined) updated.tpSellPct = message.tpSellPct;
    if (message.emergencySlippageBps !== undefined)
      updated.emergencySlippageBps = message.emergencySlippageBps;
    if (message.takeProfitPct === null) delete updated.takeProfitPct;
    else if (message.takeProfitPct !== undefined)
      updated.takeProfitPct = message.takeProfitPct;
    if (message.stopLossPriceUsd === null) delete updated.stopLossPriceUsd;
    else if (message.stopLossPriceUsd !== undefined)
      updated.stopLossPriceUsd = message.stopLossPriceUsd;
    this.positions.set(key, updated);
    this.send(message);
  }
  /** Called by both the short heartbeat and the service worker alarm. */
  pingOrReconnect(): void {
    if (this.stopped) return;
    if (!this.socket || this.socket.readyState >= 2) {
      this.start();
      return;
    }
    if (!this.isConnected()) return;
    if (this.now() - this.lastPongAt >= PONG_TIMEOUT_MS) {
      const old = this.socket;
      this.socket = null;
      this.authenticated = false;
      old.close();
      this.start();
      return;
    }
    this.send({ type: "PING", clientTs: this.now() });
  }
  private clearTimers(): void {
    clearTimeout(this.timer);
    clearTimeout(this.authTimeout);
    clearInterval(this.heartbeat);
  }
  private send(message: GuardClientMessage): void {
    if (this.isConnected()) this.socket?.send(JSON.stringify(message));
  }
  private retry(generation: number): void {
    if (this.stopped || generation !== this.generation) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => void this.connect(generation),
      Math.min(30_000, 1000 * 2 ** Math.min(this.attempts++, 5)),
    );
  }
  private async connect(generation: number): Promise<void> {
    if (this.stopped || generation !== this.generation || this.connecting)
      return;
    this.connecting = true;
    try {
      const url = new URL(`${WS_BASE_URL}/ws/guard`);
      if (
        !["ws:", "wss:"].includes(url.protocol) ||
        (import.meta.env.VITE_REQUIRE_TLS === "true" && url.protocol !== "wss:")
      )
        throw new Error("Secure guard endpoint required");
      url.search = "";
      url.hash = "";
      const token = await this.getToken(this.refreshAuthentication);
      this.refreshAuthentication = false;
      if (this.stopped || generation !== this.generation) return;
      if (!token) throw new Error("Authentication required");
      let ticketAuth = false;
      if (this.getTicket) {
        const ticket = await this.getTicket(token);
        if (this.stopped || generation !== this.generation) return;
        if (
          !/^[A-Za-z0-9_-]{16,512}$/.test(ticket.ticket) ||
          !Number.isFinite(Date.parse(ticket.expiresAt)) ||
          Date.parse(ticket.expiresAt) <= this.now()
        )
          throw new Error("Invalid WebSocket ticket");
        url.searchParams.set("ticket", ticket.ticket);
        ticketAuth = true;
      }
      const socket = this.socketFactory(url.toString());
      this.socket = socket;
      this.authenticated = false;
      let opened = false;
      const current = () =>
        !this.stopped &&
        generation === this.generation &&
        this.socket === socket;
      const markAuthenticated = (wallet?: string) => {
        if (this.authenticated) return;
        this.authenticated = true;
        this.attempts = 0;
        this.lastPongAt = this.now();
        clearTimeout(this.authTimeout);
        for (const position of this.positions.values()) {
          if (wallet === undefined || position.wallet === wallet)
            this.send(position);
        }
        clearInterval(this.heartbeat);
        this.heartbeat = setInterval(() => {
          if (current()) this.pingOrReconnect();
        }, HEARTBEAT_INTERVAL_MS);
      };
      const expireAuthentication = () => {
        if (!current() || this.authenticated) return;
        this.refreshAuthentication = true;
        this.socket = null;
        socket.close();
        this.retry(generation);
      };
      clearTimeout(this.authTimeout);
      this.authTimeout = setTimeout(expireAuthentication, AUTH_TIMEOUT_MS);
      socket.onopen = () => {
        if (!current()) {
          socket.close();
          return;
        }
        opened = true;
        if (ticketAuth) {
          markAuthenticated();
        } else {
          socket.send(JSON.stringify({ type: "AUTH", token }));
          clearTimeout(this.authTimeout);
          this.authTimeout = setTimeout(expireAuthentication, AUTH_TIMEOUT_MS);
        }
      };
      socket.onmessage = (event) => {
        if (
          !current() ||
          typeof event.data !== "string" ||
          event.data.length > 32_768
        )
          return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!isGuardServerEvent(parsed)) return;
        if (parsed.type === "AUTH_OK") {
          if (this.authenticated) return;
          markAuthenticated(parsed.wallet);
        } else if (!this.authenticated) return;
        if (parsed.type === "PONG") this.lastPongAt = this.now();
        this.onEvent(parsed);
      };
      socket.onclose = (event) => {
        if (!current()) return;
        if (
          event.code === 1008 ||
          event.code === 4401 ||
          (!opened && event.code === 1006)
        )
          this.refreshAuthentication = true;
        this.socket = null;
        this.authenticated = false;
        clearTimeout(this.authTimeout);
        clearInterval(this.heartbeat);
        this.retry(generation);
      };
      socket.onerror = () => {
        if (current()) socket.close();
      };
    } catch {
      this.retry(generation);
    } finally {
      if (generation === this.generation) this.connecting = false;
    }
  }
}
