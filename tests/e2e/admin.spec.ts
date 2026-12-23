import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { base32Decode, totp } from "../../apps/server/src/utils/crypto";
import { closeAll, pair, send } from "./helpers";

const external = process.env.E2E_BASE_URL;

test("moderator signs in with two steps, reads evidence, restricts, and the person can appeal", async ({ browser, page }, info) => {
  const email = `admin-${Date.now()}@example.com`, password = "a long admin password";
  const [cmd, args] = external ? ["docker", ["compose", "exec", "-T", "-e", `ADMIN_PASSWORD=${password}`, "server", "node", "dist/create-admin.js", email]] as const : ["npm", ["run", "admin:create", "--", email]] as const;
  execFileSync(cmd, [...args], { env: { ...process.env, ADMIN_PASSWORD: password } });

  const [a, b] = await pair(browser, "/text"), line = `You are awful, ${Math.random().toString(36).replace(/[^a-z]/g, "")}`;
  await send(b, line);
  await expect(a.getByText(line)).toBeVisible();
  await a.getByRole("button", { name: "Report" }).click();
  await a.getByRole("radio", { name: /Threat/i }).check();
  await a.getByLabel("Anything else? (optional)").fill(line);
  await a.getByRole("button", { name: "Send report" }).click();
  await expect(a.getByRole("heading", { name: "Report sent" })).toBeVisible();

  await page.goto(info.config.metadata.admin);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  const secret = await page.getByTestId("secret").innerText();
  await page.getByLabel("6-digit code").fill(totp(base32Decode(secret), Date.now()));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  for (const l of ["Appeals", "Restrictions", "Interests", "Matching", "System health", "Team", "Audit log"]) { await page.getByRole("link", { name: l, exact: true }).click(); await expect(page.getByRole("heading", { level: 1, name: l })).toBeVisible(); }

  await page.getByRole("link", { name: "Reports", exact: true }).click();
  // Urgent first, then oldest first, so ours is the last of the threats.
  await page.getByRole("row", { name: /Threat/i }).last().getByRole("link").click();
  await expect(page.getByText(line)).toBeVisible();
  await page.getByRole("button", { name: "Open messages" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: line })).toContainText("Reported person");
  await page.getByRole("combobox", { name: "Action" }).click();
  await page.getByRole("option", { name: "Restrict for a while" }).click();
  await page.getByLabel("Why").fill("Clear threat");
  await page.getByRole("button", { name: "Close report" }).click();
  await expect(page.getByRole("heading", { name: "Closed" })).toBeVisible();

  await b.reload();
  await expect(b.getByRole("heading", { name: "Your access is restricted" })).toBeVisible();
  await b.getByLabel("Tell us what happened").fill("It was a joke between us, sorry about that.");
  await b.getByRole("button", { name: "Send appeal" }).click();
  await expect(b.getByText("Your appeal is waiting for a moderator")).toBeVisible();

  await page.getByRole("link", { name: "Appeals", exact: true }).click();
  const card = page.getByRole("listitem").filter({ hasText: "It was a joke between us" }).last();
  await card.getByLabel("Your reply").fill("Please be careful next time.");
  await card.getByRole("button", { name: "Accept and lift" }).click();
  await expect(page.getByText("Appeal accepted, restriction lifted")).toBeVisible();
  await b.reload();
  await expect(b.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await closeAll(a, b);
});
