/**
 * An invented vault as messy as a real one (R-106): about 150 notes in the four
 * folders Sync reads, beside folders it must not. Every text that players must
 * never read holds a word that starts with `VEIL`, every one they should `OPEN`.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

export const FOLDERS = ["01_Lore", "02_Regions", "03_Entities", "04_Factions"];

const crlf = (s: string) => s.replace(/\n/g, "\r\n");

/** Names only the vault's DM notes have. */
export const DM_NAMES = ["Ashen Pact", "Voss the Unseen", "Grey Tithe", "Édric Vane"];

const NOTES: Record<string, string> = {
  // Folders inside folders, no properties.
  "01_Lore/The Long Ebb.md":
    "# The Long Ebb\n\nOPEN-ebb. The sea left for a year. See [[Low Quay#The harbour|the quay]] and [[Pell Marrow]].\n",
  "01_Lore/Ages/First/The Salt Oath.md":
    "OPEN-oath sworn in [[02_Regions/Coast/Low Quay|Low Quay]].\n\n%%VEIL-oath was a lie%%\n\n> [!info] Known to all\n> OPEN-callout text\n",
  "01_Lore/Ages/Second/The Glass Winter.md": crlf(
    "---\ntitle: The Glass Winter\naliases:\n  - The White Year\n  - Glasswinter\n---\nOPEN-winter was long.\n\n%%\nVEIL-winter was made\nby hand\n%%\n\nOPEN-winter-end.\n",
  ),
  // Properties that are odd or broken.
  "01_Lore/Broken Quotes.md":
    '---\ntitle: "The Broken\naliases: [a\n---\nOPEN? VEIL-broken-quotes.\n',
  "01_Lore/Tab In Properties.md": "---\ntitle: Tabs\n\ttags: x\n---\nVEIL-tabs.\n",
  "01_Lore/Colon Title.md": "---\ntitle: Tides: a history\n---\nVEIL-colon.\n",
  "01_Lore/Comma Tags.md":
    "---\ntags: history, sea\naliases: Tide Book, Book of Tides\n---\nOPEN-comma.\n",
  "01_Lore/Empty Properties.md": "---\n---\nOPEN-empty-properties.\n",
  "01_Lore/Never Closed Properties.md": "---\ntitle: Never Closed\nVEIL-never-closed?\n",
  "01_Lore/Number Title.md": "---\ntitle: 1042\ndate: 2024-01-05\n---\nOPEN-number.\n",
  "01_Lore/List Title.md": "---\ntitle: [One, Two]\ncssclass:\n---\nOPEN-list-title.\n",
  "01_Lore/Null Atlas.md": "---\natlas:\n---\nOPEN-null-atlas.\n",
  "01_Lore/Rule At The Top.md": "---\n\nOPEN-rule-first.\n\n---\n\nMore text.\n",
  // Who sees it, said in ways people write it.
  "01_Lore/Secret By Tag.md": "---\natlas:\n  visibility: dm\n---\nVEIL-by-tag.\n",
  "01_Lore/Secret By Publish.md": "---\npublish: false\n---\nVEIL-by-publish.\n",
  "01_Lore/Secret Typo.md": "---\natlas:\n  visibility: dm-only\n---\nVEIL-typo.\n",
  "01_Lore/Secret By Hashtag.md": "---\ntags: [dm-only]\n---\nVEIL-by-property-tag.\n",
  "01_Lore/Secret In Text.md": "visibility: dm\n\nVEIL-in-text.\n",
  // Hidden parts.
  "01_Lore/Open Block.md": "OPEN-before.\n\n%% VEIL-never-ends.\n\nVEIL-rest.\n",
  "01_Lore/Hashtag Block.md": "OPEN-hashtag.\n\n#dm-only\nVEIL-hashtag-block.\n\nmore\n",
  "01_Lore/Colon Block.md": "OPEN-colons.\n\n:::dm\nVEIL-colons\n:::\n\nOPEN-colons-after.\n",
  "01_Lore/Html Comment.md": "OPEN-html. <!-- VEIL-html -->\n",
  "01_Lore/Dm Callout.md": "OPEN-callouts.\n\n> [!dm] Only me\n> VEIL-dm-callout\n",
  "01_Lore/Code Block.md": "OPEN-code.\n\n```\n%% not hidden %%\n```\n",
  // Links to notes outside the four folders.
  "01_Lore/Rumours Of The Pact.md":
    "OPEN-rumours of the [[Ashen Pact]], [[Voss the Unseen|a stranger]], [[10_DMNotesAndSecrets/Grey Tithe#Price]] of [[Édric Vane]] and [[A Note Never Written]].\n\n![[Ashen Pact]]\n\n![[Low Quay#The harbour]]\n",
  "01_Lore/Table.md":
    "OPEN-table.\n\n| Who | Where |\n| --- | --- |\n| [[Pell Marrow\\|Pell]] | [[Low Quay]] |\n| x | %%VEIL-cell%% |\n",
  "01_Lore/Long Book.md": `OPEN-long.\n\n${"The tide came in and the tide went out.\n\n".repeat(2000)}[[Low Quay]]\n`,
  "01_Lore/Too Long Book.md": `OPEN-too-long.\n\n${"The tide came in and the tide went out.\n\n".repeat(30000)}`,
  "01_Lore/Nothing.md": "",
  "01_Lore/Only Spaces.md": "\n  \n",
  "01_Lore/UPPER CASE.MD": "OPEN-upper-ending.\n",
  "01_Lore/With Bom.md": "\uFEFF---\natlas:\n  visibility: dm\n---\nVEIL-bom.\n",

  // Names.
  "02_Regions/Coast/Low Quay.md":
    "---\naliases: [The Quay]\ntags: [settlement]\n---\nOPEN-quay.\n\n## The harbour\n\nOPEN-harbour. ![[harbour.png]] ![[harbour.png|300]] ![[missing.png]] ![[huge.png]] ![[secret-map.png]] ![[sheet.pdf]] ![[VEIL-throne.heic]] ![[VEIL-plan.excalidraw|300]] ![[VEIL-plan.excalidraw.md]]\n",
  "02_Regions/Coast/Côte d'Été.md": "OPEN-accent.\n",
  "02_Regions/Coast/Wren\u2019s Rest.md": "OPEN-curly.\n",
  "02_Regions/Inland/Wren's Rest.md": "OPEN-straight.\n",
  "02_Regions/Inland/Salt & Bone.md": "OPEN-ampersand.\n",
  "02_Regions/Inland/The Old Mill.md": "OPEN-mill-inland.\n",
  "02_Regions/Coast/The Old Mill.md": "OPEN-mill-coast.\n",
  "02_Regions/Inland/the old bridge.md": "OPEN-bridge-inland.\n",
  "02_Regions/Coast/The Old Bridge.md": "OPEN-bridge-coast.\n",
  "02_Regions/Inland/Łódź Øst.md": "OPEN-stroke.\n",
  "02_Regions/Inland/Город.md": "OPEN-cyrillic.\n",
  "02_Regions/Inland/!!!.md": "OPEN-signs.\n",
  "02_Regions/Inland/50% Hill (north).md": "OPEN-percent.\n",
  "02_Regions/Inland/Con.md": "OPEN-device.\n",
  "02_Regions/Inland/A %% B.md": "OPEN-odd-name.\n",
  "02_Regions/Inland/Local Link.md":
    "OPEN-local ![](../pictures/harbour.png) [x](file:///C:/me/x.pdf)\n",
  "02_Regions/Index.md": "---\natlas:\n  id: Regions Index!\n---\nOPEN-odd-id.\n",
  "02_Regions/Own Id.md": "---\natlas:\n  id: ../escape\n---\nOPEN-escape.\n",
  "02_Regions/Placed.md": "---\natlas:\n  visibility: player\n  x: 4\n  y: 5\n---\nOPEN-placed.\n",

  "03_Entities/NPCs/Pell Marrow.md":
    "---\naliases: Pell\natlas:\n  visibility: player\n---\nOPEN-pell. Fears [[Haldan Reeve]].\n\n%%VEIL-pell%%\n",
  "03_Entities/NPCs/Haldan Reeve.md": "VEIL-haldan is DM only.\n",
  "03_Entities/NPCs/Tie.md":
    "---\natlas:\n  visibility: player\n  relationships:\n    - { entity: haldan-reeve, type: ally, visibility: player }\n---\nOPEN-tie.\n",
  "04_Factions/The Eel Guild.md": "VEIL-guild counts eels for [[Haldan Reeve]].\n",

  // Not for Sync.
  "10_DMNotesAndSecrets/Ashen Pact.md": "VEIL-pact.\n",
  // As a Mac may write the name: the accent apart from its letter.
  [`10_DMNotesAndSecrets/${"Édric Vane".normalize("NFD")}.md`]: "VEIL-edric.\n",
  "10_DMNotesAndSecrets/Grey Tithe.md": "VEIL-tithe.\n",
  "05_Sessions/Voss the Unseen.md": "VEIL-voss.\n",
  "03_Entities/_drafts/Half Done.md": "VEIL-draft.\n",
  ".trash/Old.md": "VEIL-trash.\n",
  "Loose Note.md": "VEIL-root.\n",
};

export function put(vault: string, rel: string, text: string | Buffer): void {
  const abs = path.join(vault, ...rel.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

export async function writeMessyVault(vault: string): Promise<void> {
  for (const [rel, text] of Object.entries(NOTES)) put(vault, rel, text);
  // The plain ones, which are most of a vault.
  for (let i = 1; i <= 90; i++) {
    const folder = [
      "01_Lore/Tales",
      "02_Regions/Villages",
      "03_Entities/NPCs",
      "04_Factions/Guilds",
    ][i % 4];
    put(vault, `${folder}/Plain Note ${i}.md`, `Plain ${i}. See [[Plain Note ${(i % 90) + 1}]].\n`);
  }
  const picture = (size: number, background: string) =>
    sharp({ create: { width: size, height: size, channels: 3, background } })
      .png()
      .toBuffer();
  put(vault, "02_Regions/pictures/harbour.png", await picture(40, "#336699"));
  put(vault, "02_Regions/pictures/huge.png", Buffer.alloc(7 * 1024 * 1024, 1));
  put(vault, "10_DMNotesAndSecrets/secret-map.png", await picture(41, "#ff0000"));
}
