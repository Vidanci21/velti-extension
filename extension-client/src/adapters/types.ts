import type { TradingPlatform } from "../../../shared-contracts/api-types";

export interface TradingTerminalAdapter {
  readonly id: TradingPlatform;
  readonly label: string;
  readonly tier: "priority" | "coverage";
  readonly hosts: readonly string[];
  matchesHost(hostname: string): boolean;
  extractMint(url: URL, doc: Document): string | null;
  extractTarget?(
    url: URL,
    doc: Document,
  ): { address: string; chain: "solana" } | null;
  getMountPoint(doc: Document): Element | null;
  findChartContainer?(doc: Document): HTMLElement | null;
}
