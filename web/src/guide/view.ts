// The Ръководство in the „Помощ“ tab (spec #27, §15 т. 5): contents, articles,
// search, and „Назад“ to where a link was followed from, an Обяснение included.
import guide from 'virtual:guide';
import { showTab } from '../panel.ts';
import { $, esc } from '../util.ts';
import { searchGuide } from './build.ts';

/** Where „Назад“ returns to: a place in the Ръководство (`null` is the contents) or another tab. */
type Back = { kind: 'guide'; place: string | null } | { kind: 'tab'; tab: string; scroll: number };

const back: Back[] = [];
let current: string | null = null;

function render(): void {
  const body = $('gBody');
  $<HTMLButtonElement>('gBack').hidden = !back.length;
  if (current === null) {
    body.innerHTML = `<h3>Съдържание</h3><ol class="gtoc">${guide.map((a) => `<li><a href="#" data-guide="${esc(a.id)}">${esc(a.title)}</a>${a.id === 'rechnik' || !a.sections.length ? '' : `<ul>${a.sections.map((s) => `<li><a href="#" data-guide="${esc(a.id + '#' + s.id)}">${esc(s.title)}</a></li>`).join('')}</ul>`}</li>`).join('')}</ol>`;
  } else {
    const [id, anchor] = current.split('#');
    const a = guide.find((x) => x.id === id);
    body.innerHTML = a ? `<article class="garticle">${a.html}</article>` : '<p class="muted">Няма такава статия.</p>';
    const target = anchor ? body.querySelector<HTMLElement>(`[id="${CSS.escape(anchor)}"]`) : null;
    requestAnimationFrame(() => { if (target) { target.scrollIntoView({ block: 'start' }); target.classList.add('gmark'); } else $('tab-help').scrollTop = 0; });
  }
}

function go(place: string | null, from: Back): void {
  back.push(from);
  current = place;
  showTab('help'); $('side').classList.add('open');
  ($<HTMLInputElement>('gSearch')).value = '';
  render();
}

/** Opens `place` (`article` or `article#anchor`) in the Ръководство; „Назад“ returns to the tab `fromTab`. */
export function openGuide(place: string, fromTab: string): void { go(place, fromTab === 'help' ? { kind: 'guide', place: current } : { kind: 'tab', tab: fromTab, scroll: $('tab-' + fromTab).scrollTop }); }

function search(q: string): void {
  if (!q.trim()) { render(); return; }
  const hits = searchGuide(guide, q);
  $('gBody').innerHTML = `<h3>Търсене</h3>` + (hits.length
    ? `<ul class="ghits">${hits.map((h) => `<li><a href="#" data-guide="${esc(h.place)}">${esc(h.title)}</a><div class="small muted">${esc(h.snippet)}</div></li>`).join('')}</ul>`
    : '<p class="muted">Нищо не е намерено.</p>');
}

export function initGuide(): void {
  $('tab-help').innerHTML = `<div class="gbar">
      <button id="gBack" hidden>← Назад</button>
      <button id="gToc">Съдържание</button>
      <input type="search" id="gSearch" placeholder="Търсене" aria-label="Търсене в Ръководството">
    </div><div id="gBody"></div>`;
  $('gBack').onclick = () => {
    const b = back.pop();
    if (!b) return;
    if (b.kind === 'tab') { render(); showTab(b.tab); $('tab-' + b.tab).scrollTop = b.scroll; return; }
    current = b.place; render();
  };
  $('gToc').onclick = () => { if (current !== null) go(null, { kind: 'guide', place: current }); else { $<HTMLInputElement>('gSearch').value = ''; render(); } };
  $('gSearch').oninput = (e) => search((e.target as HTMLInputElement).value);
  $('gBody').onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-guide]');
    if (!a) return;
    e.preventDefault();
    go(a.dataset.guide!, { kind: 'guide', place: current });
  };
  render();
}
