// Relative: `atlas:sync` runs this outside the app, where "@/" means nothing.
import { playerTypeLabel } from "../../atlas/content/typeLabel";

/** What a type of note is called on screen. */
export const typeName = (type: string) => playerTypeLabel(type.replace(/_/g, " ")) || "Note";
