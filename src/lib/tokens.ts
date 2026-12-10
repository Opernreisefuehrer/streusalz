import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { signingSecret } from "./config";
import { AppError } from "./errors";

export function signToken(purpose: string, payload: unknown, validity: number | { revision: string }) {
  const scope = typeof validity === "number" ? { expires: Date.now() + validity * 1000 } : validity;
  const body = Buffer.from(JSON.stringify({ purpose, ...scope, payload })).toString("base64url");
  return `${body}.${createHmac("sha256", signingSecret()).update(body).digest("base64url")}`;
}
export function verifyToken<T>(token: string, purpose: string, validator: z.ZodType<T>, revision?: string): T {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) throw new AppError("Ungültige oder abgelaufene Sitzung. Bitte erneut versuchen.", 401);
  const expected = createHmac("sha256", signingSecret()).update(body).digest();
  const actual = Buffer.from(signature, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new AppError("Ungültige oder abgelaufene Sitzung. Bitte erneut versuchen.", 401);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch { throw new AppError("Ungültige Sitzung.", 401); }
  // During rollout, honor previously signed short-lived quotes only up to their original expiry.
  const envelope = z.object({ purpose: z.literal(purpose), payload: validator, revision: z.string().optional(), expires: z.number().optional() }).refine(value =>
    value.revision === undefined ? value.expires !== undefined && value.expires >= Date.now() : revision !== undefined && value.revision === revision
  ).safeParse(parsed);
  if (!envelope.success) throw new AppError("Die Sitzung oder Preisberechnung ist nicht mehr aktuell. Bitte erneut starten.", 401);
  return envelope.data.payload;
}
