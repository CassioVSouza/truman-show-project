// Plain one-line sentences for highlights, EN + PT-BR. Fixed phrases only: no log text, no hidden state.
import { stationLabel, type UiLang } from "../i18n";
import type { Highlight, HighlightType } from "../state/highlights";

const SENTENCES: Record<UiLang, Record<HighlightType, string>> = {
  en: {
    first_action: "Tried something new: {subject}",
    first_place: "Went somewhere new: {subject}",
    craft: "Made something: {subject}",
    repair: "Mended something: {subject}",
    note: "Wrote a note",
    map: "Drew a map",
    draft: "Wrote something it did not send",
    build: "Built something: {subject}",
    garden: "Worked in the garden",
    tool_broke: "A tool wore out: {subject}",
    memory_faded: "A memory faded away",
    memory_revived: "A memory came back",
    dream: "Had a dream",
    reading: "Read something on a new website",
    search: "Looked something up on the web",
    journal: "Wrote in the journal",
    discovery: "Found something new while reading",
  },
  "pt-BR": {
    first_action: "Tentou algo novo: {subject}",
    first_place: "Foi a um lugar novo: {subject}",
    craft: "Fez algo: {subject}",
    repair: "Consertou algo: {subject}",
    note: "Escreveu uma anotação",
    map: "Desenhou um mapa",
    draft: "Escreveu algo que não enviou",
    build: "Construiu algo: {subject}",
    garden: "Cuidou da horta",
    tool_broke: "Uma ferramenta se desgastou: {subject}",
    memory_faded: "Uma memória se apagou",
    memory_revived: "Uma memória voltou",
    dream: "Teve um sonho",
    reading: "Leu algo em um site novo",
    search: "Pesquisou algo na internet",
    journal: "Escreveu no diário",
    discovery: "Descobriu algo novo ao ler",
  },
};

const ACTIONS: Record<UiLang, Record<string, string>> = {
  en: {
    gather: "gathering",
    make_fire: "making a fire",
    cook: "cooking",
    boil_water: "boiling water",
    wear: "putting on clothing",
    treat_wound: "tending a wound",
    use_item: "using an item",
    repair_shelter: "repairing the shelter",
    fish: "fishing",
    chop: "chopping wood",
  },
  "pt-BR": {
    gather: "coletar",
    make_fire: "fazer fogo",
    cook: "cozinhar",
    boil_water: "ferver água",
    wear: "vestir roupas",
    treat_wound: "cuidar de um ferimento",
    use_item: "usar um item",
    repair_shelter: "consertar o abrigo",
    fish: "pescar",
    chop: "cortar lenha",
  },
};

export function highlightLine(lang: UiLang, h: Highlight): string {
  const template = SENTENCES[lang][h.type];
  if (!template.includes("{subject}")) return template;
  let subject = h.subject ?? "";
  if (h.type === "first_place") subject = stationLabel(lang, h.subject);
  else if (h.type === "first_action")
    subject = ACTIONS[lang][h.subject ?? ""] ?? (h.subject ?? "").replace(/_/g, " ");
  subject = subject.replace(/_/g, " ");
  return subject ? template.replace("{subject}", subject) : template.split(":")[0]!;
}

export { SENTENCES as HIGHLIGHT_SENTENCES };
