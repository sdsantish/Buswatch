import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigStore, RealtimeService } from '@buswatch/shared-backend';
import { FLAG_PATTERN, type ImportVaultDto, type UpsertItemDto } from './vault.dto.js';
import { VaultConfigService } from './vault.config.js';

export const DEFAULT_LABEL = 'default';

export interface VaultItem {
  id: string;
  kind: 'secret' | 'flag';
  key: string;
  label: string;
  value?: string;
  enabled: boolean;
  description?: string;
  contentType?: string;
  createdAt: string;
  updatedAt: string;
  /** Sube en cada cambio: es la "versión" del secreto en la emulación de Key Vault. */
  version: number;
}

export interface VaultData {
  labels: string[];
  items: VaultItem[];
}

/** Persistencia en .buswatch-data/<fileName> (buswatch-vault.json) con escritura atómica. */
@Injectable()
export class VaultStoreService {
  private readonly logger = new Logger(VaultStoreService.name);
  private data: VaultData = { labels: [DEFAULT_LABEL], items: [] };
  private file = '';
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: ConfigStore,
    private readonly hot: VaultConfigService,
    private readonly realtime: RealtimeService,
  ) {
    hot.onChange(async (next, previous) => {
      if (previous && previous.fileName === next.fileName) return;
      await this.load(join(this.store.dataDir, next.fileName));
    });
  }

  private async load(file: string) {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8')) as Partial<VaultData>;
      this.data = { labels: unique([DEFAULT_LABEL, ...(parsed.labels ?? [])]), items: parsed.items ?? [] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`${file} is not valid JSON: ${(error as Error).message}`);
      this.data = { labels: [DEFAULT_LABEL], items: [] };
    }
    this.file = file;
    this.logger.log(`${this.data.items.length} item(s) in ${this.data.labels.length} label(s) from ${file}`);
    this.realtime.emit('vault', 'vault:changed', { action: 'reloaded', ids: [] });
  }

  get path(): string {
    return this.file;
  }

  snapshot(): VaultData {
    return this.data;
  }

  private async commit(next: VaultData, action: string, ids: string[]): Promise<VaultData> {
    this.data = next;
    const file = this.file;
    this.saving = this.saving.then(async () => {
      await mkdir(this.store.dataDir, { recursive: true });
      const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temp, `${JSON.stringify(this.data, null, 2)}\n`, 'utf8');
      await rename(temp, file);
    });
    await this.saving;
    this.realtime.emit('vault', 'vault:changed', { action, ids });
    return next;
  }

  private find(id: string): VaultItem {
    const item = this.data.items.find((candidate) => candidate.id === id);
    if (!item) throw new NotFoundException(`Item ${id} not found`);
    return item;
  }

  private check(dto: UpsertItemDto, id?: string) {
    if (dto.kind === 'flag' && !FLAG_PATTERN.test(dto.key)) throw new BadRequestException('Feature flag names may contain letters, digits and . _ -');
    if (dto.kind === 'secret' && dto.value === undefined) throw new BadRequestException('A secret needs a value');
    const clash = this.data.items.find((item) => item.kind === dto.kind && item.key === dto.key && item.label === dto.label && item.id !== id);
    if (clash) throw new ConflictException(`${dto.kind === 'flag' ? 'Flag' : 'Secret'} ${dto.key} already exists in label ${dto.label}`);
  }

  create(dto: UpsertItemDto): Promise<VaultData> {
    this.check(dto);
    const now = new Date().toISOString();
    const item: VaultItem = { id: randomUUID(), ...clean(dto), createdAt: now, updatedAt: now, version: 1 };
    return this.commit({ labels: unique([...this.data.labels, dto.label]), items: [...this.data.items, item] }, 'created', [item.id]);
  }

  update(id: string, dto: UpsertItemDto): Promise<VaultData> {
    const current = this.find(id);
    this.check(dto, id);
    const item: VaultItem = { ...current, ...clean(dto), updatedAt: new Date().toISOString(), version: current.version + 1 };
    return this.commit({ labels: unique([...this.data.labels, dto.label]), items: this.data.items.map((candidate) => (candidate.id === id ? item : candidate)) }, 'updated', [id]);
  }

  toggle(id: string): Promise<VaultData> {
    const current = this.find(id);
    const item = { ...current, enabled: !current.enabled, updatedAt: new Date().toISOString(), version: current.version + 1 };
    return this.commit({ ...this.data, items: this.data.items.map((candidate) => (candidate.id === id ? item : candidate)) }, 'toggled', [id]);
  }

  remove(id: string): Promise<VaultData> {
    this.find(id);
    return this.commit({ ...this.data, items: this.data.items.filter((item) => item.id !== id) }, 'deleted', [id]);
  }

  createLabel(name: string): Promise<VaultData> {
    if (this.data.labels.includes(name)) throw new ConflictException(`Label ${name} already exists`);
    return this.commit({ ...this.data, labels: [...this.data.labels, name] }, 'label-created', []);
  }

  deleteLabel(name: string): Promise<VaultData> {
    if (name === DEFAULT_LABEL) throw new BadRequestException('The default label cannot be deleted');
    if (!this.data.labels.includes(name)) throw new NotFoundException(`Label ${name} not found`);
    const used = this.data.items.filter((item) => item.label === name).length;
    if (used) throw new ConflictException(`Label ${name} still has ${used} item(s)`);
    return this.commit({ ...this.data, labels: this.data.labels.filter((label) => label !== name) }, 'label-deleted', []);
  }

  replace(dto: ImportVaultDto): Promise<VaultData> {
    const seen = new Set<string>();
    for (const item of dto.items) {
      const key = `${item.kind}\u0000${item.key}\u0000${item.label}`;
      if (seen.has(key)) throw new ConflictException(`Duplicate ${item.kind} ${item.key} in label ${item.label}`);
      seen.add(key);
    }
    const items: VaultItem[] = dto.items.map((item) => ({ ...clean(item), id: item.id, createdAt: item.createdAt, updatedAt: item.updatedAt, version: item.version ?? 1 }));
    return this.commit({ labels: unique([DEFAULT_LABEL, ...dto.labels, ...items.map((item) => item.label)]), items }, 'imported', []);
  }

  /**
   * Items efectivos de un label: los suyos y, si inheritDefaultLabel, los de default que no redefine.
   * Es lo que ven los exports y los endpoints de emulación.
   */
  resolve(label: string, kind?: VaultItem['kind']): VaultItem[] {
    const own = this.data.items.filter((item) => item.label === label && (!kind || item.kind === kind));
    if (label === DEFAULT_LABEL || !this.hot.config.inheritDefaultLabel) return own;
    const overridden = new Set(own.map((item) => `${item.kind}\u0000${item.key}`));
    const inherited = this.data.items.filter((item) => item.label === DEFAULT_LABEL && (!kind || item.kind === kind) && !overridden.has(`${item.kind}\u0000${item.key}`));
    return [...inherited, ...own];
  }

  lookup(kind: VaultItem['kind'], key: string, label: string): VaultItem | undefined {
    return this.resolve(label, kind).find((item) => item.key === key);
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function clean(dto: UpsertItemDto) {
  return {
    kind: dto.kind,
    key: dto.key,
    label: dto.label,
    value: dto.kind === 'secret' ? (dto.value ?? '') : undefined,
    enabled: dto.enabled,
    description: dto.description?.trim() || undefined,
    contentType: dto.kind === 'secret' ? dto.contentType?.trim() || undefined : undefined,
  };
}
