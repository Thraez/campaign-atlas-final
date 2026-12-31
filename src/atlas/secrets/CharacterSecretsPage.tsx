import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { KeyRound } from "lucide-react";
import type { Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/atlas/shell/PageHeader";
import { collectCharacterSecrets, type CollectedSecret } from "./collectCharacterSecrets";
import {
  anyOpenedInVisit,
  forgetAll,
  getCharacterKey,
  onOpenedChange,
  setCharacterKey,
} from "./playerSecretsStore";
import { isSecureCryptoAvailable } from "./isSecureCryptoAvailable";
import { entityHref } from "@/atlas/deepLink";
import { usePageTitle } from "@/hooks/use-page-title";

function SafeHtml({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.replaceChildren(document.createRange().createContextualFragment(html));
  }, [html]);
  return <div ref={ref} className="atlas-prose" />;
}

function SecretsBody({ entities, campaignId }: { entities: Entity[]; campaignId?: string }) {
  const [key, setKey] = useState<string | null>(() => getCharacterKey());
  const [found, setFound] = useState<CollectedSecret[]>([]);
  const [tried, setTried] = useState(false);
  const keyField = useRef<HTMLInputElement>(null);
  /** Something a password opened, on any page, is still open. */
  const opened = useSyncExternalStore(onOpenedChange, anyOpenedInVisit);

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
    // The last key's answer goes before this one's is in.
    if (value !== key) setTried(false);
    setFound([]);
    setKey(value);
  };
  const onForget = () => {
    // The button goes with what it forgot: the keyboard goes on in the key field, once that is there.
    flushSync(() => {
      forgetAll();
      setKey(null);
      setFound([]);
      setTried(false);
    });
    keyField.current?.focus();
  };

  if (!isSecureCryptoAvailable()) {
    return (
      <p className="text-sm text-muted-foreground">
        Secrets only open on a secure page. Check that the address begins with https.
      </p>
    );
  }

  const keyForm = (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = (e.currentTarget.elements.namedItem("k") as HTMLInputElement).value.trim();
        if (v) onSignIn(v);
      }}
    >
      <Input
        ref={keyField}
        name="k"
        type="text"
        aria-label="Your character key"
        placeholder="Your character key"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        // 16px on a phone: iOS zooms the page into anything smaller.
        className="min-h-10 min-w-0 flex-1 basis-40 text-base md:text-sm"
      />
      <Button type="submit">Sign in</Button>
    </form>
  );

  const forget = (
    <Button variant="ghost" size="sm" onClick={onForget} className="mt-6 max-md:min-h-10">
      Forget on this device
    </Button>
  );

  if (!key) {
    return (
      <>
        <p className="mb-4 font-prose text-base text-muted-foreground">
          Enter the key your DM gave you to see what only your character knows. This device
          remembers it until you say otherwise.
        </p>
        {keyForm}
        {opened && (
          <>
            <p className="mt-8 font-prose text-base text-muted-foreground">
              What you opened with a password stays open until you reload the page, or forget it
              here.
            </p>
            {forget}
          </>
        )}
      </>
    );
  }

  const none = tried && found.length === 0;
  return (
    <>
      {!tried && (
        <p role="status" className="text-sm text-muted-foreground">
          Searching…
        </p>
      )}
      {none && (
        <div className="space-y-4">
          <p role="status" className="font-prose text-base text-muted-foreground">
            This key opens nothing here. Check it first: every letter has to be right. If it is,
            there may be nothing for you yet. Ask your DM.
          </p>
          {keyForm}
        </div>
      )}
      <ul className="space-y-4">
        {found.map((s) => (
          <li
            key={`${s.entityId}:${s.secretId}`}
            className="rounded-lg border border-border border-l-2 border-l-primary bg-card p-4"
          >
            <SafeHtml html={s.html} />
            <Link
              to={entityHref(s.entityId, campaignId)}
              className="atlas-phone-target mt-2 inline-flex items-center text-sm text-primary underline-offset-4 hover:underline"
            >
              On: {s.entityTitle}
            </Link>
          </li>
        ))}
      </ul>
      {forget}
    </>
  );
}

export default function CharacterSecretsPage() {
  const { project, error, retry } = useAtlasContent();
  usePageTitle("Your secrets");

  if (error || !project) {
    return <AtlasLoadState error={error} loading={!project} onRetry={retry} />;
  }

  return (
    <div className="atlas-page min-h-screen bg-background flex flex-col">
      <a href="#secrets-main" className="skip-to-main">
        Skip to content
      </a>
      <PageHeader project={project} title="Secrets" page="secrets" />
      <main id="secrets-main" className="flex-1 max-w-2xl mx-auto w-full px-4 md:px-6 py-8">
        {/* With large text on a phone no wider than its longest word allows. */}
        <h2 className="mb-4 flex items-center gap-3 font-display text-[length:min(1.5rem,10vw)] leading-tight">
          <KeyRound className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 break-words">Your character's secrets</span>
        </h2>
        <SecretsBody entities={project.entities} campaignId={project.campaign?.id} />
      </main>
    </div>
  );
}
