import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endpointPermissions } from "../build/endpointPermissions";

afterEach(() => vi.unstubAllEnvs());

describe("configured service-worker host permissions", () => {
  it("uses matching HTTPS/WSS defaults and documented extension endpoints without environment overrides", async () => {
    vi.stubEnv("VITE_API_URL", undefined);
    vi.stubEnv("VITE_WS_URL", undefined);
    vi.resetModules();
    const { DEFAULT_API_BASE_URL } = await import("../src/shared/apiClient");
    const { WsGuardClient } = await import("../src/background/wsGuardClient");
    expect(DEFAULT_API_BASE_URL).toBe("https://api.velti.fun");
    const socketFactory = vi.fn(() => ({
      readyState: 0,
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      send: vi.fn(),
      close: vi.fn(),
    }));
    const client = new WsGuardClient(
      () => {},
      async () => "test-token",
      socketFactory,
    );
    try {
      client.start();
      await Promise.resolve();
      await Promise.resolve();
      expect(socketFactory).toHaveBeenCalledWith(
        "wss://api.velti.fun/ws/guard",
      );
    } finally {
      client.stop();
    }
    expect(
      endpointPermissions([DEFAULT_API_BASE_URL, "wss://api.velti.fun"], true),
    ).toEqual(["https://api.velti.fun/*"]);
    const example = readFileSync(".env.example", "utf8");
    expect(example).toContain(`VITE_API_URL=${DEFAULT_API_BASE_URL}`);
    expect(example).toContain("VITE_WS_URL=wss://api.velti.fun");
  });
  it("keeps deprecated network integration settings out of .env.example", () => {
    const example = readFileSync("../.env.example", "utf8");
    expect(example).not.toMatch(/TON_|SYMBIOSIS_/);
  });
  it("grants only configured backend hosts and deduplicates API/WS origins", () => {
    expect(
      endpointPermissions([
        "https://api.example:3000/api",
        "wss://api.example:3000",
        "https://rpc.example/key",
      ]),
    ).toEqual(["https://api.example/*", "https://rpc.example/*"]);
  });
  it("supports existing development HTTP/WS endpoints by default", () => {
    expect(
      endpointPermissions(["http://127.0.0.1:3000", "ws://127.0.0.1:3000"]),
    ).toEqual(["http://127.0.0.1/*"]);
  });
  it.each(["http://api.example", "ws://api.example"])(
    "rejects insecure %s when TLS is required",
    (endpoint) => {
      expect(() => endpointPermissions([endpoint], true)).toThrow(
        "HTTPS and WSS",
      );
    },
  );
  it.each([
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:password@api.example",
  ])("rejects unsafe endpoint %s", (endpoint) => {
    expect(() => endpointPermissions([endpoint])).toThrow();
  });
});
