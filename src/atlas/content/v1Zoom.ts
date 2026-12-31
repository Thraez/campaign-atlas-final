import type { ZoomRangeV2 } from "./schemaV2";

/** The zoom range the viewer gave every map of the old format (v1): no DM chose it. */
export const V1_ZOOM: Readonly<ZoomRangeV2> = { min: -6, max: 4 };
