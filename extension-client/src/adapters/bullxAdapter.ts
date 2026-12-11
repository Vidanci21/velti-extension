import { ALL_ADAPTERS } from "./index";
export const bullxAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "bullx",
)!;
