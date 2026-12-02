import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { GENERATED, generatedDockerfile, localFilesDir } from './project.js';

describe('local files of a project', () => {
  const root = mkdtempSync(join(tmpdir(), 'buswatch-project-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('is the local-files folder next to the env file', () => {
    mkdirSync(join(root, 'pipelines', 'config', 'local-files'), { recursive: true });
    writeFileSync(join(root, 'pipelines', 'config', 'local-files', 'ca.pem'), 'x');
    expect(localFilesDir(root, 'pipelines/config/local.env')).toBe('pipelines/config/local-files');
    expect(localFilesDir(root, 'pipelines\\config\\local.env')).toBe('pipelines/config/local-files');
  });

  it('is undefined when the folder does not exist', () => {
    expect(localFilesDir(root, 'config/local.env')).toBeUndefined();
    expect(localFilesDir(root)).toBeUndefined();
  });

  it('is copied to /buswatch/files only when present', () => {
    expect(generatedDockerfile(GENERATED.quarkusJvm, 21, true)).toContain('COPY buswatch-files/ /buswatch/files/');
    expect(generatedDockerfile(GENERATED.quarkusJvm, 21, false)).not.toContain('buswatch-files');
  });
});
