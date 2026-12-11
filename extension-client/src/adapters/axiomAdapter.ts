import { ALL_ADAPTERS } from "./index";
export const axiomAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "axiom",
)!;
