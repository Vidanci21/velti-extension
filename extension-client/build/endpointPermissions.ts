/** Chrome host match patterns scope access to a host, across its ports. */
export function endpointPermissions(
  endpoints: readonly string[],
  requireTls = false,
): string[] {
  return [
    ...new Set(
      endpoints.map((endpoint) => {
        const url = new URL(endpoint);
        if (
          !["http:", "https:", "ws:", "wss:"].includes(url.protocol) ||
          url.username ||
          url.password
        ) {
          throw new Error(
            "Backend endpoints must use HTTP(S) or WS(S), without embedded credentials",
          );
        }
        if (requireTls && !["https:", "wss:"].includes(url.protocol)) {
          throw new Error("VITE_REQUIRE_TLS requires HTTPS and WSS endpoints");
        }
        const scheme =
          url.protocol === "ws:"
            ? "http:"
            : url.protocol === "wss:"
              ? "https:"
              : url.protocol;
        return `${scheme}//${url.hostname}/*`;
      }),
    ),
  ];
}
