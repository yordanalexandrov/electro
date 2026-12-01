import { describe, expect, it } from 'vitest';
import { dataUrlToBlob, downloadFile } from './util.ts';

function fakeBrowser() {
  const log: string[] = [];
  const blobs = new Map<string, Blob>();
  const timers: (() => void)[] = [];
  let attached = false;
  const a = {
    href: '', download: '',
    click: () => log.push(`click ${a.href} ${a.download} attached=${attached}`),
    remove: () => { attached = false; log.push('remove'); },
  };
  const env = {
    document: { createElement: (tag: string) => { log.push(`create ${tag}`); return a; }, body: { append: () => { attached = true; } } },
    URL: {
      createObjectURL: (b: Blob) => { const u = `blob:${blobs.size + 1}`; blobs.set(u, b); return u; },
      revokeObjectURL: (u: string) => { blobs.delete(u); log.push(`revoke ${u}`); },
    },
    setTimeout: (f: () => void) => { timers.push(f); },
  };
  return { env, log, blobs, flush: () => timers.splice(0).forEach((f) => f()) };
}

describe('downloadFile', () => {
  it('downloads the blob through a temporary <a download> and frees the Blob URL afterwards', async () => {
    const b = fakeBrowser();
    downloadFile(new Blob(['{"a":1}'], { type: 'application/json' }), 'Рила.json', b.env);
    expect(b.log).toEqual(['create a', 'click blob:1 Рила.json attached=true', 'remove']);
    expect(await b.blobs.get('blob:1')!.text()).toBe('{"a":1}');
    b.flush();
    expect(b.log.at(-1)).toBe('revoke blob:1');
    expect(b.blobs.size).toBe(0);
  });
});

describe('dataUrlToBlob', () => {
  it('turns a base64 data: URL (canvas snapshot) into a Blob with its type', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,iVBORw0K');
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  });
});
