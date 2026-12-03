import { computeStats, demuxLogs, parsePorts, parseSize, stripAnsi } from './docker-monitor.service.js';

describe('docker monitor parsers', () => {
  it('parses docker ps ports and folds IPv4/IPv6 duplicates', () => {
    expect(parsePorts('0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp, 5672/tcp')).toEqual([
      { ip: '0.0.0.0', privatePort: 5432, publicPort: 5432, type: 'tcp' },
      { ip: undefined, privatePort: 5672, publicPort: undefined, type: 'tcp' },
    ]);
  });

  it('parses docker stats sizes', () => {
    expect(parseSize('23.95MiB')).toBe(Math.round(23.95 * 1024 ** 2));
    expect(parseSize('15.35GiB')).toBe(Math.round(15.35 * 1024 ** 3));
    expect(parseSize('512kB')).toBe(512_000);
    expect(parseSize('?')).toBe(0);
  });

  it('demultiplexes non-TTY log frames and strips ANSI', () => {
    const frame = (type: number, text: string) => {
      const data = Buffer.from(text);
      const header = Buffer.alloc(8);
      header[0] = type;
      header.writeUInt32BE(data.length, 4);
      return Buffer.concat([header, data]);
    };
    const buffer = Buffer.concat([frame(1, 'out line\n'), frame(2, '\u001b[31merr line\u001b[0m\n')]);
    expect(stripAnsi(demuxLogs(buffer))).toBe('out line\nerr line\n');
    expect(demuxLogs(Buffer.from('tty output'))).toBe('tty output');
  });

  it('computes CPU and memory like docker stats', () => {
    const stats = computeStats('abc', 'pg', {
      cpu_stats: { cpu_usage: { total_usage: 2_000_000_000 }, system_cpu_usage: 20_000_000_000, online_cpus: 4 },
      precpu_stats: { cpu_usage: { total_usage: 1_000_000_000 }, system_cpu_usage: 10_000_000_000 },
      memory_stats: { usage: 150 * 1024 ** 2, limit: 1024 ** 3, stats: { inactive_file: 50 * 1024 ** 2 } },
    });
    expect(stats.cpuPercent).toBe(40);
    expect(stats.memoryBytes).toBe(100 * 1024 ** 2);
    expect(stats.memoryPercent).toBeCloseTo(9.77, 2);
  });
});
