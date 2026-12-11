import { ALL_ADAPTERS } from "./index";
export const pumpfunAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "pumpfun",
)!;
