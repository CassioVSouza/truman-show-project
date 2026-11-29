// Remembers the chosen UI language in this browser only (no server calls).
import type { UiLang } from "../i18n";

export const LANG_STORAGE_KEY = "truman.uiLang";
export const DEFAULT_LANG: UiLang = "en";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function isUiLang(v: unknown): v is UiLang {
  return v === "en" || v === "pt-BR";
}

/** Saved language, or the default when storage is missing, throws or holds an invalid value. */
export function loadLang(store: StorageLike | null): UiLang {
  try {
    const v = store ? store.getItem(LANG_STORAGE_KEY) : null;
    return isUiLang(v) ? v : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

export function saveLang(store: StorageLike | null, lang: UiLang): void {
  if (!store || !isUiLang(lang)) return;
  try {
    store.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignored: the choice just won't persist
  }
}
