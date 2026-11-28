// Decision 64: a log-only runtime warning when a Resident note/map/draft quotes hidden-state words.
// Observation only (hard rule 4): it never blocks, rewrites, drops or alters the Resident's text or any prompt.
// Reuses the leak scanner, costs no LLM call, and never throws.
import { Appraisal, BodyState, OrganismState, Physiology } from "@truman/contracts";
import { scanPrompt, strictHiddenNames, type Leak } from "./leak-scan";

export const NOTE_WARN_KINDS = ["hidden_name", "bar_or_number", "hidden_value"] as const;
export type NoteWarnKind = (typeof NOTE_WARN_KINDS)[number];

const HIDDEN_NAMES = (): string[] =>
  strictHiddenNames([
    ...Object.keys(OrganismState.shape),
    ...Object.keys(Physiology.shape),
    ...Object.keys(Appraisal.shape),
    ...Object.keys(BodyState.shape),
    "appraisal",
    "temperament",
    "organism",
    "physiology",
    "vitals",
    "emotion_label",
    "prediction_error",
  ]);

export interface NoteWarning {
  kind: NoteWarnKind;
  match: string;
}

/** Hidden-state matches in `text` (deduplicated). Returns [] on any error. The text is only read. */
export function scanNoteText(text: string, hiddenValues: string[] = []): NoteWarning[] {
  try {
    const leaks: Leak[] = scanPrompt(
      text,
      {
        hiddenNames: HIDDEN_NAMES(),
        secrets: [],
        hiddenValues,
        framingWords: [],
        emotionLabels: [],
      },
      { untrustedSource: "internal", scanResidentText: false },
    );
    const seen = new Set<string>();
    const out: NoteWarning[] = [];
    for (const l of leaks) {
      if (!(NOTE_WARN_KINDS as readonly string[]).includes(l.kind)) continue;
      const key = `${l.kind}:${l.match}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: l.kind as NoteWarnKind, match: l.match });
    }
    return out;
  } catch {
    return [];
  }
}

export interface NoteWarnEntry {
  kind: "system";
  text: string;
  data: {
    warning: "hidden_words_in_note";
    note_id: number;
    note_kind: string;
    matches: NoteWarning[];
  };
}

/** A Lab log entry for the warning, or null when nothing matched. Never throws. */
export function noteWarnEntry(
  note: { id: number; kind: string; title?: string | null; text: string },
  hiddenValues: string[] = [],
): NoteWarnEntry | null {
  try {
    const matches = scanNoteText(`${note.title ?? ""}\n${note.text}`, hiddenValues);
    if (matches.length === 0) return null;
    const kinds = [...new Set(matches.map((m) => m.kind))].join(", ");
    return {
      kind: "system",
      text: `warning: ${note.kind} ${note.id} contains hidden-state words (${kinds}); logged only, text unchanged`,
      data: { warning: "hidden_words_in_note", note_id: note.id, note_kind: note.kind, matches },
    };
  } catch {
    return null;
  }
}
