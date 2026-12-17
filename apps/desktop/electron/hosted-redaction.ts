import {
  REDACTION_CATEGORIES,
  type ManagedPolicyValues, type RedactionCategories, type RedactionDisclosure, type RedactionSettings,
} from "@openadminos/agent-sdk";

export interface RedactionPreferences {
  disabledOrganizations?: Record<string, boolean>;
  localModels?: boolean;
  categories?: Partial<RedactionCategories>;
}

export interface RedactionScope {
  tenantIds: readonly string[];
  conversationId?: string;
  sessionKey?: string;
  disclosure?: RedactionDisclosure;
}

export function resolveRedactionSettings(
  preferences: RedactionPreferences | undefined,
  organizationIds: readonly (string | undefined)[],
  policy: ManagedPolicyValues["redaction"],
): RedactionSettings {
  const locked = policy?.categories;
  const categories = Object.fromEntries(REDACTION_CATEGORIES.map(category => [
    category, locked?.[category] ?? preferences?.categories?.[category] ?? (category !== "posture"),
  ])) as RedactionCategories;
  return {
    enabled: policy?.forceOn === true || organizationIds.length === 0 ||
      organizationIds.some(id => !id || preferences?.disabledOrganizations?.[id] !== true),
    localModels: policy?.localModels ?? preferences?.localModels ?? false,
    categories,
    locks: {
      enabled: policy?.forceOn === true,
      localModels: policy?.localModels !== undefined,
      categories: REDACTION_CATEGORIES.filter(category => locked?.[category] !== undefined),
    },
  };
}

export function readRedactionPreferences(value: unknown): RedactionPreferences {
  if (!value || typeof value !== "object") return {};
  const data = value as RedactionPreferences;
  return {
    disabledOrganizations: Object.fromEntries(Object.entries(data.disabledOrganizations ?? {}).filter(([, disabled]) => disabled === true)),
    categories: Object.fromEntries(REDACTION_CATEGORIES.flatMap(category =>
      typeof data.categories?.[category] === "boolean" ? [[category, data.categories[category]]] : [])),
    localModels: data.localModels === true,
  };
}
