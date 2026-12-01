import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

function encryptionKey() {
  const secret = process.env.API_KEY_ENCRYPTION_SECRET;
  if (!secret || !/^[A-Za-z0-9+/]{43}=$/.test(secret)) throw new Error("Credential encryption is not configured.");
  const key = Buffer.from(secret, "base64");
  if (key.length !== 32 || key.toString("base64") !== secret) throw new Error("Credential encryption is not configured.");
  return key;
}

function context(githubId: number) {
  if (!Number.isSafeInteger(githubId) || githubId <= 0) throw new Error("Invalid account.");
  return Buffer.from(`repopilot:ollama:${VERSION}:${githubId}`, "utf8");
}

export function encryptCredential(value: string, githubId: number) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce);
  cipher.setAAD(context(githubId));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [VERSION, nonce.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptCredential(value: string, githubId: number) {
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION || !parts.slice(1).every(part => /^[A-Za-z0-9_-]+$/.test(part))) throw new Error("Invalid encrypted credential.");
  const [, nonce, tag, ciphertext] = parts.map((part, index) => index === 0 ? Buffer.from(part) : Buffer.from(part, "base64url"));
  if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length < 1) throw new Error("Invalid encrypted credential.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), nonce);
  decipher.setAAD(context(githubId));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
