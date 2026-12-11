import { ALL_ADAPTERS } from "./index";
export const dexscreenerAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "dexscreener",
)!;
