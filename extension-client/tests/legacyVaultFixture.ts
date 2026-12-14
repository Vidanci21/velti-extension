import { webcrypto } from "node:crypto";
import { Buffer } from "buffer";
import type { EncryptedWalletPayloadV2 } from "../src/wallet/crypto";

/** Historical V2 encryption format, independent of the current vault writer. */
export async function legacyV2Vault(
  material: Record<string, string>,
  password: string,
  publicKey: string | null,
  evmAddress = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94",
): Promise<EncryptedWalletPayloadV2> {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const header = {
    version: 2 as const,
    publicKey,
    evmAddress,
    hasMnemonic: material.mnemonic !== undefined,
    ivBase64: Buffer.from(iv).toString("base64"),
    saltBase64: Buffer.from(salt).toString("base64"),
    iterations: 310_000,
    createdAt: "2026-02-01T12:34:56.000Z",
    aadBound: true as const,
  };
  const passwordKey = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await webcrypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: header.iterations },
    passwordKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const plaintext = Buffer.from(JSON.stringify(material));
  try {
    const ciphertext = await webcrypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: new TextEncoder().encode(JSON.stringify(header)),
      },
      key,
      plaintext,
    );
    return {
      ...header,
      ciphertextBase64: Buffer.from(ciphertext).toString("base64"),
    };
  } finally {
    plaintext.fill(0);
  }
}
