import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest;
beforeEach(async () => { t = await startMcp(); });
afterEach(() => t.close());

describe('get_routing_context', () => {
  it('tells where the мебели are: the зони in a баня and the контакти by a мивка depend on them', async () => {
    const { id } = await t.api('POST', '/api/projects', { name: 'Пример', from: 'sample' });
    const { data: doc, rev } = await t.api('GET', `/api/projects/${id}`);
    doc.layout.rooms = [{ id: 'r1', name: 'Баня', kind: 'bathroom', pts: [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]] }];
    doc.layout.furniture = [
      { name: 'Вана', x: 5.4, y: 5.6, w: 1.6, d: 0.7, h: 0.55 },
      { name: 'Диван', x: 1, y: 1.5, w: 2, d: 0.9, h: 0.8, a: Math.PI / 2 },
    ];
    await t.api('PUT', `/api/projects/${id}`, { data: doc, baseRev: rev });

    const { data } = await t.call('get_routing_context', { project: id });
    expect(data.мебели).toEqual([
      { име: 'Вана', Стая: 'Баня', център: [5.4, 5.6], ширина: 1.6, дълбочина: 0.7, височина: 0.55 },
      { име: 'Диван', Стая: null, център: [1, 1.5], ширина: 2, дълбочина: 0.9, височина: 0.8, 'завъртане, °': 90 },
    ]);
  });
});
