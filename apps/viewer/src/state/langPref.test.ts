import { describe, expect, it } from "vitest";
import { LANG_STORAGE_KEY, loadLang, saveLang } from "./langPref";

const mem = (init: Record<string, string> = {}) => {
  const d = new Map(Object.entries(init));
  return {
    getItem: (k: string) => d.get(k) ?? null,
    setItem: (k: string, v: string) => void d.set(k, v),
    d,
  };
};
const throwing = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("denied");
  },
};

describe("language preference", () => {
  it("defaults to en, round-trips both languages", () => {
    const s = mem();
    expect(loadLang(s)).toBe("en");
    saveLang(s, "pt-BR");
    expect(s.d.get(LANG_STORAGE_KEY)).toBe("pt-BR");
    expect(loadLang(s)).toBe("pt-BR");
    saveLang(s, "en");
    expect(loadLang(s)).toBe("en");
  });
  it("ignores invalid values", () => {
    expect(loadLang(mem({ [LANG_STORAGE_KEY]: "fr" }))).toBe("en");
  });
  it("survives unavailable storage", () => {
    expect(loadLang(null)).toBe("en");
    expect(loadLang(throwing)).toBe("en");
    expect(() => saveLang(throwing, "pt-BR")).not.toThrow();
    expect(() => saveLang(null, "pt-BR")).not.toThrow();
  });
});
