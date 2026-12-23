import { api } from "@helloji/validation";
import { hashPassword } from "../services/account.service";
import { db } from "../services/db";

// Usage: ADMIN_PASSWORD='…' npm run admin:create -- you@example.com [ROLE]
const [email, role = "SUPER_ADMIN"] = process.argv.slice(2);
const parsed = api.admin.createAdmin.safeParse({ email, role, password: process.env.ADMIN_PASSWORD });
if (!parsed.success) {
  console.error("Usage: ADMIN_PASSWORD='at least 12 characters' npm run admin:create -- you@example.com [SUPER_ADMIN|ADMIN|MODERATOR|ANALYST]");
  console.error(parsed.error.issues.map((i) => ` - ${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}
const p = parsed.data;
if (await db.adminUser.findUnique({ where: { email: p.email } })) {
  console.error("That admin already exists.");
  process.exit(1);
}
await db.adminUser.create({ data: { email: p.email, role: p.role, passwordHash: await hashPassword(p.password) } });
await db.$disconnect();
console.log(`Created ${p.role} ${p.email}. Sign in at /admin to set up two-step sign-in.`);
process.exit(0);
