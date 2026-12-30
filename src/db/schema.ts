import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const cloudSaves = pgTable("cloud_saves", {
  code: text("code").primaryKey(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
