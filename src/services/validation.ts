import type { StorageOwnerScope, StorageOwnerScopeType } from '../types/storage';

export const BYTES_PER_MIB = 1024 * 1024;
export const BYTES_PER_GIB = 1024 * 1024 * 1024;
export const DEFAULT_QUOTA_BYTES = 25 * BYTES_PER_GIB; // 25 GiB (Spaces)
export const DEFAULT_USER_QUOTA_BYTES = 0; // 0 Bytes = Uploads fuer neue Benutzer gesperrt
export const DEFAULT_SOFT_LIMIT_PERCENT = 90;

export class StorageValidationError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code = 'VALIDATION_ERROR', statusCode = 400) {
    super(message);
    this.name = 'StorageValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const SCOPE_ENTITY_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const DRIVER_ID_REGEX = /^[a-z0-9][a-z0-9-]{0,31}$/;
const NODE_SEGMENT_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const QUALIFIED_NODE_REGEX = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;
const ENTITY_URI_REGEX = /^sideline:\/\/[a-z0-9-]{2,48}\/[a-z0-9._-]{1,64}\/[a-z0-9._:-]{1,128}$/i;

export function formatOwnerScope(
  scopeType: StorageOwnerScopeType,
  targetId: string
): StorageOwnerScope {
  return scopeType === 'user' ? `user:${targetId}` : `space:${targetId}`;
}

export function objectPrefixForScope(scopeType: StorageOwnerScopeType, targetId: string): string {
  return scopeType === 'user' ? `users/${targetId}/` : `spaces/${targetId}/`;
}

export function parseOwnerScope(raw: unknown): {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
} {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.startsWith('space:')) {
    const targetId = validateSpaceId(value.slice('space:'.length));
    return { scopeType: 'space', targetId, ownerScope: `space:${targetId}` };
  }
  if (value.startsWith('user:')) {
    const targetId = validateUserUuid(value.slice('user:'.length));
    return { scopeType: 'user', targetId, ownerScope: `user:${targetId}` };
  }
  throw new StorageValidationError(
    'Ungültiger Owner-Scope. Erwartet wird "space:<spaceId>" oder "user:<userUuid>".',
    'INVALID_OWNER_SCOPE'
  );
}

export function validateSpaceId(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || !SCOPE_ENTITY_ID_REGEX.test(value) || value.includes('..')) {
    throw new StorageValidationError(
      'Ungültige Space-ID. Erlaubt sind Buchstaben, Ziffern, Punkt, Bindestrich und Unterstrich ohne "..".',
      'INVALID_SPACE_ID'
    );
  }
  return value;
}

export function validateUserUuid(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || !SCOPE_ENTITY_ID_REGEX.test(value) || value.includes('..')) {
    throw new StorageValidationError(
      'Ungültige Benutzer-ID. Erlaubt sind Buchstaben, Ziffern, Punkt, Bindestrich und Unterstrich ohne ".." (z. B. usr-550e8400-...).',
      'INVALID_USER_UUID'
    );
  }
  return value;
}

export function validateByoNodeLabel(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value.length < 2 || value.length > 80) {
    throw new StorageValidationError(
      'Bitte gib eine Bezeichnung zwischen 2 und 80 Zeichen für deinen Speicher-Node an.',
      'INVALID_NODE_LABEL'
    );
  }
  return value;
}

export function validateDriverId(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || !DRIVER_ID_REGEX.test(value)) {
    throw new StorageValidationError(
      'Ungültige Driver-ID. Erlaubt sind Kleinbuchstaben, Ziffern und Bindestriche (max. 32 Zeichen).',
      'INVALID_DRIVER_ID'
    );
  }
  return value;
}

export function validateNodeIdSegment(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || !NODE_SEGMENT_REGEX.test(value)) {
    throw new StorageValidationError(
      'Ungültige Node-ID. Erlaubt sind alphanumerische Zeichen sowie Punkt, Bindestrich und Unterstrich.',
      'INVALID_NODE_ID'
    );
  }
  return value;
}

export function validateQualifiedNodeId(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || !QUALIFIED_NODE_REGEX.test(value)) {
    throw new StorageValidationError(
      'Ungültige qualifizierte Node-ID (erwartet z. B. "s3:garage-eu-1" oder "default").',
      'INVALID_QUALIFIED_NODE_ID'
    );
  }
  const colonIdx = value.indexOf(':');
  if (colonIdx !== -1) {
    const driverPart = value.slice(0, colonIdx);
    const nodePart = value.slice(colonIdx + 1);
    validateDriverId(driverPart);
    validateNodeIdSegment(nodePart);
  }
  return value;
}

export function validateObjectKeyForScope(
  raw: unknown,
  scopeType: StorageOwnerScopeType,
  targetId: string
): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/^\/+/, '') : '';
  const requiredPrefix = objectPrefixForScope(scopeType, targetId);
  if (
    !value ||
    value.length > 1024 ||
    value.includes('..') ||
    value.includes('\\') ||
    /[\u0000-\u001f]/.test(value)
  ) {
    throw new StorageValidationError(
      'Ungültiger Objektpfad (enthält unzulässige Zeichen oder Pfad-Traversal).',
      'INVALID_OBJECT_KEY'
    );
  }
  if (!value.startsWith(requiredPrefix) || value.length <= requiredPrefix.length) {
    throw new StorageValidationError(
      `Objektpfad '${value}' liegt außerhalb des erlaubten Scope-Präfixes '${requiredPrefix}'.`,
      'OBJECT_KEY_OUT_OF_SCOPE',
      403
    );
  }
  return value;
}

export function validateObjectPrefixForScope(
  raw: unknown,
  scopeType: StorageOwnerScopeType,
  targetId: string
): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/^\/+/, '') : '';
  const requiredPrefix = objectPrefixForScope(scopeType, targetId);
  if (
    !value ||
    value.length > 1024 ||
    value.includes('..') ||
    value.includes('\\') ||
    /[\u0000-\u001f]/.test(value)
  ) {
    throw new StorageValidationError(
      'Ungültiges Objekt-Präfix.',
      'INVALID_OBJECT_PREFIX'
    );
  }
  if (!value.startsWith(requiredPrefix)) {
    throw new StorageValidationError(
      `Objekt-Präfix '${value}' liegt außerhalb des erlaubten Scopes '${requiredPrefix}'.`,
      'OBJECT_KEY_OUT_OF_SCOPE',
      403
    );
  }
  return value;
}

export function validateEntityUri(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || !ENTITY_URI_REGEX.test(value)) {
    throw new StorageValidationError(
      'Ungültige Entity-URI (erwartet z. B. "sideline://video/video/vid-42").',
      'INVALID_ENTITY_URI'
    );
  }
  return value;
}

export function validateSoftLimitPercent(raw: unknown, fallback = DEFAULT_SOFT_LIMIT_PERCENT): number {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 50 || n > 99) {
    throw new StorageValidationError(
      'Das Soft-Limit muss eine ganze Zahl zwischen 50 und 99 Prozent sein.',
      'INVALID_SOFT_LIMIT'
    );
  }
  return n;
}

function parseFiniteQuotaBytes(
  rawBytes: unknown,
  rawMiB: unknown,
  rawGiB: unknown,
  options: { allowZero?: boolean } = {}
): number | null {
  const allowZero = options.allowZero === true;

  if (rawBytes !== undefined && rawBytes !== null && rawBytes !== '') {
    const n = Number(rawBytes);
    if (allowZero && n === 0) return 0;
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < BYTES_PER_MIB || n > Number.MAX_SAFE_INTEGER) {
      throw new StorageValidationError(
        allowZero
          ? 'Die Speicher-Quota in Bytes muss 0 (gesperrt) oder eine ganze Zahl von mindestens 1 MiB (1.048.576 Bytes) sein.'
          : 'Die Speicher-Quota in Bytes muss eine ganze Zahl von mindestens 1 MiB (1.048.576 Bytes) sein.',
        'INVALID_QUOTA_BYTES'
      );
    }
    return n;
  }

  if (rawGiB !== undefined && rawGiB !== null && rawGiB !== '') {
    const g = Number(rawGiB);
    if (allowZero && g === 0) return 0;
    if (!Number.isFinite(g) || g <= 0) {
      throw new StorageValidationError(
        allowZero
          ? 'Die Speicher-Quota in GB muss 0 (gesperrt) oder größer als 0 sein.'
          : 'Die Speicher-Quota in GB muss größer als 0 sein.',
        'INVALID_QUOTA_GIB'
      );
    }
    const bytes = Math.round(g * BYTES_PER_GIB);
    if (bytes < BYTES_PER_MIB || bytes > Number.MAX_SAFE_INTEGER) {
      throw new StorageValidationError(
        'Die berechnete Speicher-Quota liegt außerhalb des zulässigen Bereichs (mind. 1 MB).',
        'INVALID_QUOTA_GIB'
      );
    }
    return bytes;
  }

  if (rawMiB !== undefined && rawMiB !== null && rawMiB !== '') {
    const m = Number(rawMiB);
    if (allowZero && m === 0) return 0;
    if (!Number.isFinite(m) || m < 1) {
      throw new StorageValidationError(
        allowZero
          ? 'Die Speicher-Quota in MB muss 0 (gesperrt) oder mindestens 1 MB betragen.'
          : 'Die Speicher-Quota in MB muss mindestens 1 MB betragen.',
        'INVALID_QUOTA_MIB'
      );
    }
    const bytes = Math.round(m * BYTES_PER_MIB);
    if (bytes < BYTES_PER_MIB || bytes > Number.MAX_SAFE_INTEGER) {
      throw new StorageValidationError(
        'Die berechnete Speicher-Quota liegt außerhalb des zulässigen Bereichs.',
        'INVALID_QUOTA_MIB'
      );
    }
    return bytes;
  }

  return null;
}

export interface ValidatedScopeQuotaParams {
  quotaBytes: number | null;
  softLimitPercent: number;
  explicitUnlimited: boolean;
}

export function validateScopeQuotaParams(
  body: Record<string, unknown>,
  options: { allowZero?: boolean } = {}
): ValidatedScopeQuotaParams {
  const softLimitPercent = validateSoftLimitPercent(body.softLimitPercent, DEFAULT_SOFT_LIMIT_PERCENT);
  const explicitUnlimited = body.explicitUnlimited === true;

  const hasBytes = body.quotaBytes !== undefined;
  const hasMiB = body.quotaMiB !== undefined && body.quotaMiB !== null && body.quotaMiB !== '';
  const hasGiB = body.quotaGiB !== undefined && body.quotaGiB !== null && body.quotaGiB !== '';

  if (explicitUnlimited) {
    return {
      quotaBytes: null,
      softLimitPercent,
      explicitUnlimited: true,
    };
  }

  if (body.quotaBytes === null && !hasMiB && !hasGiB) {
    return {
      quotaBytes: null,
      softLimitPercent,
      explicitUnlimited: false,
    };
  }

  if (!hasBytes && !hasMiB && !hasGiB) {
    throw new StorageValidationError(
      'Bitte gib eine Speicher-Quota (quotaBytes, quotaMiB oder quotaGiB) an oder wähle „Bewusst unbegrenzt“.',
      'MISSING_QUOTA_VALUE'
    );
  }

  const quotaBytes = parseFiniteQuotaBytes(body.quotaBytes, body.quotaMiB, body.quotaGiB, options);
  if (quotaBytes === null) {
    throw new StorageValidationError('Ungültiger Quota-Wert.', 'INVALID_QUOTA_VALUE');
  }

  return {
    quotaBytes,
    softLimitPercent,
    explicitUnlimited: false,
  };
}

export function validateSpaceQuotaParams(
  body: Record<string, unknown>,
  options: { allowZero?: boolean } = {}
): ValidatedScopeQuotaParams {
  return validateScopeQuotaParams(body, { allowZero: options.allowZero ?? false });
}

export function validateUserQuotaParams(body: Record<string, unknown>): ValidatedScopeQuotaParams {
  return validateScopeQuotaParams(body, { allowZero: true });
}

export interface ValidatedQuotaPolicyParams {
  defaultQuotaBytes?: number | null;
  hasDefaultQuotaBytes: boolean;
  defaultSoftLimitPercent?: number;
  defaultQualifiedNodeId?: string | null;
  hasDefaultQualifiedNodeId: boolean;
}

export function validateQuotaPolicyParams(
  body: Record<string, unknown>,
  options: { allowZero?: boolean; allowNull?: boolean } = {}
): ValidatedQuotaPolicyParams {
  const allowZero = options.allowZero === true;
  const allowNull = options.allowNull === true;

  const explicitUnlimited = allowNull && body.explicitUnlimited === true;
  const hasExplicitNull =
    allowNull &&
    Object.prototype.hasOwnProperty.call(body, 'defaultQuotaBytes') &&
    body.defaultQuotaBytes === null;

  const hasQuotaInput =
    (body.defaultQuotaBytes !== undefined && body.defaultQuotaBytes !== null && body.defaultQuotaBytes !== '') ||
    (body.defaultQuotaMiB !== undefined && body.defaultQuotaMiB !== null && body.defaultQuotaMiB !== '') ||
    (body.defaultQuotaGiB !== undefined && body.defaultQuotaGiB !== null && body.defaultQuotaGiB !== '');

  let hasDefaultQuotaBytes = false;
  let defaultQuotaBytes: number | null | undefined = undefined;

  if (explicitUnlimited || (hasExplicitNull && !hasQuotaInput)) {
    hasDefaultQuotaBytes = true;
    defaultQuotaBytes = null;
  } else if (hasQuotaInput) {
    hasDefaultQuotaBytes = true;
    defaultQuotaBytes =
      parseFiniteQuotaBytes(body.defaultQuotaBytes, body.defaultQuotaMiB, body.defaultQuotaGiB, {
        allowZero,
      }) ?? undefined;
  }

  const hasSoftLimit =
    body.defaultSoftLimitPercent !== undefined &&
    body.defaultSoftLimitPercent !== null &&
    body.defaultSoftLimitPercent !== '';

  const defaultSoftLimitPercent = hasSoftLimit
    ? validateSoftLimitPercent(body.defaultSoftLimitPercent)
    : undefined;

  const hasDefaultQualifiedNodeId = Object.prototype.hasOwnProperty.call(
    body,
    'defaultQualifiedNodeId'
  );

  let defaultQualifiedNodeId: string | null | undefined = undefined;
  if (hasDefaultQualifiedNodeId) {
    const raw = body.defaultQualifiedNodeId;
    if (raw === null || raw === '') {
      defaultQualifiedNodeId = null;
    } else {
      defaultQualifiedNodeId = validateQualifiedNodeId(raw);
    }
  }

  if (
    !hasDefaultQuotaBytes &&
    defaultSoftLimitPercent === undefined &&
    !hasDefaultQualifiedNodeId
  ) {
    throw new StorageValidationError(
      'Mindestens ein Feld (defaultQuotaBytes / defaultQuotaMiB / defaultQuotaGiB, defaultSoftLimitPercent oder defaultQualifiedNodeId) muss angegeben werden.',
      'EMPTY_POLICY_UPDATE'
    );
  }

  return {
    defaultQuotaBytes,
    hasDefaultQuotaBytes,
    defaultSoftLimitPercent,
    defaultQualifiedNodeId,
    hasDefaultQualifiedNodeId,
  };
}

export function validateUserQuotaPolicyParams(
  body: Record<string, unknown>
): ValidatedQuotaPolicyParams {
  return validateQuotaPolicyParams(body, { allowZero: true, allowNull: true });
}

export function validateCleanupDelayMinutes(raw: unknown, fallback = 60): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 43200) {
    throw new StorageValidationError(
      'Das Cleanup-Delay muss eine ganze Zahl zwischen 0 und 43.200 Minuten (30 Tage) sein.',
      'INVALID_CLEANUP_DELAY'
    );
  }
  return n;
}

/**
 * Entfernt bekannte Secret-Werte aus Fehlermeldungen, bevor diese an Clients oder Job-Logs gelangen.
 */
export function redactSecretsInText(text: string, secretValues: readonly string[]): string {
  let sanitized = text;
  for (const secret of secretValues) {
    if (secret && secret.length >= 4) {
      sanitized = sanitized.split(secret).join('••••');
    }
  }
  return sanitized;
}
