import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IsInt, IsString, Min } from 'class-validator';
import { RealtimeService } from '../realtime/realtime.service.js';
import { ConfigStore } from './config-store.js';
import { HotConfigService } from './hot-config.service.js';

class DemoDto {
  @IsString()
  url!: string;

  @IsInt()
  @Min(1)
  size!: number;
}

type Demo = { url: string; size: number };

/** Simula un cliente costoso: registra cada recreación y falla con url "broken". */
class DemoConfig extends HotConfigService<Demo> {
  readonly reloads: Array<{ next: Demo; previous?: Demo }> = [];
  client = '';

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('demo', 'infra', DemoDto, store, realtime);
  }

  protected defaults(): Demo {
    return { url: 'http://default', size: 10 };
  }

  protected async onConfigReload(next: Demo, previous: Demo | undefined): Promise<void> {
    if (next.url === 'broken') throw new Error('cannot connect');
    this.reloads.push({ next, previous });
    this.client = next.url;
  }

  protected async dispose(): Promise<void> {
    this.client = '';
  }
}

describe('HotConfigService', () => {
  let dir: string;
  let store: ConfigStore;
  let realtime: RealtimeService;
  let emitted: Array<[string, string, unknown]>;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'buswatch-hot-'));
    process.env.BUSWATCH_DATA_DIR = dir;
    store = new ConfigStore();
    realtime = new RealtimeService();
    emitted = [];
    realtime.emit = (room, event, payload) => void emitted.push([room, event, payload]);
  });

  afterEach(async () => {
    delete process.env.BUSWATCH_DATA_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it('starts from defaults and creates the client through the same reload hook', async () => {
    const service = new DemoConfig(store, realtime);
    await service.onModuleInit();
    expect(service.snapshot().source).toBe('defaults');
    expect(service.client).toBe('http://default');
    expect(service.reloads[0].previous).toBeUndefined();
  });

  it('persists atomically, reloads in place and announces it on the room', async () => {
    const service = new DemoConfig(store, realtime);
    await service.onModuleInit();
    const snapshot = await service.update({ url: 'http://next' });
    expect(snapshot.source).toBe('file');
    expect(service.client).toBe('http://next');
    expect(JSON.parse(await readFile(join(dir, 'demo.config.json'), 'utf8'))).toEqual({ url: 'http://next', size: 10 });
    expect(emitted).toContainEqual(['infra', 'config:reloaded', expect.objectContaining({ module: 'demo', source: 'file' })]);
  });

  it('loads the saved file on the next start', async () => {
    const first = new DemoConfig(store, realtime);
    await first.onModuleInit();
    await first.update({ size: 42 });
    const second = new DemoConfig(store, realtime);
    await second.onModuleInit();
    expect(second.config).toEqual({ url: 'http://default', size: 42 });
    expect(second.snapshot().source).toBe('file');
  });

  it('rejects invalid values and unknown keys without touching disk', async () => {
    const service = new DemoConfig(store, realtime);
    await service.onModuleInit();
    await expect(service.update({ size: 0 })).rejects.toThrow();
    await expect(service.update({ nope: 1 } as Partial<Demo>)).rejects.toThrow();
    expect(await store.read('demo')).toBeNull();
    expect(service.config.size).toBe(10);
  });

  it('rolls back file, state and client when the reload fails', async () => {
    const service = new DemoConfig(store, realtime);
    await service.onModuleInit();
    await service.update({ url: 'http://good' });
    await expect(service.update({ url: 'broken' })).rejects.toThrow(/previous one restored/);
    expect(service.config.url).toBe('http://good');
    expect(service.client).toBe('http://good');
    expect((await store.read<Demo>('demo'))?.value.url).toBe('http://good');
  });

  it('reset deletes the file and returns to defaults', async () => {
    const service = new DemoConfig(store, realtime);
    await service.onModuleInit();
    await service.update({ size: 5 });
    const snapshot = await service.reset();
    expect(snapshot.source).toBe('defaults');
    expect(service.config).toEqual({ url: 'http://default', size: 10 });
    expect(await store.read('demo')).toBeNull();
  });
});
