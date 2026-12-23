import { expect, type Browser, type Page } from "@playwright/test";

/** A new visitor in their own browser profile, past the age check and on the start screen. */
export async function visitor(browser: Browser, path: string, options = {}): Promise<Page> {
  const page = await (await browser.newContext({ permissions: ["camera", "microphone"], ignoreHTTPSErrors: true, ...options })).newPage();
  page.on("pageerror", (e) => { throw e; });
  await page.goto(path);
  await ageCheck(page);
  return page;
}
export async function ageCheck(page: Page, year = "1990") {
  await expect(page.getByRole("heading", { name: "Before you say hello" })).toBeVisible();
  for (const [label, value] of [["Day", "5"], ["Month", "May"], ["Year", year]] as const) {
    await page.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
  }
  await page.getByRole("checkbox").click();
  await page.getByRole("button", { name: "Continue" }).click();
}
export const start = (p: Page) => p.getByRole("button", { name: "Start", exact: true }).click();
export const connected = (p: Page) => expect(p.getByText("Connected", { exact: true })).toBeVisible({ timeout: 25_000 });
export async function pair(browser: Browser, path: string) {
  const [a, b] = await Promise.all([visitor(browser, path), visitor(browser, path)]);
  await Promise.all([start(a), start(b)]);
  await Promise.all([connected(a), connected(b)]);
  return [a, b] as const;
}
export async function send(p: Page, text: string) { await p.getByRole("textbox", { name: "Write a message" }).fill(text); await p.getByRole("button", { name: "Send" }).click(); }
/** True only when the element is really playing frames, not just attached. */
export const playing = (p: Page) => expect.poll(() => p.getByTestId("remote-video").evaluate(async (v: HTMLVideoElement) => { const t = v.currentTime; await new Promise((r) => setTimeout(r, 400)); return v.videoWidth > 0 && v.currentTime > t; }), { timeout: 20_000 }).toBe(true);
export const closeAll = (...pages: Page[]) => Promise.all(pages.map((p) => p.context().close()));
