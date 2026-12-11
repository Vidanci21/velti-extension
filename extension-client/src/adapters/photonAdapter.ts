import { ALL_ADAPTERS } from "./index";
export const photonAdapter = ALL_ADAPTERS.find(
  (adapter) => adapter.id === "photon",
)!;
