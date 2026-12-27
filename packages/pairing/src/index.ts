/** Maximum UTF-8 JSON body accepted by the desktop for one sandbox response. */
export const MAX_SANDBOX_REPLY_BYTES = 16 * 1024 * 1024;

export { RUN_DIGEST_EVENTS, runRecordDigest } from "./run-digest.js";
export { formatSandboxAddress, isPrivateAddress, parseSandboxAddress, type SandboxAddress } from "./address.js";
export {
  createTlsCertificate,
  DEFAULT_TLS_VALIDITY_DAYS,
  isTlsSpkiPin,
  matchesTlsSpkiPin,
  tlsSpkiSha256,
  type TlsCertificate,
  type TlsCertificateOptions,
} from "./certificate.js";
export { CROCKFORD_ALPHABET, decodeBase32, encodeBase32, normalizeBase32 } from "./base32.js";
export {
  createPairingCode,
  DesktopPairingSession,
  formatPairingCode,
  PAIRING_CODE_GROUP_LENGTH,
  PAIRING_CODE_FINGERPRINT_LENGTH,
  PAIRING_CODE_LENGTH,
  PAIRING_CODE_LIFETIME_MS,
  PAIRING_CODE_MAX_ATTEMPTS,
  PAIRING_CODE_SECRET_LENGTH,
  PairingAttemptLimiter,
  pairingCodeFingerprint,
  pairingCodeMatchesSpki,
  pairingTranscript,
  parsePairingCode,
  SandboxPairingSession,
  type DesktopPairingOffer,
  type DesktopProofFailure,
  type DesktopProofResult,
  type PairingAttemptFailure,
  type PairingAttemptLimiterOptions,
  type PairingAttemptResult,
  type PairingCode,
  type PairingCodeParseResult,
  type PairingProofRole,
  type PairingTranscriptFields,
  type SandboxPairingSessionOptions,
} from "./code.js";
export { PairingError, type PairingErrorReason } from "./errors.js";
export {
  deviceFingerprint,
  exportDevicePrivateKey,
  exportDevicePublicKey,
  exportDevicePublicKeySpki,
  generateDeviceIdentity,
  importDevicePrivateKey,
  importDevicePublicKey,
  isDevicePublicKey,
  type DeviceIdentity,
  type FingerprintFormat,
} from "./identity.js";
export { isSignatureDomain, sign, SIGNATURE_DOMAINS, signedMessage, verify, type SignatureDomain } from "./signatures.js";
export {
  verifySignedContinuation,
  type SignedContinuationExpectation,
  type SignedContinuationFailure,
  type SignedContinuationResult,
} from "./continuation.js";
export {
  MAX_ASSIGNMENT_ENTRIES,
  parseAuditCheckpoint,
  parsePairingRecord,
  parseScheduleAssignment,
  signAuditCheckpoint,
  signPairingRecord,
  signScheduleAssignment,
  verifyAuditCheckpoint,
  verifyPairingRecord,
  verifyScheduleAssignment,
  type AuditCheckpoint,
  type PairingRecord,
  type ParseResult,
  type ScheduleAssignment,
  type ScheduleAssignmentEntry,
  type SignedAuditCheckpoint,
  type SignedPairingRecord,
  type SignedScheduleAssignment,
} from "./records.js";
