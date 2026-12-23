import { expect, test } from "@playwright/test";

const PAGES = ["/", "/how-it-works", "/guidelines", "/safety", "/about", "/contact", "/terms", "/privacy", "/login", "/register", "/forgot-password", "/nowhere"];
for (const [name, viewport] of [["phone", { width: 375, height: 720 }], ["desktop", { width: 1440, height: 900 }]] as const)
  test(`every page loads without errors or sideways scrolling (${name})`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport, ignoreHTTPSErrors: true })).newPage(), errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/401|404/.test(m.text())) errors.push(m.text()); });
    for (const p of PAGES) {
      await page.goto(p);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
    await page.context().close();
  });

test("theme and language are remembered", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Theme" }).click();
  await page.getByRole("menuitem", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "Language", exact: true }).click();
  await page.getByRole("menuitem", { name: "Español" }).click();
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});

test("internal links all lead somewhere", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("contentinfo")).toBeVisible();
  const links = new Set(await page.locator("a[href^='/']").evaluateAll((a) => a.map((x) => x.getAttribute("href")!)));
  for (const l of links) { await page.goto(l); await expect(page.getByText("There's nothing at this address")).toHaveCount(0); }
});

test("register, save a profile, sign out and back in, delete", async ({ page }) => {
  const id = Date.now().toString(36), email = `e2e-${id}@example.com`, password = "correct horse 9 battery";
  await page.goto("/register");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Username").fill(`e2e_${id}`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: `e2e_${id}` })).toBeVisible();
  await page.getByLabel("About you").fill("I like maps");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("About you")).toHaveValue("I like maps");
  await page.getByRole("tab", { name: "Your data" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByLabel("Your password").fill(password);
  await page.getByRole("dialog").getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByText("Your data was deleted")).toBeVisible();
});
