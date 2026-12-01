import { describe, expect, it } from 'vitest';
import { sampleProject } from '@electro/shared';
import { pocProject, uploadPoc } from './poc.ts';

/** A localStorage stand-in. */
function storage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
  };
}

// the key the POC wrote, spelled out so that a change to LS_KEY shows here
const POC_KEY = 'electro.poc.v3';

describe('the POC Project in localStorage', () => {
  it('is offered when the browser has one', () => {
    const doc = { ...sampleProject(), name: 'Рила' };
    const s = storage({ [POC_KEY]: JSON.stringify(doc) });
    expect(pocProject(s)).toEqual({ name: 'Рила', data: doc, json: JSON.stringify(doc) });
  });

  it('is not offered when there is none, or it is not JSON', () => {
    expect(pocProject(storage())).toBeNull();
    expect(pocProject(storage({ [POC_KEY]: '{oops' }))).toBeNull();
  });

  it('is uploaded as a new Project from JSON, and is not offered again after that', async () => {
    const doc = { ...sampleProject(), name: 'Рила' };
    const s = storage({ [POC_KEY]: JSON.stringify(doc) });
    const sent: unknown[] = [];
    const created = await uploadPoc(s, async (p) => { sent.push(p); return { id: 'n1' }; });
    expect(created).toEqual({ id: 'n1' });
    expect(sent).toEqual([{ from: 'json', name: 'Рила', data: doc }]);
    expect(pocProject(s)).toBeNull();
  });

  it('is still offered when the upload fails', async () => {
    const s = storage({ [POC_KEY]: JSON.stringify(sampleProject()) });
    await expect(uploadPoc(s, async () => { throw new Error('400'); })).rejects.toThrow('400');
    expect(pocProject(s)).not.toBeNull();
  });
});
