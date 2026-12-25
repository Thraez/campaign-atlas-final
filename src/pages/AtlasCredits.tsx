import { useMemo } from "react";
import { Link } from "react-router";
import { Star } from "lucide-react";
import type { AtlasProject, Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { PageHeader } from "@/atlas/shell/PageHeader";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { entityHref } from "@/atlas/deepLink";
import { usePageTitle } from "@/hooks/use-page-title";
import { isPlayerVisible } from "@/atlas/content/visibility";
import { creditsForView } from "@/atlas/map/viewCredits";

/** One row on the credits page. Sourced either from an entity's coarse
 *  `credit` field or from a world-level `assetCredits` registry entry. */
interface CreditRow {
  key: string;
  title: string;
  typeLabel?: string;
  href?: string;
  credit: string;
}

/**
 * Aggregate credit rows from both sources: entity.credit (player-visible
 * entities only, unchanged from before) AND the assetCredits registry
 * (enabled, non-empty entries only), so attributions authored only via the
 * Asset Manager still show up here. De-duped so an asset whose registry
 * entry repeats an already-shown entity credit for the same image doesn't
 * produce a second row for the same attribution.
 */
function buildCreditRows(project: AtlasProject | null): CreditRow[] {
  if (!project) return [];
  const visibleEntities = (project.entities ?? []).filter((e) => isPlayerVisible(e.visibility));

  const entityRows: CreditRow[] = visibleEntities
    .filter((e) => e.credit && e.credit.trim() !== "")
    .map((e) => ({
      key: `entity:${e.id}`,
      title: e.title,
      typeLabel: e.type ? playerTypeLabel(e.type) : undefined,
      href: entityHref(e.id, project.campaign?.id),
      credit: e.credit as string,
    }));

  // Which visible entities use a given image src — used both to link an
  // asset-only row to an entity when possible, and to skip a duplicate row
  // when the registry just repeats that entity's own credit text.
  const ownersBySrc = new Map<string, Entity[]>();
  for (const e of visibleEntities) {
    for (const img of e.images ?? []) {
      const list = ownersBySrc.get(img) ?? [];
      list.push(e);
      ownersBySrc.set(img, list);
    }
  }

  // v2: every world's registry; its keys are the hashed names that ship, so a
  // map's image is listed by the map's name.
  const registry = creditsForView(project, null).assetCredits ?? {};
  const mapOfSrc = new Map<string, string>();
  for (const m of project.maps ?? []) {
    for (const l of m.layers ?? []) if (!mapOfSrc.has(l.src)) mapOfSrc.set(l.src, m.name);
  }
  const assetRows: CreditRow[] = [];
  for (const [src, entry] of Object.entries(registry)) {
    if (!entry.enabled || !entry.credit || entry.credit.trim() === "") continue;
    const owners = ownersBySrc.get(src) ?? [];
    if (owners.some((o) => o.credit === entry.credit)) continue; // already shown above
    const owner = owners[0];
    assetRows.push({
      key: `asset:${src}`,
      title: owner
        ? owner.title
        : ((project.ocean && mapOfSrc.get(src)) ?? src.split("/").pop() ?? src),
      typeLabel: owner?.type ? playerTypeLabel(owner.type) : undefined,
      href: owner ? entityHref(owner.id, project.campaign?.id) : undefined,
      credit: entry.credit,
    });
  }

  return [...entityRows, ...assetRows].sort((a, b) => a.title.localeCompare(b.title));
}

export default function AtlasCredits() {
  const { project, error, retry } = useAtlasContent();
  usePageTitle("Credits");

  const rows = useMemo(() => buildCreditRows(project), [project]);

  if (error || !project) {
    return <AtlasLoadState error={error} loading={!project} onRetry={retry} />;
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <a href="#credits-main" className="skip-to-main">
        Skip to content
      </a>
      <PageHeader project={project} title="Credits" page="credits" />
      <main id="credits-main" className="flex-1 max-w-2xl mx-auto w-full px-4 md:px-6 py-8">
        <h2 className="font-display text-2xl">Who drew this world</h2>
        <p className="mt-1 mb-6 font-prose text-base text-muted-foreground">
          The people behind the maps and pictures.
        </p>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16 text-muted-foreground text-sm text-center">
            <Star className="h-8 w-8 opacity-30" aria-hidden="true" />
            <p>No image credits have been added to this atlas yet.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {rows.map((row) => (
              <li key={row.key} className="py-3">
                <p className="break-words font-prose text-base">{row.credit}</p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                  {row.href ? (
                    <Link
                      to={row.href}
                      className="atlas-phone-target inline-flex items-center text-foreground underline decoration-border underline-offset-4 hover:text-primary"
                    >
                      {row.title}
                    </Link>
                  ) : (
                    <span className="text-foreground">{row.title}</span>
                  )}
                  {row.typeLabel && (
                    <span className="text-[0.625rem] uppercase tracking-wider">
                      {row.typeLabel}
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
