export interface BrowseFilterState {
  q: string;
  type: string | null;
  /** One world of an atlas that has several. */
  world?: string | null;
  /** Browse: only what the player wrote a note on (`mine=1`). */
  mine?: boolean;
}

export function parseBrowseFilterParams(params: URLSearchParams): BrowseFilterState {
  const world = params.get("world");
  return {
    q: params.get("q") ?? "",
    type: params.get("type") || null,
    ...(world ? { world } : {}),
    ...(params.get("mine") === "1" ? { mine: true } : {}),
  };
}

export function serializeBrowseFilterParams(state: BrowseFilterState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.type) params.set("type", state.type);
  if (state.world) params.set("world", state.world);
  if (state.mine) params.set("mine", "1");
  return params;
}
