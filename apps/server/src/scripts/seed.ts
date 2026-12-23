import { DEFAULT_INTERESTS } from "@helloji/shared-config";
import { db } from "../services/db";

// Adds the starting interests. Existing ones, including any an admin renamed or hid, are left alone.
await db.interest.createMany({ data: DEFAULT_INTERESTS.map(([slug, label]) => ({ slug, label })), skipDuplicates: true });
await db.$disconnect();
console.log("Interests ready");
