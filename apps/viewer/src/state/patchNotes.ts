// Patch notes (decisions 54, 56, 57): hardcoded, plain, non-technical, EN + PT-BR.
// Rules for writing entries: describe features in general terms only. Never name recipes, items or
// places that have not been found, never mention hidden state, and keep it spoiler free.
// An entry may carry an image stored under the viewer's local images folder (public/images/...),
// shipped with the build, with alt text in both languages. Entries without a safe image stay text-only.

export interface PatchNoteImage {
  /** Path relative to the site root, e.g. "images/whats-new/highlights.png". */
  src: string;
  alt: { en: string; "pt-BR": string };
}

export interface PatchNoteEntry {
  /** Short stable string; the latest entry's id is what "seen" is compared against. */
  id: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  title: { en: string; "pt-BR": string };
  items: Array<{ en: string; "pt-BR": string }>;
  image?: PatchNoteImage;
}

/** Newest first. Add new entries at the top. */
export const PATCH_NOTES: readonly PatchNoteEntry[] = [
  {
    id: "2026-11-28-a",
    date: "2026-11-28",
    title: {
      en: "A bigger world and a richer inner life",
      "pt-BR": "Um mundo maior e uma vida interior mais rica",
    },
    items: [
      {
        en: "There are new places to explore beyond the cabin.",
        "pt-BR": "Há novos lugares para explorar além da cabana.",
      },
      {
        en: "The Resident can now make and mend tools, and tools can wear out.",
        "pt-BR":
          "O Residente agora pode fazer e consertar ferramentas, e as ferramentas podem se desgastar.",
      },
      {
        en: "Memories can fade over time, and they can come back when something reminds the Resident of them.",
        "pt-BR":
          "As memórias podem se apagar com o tempo e voltar quando algo faz o Residente se lembrar delas.",
      },
      {
        en: "Dreams now mix old and new memories.",
        "pt-BR": "Os sonhos agora misturam memórias antigas e novas.",
      },
      {
        en: "A new Highlights panel in the 3D view lists the latest notable moments. Click one to see the full entry.",
        "pt-BR":
          "Um novo painel de Destaques na vista 3D mostra os últimos momentos marcantes. Clique em um para ver a entrada completa.",
      },
      {
        en: "A What's new page, which you are reading now, so you can see what changed after each update.",
        "pt-BR":
          "Uma página de Novidades, que você está lendo agora, para ver o que mudou a cada atualização.",
      },
    ],
  },
];

export const PATCH_NOTES_STORAGE_KEY = "truman.whatsNew.seen";

export function latestPatchNoteId(notes: readonly PatchNoteEntry[] = PATCH_NOTES): string | null {
  return notes[0]?.id ?? null;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function safeGet(store: StorageLike | null): string | null {
  try {
    return store ? store.getItem(PATCH_NOTES_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

/** True when the latest note has not been marked as seen in this browser. */
export function hasUnseenPatchNotes(
  store: StorageLike | null,
  notes: readonly PatchNoteEntry[] = PATCH_NOTES,
): boolean {
  const latest = latestPatchNoteId(notes);
  if (!latest) return false;
  return safeGet(store) !== latest;
}

/** Stores the latest note id. Storage failures (private mode, quota) are ignored. */
export function markPatchNotesSeen(
  store: StorageLike | null,
  notes: readonly PatchNoteEntry[] = PATCH_NOTES,
): void {
  const latest = latestPatchNoteId(notes);
  if (!latest || !store) return;
  try {
    store.setItem(PATCH_NOTES_STORAGE_KEY, latest);
  } catch {
    // ignored: the modal will simply show again next visit
  }
}
