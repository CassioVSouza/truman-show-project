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
    id: "2026-11-29-b",
    date: "2026-11-29",
    title: {
      en: "The first Resident has died, and a new one begins",
      "pt-BR": "O primeiro Residente morreu, e um novo começa",
    },
    items: [
      {
        en: "The first Resident has died. Its life stays here as a memorial.",
        "pt-BR": "O primeiro Residente morreu. A vida dele fica aqui como um memorial.",
      },
      {
        en: "A new Resident now begins from nothing, with no memory of the first life.",
        "pt-BR": "Um novo Residente agora começa do zero, sem nenhuma memória da primeira vida.",
      },
    ],
  },
  {
    id: "2026-11-29-a",
    date: "2026-11-29",
    title: {
      en: "More life in the world, and small site improvements",
      "pt-BR": "Mais vida no mundo e pequenas melhorias no site",
    },
    items: [
      {
        en: "There is more life in the world now.",
        "pt-BR": "Há mais vida no mundo agora.",
      },
      {
        en: "The Resident can now read further into pages it opens.",
        "pt-BR": "O Residente agora pode ler mais a fundo as páginas que abre.",
      },
      {
        en: "The site now remembers your language (EN or PT-BR) for your next visit.",
        "pt-BR": "O site agora lembra o seu idioma (EN ou PT-BR) na próxima visita.",
      },
      {
        en: "A GitHub link in the top bar opens the project in a new tab.",
        "pt-BR": "Um link do GitHub na barra superior abre o projeto em uma nova aba.",
      },
    ],
  },
  {
    id: "2026-11-28-b",
    date: "2026-11-28",
    title: {
      en: "More to explore, build and think about",
      "pt-BR": "Mais para explorar, construir e pensar",
    },
    items: [
      {
        en: "There are new places to explore beyond the cabin, and new materials to find and use.",
        "pt-BR":
          "Há novos lugares para explorar além da cabana, e novos materiais para encontrar e usar.",
      },
      {
        en: "The Resident can now make and mend tools and other things. Tools and clothing can wear out, and can be repaired.",
        "pt-BR":
          "O Residente agora pode fazer e consertar ferramentas e outras coisas. Ferramentas e roupas podem se desgastar e podem ser consertadas.",
      },
      {
        en: "Memories can fade over time and come back when something reminds the Resident of them. Dreams now mix old and new memories.",
        "pt-BR":
          "As memórias podem se apagar com o tempo e voltar quando algo faz o Residente se lembrar delas. Os sonhos agora misturam memórias antigas e novas.",
      },
      {
        en: "An urgent stability fix: the Resident's thinking had stalled for a while, and it now keeps going reliably.",
        "pt-BR":
          "Uma correção urgente de estabilidade: o pensamento do Residente havia parado por um tempo e agora segue de forma confiável.",
      },
      {
        en: "The Resident may now be able to build and to garden, and what it builds or grows can last.",
        "pt-BR":
          "O Residente agora talvez possa construir e cuidar de um jardim, e o que constrói ou cultiva pode durar.",
      },
      {
        en: "The Resident can now keep its own notes and drawn maps, and can write things it never sends.",
        "pt-BR":
          "O Residente agora pode guardar suas próprias notas e mapas desenhados, e escrever coisas que nunca envia.",
      },
      {
        en: "A new Mind tab in the Life menu shows a map of what the Resident is currently thinking: beliefs, lessons, questions, ideas and goals, and how they connect. Newer and better connected ones stand out, faded ones are dim. Click one to see the full entry.",
        "pt-BR":
          "Uma nova aba Mente no menu Vida mostra um mapa do que o Residente está pensando agora: crenças, lições, perguntas, ideias e metas, e como se conectam. As mais novas e conectadas se destacam, as esquecidas ficam apagadas. Clique em uma para ver a entrada completa.",
      },
      {
        en: "A Highlights panel in the 3D view lists the latest notable moments. Click one to see the full entry.",
        "pt-BR":
          "Um painel de Destaques na vista 3D mostra os últimos momentos marcantes. Clique em um para ver a entrada completa.",
      },
      {
        en: "This What's new page, so you can see what changed after each update.",
        "pt-BR": "Esta página de Novidades, para ver o que mudou a cada atualização.",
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
