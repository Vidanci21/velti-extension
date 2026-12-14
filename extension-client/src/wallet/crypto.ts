import "../shared/polyfills";
import {
  generateMnemonic,
  mnemonicToSeedSync,
  validateMnemonic,
} from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { Buffer } from "buffer";
import nacl from "tweetnacl";
import { assertStrongVaultPassword } from "./passwordPolicy";

export interface EncryptedWalletPayload {
  readonly version: 1;
  readonly publicKey: string;
  readonly ciphertextBase64: string;
  readonly ivBase64: string;
  readonly saltBase64: string;
  readonly iterations: number;
  readonly createdAt: string;
  /** Absent only in legacy, unauthenticated-metadata payloads. */
  readonly aadBound?: boolean;
}

const ITERATIONS = 310_000;
const MAX_ITERATIONS = 2_000_000;
const toBase64 = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64");

export function zeroize(bytes: Uint8Array): void {
  bytes.fill(0);
}

/** web3.js secretKey is a copying getter. Wipe the owned backing array instead. */
export function zeroizeKeypair(keypair: Keypair): void {
  const internal: unknown = Reflect.get(keypair, "_keypair");
  if (typeof internal !== "object" || internal === null) {
    throw new Error("Unsupported keypair representation");
  }
  const secret: unknown = Reflect.get(internal, "secretKey");
  if (!(secret instanceof Uint8Array))
    throw new Error("Unsupported keypair representation");
  zeroize(secret);
}

export function decodeBase64Strict(value: string): Uint8Array {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      value,
    )
  ) {
    throw new Error("Invalid Base64 encoding");
  }
  const bytes = new Uint8Array(Buffer.from(value, "base64"));
  if (toBase64(bytes) !== value) throw new Error("Invalid Base64 encoding");
  return bytes;
}

function metadata(payload: EncryptedWalletPayload): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      version: payload.version,
      publicKey: payload.publicKey,
      ivBase64: payload.ivBase64,
      saltBase64: payload.saltBase64,
      iterations: payload.iterations,
      createdAt: payload.createdAt,
      aadBound: true,
    }),
  );
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const encoded = new TextEncoder().encode(password);
  try {
    const material = await crypto.subtle.importKey(
      "raw",
      encoded as BufferSource,
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: salt as BufferSource,
        iterations,
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    zeroize(encoded);
  }
}

export async function encryptSecretKey(
  secretKey: Uint8Array,
  password: string,
  options: { readonly allowLegacyPassword?: boolean } = {},
): Promise<EncryptedWalletPayload> {
  if (options.allowLegacyPassword === true) {
    if (typeof password !== "string" || password.length < 8)
      throw new Error("Password must contain at least 8 characters");
  } else {
    assertStrongVaultPassword(password);
  }
  const owned = new Uint8Array(secretKey);
  let keypair: Keypair | undefined;
  try {
    keypair = Keypair.fromSecretKey(owned);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const header: EncryptedWalletPayload = {
      version: 1,
      publicKey: keypair.publicKey.toBase58(),
      ciphertextBase64: "",
      ivBase64: toBase64(iv),
      saltBase64: toBase64(salt),
      iterations: ITERATIONS,
      createdAt: new Date().toISOString(),
      aadBound: true,
    };
    const key = await deriveKey(password, salt, ITERATIONS);
    const encrypted = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: iv as BufferSource,
        additionalData: metadata(header) as BufferSource,
      },
      key,
      owned as BufferSource,
    );
    return { ...header, ciphertextBase64: toBase64(new Uint8Array(encrypted)) };
  } finally {
    if (keypair) zeroizeKeypair(keypair);
    zeroize(owned);
  }
}

export async function decryptSecretKey(
  payload: EncryptedWalletPayload,
  password: string,
  options: { readonly allowLegacy?: boolean } = {},
): Promise<Uint8Array> {
  if (typeof password !== "string" || password.length === 0)
    throw new Error("Password must not be empty");
  if (
    payload?.version !== 1 ||
    !Number.isSafeInteger(payload.iterations) ||
    payload.iterations < ITERATIONS ||
    payload.iterations > MAX_ITERATIONS ||
    typeof payload.publicKey !== "string" ||
    typeof payload.createdAt !== "string" ||
    !Number.isFinite(Date.parse(payload.createdAt)) ||
    (payload.aadBound !== true &&
      payload.aadBound !== false &&
      payload.aadBound !== undefined)
  ) {
    throw new Error("Invalid wallet payload");
  }
  if (payload.aadBound !== true && options.allowLegacy !== true) {
    throw new Error("Legacy wallet requires explicit migration permission");
  }
  const salt = decodeBase64Strict(payload.saltBase64);
  const iv = decodeBase64Strict(payload.ivBase64);
  const ciphertext = decodeBase64Strict(payload.ciphertextBase64);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length !== 80)
    throw new Error("Invalid wallet payload");
  const key = await deriveKey(password, salt, payload.iterations);
  let secret: Uint8Array | undefined;
  try {
    const decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: iv as BufferSource,
        ...(payload.aadBound === true
          ? { additionalData: metadata(payload) as BufferSource }
          : {}),
      },
      key,
      ciphertext as BufferSource,
    );
    secret = new Uint8Array(decrypted);
    const checkSecret = new Uint8Array(secret);
    let check: Keypair | undefined;
    try {
      check = Keypair.fromSecretKey(checkSecret);
      if (check.publicKey.toBase58() !== payload.publicKey)
        throw new Error("Wallet public key mismatch");
    } finally {
      if (check) zeroizeKeypair(check);
      zeroize(checkSecret);
    }
    return secret;
  } catch {
    if (secret) zeroize(secret);
    throw new Error("Incorrect password or corrupted wallet");
  }
}

export function generateWalletKeypair(): Keypair {
  return Keypair.generate();
}

export function parsePrivateKeyInput(input: string): Keypair {
  const trimmed = input.trim();
  let bytes: Uint8Array;
  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 64 ||
      !parsed.every(
        (n: unknown) =>
          typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 255,
      )
    ) {
      throw new Error("Expected 64 byte values");
    }
    bytes = new Uint8Array(parsed as number[]);
  } else {
    bytes = bs58.decode(trimmed);
  }
  try {
    if (bytes.length !== 64) throw new Error("Expected a 64-byte secret key");
    const owned = new Uint8Array(bytes);
    try {
      return Keypair.fromSecretKey(owned);
    } catch (error: unknown) {
      zeroize(owned);
      throw error;
    }
  } finally {
    zeroize(bytes);
  }
}

export function exportSecretKeyBase58(keypair: Keypair): string {
  const secret = keypair.secretKey;
  try {
    return bs58.encode(secret);
  } finally {
    zeroize(secret);
  }
}

export function signAuthMessage(message: string, keypair: Keypair): string {
  const secret = keypair.secretKey;
  try {
    return bs58.encode(
      nacl.sign.detached(
        new Uint8Array(new TextEncoder().encode(message)),
        secret,
      ),
    );
  } finally {
    zeroize(secret);
  }
}

export function signSerializedVersionedTx(
  unsignedTxBase64: string,
  keypair: Keypair,
): string {
  const tx = VersionedTransaction.deserialize(
    decodeBase64Strict(unsignedTxBase64),
  );
  const secret = keypair.secretKey;
  try {
    tx.sign([{ publicKey: keypair.publicKey, secretKey: secret }]);
  } finally {
    zeroize(secret);
  }
  return toBase64(tx.serialize());
}

export function extractFirstSignatureBase58(signedTxBase64: string): string {
  const tx = VersionedTransaction.deserialize(
    decodeBase64Strict(signedTxBase64),
  );
  const sig = tx.signatures[0];
  if (!sig?.some((byte) => byte !== 0))
    throw new Error("Transaction has no signature");
  return bs58.encode(sig);
}

export interface WalletMaterial {
  readonly mnemonic?: string;
  readonly solanaSecretBase58: string;
}
export interface EncryptedWalletPayloadV2 {
  readonly version: 2;
  readonly publicKey: string | null;
  readonly evmAddress: string | null;
  readonly hasMnemonic: boolean;
  readonly ciphertextBase64: string;
  readonly ivBase64: string;
  readonly saltBase64: string;
  readonly iterations: number;
  readonly createdAt: string;
  readonly aadBound: true;
}
export interface EncryptedWalletPayloadV3 {
  readonly version: 3;
  readonly publicKey: string;
  readonly hasMnemonic: boolean;
  readonly ciphertextBase64: string;
  readonly ivBase64: string;
  readonly saltBase64: string;
  readonly iterations: number;
  readonly createdAt: string;
  readonly aadBound: true;
}
export type EncryptedVault =
  | EncryptedWalletPayload
  | EncryptedWalletPayloadV2
  | EncryptedWalletPayloadV3;

export const generateWalletMnemonic = (): string =>
  generateMnemonic(wordlist, 128);

/** All four SLIP-0010 Ed25519 indices are hardened: m/44'/501'/0'/0'. */
export async function deriveSolanaKeypair(mnemonic: string): Promise<Keypair> {
  const seed = mnemonicToSeedSync(mnemonic);
  const hmac = async (
    key: Uint8Array,
    data: Uint8Array,
  ): Promise<Uint8Array> => {
    const imported = await crypto.subtle.importKey(
      "raw",
      key as BufferSource,
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"],
    );
    return new Uint8Array(
      await crypto.subtle.sign("HMAC", imported, data as BufferSource),
    );
  };
  let node: Uint8Array | undefined;
  try {
    node = await hmac(new TextEncoder().encode("ed25519 seed"), seed);
    for (const index of [44, 501, 0, 0]) {
      const data = new Uint8Array(37);
      data.set(node.subarray(0, 32), 1);
      new DataView(data.buffer).setUint32(33, index + 0x80000000, false);
      try {
        const next = await hmac(node.subarray(32), data);
        zeroize(node);
        node = next;
      } finally {
        zeroize(data);
      }
    }
    return Keypair.fromSeed(node.subarray(0, 32));
  } finally {
    zeroize(seed);
    if (node) zeroize(node);
  }
}

export async function importWalletMaterial(
  input: string,
): Promise<WalletMaterial> {
  const trimmed = input.trim();
  if (/^0x/i.test(trimmed))
    throw new Error(
      "EVM private keys are not supported. Import a Solana wallet.",
    );
  const mnemonic = trimmed.normalize("NFKD").split(/\s+/).join(" ");
  if ([12, 24].includes(mnemonic.split(" ").length)) {
    if (!validateMnemonic(mnemonic, wordlist))
      throw new Error("Invalid BIP-39 mnemonic");
    const solana = await deriveSolanaKeypair(mnemonic);
    try {
      return {
        mnemonic,
        solanaSecretBase58: exportSecretKeyBase58(solana),
      };
    } finally {
      zeroizeKeypair(solana);
    }
  }
  const solana = parsePrivateKeyInput(trimmed);
  try {
    return { solanaSecretBase58: exportSecretKeyBase58(solana) };
  } finally {
    zeroizeKeypair(solana);
  }
}

function materialMetadata(material: WalletMaterial) {
  if (typeof material.solanaSecretBase58 !== "string")
    throw new Error("Missing Solana wallet material");
  const keypair = parsePrivateKeyInput(material.solanaSecretBase58);
  let publicKey: string;
  try {
    publicKey = keypair.publicKey.toBase58();
  } finally {
    zeroizeKeypair(keypair);
  }
  if (
    material.mnemonic !== undefined &&
    (typeof material.mnemonic !== "string" ||
      ![12, 24].includes(material.mnemonic.split(" ").length) ||
      !validateMnemonic(material.mnemonic, wordlist))
  )
    throw new Error("Invalid BIP-39 mnemonic");
  return {
    publicKey,
    hasMnemonic: material.mnemonic !== undefined,
  };
}
function vaultMetadata(
  payload: EncryptedWalletPayloadV2 | EncryptedWalletPayloadV3,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      version: payload.version,
      publicKey: payload.publicKey,
      // V2 ciphertext authenticates this stored value, including its casing.
      ...(payload.version === 2 ? { evmAddress: payload.evmAddress } : {}),
      hasMnemonic: payload.hasMnemonic,
      ivBase64: payload.ivBase64,
      saltBase64: payload.saltBase64,
      iterations: payload.iterations,
      createdAt: payload.createdAt,
      aadBound: true,
    }),
  );
}
export async function encryptWalletMaterial(
  material: WalletMaterial,
  password: string,
  options: { readonly allowLegacyPassword?: boolean } = {},
): Promise<EncryptedWalletPayloadV3> {
  if (options.allowLegacyPassword === true) {
    if (typeof password !== "string" || password.length < 8)
      throw new Error("Password must contain at least 8 characters");
  } else {
    assertStrongVaultPassword(password);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header: EncryptedWalletPayloadV3 = {
    version: 3,
    ...materialMetadata(material),
    ciphertextBase64: "",
    ivBase64: toBase64(iv),
    saltBase64: toBase64(salt),
    iterations: ITERATIONS,
    createdAt: new Date().toISOString(),
    aadBound: true,
  };
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      ...(material.mnemonic !== undefined
        ? { mnemonic: material.mnemonic }
        : {}),
      solanaSecretBase58: material.solanaSecretBase58,
    }),
  );
  try {
    const key = await deriveKey(password, salt, ITERATIONS);
    const encrypted = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: iv as BufferSource,
        additionalData: vaultMetadata(header) as BufferSource,
      },
      key,
      plaintext as BufferSource,
    );
    return { ...header, ciphertextBase64: toBase64(new Uint8Array(encrypted)) };
  } finally {
    zeroize(plaintext);
  }
}
export async function decryptWalletMaterial(
  payload: EncryptedVault,
  password: string,
): Promise<WalletMaterial> {
  if (payload.version === 1) {
    const secret = await decryptSecretKey(payload, password, {
      allowLegacy: payload.aadBound !== true,
    });
    try {
      return { solanaSecretBase58: bs58.encode(secret) };
    } finally {
      zeroize(secret);
    }
  }
  if (
    typeof password !== "string" ||
    !password ||
    (payload.version !== 2 && payload.version !== 3) ||
    payload.aadBound !== true ||
    !Number.isSafeInteger(payload.iterations) ||
    payload.iterations < ITERATIONS ||
    payload.iterations > MAX_ITERATIONS ||
    typeof payload.hasMnemonic !== "boolean" ||
    (typeof payload.publicKey !== "string" &&
      !(payload.version === 2 && payload.publicKey === null)) ||
    (payload.version === 2 &&
      payload.evmAddress !== null &&
      typeof payload.evmAddress !== "string") ||
    (payload.version === 3 && "evmAddress" in payload) ||
    typeof payload.createdAt !== "string" ||
    !Number.isFinite(Date.parse(payload.createdAt))
  )
    throw new Error("Invalid wallet payload");
  if (payload.version === 2 && payload.publicKey === null)
    throw new Error(
      "Legacy EVM-only wallets are not supported. Import a Solana wallet.",
    );
  const salt = decodeBase64Strict(payload.saltBase64);
  const iv = decodeBase64Strict(payload.ivBase64);
  const ciphertext = decodeBase64Strict(payload.ciphertextBase64);
  if (
    salt.length !== 16 ||
    iv.length !== 12 ||
    ciphertext.length < 17 ||
    ciphertext.length > 4096
  )
    throw new Error("Invalid wallet payload");
  let plaintext: Uint8Array | undefined;
  try {
    const key = await deriveKey(password, salt, payload.iterations);
    plaintext = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: iv as BufferSource,
          additionalData: vaultMetadata(payload) as BufferSource,
        },
        key,
        ciphertext as BufferSource,
      ),
    );
    const value: unknown = JSON.parse(new TextDecoder().decode(plaintext));
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new Error("Invalid wallet material");
    const fields = value as Record<string, unknown>;
    if (
      !Object.keys(fields).every(
        (key) =>
          key === "mnemonic" ||
          key === "solanaSecretBase58" ||
          (payload.version === 2 && key === "evmPrivateKeyHex"),
      ) ||
      typeof fields.solanaSecretBase58 !== "string" ||
      (fields.mnemonic !== undefined && typeof fields.mnemonic !== "string")
    )
      throw new Error("Invalid wallet material");
    // Legacy EVM plaintext is deliberately ignored and never returned or copied.
    const material: WalletMaterial = {
      ...(typeof fields.mnemonic === "string"
        ? { mnemonic: fields.mnemonic }
        : {}),
      solanaSecretBase58: fields.solanaSecretBase58,
    };
    const meta = materialMetadata(material);
    if (
      meta.publicKey !== payload.publicKey ||
      meta.hasMnemonic !== payload.hasMnemonic
    )
      throw new Error("Wallet metadata mismatch");
    if (material.mnemonic) {
      const derived = await importWalletMaterial(material.mnemonic);
      if (derived.solanaSecretBase58 !== material.solanaSecretBase58)
        throw new Error("Mnemonic key mismatch");
    }
    return material;
  } catch {
    throw new Error("Incorrect password or corrupted wallet");
  } finally {
    if (plaintext) zeroize(plaintext);
  }
}
