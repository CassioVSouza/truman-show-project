import { describe, expect, test } from "vitest";
import { Action } from "@truman/contracts";
import { createWebTools, extractLinks } from "./web";
import { menuLines, ALL_ACTIONS } from "../prompts";
import { buildPrompt } from "../prompts/build";
import { cleanInput } from "../prompts/fixtures/clean-input";
import { EMOTION_LABELS, FRAMING_WORDS, scanPrompt, strictHiddenNames } from "../prompts/leak-scan";
import { FAKE_SECRETS, hiddenKeyNames, hiddenValueStrings } from "../prompts/fixtures/hidden";

const long = "word ".repeat(4000); // 20000 chars
const html = `<html><body><p>${long}</p><a href="/b?x=1&amp;y=2">Next page</a> <a href="https://other.example/c#top">Other</a> <a href="javascript:alert(1)">bad</a> <a href="#frag">same</a></body></html>`;
const page = async () =>
  new Response(html, { status: 200, headers: { "content-type": "text/html" } });

describe("deeper web reading", () => {
  test("extractLinks resolves, dedupes, drops non-http and fragments", () => {
    const l = extractLinks(html, "https://site.example/a/");
    expect(l.map((x) => x.url)).toEqual([
      "https://site.example/b?x=1&y=2",
      "https://other.example/c",
    ]);
    expect(l[0]!.text).toBe("Next page");
  });

  test("long page shows a window, continues with from, and lists links", async () => {
    const tools = createWebTools({ fetchFn: page });
    const a = await tools.readPage("https://site.example/a");
    expect(a.ok).toBe(true);
    expect(a.text).toMatch(/more characters.*from=6400/);
    expect(a.text).toContain("(https://site.example/b?x=1&y=2)");
    expect(a.text.length).toBeLessThanOrEqual(8000);
    const b = await tools.readPage("https://site.example/a", 6400);
    expect(b.ok).toBe(true);
    expect(b.text).toMatch(/from=12800/);
    const end = await tools.readPage("https://site.example/a", 999999);
    expect(end.text).toContain("nothing more on this page");
  });

  test("followed links still pass the fetch guard (SSRF)", async () => {
    let called = 0;
    const tools = createWebTools({
      fetchFn: async () => {
        called++;
        return page();
      },
    });
    for (const u of [
      "http://169.254.169.254/latest",
      "https://127.0.0.1/x",
      "https://localhost/",
      "file:///etc/passwd",
      "https://[::1]/",
    ]) {
      const r = await tools.readPage(u, 100);
      expect(r.ok).toBe(false);
    }
    expect(called).toBe(0);
  });

  test("a redirect from a followed link into a private address is refused", async () => {
    const tools = createWebTools({
      fetchFn: async () =>
        new Response(null, { status: 302, headers: { location: "http://10.0.0.5/admin" } }),
    });
    const r = await tools.readPage("https://site.example/b");
    expect(r.ok).toBe(false);
  });

  test("action schema accepts optional from and rejects negatives", () => {
    const base = { thought: "t", intent: "to read", expectation: "more" };
    expect(
      Action.safeParse({ type: "read_page", url: "https://a.example/", ...base }).success,
    ).toBe(true);
    expect(
      Action.safeParse({ type: "read_page", url: "https://a.example/", from: 6400, ...base })
        .success,
    ).toBe(true);
    expect(
      Action.safeParse({ type: "read_page", url: "https://a.example/", from: -1, ...base }).success,
    ).toBe(false);
  });

  test("menu wording for read_page is leak-clean", () => {
    const text = buildPrompt(cleanInput({ availableActions: menuLines(ALL_ACTIONS) }));
    const all = `${text.system}\n${text.messages.map((m) => m.content).join("\n")}`;
    expect(all).toContain("read_page");
    expect(
      scanPrompt(all, {
        hiddenNames: strictHiddenNames(hiddenKeyNames()),
        secrets: Object.values(FAKE_SECRETS),
        hiddenValues: hiddenValueStrings(),
        framingWords: FRAMING_WORDS,
        emotionLabels: EMOTION_LABELS,
      }),
    ).toEqual([]);
  });
});
