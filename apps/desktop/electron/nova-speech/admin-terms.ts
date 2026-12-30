/**
 * Product names that on-device recognition spells as ordinary words. Each rule
 * matches a spelling that has no other likely meaning in an admin question.
 */
const corrections: readonly (readonly [RegExp, string])[] = [
  [/\bwithin tune\b/giu, "with Intune"],
  [/\bin in[ -]?tune\b/giu, "in Intune"],
  [/\b(devices?|policies|policy|apps?|profiles?|enrolled|managed|synced|reports?) in[ -]tune\b/giu, "$1 in Intune"],
  [/\b(microsoft|from|with|to|the|using|open|check|does|via|by|and) in[ -]tune\b/giu, "$1 Intune"],
  [/^in[ -]tune\b/giu, "Intune"],
  [/\bintune\b/giu, "Intune"],
  [/\b(?:entra|intra|entre|enter) ?id\b/giu, "Entra ID"],
  [/\bentra\b/giu, "Entra"],
  [/\b(?:arto|auto|otto)[ -]?pilot\b/giu, "Autopilot"],
  [/\bbit ?locker\b/giu, "BitLocker"],
  [/\bconditional access\b/giu, "Conditional Access"],
  [/\bsinked\b/giu, "synced"],
];

export function correctAdminTerms(text: string): string {
  return corrections.reduce((result, [spelling, term]) => result.replace(spelling, term), text);
}
