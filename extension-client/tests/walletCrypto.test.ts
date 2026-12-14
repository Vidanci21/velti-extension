// @vitest-environment node

import { createPublicKey, verify, webcrypto } from "node:crypto";
import {
  Keypair,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { Buffer } from "buffer";
import { describe, expect, it, vi } from "vitest";
import {
  decryptSecretKey,
  decryptWalletMaterial,
  type EncryptedWalletPayload,
  encryptSecretKey,
  encryptWalletMaterial,
  exportSecretKeyBase58,
  generateWalletKeypair,
  generateWalletMnemonic,
  importWalletMaterial,
  parsePrivateKeyInput,
  signAuthMessage,
  signSerializedVersionedTx,
  zeroize,
  zeroizeKeypair,
} from "../src/wallet/crypto";
import {
  Keystore,
  PREFERENCES_STORAGE_KEY,
  type StorageAdapter,
  WALLET_STORAGE_KEY,
} from "../src/wallet/keystore";
import {
  evaluateVaultPassword,
  isStrongVaultPassword,
} from "../src/wallet/passwordPolicy";

import { legacyV2Vault } from "./legacyVaultFixture";

vi.stubGlobal("crypto", webcrypto);

async function legacyPayload(
  wallet: Keypair,
  password: string,
  iterations = 310_000,
): Promise<EncryptedWalletPayload> {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const material = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await webcrypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const ciphertext = await webcrypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    Buffer.from(wallet.secretKey),
  );
  return {
    version: 1,
    publicKey: wallet.publicKey.toBase58(),
    ciphertextBase64: Buffer.from(ciphertext).toString("base64"),
    ivBase64: Buffer.from(iv).toString("base64"),
    saltBase64: Buffer.from(salt).toString("base64"),
    iterations,
    createdAt: new Date().toISOString(),
  };
}

// PBKDF2 intentionally performs production-strength work; allow slower CI hosts.
describe("local wallet cryptography", { timeout: 30_000 }, () => {
  it("encrypts with metadata authentication and rejects a wrong password", async () => {
    const wallet = generateWalletKeypair();
    const encrypted = await encryptSecretKey(
      wallet.secretKey,
      "Correct_Pass1!",
    );
    expect(encrypted.aadBound).toBe(true);
    expect(await decryptSecretKey(encrypted, "Correct_Pass1!")).toEqual(
      wallet.secretKey,
    );
    await expect(decryptSecretKey(encrypted, "Wrong_Pass1!")).rejects.toThrow(
      "Incorrect password or corrupted wallet",
    );
    await expect(decryptSecretKey(encrypted, "")).rejects.toThrow("empty");
  });
  it.each(["", "1234567"])(
    "rejects short encryption password %j",
    async (password) => {
      await expect(
        encryptSecretKey(Keypair.generate().secretKey, password),
      ).rejects.toThrow("at least 8");
    },
  );
  it.each([
    "12345678",
    "password123",
    "Password1",
    "Password1_",
    "Qwerty123_",
    "Aa1_aaaa",
  ])("rejects weak vault password %j", async (weakPassword) => {
    expect(isStrongVaultPassword(weakPassword)).toBe(false);
    expect(evaluateVaultPassword(weakPassword).valid).toBe(false);
    await expect(
      encryptSecretKey(Keypair.generate().secretKey, weakPassword),
    ).rejects.toThrow();
  });
  it("accepts strong vault passwords with mixed classes and symbols", async () => {
    const res = evaluateVaultPassword("MyVault_2026!");
    expect(res).toMatchObject({ valid: true, strength: "strong", error: null });
    const medium = evaluateVaultPassword("Vault_26!");
    expect(medium).toMatchObject({ valid: true, strength: "medium" });
  });
  it("binds creation time, public key and all encryption metadata", async () => {
    const encrypted = await encryptSecretKey(
      Keypair.generate().secretKey,
      "Correct_Pass1!",
    );
    for (const changed of [
      { ...encrypted, createdAt: "2020-01-01T00:00:00.000Z" },
      { ...encrypted, publicKey: Keypair.generate().publicKey.toBase58() },
      { ...encrypted, iterations: 310_001 },
      { ...encrypted, ivBase64: Buffer.alloc(12).toString("base64") },
      { ...encrypted, saltBase64: Buffer.alloc(16).toString("base64") },
    ])
      await expect(
        decryptSecretKey(changed, "Correct_Pass1!", { allowLegacy: true }),
      ).rejects.toThrow();
    const { aadBound: _bound, ...downgraded } = encrypted;
    await expect(
      decryptSecretKey(downgraded, "Correct_Pass1!", { allowLegacy: true }),
    ).rejects.toThrow();
  });
  it.each([
    0,
    309_999,
    2_000_001,
    310_000.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects unsafe iterations %s before derivation", async (iterations) => {
    const payload = {
      version: 1,
      iterations,
      publicKey: "x",
      createdAt: "2026-01-01",
      ciphertextBase64: "",
      ivBase64: "",
      saltBase64: "",
    } as const;
    await expect(
      decryptSecretKey(payload, "password", { allowLegacy: true }),
    ).rejects.toThrow("Invalid wallet payload");
  });
  it("migrates only explicitly permitted legacy payloads, including historical short passwords", async () => {
    const wallet = Keypair.generate();
    const old = await legacyPayload(wallet, "short", 310_001);
    await expect(decryptSecretKey(old, "short")).rejects.toThrow(
      "explicit migration",
    );
    expect(await decryptSecretKey(old, "short", { allowLegacy: true })).toEqual(
      wallet.secretKey,
    );
    expect(
      await decryptSecretKey({ ...old, aadBound: false }, "short", {
        allowLegacy: true,
      }),
    ).toEqual(wallet.secretKey);
    await expect(
      decryptSecretKey(
        { ...old, publicKey: Keypair.generate().publicKey.toBase58() },
        "short",
        { allowLegacy: true },
      ),
    ).rejects.toThrow("corrupted");
    await expect(
      decryptSecretKey({ ...old, ivBase64: "!invalid" }, "short", {
        allowLegacy: true,
      }),
    ).rejects.toThrow("Base64");
  });
  it("signs the exact backend challenge as detached Ed25519 Base58", () => {
    const wallet = Keypair.generate();
    const message = `Velti Auth\nWallet: ${wallet.publicKey.toBase58()}\nNonce: ${"ab".repeat(32)}`;
    const signature = bs58.decode(signAuthMessage(message, wallet));
    const publicKey = createPublicKey({
      key: Buffer.concat([
        Buffer.from("302a300506032b6570032100", "hex"),
        wallet.publicKey.toBuffer(),
      ]),
      format: "der",
      type: "spki",
    });
    expect(signature).toHaveLength(64);
    expect(
      verify(null, Buffer.from(message, "utf8"), publicKey, signature),
    ).toBe(true);
    expect(verify(null, Buffer.from(`${message}x`), publicKey, signature)).toBe(
      false,
    );
  });
  it("accepts validated Base58 and JSON secrets and rejects malformed keys", () => {
    const wallet = generateWalletKeypair();
    expect(
      parsePrivateKeyInput(exportSecretKeyBase58(wallet)).publicKey.equals(
        wallet.publicKey,
      ),
    ).toBe(true);
    expect(
      parsePrivateKeyInput(
        JSON.stringify(Array.from(wallet.secretKey)),
      ).publicKey.equals(wallet.publicKey),
    ).toBe(true);
    for (const invalid of [
      "invalid",
      "[]",
      JSON.stringify(Array(64).fill(256)),
      JSON.stringify(Array(64).fill(1.5)),
      bs58.encode(new Uint8Array(64)),
    ])
      expect(() => parsePrivateKeyInput(invalid)).toThrow();
  });
  it("wipes owned keypair memory rather than the copying secretKey getter", () => {
    const wallet = generateWalletKeypair();
    const copy = wallet.secretKey;
    zeroize(copy);
    expect(wallet.secretKey.some((byte) => byte !== 0)).toBe(true);
    zeroizeKeypair(wallet);
    expect(wallet.secretKey.every((byte) => byte === 0)).toBe(true);
  });
  it("persists authenticated encrypted fields only", async () => {
    const map = new Map<string, unknown>();
    const storage: StorageAdapter = {
      get: async (key) => map.get(key),
      set: async (items) => {
        for (const [key, value] of Object.entries(items)) map.set(key, value);
      },
      remove: async (key) => {
        map.delete(key);
      },
    };
    const store = new Keystore(storage);
    const wallet = generateWalletKeypair();
    const encrypted = await encryptSecretKey(wallet.secretKey, "Secret_Pass1!");
    await store.saveWallet(encrypted);
    expect(await store.getWallet()).toEqual(encrypted);
    expect(JSON.stringify(map.get(WALLET_STORAGE_KEY))).not.toContain(
      exportSecretKeyBase58(wallet),
    );
    expect(Object.keys(encrypted).sort()).toEqual([
      "aadBound",
      "ciphertextBase64",
      "createdAt",
      "iterations",
      "ivBase64",
      "publicKey",
      "saltBase64",
      "version",
    ]);
  });
  it("signs a serialized transaction and rejects permissive Base64 parsing", () => {
    const wallet = Keypair.generate();
    const message = new TransactionMessage({
      payerKey: wallet.publicKey,
      recentBlockhash: Keypair.generate().publicKey.toBase58(),
      instructions: [],
    }).compileToV0Message();
    const serialized = Buffer.from(
      new VersionedTransaction(message).serialize(),
    ).toString("base64");
    const signed = VersionedTransaction.deserialize(
      Buffer.from(signSerializedVersionedTx(serialized, wallet), "base64"),
    );
    expect(signed.signatures[0]?.some((byte) => byte !== 0)).toBe(true);
    expect(() => signSerializedVersionedTx(`${serialized}!`, wallet)).toThrow(
      "Base64",
    );
  });
});

describe("Solana vault migration", { timeout: 30_000 }, () => {
  const mnemonic = `${"abandon ".repeat(11)}about`;
  const password = "Migration_Vault1!";

  it("preserves standard Solana mnemonic derivation and raw-key import without additional key material", async () => {
    const material = await importWalletMaterial(mnemonic);
    expect(Object.keys(material).sort()).toEqual([
      "mnemonic",
      "solanaSecretBase58",
    ]);
    expect(
      parsePrivateKeyInput(material.solanaSecretBase58).publicKey.toBase58(),
    ).toBe("HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk");
    expect(await importWalletMaterial(mnemonic.replaceAll(" ", "  "))).toEqual(
      material,
    );
    expect(generateWalletMnemonic().split(" ")).toHaveLength(12);
    expect(
      (
        await importWalletMaterial(`${"abandon ".repeat(23)}art`)
      ).mnemonic?.split(" "),
    ).toHaveLength(24);
    await expect(importWalletMaterial("abandon ".repeat(12))).rejects.toThrow();
    const wallet = Keypair.generate();
    const raw = { solanaSecretBase58: exportSecretKeyBase58(wallet) };
    expect(
      await importWalletMaterial(JSON.stringify([...wallet.secretKey])),
    ).toEqual(raw);
    expect(await importWalletMaterial(raw.solanaSecretBase58)).toEqual(raw);
    await expect(
      importWalletMaterial(`0x${"11".repeat(32)}`),
    ).rejects.toThrow();
  });

  it.each([
    "0x9858EfFD232B4033E47d90003D41EC34EcaEda94",
    "0x9858effd232b4033e47d90003d41ec34ecaeda94",
  ])(
    "decrypts historical V2 AAD using the exact stored address %s",
    async (storedAddress) => {
      const material = await importWalletMaterial(mnemonic);
      const publicKey = parsePrivateKeyInput(
        material.solanaSecretBase58,
      ).publicKey.toBase58();
      const legacy = await legacyV2Vault(
        { ...material, evmPrivateKeyHex: `0x${"11".repeat(32)}` },
        password,
        publicKey,
        storedAddress,
      );
      expect(await decryptWalletMaterial(legacy, password)).toEqual(material);
      const changedAddress =
        storedAddress.toLowerCase() === storedAddress
          ? storedAddress.toUpperCase()
          : storedAddress.toLowerCase();
      await expect(
        decryptWalletMaterial(
          { ...legacy, evmAddress: changedAddress },
          password,
        ),
      ).rejects.toThrow();
      await expect(
        decryptWalletMaterial(legacy, "Wrong_Vault1!"),
      ).rejects.toThrow();
    },
  );

  it("rejects an authenticated EVM-only V2 vault instead of inventing a Solana identity", async () => {
    const legacy = await legacyV2Vault(
      { evmPrivateKeyHex: `0x${"11".repeat(32)}` },
      password,
      null,
    );
    await expect(decryptWalletMaterial(legacy, password)).rejects.toThrow(
      /Solana/,
    );
  });

  it("writes V3 with only Solana plaintext and authenticates metadata against tampering", async () => {
    const material = await importWalletMaterial(mnemonic);
    const encrypted = await encryptWalletMaterial(material, password);
    expect(encrypted).toMatchObject({
      version: 3,
      hasMnemonic: true,
      aadBound: true,
    });
    expect(encrypted).not.toHaveProperty("evmAddress");
    expect(await decryptWalletMaterial(encrypted, password)).toEqual(material);
    expect(JSON.stringify(encrypted)).not.toContain(mnemonic);
    expect(JSON.stringify(encrypted)).not.toContain(
      material.solanaSecretBase58,
    );
    for (const patch of [
      { publicKey: Keypair.generate().publicKey.toBase58() },
      { hasMnemonic: false },
      { iterations: 310_001 },
      { createdAt: "2020-01-01T00:00:00.000Z" },
      { saltBase64: Buffer.alloc(16).toString("base64") },
      { ivBase64: Buffer.alloc(12).toString("base64") },
    ]) {
      await expect(
        decryptWalletMaterial({ ...encrypted, ...patch }, password),
      ).rejects.toThrow();
    }
  });
});

describe("stored preference migration", () => {
  it("persists removal of legacy selectedChain and retains only the Solana token list", async () => {
    const token = Keypair.generate().publicKey.toBase58();
    const values: Record<string, unknown> = {
      [PREFERENCES_STORAGE_KEY]: {
        selectedChain: "robinhood",
        customTokens: {
          solana: [token],
          ethereum: ["0x1111111111111111111111111111111111111111"],
          robinhood: [],
        },
        slippageBps: 250,
        priorityFeeLamports: 123,
        jitoTipLamports: 456,
        maxSellProtocolFeeLamports: 1_000_000,
        autoLockMinutes: 30,
        referralCode: "REF_TEST",
      },
    };
    const set = vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(values, items);
    });
    const keystore = new Keystore({
      get: async (key) => values[key],
      set,
      remove: async () => {},
    });
    const sanitized = await keystore.getPreferences();
    expect(sanitized).toEqual({
      customTokens: [token],
      slippageBps: 250,
      priorityFeeLamports: 123,
      jitoTipLamports: 456,
      maxSellProtocolFeeLamports: 1_000_000,
      autoLockMinutes: 30,
      referralCode: "REF_TEST",
    });
    expect(values[PREFERENCES_STORAGE_KEY]).toEqual(sanitized);
    expect(set).toHaveBeenCalledTimes(1);
    expect(await keystore.getPreferences()).toEqual(sanitized);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("serializes legacy preference migration before a newer preference save", async () => {
    const legacy = {
      selectedChain: "ethereum",
      customTokens: { solana: [] },
      slippageBps: 100,
    };
    const newer = {
      slippageBps: 250,
      priorityFeeLamports: 123,
      jitoTipLamports: 456,
      customTokens: [Keypair.generate().publicKey.toBase58()],
    };
    let persisted: unknown = legacy;
    let releaseRead: () => void = () => {};
    let markReadStarted: () => void = () => {};
    const readStarted = new Promise<void>((resolve) => {
      markReadStarted = resolve;
    });
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    let firstRead = true;
    const set = vi.fn(async (items: Record<string, unknown>) => {
      persisted = items[PREFERENCES_STORAGE_KEY];
    });
    const keystore = new Keystore({
      get: async () => {
        const snapshot = persisted;
        if (firstRead) {
          firstRead = false;
          markReadStarted();
          await readGate;
        }
        return snapshot;
      },
      set,
      remove: async () => {},
    });
    const migrating = keystore.getPreferences();
    await readStarted;
    const saving = keystore.savePreferences(newer);
    releaseRead();
    await Promise.all([migrating, saving]);
    expect(set).toHaveBeenNthCalledWith(1, {
      [PREFERENCES_STORAGE_KEY]: {
        slippageBps: 100,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
        customTokens: [],
      },
    });
    expect(set).toHaveBeenLastCalledWith({ [PREFERENCES_STORAGE_KEY]: newer });
    expect(persisted).toEqual(newer);
    expect(await keystore.getPreferences()).toEqual(newer);
  });

  it.each(["read", "migration write"])(
    "continues queued preference saves after a failed %s",
    async (failure) => {
      let persisted: unknown = { selectedChain: "solana", slippageBps: 100 };
      let first = true;
      const newer = {
        slippageBps: 250,
        priorityFeeLamports: 0,
        jitoTipLamports: 0,
      };
      const keystore = new Keystore({
        get: async () => {
          if (failure === "read" && first) {
            first = false;
            throw new Error("read unavailable");
          }
          return persisted;
        },
        set: async (items) => {
          if (failure === "migration write" && first) {
            first = false;
            throw new Error("write unavailable");
          }
          persisted = items[PREFERENCES_STORAGE_KEY];
        },
        remove: async () => {},
      });
      const failed = expect(keystore.getPreferences()).rejects.toThrow(
        "unavailable",
      );
      const saved = keystore.savePreferences(newer);
      await Promise.all([failed, saved]);
      expect(persisted).toEqual(newer);
      expect(await keystore.getPreferences()).toEqual(newer);
    },
  );

  it.each([
    null,
    [],
    "invalid",
    { slippageBps: -1 },
    { customTokens: { solana: ["0x1234"] } },
  ])(
    "rejects corrupt stored preferences without overwriting them %#",
    async (stored) => {
      const set = vi.fn(async () => {});
      const keystore = new Keystore({
        get: async () => stored,
        set,
        remove: async () => {},
      });
      await expect(keystore.getPreferences()).rejects.toThrow(
        "Invalid wallet preferences",
      );
      expect(set).not.toHaveBeenCalled();
    },
  );
});
