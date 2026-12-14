// @vitest-environment node

import { Keypair } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GuardSubscribeMessage } from "../../shared-contracts/api-types";
import {
  type SocketLike,
  WsGuardClient,
} from "../src/background/wsGuardClient";

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: SocketLike["onopen"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  onmessage: SocketLike["onmessage"] = null;
  send = vi.fn<(data: string) => void>();
  close = vi.fn(() => {
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  });
  open() {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }
  frame(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
  authenticate(wallet: string) {
    this.frame(
      JSON.stringify({
        type: "AUTH_OK",
        wallet,
        timestamp: new Date().toISOString(),
      }),
    );
  }
}
function fixture(
  token: (refresh?: boolean) => Promise<string> = async () => "jwt-secret",
) {
  const sockets: FakeSocket[] = [];
  const urls: string[] = [];
  const onEvent = vi.fn();
  const client = new WsGuardClient(onEvent, token, (url) => {
    urls.push(url);
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  });
  const position: GuardSubscribeMessage = {
    type: "SUBSCRIBE_POSITION",
    wallet: Keypair.generate().publicKey.toBase58(),
    mint: Keypair.generate().publicKey.toBase58(),
    platform: "axiom",
    entryPriceUsd: 1,
    antiRugEnabled: true,
    trailingStopEnabled: false,
    trailingStopPct: 10,
  };
  return { client, sockets, urls, onEvent, position };
}
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("authenticated WebSocket lifecycle", () => {
  it("sends AUTH as the first frame and waits for AUTH_OK before replaying or heartbeating", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.client.subscribe(f.position);
    expect(f.sockets).toHaveLength(0);
    f.client.start();
    await flush();
    expect(f.urls[0]).toMatch(/\/ws\/guard$/);
    expect(f.urls[0]).not.toContain("jwt-secret");
    const socket = f.sockets[0]!;
    socket.open();
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify({ type: "AUTH", token: "jwt-secret" }),
    );
    expect(f.client.isConnected()).toBe(false);
    socket.frame(JSON.stringify({ type: "PONG", clientTs: 1, serverTs: 2 }));
    expect(f.onEvent).not.toHaveBeenCalled();
    socket.authenticate(f.position.wallet);
    expect(f.client.isConnected()).toBe(true);
    expect(socket.send).toHaveBeenCalledWith(JSON.stringify(f.position));
    f.onEvent.mockClear();
    socket.frame(JSON.stringify({ type: "EXECUTE_AUTO_EXIT" }));
    socket.frame("{");
    expect(f.onEvent).not.toHaveBeenCalled();
    socket.frame(JSON.stringify({ type: "PONG", clientTs: 1, serverTs: 2 }));
    expect(f.onEvent).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(18_000);
    expect(socket.send).toHaveBeenCalledWith(expect.stringContaining("PING"));
    f.client.stop();
  });
  it("does not open a socket when authentication completes after stop", async () => {
    let resolve: ((token: string) => void) | undefined;
    const f = fixture(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    f.client.start();
    f.client.stop();
    resolve?.("jwt");
    await flush();
    expect(f.sockets).toHaveLength(0);
  });
  it("reconnects once and ignores callbacks from obsolete sockets", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.client.start();
    await flush();
    const old = f.sockets[0]!;
    old.open();
    old.authenticate(f.position.wallet);
    old.close();
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.sockets).toHaveLength(2);
    const active = f.sockets[1]!;
    active.open();
    active.authenticate(f.position.wallet);
    f.onEvent.mockClear();
    old.onclose?.({} as CloseEvent);
    old.frame(JSON.stringify({ type: "PONG", clientTs: 1, serverTs: 1 }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.sockets).toHaveLength(2);
    expect(f.onEvent).not.toHaveBeenCalled();
    expect(f.client.isConnected()).toBe(true);
    f.client.stop();
  });
  it("closes an unauthenticated socket without replaying and cancels reconnect on stop", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.client.subscribe(f.position);
    f.client.start();
    await flush();
    const socket = f.sockets[0]!;
    socket.open();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(socket.close).toHaveBeenCalledOnce();
    expect(socket.send).not.toHaveBeenCalledWith(JSON.stringify(f.position));
    f.client.stop();
    const count = f.sockets.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(f.sockets).toHaveLength(count);
  });
  it("never opens without JWT and retries failed authentication", async () => {
    vi.useFakeTimers();
    const token = vi.fn(async () => {
      throw new Error("locked");
    });
    const f = fixture(token);
    f.client.subscribe(f.position);
    f.client.start();
    await flush();
    expect(f.sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(token).toHaveBeenCalledTimes(2);
    f.client.stop();
  });
  it("enforces WSS when TLS is explicitly required", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubEnv("VITE_REQUIRE_TLS", "true");
    vi.stubEnv("VITE_WS_URL", "ws://127.0.0.1:3000");
    const { WsGuardClient: FreshWsGuardClient } = await import(
      "../src/background/wsGuardClient"
    );
    const factory = vi.fn(() => new FakeSocket());
    const client = new FreshWsGuardClient(
      vi.fn(),
      async () => "jwt-secret",
      factory,
    );
    client.start();
    await flush();
    expect(factory).not.toHaveBeenCalled();
    client.stop();
  });
  it("refreshes credentials after authentication fails before AUTH_OK", async () => {
    vi.useFakeTimers();
    const token = vi.fn(async (_force?: boolean) => "jwt-secret");
    const f = fixture(token);
    f.client.start();
    await flush();
    expect(token).toHaveBeenLastCalledWith(false);
    f.sockets[0]?.onclose?.({ code: 1006 } as CloseEvent);
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(token).toHaveBeenLastCalledWith(true);
    f.client.stop();
  });
  it("restores the authoritative position snapshot without maintaining duplicate session storage", async () => {
    const storage = { get: vi.fn(), set: vi.fn(), remove: vi.fn() };
    vi.stubGlobal("chrome", { storage: { session: storage } });
    const f = fixture();
    await f.client.restoreSubscriptions([f.position]);
    f.client.start();
    await flush();
    const socket = f.sockets[0]!;
    socket.open();
    socket.authenticate(f.position.wallet);
    expect(socket.send).toHaveBeenCalledWith(JSON.stringify(f.position));
    f.client.unsubscribe({
      type: "UNSUBSCRIBE_POSITION",
      wallet: f.position.wallet,
      mint: f.position.mint,
    });
    await f.client.clearSubscriptions();
    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.set).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
    f.client.stop();
  });
  it("recovers a closing socket through the watchdog and ignores its stale callback", async () => {
    const f = fixture();
    f.client.start();
    await flush();
    const old = f.sockets[0]!;
    old.open();
    old.authenticate(f.position.wallet);
    old.readyState = 2;
    f.client.pingOrReconnect();
    await flush();
    expect(f.sockets).toHaveLength(2);
    f.sockets[1]!.open();
    f.sockets[1]!.authenticate(f.position.wallet);
    old.close();
    expect(f.client.isConnected()).toBe(true);
    f.client.stop();
  });
  it("does not treat price ticks as heartbeat acknowledgements", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.client.start();
    await flush();
    const socket = f.sockets[0]!;
    socket.open();
    socket.authenticate(f.position.wallet);
    const tick = {
      type: "PRICE_TICK",
      wallet: f.position.wallet,
      mint: f.position.mint,
      priceUsd: 1,
      marketCapUsd: 1000,
      peakPriceUsd: 1,
      pnlPct: 0,
      devHoldingPct: 10,
      timestamp: new Date().toISOString(),
    };
    for (let i = 0; i < 3; i++) {
      socket.frame(JSON.stringify(tick));
      await vi.advanceTimersByTimeAsync(18_000);
    }
    expect(socket.close).toHaveBeenCalledOnce();
    f.client.stop();
  });
  it("replays the latest protection levels after reconnect", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.client.subscribe(f.position);
    f.client.start();
    await flush();
    const socket = f.sockets[0]!;
    socket.open();
    socket.authenticate(f.position.wallet);
    const update = {
      type: "UPDATE_POSITION_LEVELS" as const,
      wallet: f.position.wallet,
      mint: f.position.mint,
      stopLossPriceUsd: 0.8,
      takeProfitPct: 25,
      tpSellPct: 50,
    };
    f.client.updateLevels(update);
    expect(socket.send).toHaveBeenCalledWith(JSON.stringify(update));
    socket.close();
    await vi.advanceTimersByTimeAsync(1000);
    f.sockets[1]!.open();
    f.sockets[1]!.authenticate(f.position.wallet);
    expect(
      f.sockets[1]!.send.mock.calls.map(
        ([frame]) => JSON.parse(frame) as unknown,
      ),
    ).toContainEqual({
      ...f.position,
      stopLossPriceUsd: 0.8,
      takeProfitPct: 25,
      tpSellPct: 50,
    });
    f.client.stop();
  });
  it("marks ticket-authenticated sockets ready on open without waiting for AUTH_OK", async () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const urls: string[] = [];
    const onEvent = vi.fn();
    const getTicket = vi.fn(async () => ({
      ticket: "a".repeat(32),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }));
    const client = new WsGuardClient(
      onEvent,
      async () => "jwt-secret",
      (url) => {
        urls.push(url);
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      Date.now,
      getTicket,
    );
    const position: GuardSubscribeMessage = {
      type: "SUBSCRIBE_POSITION",
      wallet: Keypair.generate().publicKey.toBase58(),
      mint: Keypair.generate().publicKey.toBase58(),
      platform: "axiom",
      entryPriceUsd: 1,
      antiRugEnabled: true,
      trailingStopEnabled: false,
      trailingStopPct: 10,
    };
    client.subscribe(position);
    client.start();
    await flush();
    expect(getTicket).toHaveBeenCalledExactlyOnceWith("jwt-secret");
    expect(urls[0]).toContain(`?ticket=${"a".repeat(32)}`);
    expect(urls[0]).not.toContain("jwt-secret");
    const socket = sockets[0]!;
    socket.open();
    expect(client.isConnected()).toBe(true);
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(position),
    );
    // Must not time out after 10s waiting for AUTH_OK.
    await vi.advanceTimersByTimeAsync(12_000);
    expect(socket.close).not.toHaveBeenCalled();
    expect(client.isConnected()).toBe(true);
    // Heartbeat runs normally at 18s.
    await vi.advanceTimersByTimeAsync(6_000);
    expect(socket.send).toHaveBeenCalledWith(expect.stringContaining("PING"));
    // Server events flow without AUTH_OK.
    const tick = {
      type: "PRICE_TICK",
      wallet: position.wallet,
      mint: position.mint,
      priceUsd: 1.2,
      marketCapUsd: 1200,
      peakPriceUsd: 1.2,
      pnlPct: 20,
      devHoldingPct: 5,
      timestamp: new Date().toISOString(),
    };
    socket.frame(JSON.stringify(tick));
    expect(onEvent).toHaveBeenCalledWith(tick);
    // Stray AUTH_OK is ignored without replaying subscriptions again.
    const sendsBefore = socket.send.mock.calls.length;
    socket.authenticate(position.wallet);
    expect(socket.send.mock.calls.length).toBe(sendsBefore);
    client.stop();
  });
});
