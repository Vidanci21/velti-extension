import { ALL_ADAPTERS } from "./index";
export const terminalAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "terminal",
)!;
