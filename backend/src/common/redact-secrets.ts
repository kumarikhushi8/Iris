// Satisfies: FR-6
// Applied to all logs and code content before it reaches the database or
// Patterns are ordered most-specific first to avoid partial
// matches shadowing more precise ones, ending with a generic 
// high-entropy hash detector for unknown tokens.

type Replacer = string | ((substring: string, ...args: any[]) => string);

const PATTERNS: Array<[RegExp, Replacer]> = [
  // -- GitHub tokens --------------------------------------------------------
  [/ghp_[A-Za-z0-9]{36}/g, "[REDACTED_GITHUB_TOKEN]"],
  [/github_pat_[A-Za-z0-9_]{22,}/g, "[REDACTED_GITHUB_TOKEN]"],
  [/ghs_[A-Za-z0-9]{36}/g, "[REDACTED_GITHUB_TOKEN]"],       // GitHub App installation tokens
  [/gh[oru]_[A-Za-z0-9]{36}/g, "[REDACTED_GITHUB_TOKEN]"],    // OAuth, refresh and user tokens

  // -- Passwords inside connection URLs --------------------------------------
  // Greedy up to the last "@" before whitespace or a quote: passwords may contain "@" and "/".
  // The part before the password has no "/", so ordinary links are left alone.
  [/([a-z][a-z0-9+.-]*:\/\/[^\s:/@'"`]*:)(?!\d+(?:[/?#]|$))[^\s'"`]+(@)/gi, "$1[REDACTED_PASSWORD]$2"],

  // -- AI and Google API keys, JWTs ------------------------------------------
  [/AIza[0-9A-Za-z_-]{35}/g, "[REDACTED_GOOGLE_KEY]"],
  [/\bsk-[A-Za-z0-9_-]{20,}/g, "[REDACTED_API_KEY]"],
  [/\bgsk_[A-Za-z0-9]{20,}/g, "[REDACTED_API_KEY]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]"],

  // -- AWS ------------------------------------------------------------------
  [/AKIA[0-9A-Z]{16}/g, "[REDACTED_AWS_KEY_ID]"],
  // AWS secret access keys are typically 40 chars of base64url after "aws_secret"
  [
    /(aws_secret_access_key\s*[=:]\s*)([A-Za-z0-9/+]{40})/gi,
    (_m: string, prefix: string) => `${prefix}[REDACTED_AWS_SECRET]`,
  ],

  // -- PEM blocks -----------------------------------------------------------
  [/-----BEGIN (RSA|EC|OPENSSH|PGP|DSA) PRIVATE KEY-----[\s\S]+?-----END \1 PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],

  // -- Slack ----------------------------------------------------------------
  [/xox[baprs]-[0-9A-Za-z-]{10,}/g, "[REDACTED_SLACK_TOKEN]"],

  // -- Stripe ---------------------------------------------------------------
  [/sk_live_[A-Za-z0-9]{24,}/g, "[REDACTED_STRIPE_KEY]"],
  [/rk_live_[A-Za-z0-9]{24,}/g, "[REDACTED_STRIPE_KEY]"],

  // -- Google / GCP ---------------------------------------------------------
  // Service account JSON contains "private_key_id" and "private_key" fields
  [/"private_key"\s*:\s*"[^"]{20,}"/g, '"private_key": "[REDACTED_GCP_KEY]"'],
  [/"private_key_id"\s*:\s*"[A-Fa-f0-9]{40}"/g, '"private_key_id": "[REDACTED]"'],

  // -- npm tokens -----------------------------------------------------------
  [/npm_[A-Za-z0-9]{36}/g, "[REDACTED_NPM_TOKEN]"],

  // -- Bearer auth headers --------------------------------------------------
  [/(Authorization:\s*Bearer\s+)[A-Za-z0-9\-._~+/]{16,}/gi,
    (_m: string, prefix: string) => `${prefix}[REDACTED_BEARER_TOKEN]`,
  ],
];

// Only safe on logs: in source code these also match ordinary identifiers.
const LOG_PATTERNS: Array<[RegExp, Replacer]> = [
  // -- Generic key=value / key: "value" assignments (env vars, config) ------
  // Matches: api_key="abc123", SECRET: 'abc123', TOKEN=abc123 etc.
  [
    /((?:api[_-]?key|secret|token|password|credentials?|auth)\s*[:=]\s*)(['"]?)([^'"\s]{8,})\2/gi,
    (_match: string, prefix: string, quote: string) =>
      `${prefix}${quote}[REDACTED]${quote}`,
  ],

  // -- High-entropy fallback (Phase 5) --------------------------------------
  // Catches raw assignments like = "a1b2c3d4..." that are long enough to likely be hashes
  [
    /([=:]\s*['"]?)([a-zA-Z0-9_-]{40,})(['"]?)/g,
    (_match: string, prefix: string, _hash: string, suffix: string) =>
      `${prefix}[REDACTED_HIGH_ENTROPY_STRING]${suffix}`,
  ],
];

// In source code a secret is a quoted value, so names and function calls stay as they are.
const CODE_PATTERNS: Array<[RegExp, Replacer]> = [
  [
    /((?:api[_-]?key|secret|token|password|passwd|credentials?)["']?\s*[:=]\s*)(["'`])(?!\$\{)[^"'`\s]{8,}\2/gi,
    (_match: string, prefix: string, quote: string) => `${prefix}${quote}[REDACTED]${quote}`,
  ],
];

const apply = (input: string, patterns: Array<[RegExp, Replacer]>) =>
  patterns.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement as any), input);

/** For logs: also hides anything that merely looks like a secret. */
export function redactSecrets(input: string): string {
  return apply(input, [...PATTERNS, ...LOG_PATTERNS]);
}

/**
 * For source files. Narrower than redactSecrets, because the AI's diff has to
 * match the real file: hiding ordinary code would make every fix fail to apply.
 */
export function redactSecretsInCode(input: string): string {
  return apply(input, [...PATTERNS, ...CODE_PATTERNS]);
}
