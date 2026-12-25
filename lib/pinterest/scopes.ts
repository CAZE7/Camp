/**
 * lib/pinterest/scopes.ts — Pinterest API v5 OAuth scope policy and
 * `composio:PINTEREST` tool catalog verification.
 */

export const REQUIRED_READ_SCOPES = ['user_accounts:read', 'boards:read', 'pins:read'] as const;

export const REQUIRED_WRITE_SCOPES = ['boards:write', 'pins:write'] as const;

export const REQUIRED_OAUTH_SCOPES = [...REQUIRED_READ_SCOPES, ...REQUIRED_WRITE_SCOPES] as const;

/** Paid Pinterest Ads scopes are explicitly out of scope for this workflow. */
export const FORBIDDEN_OAUTH_SCOPES = ['ads:read', 'ads:write'] as const;

export const REQUIRED_COMPOSIO_READ_TOOLS = [
  'GET_PROFILE',
  'GET_ACCOUNT_ANALYTICS',
  'LIST_BOARDS',
  'LIST_PINS',
  'GET_TOP_PINS',
  'GET_PIN_ANALYTICS',
] as const;

export const REQUIRED_COMPOSIO_WRITE_TOOLS = ['CREATE_BOARD', 'UPDATE_BOARD', 'CREATE_PIN'] as const;

export const REQUIRED_COMPOSIO_TOOLS = [
  ...REQUIRED_COMPOSIO_READ_TOOLS,
  ...REQUIRED_COMPOSIO_WRITE_TOOLS,
] as const;

export interface ScopeValidationResult {
  valid: boolean;
  missingScopes: readonly string[];
  forbiddenScopes: readonly string[];
}

export function validateOAuthScopes(grantedScopes: readonly string[]): ScopeValidationResult {
  const normalized = new Set(grantedScopes.map((scope) => scope.trim().toLowerCase()).filter(Boolean));
  const missingScopes = REQUIRED_OAUTH_SCOPES.filter((scope) => !normalized.has(scope));
  const forbiddenScopes = FORBIDDEN_OAUTH_SCOPES.filter((scope) => normalized.has(scope));

  return {
    valid: missingScopes.length === 0 && forbiddenScopes.length === 0,
    missingScopes,
    forbiddenScopes,
  };
}

export interface CatalogVerificationResult {
  ready: boolean;
  presentTools: readonly string[];
  missingReadTools: readonly string[];
  missingWriteTools: readonly string[];
}

export function verifyComposioCatalog(availableTools: readonly string[]): CatalogVerificationResult {
  const normalized = new Set(availableTools.map((tool) => tool.trim().toUpperCase()).filter(Boolean));
  const missingReadTools = REQUIRED_COMPOSIO_READ_TOOLS.filter((tool) => !normalized.has(tool));
  const missingWriteTools = REQUIRED_COMPOSIO_WRITE_TOOLS.filter((tool) => !normalized.has(tool));
  const presentTools = REQUIRED_COMPOSIO_TOOLS.filter((tool) => normalized.has(tool));

  return {
    ready: missingReadTools.length === 0 && missingWriteTools.length === 0,
    presentTools,
    missingReadTools,
    missingWriteTools,
  };
}
