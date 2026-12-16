import crypto from "node:crypto";
import { ALGORITHM, getSecret } from "@/lib/encryption/shared";

const IV_HEX_RE = /^[0-9a-f]{24}$/i;
const AUTH_TAG_HEX_RE = /^[0-9a-f]{32}$/i;
const EVEN_HEX_RE = /^([0-9a-f]{2})*$/i;

/**
 * Decrypts a hex-encoded hash back into plaintext.
 * @param hash The composite hex string in the format `iv:authTag:content`.
 * @returns The original plaintext string.
 * @throws Error if the hash format is invalid or decryption fails (tampering/wrong secret).
 */
export function decrypt(hash: string): string {
  const parts = hash.split(":");

  if (parts.length !== 3) {
    throw new Error(
      "Invalid encrypted text format. Expected iv:authTag:content",
    );
  }

  const [ivHex, authTagHex, encryptedText] = parts;

  if (
    !IV_HEX_RE.test(ivHex) ||
    !AUTH_TAG_HEX_RE.test(authTagHex) ||
    !EVEN_HEX_RE.test(encryptedText)
  ) {
    throw new Error(
      "Invalid encrypted text format. Expected iv:authTag:content",
    );
  }

  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const decipher = crypto.createDecipheriv(ALGORITHM, getSecret(), iv);

  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedText, "hex", "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
}
