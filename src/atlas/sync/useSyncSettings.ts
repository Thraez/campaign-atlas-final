export interface SyncSettings {
  vaultPath?: string;
  /** The world that vault goes to. */
  world?: string;
  /** Top-level vault folders the DM draws from. Empty/absent = the whole vault. */
  candidateFolders?: string[];
  ignoreGlobs?: string[];
  lastSyncAt?: string;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

async function postJson(url: string, body: unknown): Promise<void> {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`POST ${url} failed (${resp.status})${detail ? `: ${detail}` : ""}`);
  }
}

export async function loadSettings(): Promise<SyncSettings> {
  const data = await getJson<SyncSettings>("/__atlas/local/editor-settings.json");
  return data ?? {};
}

export async function saveSettings(settings: SyncSettings): Promise<void> {
  await postJson("/__atlas/local-write", {
    name: "editor-settings.json",
    contents: JSON.stringify(settings, null, 2),
  });
}
