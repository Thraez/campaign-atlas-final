export interface BrowseFilterState {
  q: string;
  type: string | null;
  /** One world of an atlas that has several. */
  world?: string | null;
}

export function parseBrowseFilterParams(params: URLSearchParams): BrowseFilterState {
  const q = params.get("q") ?? "";
  const type = params.get("type") || null;
  const world = params.get("world");
  return world ? { q, type, world } : { q, type };
}

export function serializeBrowseFilterParams(state: BrowseFilterState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.type) params.set("type", state.type);
  if (state.world) params.set("world", state.world);
  return params;
}
