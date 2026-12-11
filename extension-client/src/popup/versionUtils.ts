function parseSemverParts(
  version: string | null | undefined,
): readonly [number, number, number] | null {
  if (typeof version !== "string") return null;
  const trimmed = version.trim().replace(/^v/i, "").split(/[-+]/, 1)[0];
  if (!trimmed || !/^\d+(?:\.\d+){0,2}$/.test(trimmed)) return null;
  const [major = 0, minor = 0, patch = 0] = trimmed
    .split(".")
    .map((part) => Number.parseInt(part, 10));
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return [major, minor, patch];
}

export function getExtensionVersion(): string {
  if (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime?.getManifest === "function"
  ) {
    const version = chrome.runtime.getManifest()?.version;
    if (typeof version === "string" && version.trim().length > 0) {
      return version.trim();
    }
  }
  return "1.0.0";
}

export function isRemoteVersionNewer(
  localVersion: string,
  remoteVersion: string | null | undefined,
): boolean {
  const local = parseSemverParts(localVersion);
  const remote = parseSemverParts(remoteVersion);
  if (!local || !remote) return false;
  for (let i = 0; i < 3; i += 1) {
    const r = remote[i] ?? 0;
    const l = local[i] ?? 0;
    if (r > l) return true;
    if (r < l) return false;
  }
  return false;
}
