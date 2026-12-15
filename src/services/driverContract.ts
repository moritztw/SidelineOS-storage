import type {
  StorageDriverAdapter,
  StorageDriverCapabilities,
  StorageDriverListObjectsResult,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
  StorageDriverObjectMeta,
} from '@sidelineos/plugin-sdk';

export type {
  StorageDriverAdapter,
  StorageDriverCapabilities,
  StorageDriverListObjectsResult,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
  StorageDriverObjectMeta,
};

export type StorageRouterErrorCode =
  | 'NO_DRIVERS_REGISTERED'
  | 'DRIVER_NOT_FOUND'
  | 'NODE_NOT_FOUND'
  | 'AMBIGUOUS_NODE_ID'
  | 'DIRECT_PRESIGN_UNSUPPORTED'
  | 'MULTIPART_UNSUPPORTED'
  | 'DRIVER_OPERATION_FAILED'
  | 'DB_NOT_BOUND'
  | 'MIGRATION_HANDLER_UNAVAILABLE'
  | 'COPY_HANDLER_UNAVAILABLE';

export class StorageRouterError extends Error {
  readonly code: StorageRouterErrorCode;
  readonly statusCode: number;
  readonly driverId?: string;
  readonly nodeId?: string;

  constructor(
    message: string,
    code: StorageRouterErrorCode,
    statusCode = 500,
    details?: { driverId?: string; nodeId?: string }
  ) {
    super(message);
    this.name = 'StorageRouterError';
    this.code = code;
    this.statusCode = statusCode;
    this.driverId = details?.driverId;
    this.nodeId = details?.nodeId;
  }
}

export interface ParsedQualifiedNodeId {
  driverId: string | null;
  nodeId: string;
  isDefaultAlias: boolean;
}

/**
 * Zerlegt eine qualifizierte (`<driverId>:<nodeId>`) oder unqualifizierte
 * (`default`, `garage-eu-1`) Node-Kennung konsistent zur Core-Spezifikation.
 */
export function parseQualifiedNodeId(rawNodeId: string | null | undefined): ParsedQualifiedNodeId {
  const trimmed = (rawNodeId ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'default') {
    return {
      driverId: null,
      nodeId: 'default',
      isDefaultAlias: true,
    };
  }
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0 && colonIdx < trimmed.length - 1) {
    return {
      driverId: trimmed.slice(0, colonIdx),
      nodeId: trimmed.slice(colonIdx + 1),
      isDefaultAlias: false,
    };
  }
  return {
    driverId: null,
    nodeId: trimmed,
    isDefaultAlias: false,
  };
}

export function formatQualifiedNodeId(driverId: string, nodeId: string): string {
  return `${driverId.trim()}:${nodeId.trim()}`;
}

export function normalizeEtag(etag?: string | null): string | null {
  if (!etag) return null;
  const cleaned = etag.trim().replace(/^W\//i, '').replace(/^"+|"+$/g, '').toLowerCase();
  return cleaned.length > 0 ? cleaned : null;
}

export function isComparableSinglePartEtag(etag?: string | null): boolean {
  const normalized = normalizeEtag(etag);
  if (!normalized) return false;
  // S3 Multipart-ETags enthalten '-<partCount>' und sind über unterschiedliche Part-Größen nicht 1:1 vergleichbar
  return !normalized.includes('-');
}
