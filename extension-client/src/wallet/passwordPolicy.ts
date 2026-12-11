export interface PasswordChecks {
  readonly minLength: boolean;
  readonly hasUppercase: boolean;
  readonly hasLowercase: boolean;
  readonly hasDigit: boolean;
  readonly hasSpecial: boolean;
  readonly notWeakPattern: boolean;
}

export type PasswordStrength = "weak" | "medium" | "strong";

export interface PasswordValidationResult {
  readonly valid: boolean;
  readonly score: 0 | 1 | 2 | 3 | 4;
  readonly strength: PasswordStrength;
  readonly checks: PasswordChecks;
  readonly error: string | null;
}

const WEAK_PASSWORD_SUBSTRINGS = [
  "123456",
  "234567",
  "345678",
  "456789",
  "012345",
  "987654",
  "876543",
  "765432",
  "654321",
  "qwerty",
  "asdfgh",
  "zxcvbn",
  "password",
  "passw0rd",
  "admin123",
  "letmein",
  "welcome1",
  "iloveyou",
  "solana123",
  "axiom123",
] as const;

export function evaluateVaultPassword(
  password: string,
): PasswordValidationResult {
  const safe = typeof password === "string" ? password : "";
  const minLength = safe.length >= 8 && safe.length <= 1024;
  const hasUppercase = /[A-Z]/.test(safe);
  const hasLowercase = /[a-z]/.test(safe);
  const hasDigit = /[0-9]/.test(safe);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(safe);
  const lowered = safe.toLowerCase();
  const hasWeakSubstring = WEAK_PASSWORD_SUBSTRINGS.some((pattern) =>
    lowered.includes(pattern),
  );
  const hasRepeatedRun = /(.)\1{3,}/.test(safe);
  const hasEnoughUnique = new Set(safe).size >= 6;
  const notWeakPattern =
    !hasWeakSubstring && !hasRepeatedRun && hasEnoughUnique;

  const checks: PasswordChecks = {
    minLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
    hasSpecial,
    notWeakPattern,
  };

  let error: string | null = null;
  if (safe.length < 8) {
    error = "Password must contain at least 8 characters";
  } else if (safe.length > 1024) {
    error = "Password must be at most 1024 characters";
  } else if (!hasUppercase) {
    error = "Password must include at least one uppercase letter (A-Z)";
  } else if (!hasLowercase) {
    error = "Password must include at least one lowercase letter (a-z)";
  } else if (!hasDigit) {
    error = "Password must include at least one number (0-9)";
  } else if (!hasSpecial) {
    error = "Password must include at least one symbol (e.g. _, !, @, #)";
  } else if (!notWeakPattern) {
    error =
      "Password is too predictable (avoid sequences, repeated chars, or common words)";
  }

  const valid = error === null;
  let score: 0 | 1 | 2 | 3 | 4;
  let strength: PasswordStrength;
  if (valid) {
    score = safe.length >= 12 ? 4 : 3;
    strength = safe.length >= 12 ? "strong" : "medium";
  } else {
    const passedCount = Object.values(checks).filter(Boolean).length;
    score = passedCount >= 4 ? 2 : passedCount >= 2 ? 1 : 0;
    strength = "weak";
  }

  return {
    valid,
    score,
    strength,
    checks,
    error,
  };
}

export function isStrongVaultPassword(password: string): boolean {
  return evaluateVaultPassword(password).valid;
}

export function assertStrongVaultPassword(password: string): void {
  const result = evaluateVaultPassword(password);
  if (!result.valid) {
    throw new Error(result.error ?? "Password does not meet security policy");
  }
}
