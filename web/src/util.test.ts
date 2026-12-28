import { resolveObjectURL } from 'node:buffer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataUrlToBlob, debounce, downloadFile, pictureFileName } from './util.ts';

/** A `document` stand-in that records what happens to the `<a>` it hands out. */
function fakeDocument(log: string[]) {
  let attached = false;
  const a = {
    href: '', download: '',
    click: () => log.push(`click ${a.download} attached=${attached}`),
    remove: () => { attached = false; log.push('remove'); },
  };
  return { a, document: { createElement: (tag: string) => { log.push(`create ${tag}`); return a; }, body: { append: () => { attached = true; } } } };
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('downloadFile', () => {
  it('downloads the blob through a temporary <a download> and frees the Blob URL afterwards', async () => {
    vi.useFakeTimers();
    const log: string[] = [];
    const { a, document } = fakeDocument(log);
    vi.stubGlobal('document', document);
    downloadFile(new Blob(['{"a":1}'], { type: 'application/json' }), 'Рила.json');
    expect(log).toEqual(['create a', 'click Рила.json attached=true', 'remove']);
    expect(await resolveObjectURL(a.href)!.text()).toBe('{"a":1}');
    vi.runAllTimers();
    expect(resolveObjectURL(a.href)).toBeUndefined();
  });
});

describe('pictureFileName', () => {
  it('names the picture of „Визуализация“ after the Project, without what a file name cannot have', () => {
    expect(pictureFileName('Рила')).toBe('Рила – Визуализация.png');
    expect(pictureFileName('А/Б: "В"?')).toBe('АБ В – Визуализация.png');
    expect(pictureFileName(' ')).toBe('Проект – Визуализация.png');
  });
});

describe('dataUrlToBlob', () => {
  it('turns a base64 data: URL (canvas snapshot) into a Blob with its type', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,iVBORw0K');
    expect(blob.type).toBe('image/png');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  });
});

describe('debounce', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('runs once, `ms` after the last call', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const later = debounce(run, 300);
    later(); vi.advanceTimersByTime(200);
    later(); vi.advanceTimersByTime(299);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
