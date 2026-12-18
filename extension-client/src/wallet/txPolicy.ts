import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { decodeBase64Strict } from "./crypto";

const SYSTEM = "11111111111111111111111111111111";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const VELTI_TREASURY_WALLET =
  (typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_TREASURY_WALLET) ||
  "GHrMp5KdgHnmB9K4ZmrNTgPbEjv9oRcnroBJ2w1w2JCc";
export const JITO_TIP_ACCOUNTS: ReadonlySet<string> = new Set([
  "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
  "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe",
  "Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY",
  "ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49",
  "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh",
  "ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt",
  "DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL",
  "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT",
]);
export function deriveWsolAta(owner: string): string {
  const [ata] = PublicKey.findProgramAddressSync(
    [
      new PublicKey(owner).toBuffer(),
      new PublicKey(TOKEN).toBuffer(),
      new PublicKey(WSOL_MINT).toBuffer(),
    ],
    new PublicKey(ATA),
  );
  return ata.toBase58();
}
export const JUPITER_PROGRAM_ID = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
export const DEFAULT_ALLOWED_PROGRAM_IDS: ReadonlySet<string> = new Set([
  SYSTEM,
  COMPUTE,
  TOKEN,
  TOKEN_2022,
  ATA,
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  JUPITER_PROGRAM_ID,
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
]);
export interface VersionedTxPolicyInput {
  readonly unsignedTxBase64: string;
  readonly expectedFeePayer: string;
  readonly maxSolOutflowLamports: bigint;
  readonly maxPriorityFeeLamports?: bigint;
  readonly maxProtocolFeeLamports?: bigint;
  readonly maxJitoTipLamports?: bigint;
  readonly maxSwapFundingLamports?: bigint;
  /** Trusted destinations supplied independently of the untrusted transaction. */
  readonly protocolFeeRecipients?: ReadonlySet<string>;
  readonly jitoTipRecipients?: ReadonlySet<string>;
  readonly allowedSwapFundingDestinations?: ReadonlySet<string>;
  readonly requireKnownSystemDestinations?: boolean;
  readonly allowedProgramIds?: ReadonlySet<string>;
}
const reject = (reason: string): never => {
  throw new Error(`Transaction policy: ${reason}`);
};

/** Validate the exact wire transaction immediately before locally signing it. */
export function validateVersionedTxPolicy(
  input: VersionedTxPolicyInput,
): VersionedTransaction {
  if (
    typeof input.maxSolOutflowLamports !== "bigint" ||
    input.maxSolOutflowLamports < 0n
  )
    reject("invalid SOL outflow limit");
  for (const limit of [
    input.maxPriorityFeeLamports,
    input.maxProtocolFeeLamports,
    input.maxJitoTipLamports,
    input.maxSwapFundingLamports,
  ]) {
    if (limit !== undefined && (typeof limit !== "bigint" || limit < 0n))
      reject("invalid fee limit");
  }
  if (input.protocolFeeRecipients && input.jitoTipRecipients) {
    for (const recipient of input.protocolFeeRecipients) {
      if (input.jitoTipRecipients.has(recipient))
        reject("ambiguous fee recipient");
    }
  }
  const bytes = decodeBase64Strict(input.unsignedTxBase64);
  if (bytes.length > 1232) reject("transaction exceeds packet size");
  const tx = VersionedTransaction.deserialize(bytes);
  if (!Buffer.from(tx.serialize()).equals(Buffer.from(bytes)))
    reject("noncanonical transaction");
  const message = tx.message;
  const keys = message.staticAccountKeys;
  const expected = new PublicKey(input.expectedFeePayer).toBase58();
  if (keys[0]?.toBase58() !== expected) reject("fee payer mismatch");
  if (
    message.header.numRequiredSignatures !== 1 ||
    message.header.numReadonlySignedAccounts !== 0 ||
    tx.signatures.length !== 1
  )
    reject("unsupported signing capabilities");
  if (tx.signatures.some((signature) => signature.some((byte) => byte !== 0)))
    reject("expected an unsigned transaction");
  const allowed = input.allowedProgramIds ?? DEFAULT_ALLOWED_PROGRAM_IDS;
  const programs = message.compiledInstructions.map((instruction) => {
    const program = keys[instruction.programIdIndex];
    if (!program) return reject("unresolved program ID");
    const id = program.toBase58();
    if (!allowed.has(id)) reject("program is not allowed");
    return id;
  });
  const loadedCount = message.addressTableLookups.reduce(
    (sum, table) =>
      sum + table.readonlyIndexes.length + table.writableIndexes.length,
    0,
  );
  if (
    message.addressTableLookups.length > 0 &&
    !programs.includes(JUPITER_PROGRAM_ID)
  )
    reject("address lookups require the static Jupiter router");
  const staticKey = (index: number | undefined): string => {
    if (index === undefined)
      return reject("instruction requires resolved static accounts");
    const key = keys[index];
    if (!key) return reject("instruction requires resolved static accounts");
    return key.toBase58();
  };
  let outflow = 0n;
  let protocolFees = 0n;
  let jitoTips = 0n;
  let swapFunding = 0n;
  let unitLimit: bigint | undefined;
  let unitPrice: bigint | undefined;
  const computeTags = new Set<number>();
  for (const [index, instruction] of message.compiledInstructions.entries()) {
    if (
      instruction.accountKeyIndexes.some(
        (account) => account >= keys.length + loadedCount,
      )
    )
      reject("invalid account index");
    const program = programs[index];
    const data = Buffer.from(instruction.data);
    if (program === SYSTEM) {
      // Reject other system operations: createAccount, transferWithSeed, nonce
      // withdrawals, assignment, etc. can debit or delegate wallet authority.
      if (
        data.length !== 12 ||
        data.readUInt32LE(0) !== 2 ||
        instruction.accountKeyIndexes.length !== 2
      )
        reject("unsupported or malformed system transfer");
      const source = staticKey(instruction.accountKeyIndexes[0]);
      if (source !== expected) reject("unexpected system transfer source");
      const destinationIndex = instruction.accountKeyIndexes[1];
      const destination =
        destinationIndex === undefined
          ? undefined
          : keys[destinationIndex]?.toBase58();
      if (
        !destination &&
        (input.protocolFeeRecipients ||
          input.jitoTipRecipients ||
          input.requireKnownSystemDestinations)
      )
        reject("fee recipients require resolved static accounts");
      const lamports = data.readBigUInt64LE(4);
      outflow += lamports;
      const isProtocol = Boolean(
        destination && input.protocolFeeRecipients?.has(destination),
      );
      const isJito = Boolean(
        destination && input.jitoTipRecipients?.has(destination),
      );
      const isSwapFunding = Boolean(
        destination && input.allowedSwapFundingDestinations?.has(destination),
      );
      if (isProtocol) protocolFees += lamports;
      else if (isJito) jitoTips += lamports;
      else if (isSwapFunding) swapFunding += lamports;
      else if (input.requireKnownSystemDestinations)
        reject("unexpected system transfer destination");
    } else if (program === COMPUTE) {
      const tag = data[0];
      if (
        tag === undefined ||
        computeTags.has(tag) ||
        instruction.accountKeyIndexes.length !== 0
      )
        reject("malformed compute budget");
      computeTags.add(tag ?? reject("malformed compute budget"));
      if (
        tag === 2 &&
        data.length === 5 &&
        data.readUInt32LE(1) > 0 &&
        data.readUInt32LE(1) <= 1_400_000
      )
        unitLimit = BigInt(data.readUInt32LE(1));
      else if (tag === 3 && data.length === 9)
        unitPrice = data.readBigUInt64LE(1);
      else if (
        tag === 1 &&
        data.length === 5 &&
        data.readUInt32LE(1) >= 32768 &&
        data.readUInt32LE(1) <= 262144 &&
        data.readUInt32LE(1) % 1024 === 0
      ) {
        /* bounded heap */
      } else if (
        tag === 4 &&
        data.length === 5 &&
        data.readUInt32LE(1) > 0 &&
        data.readUInt32LE(1) <= 67108864
      ) {
        /* bounded account data */
      } else reject("unsupported compute budget");
    } else if (program === TOKEN || program === TOKEN_2022) {
      // Direct transfers can drain existing token/WSOL balances independently of
      // the SOL funding cap. Swaps transfer through the approved router CPI.
      // Reject transfers, approvals, authority changes and unknown operations.
      const tag = data[0];
      if (
        tag === 17 &&
        data.length === 1 &&
        instruction.accountKeyIndexes.length === 1
      )
        continue;
      if (
        tag === 9 &&
        data.length === 1 &&
        instruction.accountKeyIndexes.length === 3
      ) {
        if (
          staticKey(instruction.accountKeyIndexes[1]) !== expected ||
          staticKey(instruction.accountKeyIndexes[2]) !== expected
        )
          reject("unsafe token account close");
      } else reject("unsupported token authority operation");
    } else if (program === ATA) {
      if (
        !(
          data.length === 0 ||
          (data.length === 1 && (data[0] === 0 || data[0] === 1))
        ) ||
        instruction.accountKeyIndexes.length !== 6
      )
        reject("unsupported associated token operation");
      if (
        staticKey(instruction.accountKeyIndexes[0]) !== expected ||
        staticKey(instruction.accountKeyIndexes[2]) !== expected
      )
        reject("unexpected associated token owner");
    }
  }
  if (
    input.maxProtocolFeeLamports !== undefined &&
    protocolFees > input.maxProtocolFeeLamports
  )
    reject("protocol fee exceeds limit");
  if (
    input.maxJitoTipLamports !== undefined &&
    jitoTips > input.maxJitoTipLamports
  )
    reject("Jito tip exceeds limit");
  if (
    input.maxSwapFundingLamports !== undefined &&
    swapFunding > input.maxSwapFundingLamports
  )
    reject("swap funding exceeds limit");
  // Without trusted recipient sets, enforce the aggregate transfer budget and
  // reserve the independently configured priority budget. This also supports
  // swap funding included in maxSolOutflowLamports without guessing recipients.
  if (
    input.maxProtocolFeeLamports !== undefined &&
    input.maxJitoTipLamports !== undefined &&
    input.maxPriorityFeeLamports !== undefined &&
    outflow > input.maxSolOutflowLamports - input.maxPriorityFeeLamports
  )
    reject("SOL transfers exceed fee and funding budget");
  let priorityFee = 0n;
  if (unitPrice !== undefined) {
    const defaultUnits = BigInt(
      Math.min(
        programs.filter((program) => program !== COMPUTE).length * 200_000,
        1_400_000,
      ),
    );
    priorityFee =
      ((unitLimit ?? defaultUnits) * unitPrice + 999_999n) / 1_000_000n;
  }
  if (
    input.maxPriorityFeeLamports !== undefined &&
    priorityFee > input.maxPriorityFeeLamports
  )
    reject("priority fee exceeds limit");
  outflow += priorityFee;
  if (outflow > input.maxSolOutflowLamports)
    reject("SOL outflow exceeds limit");
  return tx;
}

export interface SolanaTransferPolicyInput {
  readonly unsignedTxBase64: string;
  readonly expectedFeePayer: string;
  readonly expectedRecipient: string;
  readonly expectedRawAmount: bigint;
  /** Omit for native SOL; provide mint address for SPL / Token-2022 transfer. */
  readonly expectedTokenMint?: string;
  readonly expectedTokenProgramId?: string;
  readonly expectedDecimals?: number;
  readonly maxPriorityFeeLamports?: bigint;
  readonly allowCreateRecipientAta?: boolean;
}

export function deriveAssociatedTokenAddress(
  owner: PublicKey,
  mint: PublicKey,
  tokenProgramId: PublicKey = new PublicKey(TOKEN),
): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), tokenProgramId.toBuffer(), mint.toBuffer()],
    new PublicKey(ATA),
  );
  return ata;
}

/**
 * Strictly validate a zero-protocol-fee native SOL or SPL/Token-2022 withdrawal
 * transaction immediately before locally signing it.
 */
export function validateSolanaTransferPolicy(
  input: SolanaTransferPolicyInput,
): VersionedTransaction {
  if (
    typeof input.expectedRawAmount !== "bigint" ||
    input.expectedRawAmount <= 0n ||
    input.expectedRawAmount > 0xffff_ffff_ffff_ffffn
  )
    reject("invalid transfer amount");
  const maxPriority = input.maxPriorityFeeLamports ?? 0n;
  if (typeof maxPriority !== "bigint" || maxPriority < 0n)
    reject("invalid priority fee limit");

  const bytes = decodeBase64Strict(input.unsignedTxBase64);
  if (bytes.length > 1232) reject("transaction exceeds packet size");
  const tx = VersionedTransaction.deserialize(bytes);
  if (!Buffer.from(tx.serialize()).equals(Buffer.from(bytes)))
    reject("noncanonical transaction");
  const message = tx.message;
  if (message.addressTableLookups.length > 0)
    reject("transfer transactions must not use address lookup tables");
  const keys = message.staticAccountKeys;
  const expectedPayer = new PublicKey(input.expectedFeePayer).toBase58();
  const expectedRecipient = new PublicKey(input.expectedRecipient).toBase58();
  if (keys[0]?.toBase58() !== expectedPayer) reject("fee payer mismatch");
  if (
    message.header.numRequiredSignatures !== 1 ||
    message.header.numReadonlySignedAccounts !== 0 ||
    tx.signatures.length !== 1
  )
    reject("unsupported signing capabilities");
  if (tx.signatures.some((signature) => signature.some((byte) => byte !== 0)))
    reject("expected an unsigned transaction");

  const staticKey = (index: number | undefined): string => {
    if (index === undefined)
      return reject("instruction requires resolved static accounts");
    const key = keys[index];
    if (!key) return reject("instruction requires resolved static accounts");
    return key.toBase58();
  };

  let unitLimit: bigint | undefined;
  let unitPrice: bigint | undefined;
  const computeTags = new Set<number>();
  let solTransferCount = 0;
  let tokenTransferCount = 0;
  let ataCreateCount = 0;

  const isSpl = input.expectedTokenMint !== undefined;
  const expectedMint = isSpl
    ? new PublicKey(input.expectedTokenMint).toBase58()
    : undefined;
  const expectedTokenProgram = isSpl
    ? (input.expectedTokenProgramId ?? TOKEN)
    : undefined;
  if (
    isSpl &&
    expectedTokenProgram !== TOKEN &&
    expectedTokenProgram !== TOKEN_2022
  ) {
    reject("unsupported token program");
  }
  const expectedRecipientAta =
    isSpl && expectedMint && expectedTokenProgram
      ? deriveAssociatedTokenAddress(
          new PublicKey(expectedRecipient),
          new PublicKey(expectedMint),
          new PublicKey(expectedTokenProgram),
        ).toBase58()
      : undefined;

  for (const instruction of message.compiledInstructions) {
    if (instruction.accountKeyIndexes.some((index) => index >= keys.length))
      reject("invalid account index");
    const program = staticKey(instruction.programIdIndex);
    const data = Buffer.from(instruction.data);
    if (program === COMPUTE) {
      const tag = data[0];
      if (
        tag === undefined ||
        computeTags.has(tag) ||
        instruction.accountKeyIndexes.length !== 0
      )
        reject("malformed compute budget");
      computeTags.add(tag ?? reject("malformed compute budget"));
      if (
        tag === 2 &&
        data.length === 5 &&
        data.readUInt32LE(1) > 0 &&
        data.readUInt32LE(1) <= 1_400_000
      )
        unitLimit = BigInt(data.readUInt32LE(1));
      else if (tag === 3 && data.length === 9)
        unitPrice = data.readBigUInt64LE(1);
      else reject("unsupported compute budget");
      continue;
    }

    if (!isSpl) {
      if (program !== SYSTEM) reject("program is not allowed for SOL transfer");
      if (
        data.length !== 12 ||
        data.readUInt32LE(0) !== 2 ||
        instruction.accountKeyIndexes.length !== 2
      )
        reject("unsupported or malformed system transfer");
      const source = staticKey(instruction.accountKeyIndexes[0]);
      const dest = staticKey(instruction.accountKeyIndexes[1]);
      const lamports = data.readBigUInt64LE(4);
      if (source !== expectedPayer) reject("unexpected system transfer source");
      if (dest !== expectedRecipient)
        reject("unexpected system transfer destination");
      if (lamports !== input.expectedRawAmount)
        reject("system transfer amount mismatch");
      solTransferCount += 1;
      continue;
    }

    if (program === ATA) {
      if (!input.allowCreateRecipientAta)
        reject("unexpected associated token creation");
      if (
        !(
          data.length === 0 ||
          (data.length === 1 && (data[0] === 0 || data[0] === 1))
        ) ||
        instruction.accountKeyIndexes.length !== 6
      )
        reject("unsupported associated token operation");
      if (
        staticKey(instruction.accountKeyIndexes[0]) !== expectedPayer ||
        staticKey(instruction.accountKeyIndexes[1]) !== expectedRecipientAta ||
        staticKey(instruction.accountKeyIndexes[2]) !== expectedRecipient ||
        staticKey(instruction.accountKeyIndexes[3]) !== expectedMint ||
        staticKey(instruction.accountKeyIndexes[4]) !== SYSTEM ||
        staticKey(instruction.accountKeyIndexes[5]) !== expectedTokenProgram
      )
        reject("unexpected associated token accounts");
      ataCreateCount += 1;
      continue;
    }

    if (program === expectedTokenProgram) {
      if (
        data.length !== 10 ||
        data[0] !== 12 ||
        instruction.accountKeyIndexes.length !== 4
      )
        reject("unsupported token transfer instruction");
      const mintKey = staticKey(instruction.accountKeyIndexes[1]);
      const destKey = staticKey(instruction.accountKeyIndexes[2]);
      const ownerKey = staticKey(instruction.accountKeyIndexes[3]);
      const amount = data.readBigUInt64LE(1);
      const decimals = data.readUInt8(9);
      if (mintKey !== expectedMint) reject("token transfer mint mismatch");
      if (destKey !== expectedRecipientAta)
        reject("token transfer destination mismatch");
      if (ownerKey !== expectedPayer) reject("token transfer owner mismatch");
      if (amount !== input.expectedRawAmount)
        reject("token transfer amount mismatch");
      if (
        input.expectedDecimals !== undefined &&
        decimals !== input.expectedDecimals
      )
        reject("token transfer decimals mismatch");
      tokenTransferCount += 1;
      continue;
    }

    reject("program is not allowed for transfer");
  }

  if (unitPrice !== undefined) {
    const computedUnits = unitLimit ?? BigInt((1 + ataCreateCount) * 200_000);
    const priorityLamports =
      (computedUnits * unitPrice + 999_999n) / 1_000_000n;
    if (priorityLamports > maxPriority) reject("priority fee exceeds limit");
  }

  if (!isSpl) {
    if (solTransferCount !== 1)
      reject("expected exactly one SOL transfer instruction");
  } else {
    if (tokenTransferCount !== 1)
      reject("expected exactly one SPL transfer instruction");
    if (ataCreateCount > 1) reject("duplicate associated token creation");
  }

  return tx;
}
