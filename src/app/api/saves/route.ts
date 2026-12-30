// Optional cloud saves. The 12-character random code acts as the secret; no personal data is stored.
import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cloudSaves } from "@/db/schema";

export const dynamic = "force-dynamic";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE = /^[A-Z2-9]{12}$/;
const MAX_BYTES = 20_000;

const UNAVAILABLE = () =>
  Response.json({ error: "Cloud saves are unavailable" }, { status: 503 });

export async function GET(req: Request) {
  if (!db) return UNAVAILABLE();
  const code = new URL(req.url).searchParams.get("code") ?? "";
  if (!CODE.test(code)) return Response.json({ error: "Codes are 12 letters and numbers" }, { status: 400 });
  try {
    const [row] = await db.select().from(cloudSaves).where(eq(cloudSaves.code, code));
    return row ? Response.json({ data: row.data }) : Response.json({ error: "Save not found" }, { status: 404 });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Cloud saves are unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  if (!db) return UNAVAILABLE();
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return Response.json({ error: "Save too large" }, { status: 413 });
  let body: { code?: unknown; data?: { v?: unknown; party?: unknown; heroes?: unknown } };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const data = body?.data;
  if (!data || data.v !== 1 || !Array.isArray(data.party) || typeof data.heroes !== "object") return Response.json({ error: "Invalid save data" }, { status: 400 });
  const code = typeof body.code === "string" && CODE.test(body.code) ? body.code : Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  try {
    await db.insert(cloudSaves).values({ code, data }).onConflictDoUpdate({ target: cloudSaves.code, set: { data, updatedAt: new Date() } });
    return Response.json({ code });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Cloud saves are unavailable" }, { status: 503 });
  }
}
