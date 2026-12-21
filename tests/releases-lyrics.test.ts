import { describe, expect, it } from 'vitest';
import { classifyAssets } from '../src/releases';
import { parseLrc, activeLine } from '../src/music/lyrics';

describe('release asset detection for the download page', () => {
  it('maps installer files to platforms and skips updater files', () => {
    const a = (name: string) => ({ name, browser_download_url: `https://example.test/${name}`, size: 1000 });
    const out = classifyAssets([
      a('Tecat_0.2.0_x64-setup.exe'),
      a('Tecat_0.2.0_x64-setup.exe.sig'),
      a('Tecat_0.2.0_x64_en-US.msi'),
      a('Tecat-portable.exe'),
      a('Tecat.apk'),
      a('tecat_0.2.0_amd64.AppImage'),
      a('tecat_0.2.0_amd64.AppImage.tar.gz'),
      a('tecat_0.2.0_amd64.deb'),
      a('tecat-bin-0.2.0-1-x86_64.pkg.tar.zst'),
      a('latest.json'),
    ]);
    expect(out.windowsExe?.name).toBe('Tecat_0.2.0_x64-setup.exe');
    expect(out.windowsMsi?.name).toContain('.msi');
    expect(out.windowsPortable?.name).toBe('Tecat-portable.exe');
    expect(out.android?.name).toBe('Tecat.apk');
    expect(out.appImage?.name).toBe('tecat_0.2.0_amd64.AppImage');
    expect(out.deb?.name).toContain('.deb');
    expect(out.arch?.name).toContain('.pkg.tar.zst');
  });
});

describe('synced lyrics', () => {
  const lines = parseLrc('[00:01.50] First\n[00:05.00]Second\n[ar:Someone]\n[00:10.25][00:30.00] Chorus');
  it('parses LRC timestamps, including repeated lines', () => {
    expect(lines.map((l) => [l.time, l.text])).toEqual([
      [1.5, 'First'],
      [5, 'Second'],
      [10.25, 'Chorus'],
      [30, 'Chorus'],
    ]);
  });
  it('finds the line being sung', () => {
    expect(activeLine(lines, 0)).toBe(-1);
    expect(activeLine(lines, 6)).toBe(1);
    expect(activeLine(lines, 31)).toBe(3);
  });
});
