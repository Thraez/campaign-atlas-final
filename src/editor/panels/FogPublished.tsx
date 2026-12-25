/** Whether a map's fog is published as it is here, and since when (ux-flows e, step 4). */
import { useEffect, useState } from "react";
import type { CampaignFileV2 } from "@/atlas/content/schemaV2";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { call } from "../api";
import { publishedText, type PublishedReply } from "../model/fogPublished";
import { Hint } from "./fields";

export function FogPublished({
  campaign,
  mapId,
  isPublic,
}: {
  campaign: CampaignFileV2;
  mapId: string;
  isPublic: boolean;
}) {
  const [reply, setReply] = useState<{ of: string; r: PublishedReply } | null>(null);
  const { id } = campaign;
  useEffect(() => {
    let live = true;
    const ask = () =>
      void call<PublishedReply>(`${PATHS.published}?campaign=${encodeURIComponent(id)}`)
        .then((r) => live && setReply({ of: id, r }))
        // Nice to know only.
        .catch(() => {});
    ask();
    window.addEventListener("focus", ask);
    return () => {
      live = false;
      window.removeEventListener("focus", ask);
    };
  }, [id]);
  const text = reply?.of === id ? publishedText(reply.r, campaign, mapId, isPublic) : null;
  return text && <Hint>{text}</Hint>;
}
