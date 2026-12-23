import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import { atlasName } from "@/atlas/content/atlasName";
import { hasCredits } from "@/atlas/content/hasCredits";
import { hasDatedEntries } from "@/atlas/content/hasDatedEntries";
import type { Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { AtlasNavMenu } from "@/atlas/AtlasNavMenu";
import { collectCharacterSecrets, type CollectedSecret } from "./collectCharacterSecrets";
import { getCharacterKey, setCharacterKey, forgetAll } from "./playerSecretsStore";
import { isSecureCryptoAvailable } from "./isSecureCryptoAvailable";
import { entityHref } from "@/atlas/deepLink";
import { usePageTitle } from "@/hooks/use-page-title";

function SafeHtml({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.replaceChildren(document.createRange().createContextualFragment(html));
  }, [html]);
  return <div ref={ref} />;
}

function SecretsBody({ entities, campaignId }: { entities: Entity[]; campaignId?: string }) {
  const [key, setKey] = useState<string | null>(() => getCharacterKey());
  const [found, setFound] = useState<CollectedSecret[]>([]);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!key) {
      setFound([]);
      setTried(false);
      return;
    }
    let alive = true;
    void collectCharacterSecrets(entities, key).then((r) => {
      if (alive) {
        setFound(r);
        setTried(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [key, entities]);

  const onSignIn = (value: string) => {
    setCharacterKey(value);
    setKey(value);
  };
  const onForget = () => {
    forgetAll();
    setKey(null);
    setFound([]);
    setTried(false);
  };

  if (!isSecureCryptoAvailable()) {
    return (
      <p className="text-sm text-muted-foreground">
        Secrets need a secure https connection to unlock on this device.
      </p>
    );
  }

  if (!key) {
    return (
      <>
        <p className="text-sm text-muted-foreground mb-4">
          Enter the key your DM gave you to see what only your character knows.
        </p>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = (e.currentTarget.elements.namedItem("k") as HTMLInputElement).value.trim();
            if (v) onSignIn(v);
          }}
        >
          <input
            name="k"
            type="text"
            aria-label="Your character key"
            placeholder="Your character key"
            className="min-h-10 min-w-0 flex-1 basis-40 border border-border rounded px-3 py-2 text-sm bg-background"
          />
          <button
            type="submit"
            className="min-h-10 px-4 py-2 bg-primary text-primary-foreground text-sm rounded hover:opacity-90"
          >
            Sign in
          </button>
        </form>
      </>
    );
  }

  return (
    <>
      <div className="flex justify-end mb-4">
        <button
          onClick={onForget}
          className="text-xs text-muted-foreground hover:text-foreground atlas-phone-target border border-border rounded px-3 py-1.5"
        >
          Forget on this device
        </button>
      </div>
      {!tried && <p className="text-sm text-muted-foreground">Searching…</p>}
      {tried && found.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No secrets found for that key. Check it with your DM.
        </p>
      )}
      <ul className="space-y-4">
        {found.map((s) => (
          <li key={`${s.entityId}:${s.secretId}`} className="border border-border rounded p-4">
            <SafeHtml html={s.html} />
            <Link
              to={entityHref(s.entityId, campaignId)}
              className="text-xs text-muted-foreground hover:text-foreground mt-2 inline-flex items-center atlas-phone-target"
            >
              On: {s.entityTitle}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function CharacterSecretsPage() {
  const { project, error } = useAtlasContent();
  usePageTitle("Your secrets");

  if (error || !project) {
    return <AtlasLoadState error={error} loading={!project} />;
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <a href="#secrets-main" className="skip-to-main">
        Skip to content
      </a>
      <AtlasNavMenu
        publishedAt={project.publishedAt}
        worldName={atlasName(project)}
        showTimeline={hasDatedEntries(project)}
        showCredits={hasCredits(project)}
      />
      <main id="secrets-main" className="flex-1 max-w-2xl mx-auto w-full px-4 py-8">
        <div className="flex items-center gap-2 mb-6">
          <Link
            to="/atlas"
            className="-ml-3 flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Back to atlas"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <h1 className="min-w-0 break-words text-2xl font-display">Your character's secrets</h1>
        </div>
        <SecretsBody entities={project.entities} campaignId={project.campaign?.id} />
      </main>
    </div>
  );
}
