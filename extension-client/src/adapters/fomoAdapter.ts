import { ALL_ADAPTERS } from "./index";
export const fomoAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "fomo",
)!;
