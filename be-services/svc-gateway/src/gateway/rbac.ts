/**
 * Built-in data-plane roles with the same names as Azure. Each one grants a set of local actions that
 * the Storage RBAC proxy and the Key Vault endpoint check per request.
 */
export type RbacService = 'blob' | 'queue' | 'keyvault';
export type RbacAction = 'read' | 'write' | 'delete' | 'send' | 'process' | 'manage';

export const ROLE_DEFINITIONS: Record<string, { service: RbacService; actions: RbacAction[]; description: string }> = {
  'Storage Blob Data Reader': { service: 'blob', actions: ['read'], description: 'List containers and read blobs.' },
  'Storage Blob Data Contributor': { service: 'blob', actions: ['read', 'write', 'delete'], description: 'Read, write and delete containers and blobs.' },
  'Storage Blob Data Owner': { service: 'blob', actions: ['read', 'write', 'delete', 'manage'], description: 'Full access, including container ACLs.' },
  'Storage Queue Data Reader': { service: 'queue', actions: ['read'], description: 'List queues, read metadata and peek messages.' },
  'Storage Queue Data Message Sender': { service: 'queue', actions: ['send'], description: 'Add messages to queues.' },
  'Storage Queue Data Message Processor': { service: 'queue', actions: ['read', 'process'], description: 'Peek, receive and delete messages.' },
  'Storage Queue Data Contributor': { service: 'queue', actions: ['read', 'send', 'process', 'write', 'manage'], description: 'Create and delete queues, and send and process messages.' },
  'Key Vault Secrets User': { service: 'keyvault', actions: ['read'], description: 'Read secret contents.' },
  'Key Vault Secrets Officer': { service: 'keyvault', actions: ['read', 'write', 'delete'], description: 'Read, create, update and delete secrets.' },
};

export const ROLE_NAMES = Object.keys(ROLE_DEFINITIONS);

/** Scope of an assignment: the whole account / vault ('*'), or one container, queue or secret. */
export const RESOURCE_NAME = /^(\*|\$root|\$logs|\$web|[A-Za-z0-9][A-Za-z0-9-]{0,126})$/;
