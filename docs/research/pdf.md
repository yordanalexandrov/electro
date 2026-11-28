# Генериране на PDF (изпълнителен пакет за електротехника)

Проучване по issue #13. Дата: 2026-11-28.

**Въпрос.** Как да се генерира многостраничен **векторен** PDF за електротехника: план по стаи с размери и височини, разгънати стени, трасета на кабелите, еднолинейна схема на таблата, легенда и количествена сметка. Целият текст е на български (кирилица). Страниците са A4 и A3, хоризонтални. Сравняват се печат от браузъра с print CSS, библиотеки в браузъра (jsPDF + svg2pdf.js, pdf-lib, PDFKit) и генериране на сървъра (headless Chromium през Playwright/Puppeteer, PDFKit на Node).

## Резюме

- **Сегашният 2D чертеж е Canvas 2D, не SVG.** В `index.html` планът се рисува в `<canvas id="cv">` с `cv.getContext('2d')` (`draw2D()`, ред ~552–564). Разгънатата стена също е canvas (`<canvas id="elev">`, `drawElevation()`, ред ~1090). Единственото SVG в страницата са иконите на инструментите. Тези функции не могат да се подадат директно на никой от вариантите. Всички те приемат SVG/HTML (Chromium, svg2pdf.js, SVG-to-PDFKit) или собствен API за рисуване (jsPDF, PDFKit, pdf-lib). Изключение е jsPDF `context2d`, който имитира Canvas 2D API.
- **Тест в Chromium (локално, Chrome 158 и Playwright headless shell 159):** HTML + inline SVG + `@page` даде PDF с A3 и A4 хоризонтални страници в един файл. Кирилицата е вградена като подмножество (subset) на TTF, текстът се копира и търси. Растерни изображения няма, т.е. всичко е вектор. Заглавният ред на таблицата се повтаря на всяка страница.
- **Препоръка:** страниците за печат да се правят като **HTML + SVG** (отделен „print“ изглед), като чертожният код се пренапише да генерира SVG. В първата фаза PDF-ът се прави с `window.print()` от Chromium, без нито една нова зависимост. Във втората фаза, ако трябва PDF с един клик или възпроизводим файл, **същият** изглед се рендерира на сървъра с Playwright `page.pdf()` в отделен контейнер (слой ~665 MB, образ ~1,26 GB).
- jsPDF и PDFKit работят, но изискват ръчно позициониране на всичко (таблици, легенда, преноси на страници). При тях шрифтът трябва да се вгради изрично. pdf-lib не се поддържа активно (последна версия 1.17.1 от 2021-11-06) и не се препоръчва.

## Изходна точка: как рисува приложението

| Какво | Къде | Технология |
|---|---|---|
| 2D план | `index.html`: `<canvas id="cv">`, `draw2D()`, `drawCable2()`, `drawDevice2()` | Canvas 2D (`ctx.fillText`, `strokeRect`, `setLineDash`, `rotate`) |
| Разгъната стена | `<canvas id="elev">`, `drawElevation(canvas,w)` | Canvas 2D |
| 3D | three.js r128 (`WebGLRenderer`) | WebGL, растер |
| Икони | inline `<svg>` в бутоните | SVG |

Кодът за рисуване е вързан за глобалния `ctx`, за екранните координати (`toScreen`, `view.s`) и за прагове по мащаба (етикетите се показват само при `view.s>=35/55/70`). За печат трябват мащаб в мм (напр. 1:50), всички етикети и черно-бяла палитра. Тоест някакъв рефакторинг е нужен при всеки вариант. Въпросът е само дали целта му ще е Canvas или SVG.

## Сравнение

| | (1) Печат от браузъра (print CSS + SVG) | (2a) jsPDF (+ svg2pdf.js / context2d) | (2b) pdf-lib | (2c) PDFKit в браузъра | (3a) Headless Chromium (Playwright/Puppeteer) | (3b) PDFKit на Node |
|---|---|---|---|---|---|---|
| Вектор | Да (проверено: 0 растерни изображения) | Да | Да (само пътища) | Да | Да (същият двигател като 1, проверено) | Да |
| Кирилица | Шрифтът на страницата (`@font-face` или системен) се вгражда автоматично като subset (проверено) | Трябва `addFileToVFS` + `addFont` за TTF. Вгражда се, но **без subset** (проверено с `pdffonts`) | Трябва `registerFontkit` + `embedFont`. Subset по желание, „не работи за всички шрифтове“ | Трябва `registerFont(TTF)`, вгражда се subset (проверено на Node) | Като (1). Нужен е шрифт в образа (напр. `fonts-dejavu-core`) или `@font-face` | Като (2c), проверено |
| A3/A4, хоризонтално, смесено | `@page { size: A3 landscape }` + именувани страници (`page:`) за смесване (проверено) | `format:'a3'`, `addPage('a4','landscape')` (проверено) | Размер на страница в pt | `size:'A3', layout:'landscape'`, на всяка страница поотделно (проверено) | `preferCSSPageSize: true` спазва `@page` (проверено) | Като (2c) |
| Таблици | HTML `<table>`, автоматичен пренос, повтарящ се `<thead>` (проверено) | Плъгин `jspdf-autotable` 5.0.9 | Няма, всичко ръчно | `doc.table()` от v0.17.0 (проверено, че съществува в 0.21.0) | Като (1) | Като (2c) |
| Преизползване на canvas кода | Не. Трябва генериране на SVG | `doc.context2d` имитира Canvas 2D (проверено с `fillText` на кирилица, `setLineDash`, `rotate`) | Не | Не (свой API, близък до canvas) | Не. Трябва SVG | Не |
| Усилие | Ниско: CSS + SVG изглед. Потребителят избира „Save as PDF“ | Средно-високо: ръчен layout на всяка страница | Високо | Средно-високо | Ниско-средно: (1) + ендпойнт + контейнер | Средно-високо |
| Размер на зависимостта | 0 | jspdf.umd.min.js 420 KB (133 KB gzip) + svg2pdf.js + TTF (~0,5–0,75 MB) | 525 KB (207 KB gzip) + fontkit | pdfkit.standalone.js 1,06 MB (284 KB gzip) + TTF | npm `playwright-core` ~14 MB + Chromium headless shell 282 MB | npm пакет 4,8 MB |
| Docker | Няма промяна | Няма промяна (клиентски) | Няма | Няма | +665 MB слой. Образът `node:24-bookworm-slim` + shell + deps + DejaVu е 1,26 GB (проверено с `docker build`) | Пренебрежимо |
| Поддръжка (към 2026-11-28) | Chromium/Firefox | jsPDF 4.2.1 (2026-03-17), MIT. svg2pdf.js 2.9.0 (2026-10-29), MIT | **1.17.1 (2021-11-06)**, последен push 2024-07, MIT. Fork `@cantoo/pdf-lib` 2.11.1 (2026-09) | 0.21.0 (2026-11-20), MIT | Playwright 1.65.1 (2026-11-13), Puppeteer 25.19.0 (2026-11-25), Apache-2.0 | като (2c) |
| Възпроизводимост | Зависи от браузъра и диалога за печат (мащаб, полета, „Background graphics“) | Пълна | Пълна | Пълна | Пълна | Пълна |

### (1) Печат от браузъра с print CSS + SVG

- `@page { size: A3 landscape }` е стандартен дескриптор. Поддръжка на `size`: Chrome 15, Firefox 95, Safari 18.2. Baseline е от декември 2024 (MDN, BCD).
- За смесени A3 и A4 в един документ се ползва CSS свойството `page` с именувани `@page` правила. Поддръжка: Chrome 85, Firefox 110 (BCD). Проверено в Chrome 158: страница 1 е 1191×842 pt (A3), страници 2–4 са 842×595 pt (A4).
- Резултат от теста (`google-chrome --headless --print-to-pdf`): `pdffonts` показва `DejaVuSans` като `CID TrueType, Identity-H, emb yes, sub yes, uni yes`. `pdftotext` изважда кирилицата правилно. `pdfimages -list` е празен, т.е. няма растер. `<thead>` се повтаря на всяка страница от таблицата.
- Минуси: потребителят трябва да мине през диалога за печат. Ако там е зададен мащаб/„Fit to page“ или са изключени фоновете, резултатът се разминава. Във Firefox не тествах как изглежда печатът (виж „Непроверено“).

### (2a) jsPDF (+ svg2pdf.js или context2d)

- 14-те стандартни PDF шрифта поддържат само ASCII. За UTF-8 текст трябва вграден TTF чрез `addFileToVFS` + `addFont` + `setFont` (README на jsPDF).
- Проверено: Noto Sans TTF се вгражда (`CID TrueType, Identity-H`), но **без subset** (`sub no`). Освен това PDF-ът декларира и 14-те стандартни шрифта (без вграждане).
- `doc.context2d` имитира `CanvasRenderingContext2D`: `fillText`, `setLineDash`, `arc`, `transform`, `save/restore` и др. Не поддържа градиенти и шарки, а `clearRect` рисува бяло (документация на модула). Това е **единственият вариант, при който сегашните canvas функции могат да се ползват почти без промяна**: подава им се `doc.context2d` вместо `ctx`. Самият `ctx` обаче е глобален, затова пак трябва функциите да приемат контекста като параметър.
- svg2pdf.js „поддържа само ограничена част от SVG спецификацията“ и иска истински DOM (не работи с JSDOM). Шрифтовете отвъд базовите трябва да се добавят в jsPDF предварително (README на svg2pdf.js).
- v4.0.0 (2026-01-03) поправя критична path traversal уязвимост в Node build-а. Достъпът до файловата система вече е ограничен по подразбиране (release notes).
- Таблици: `jspdf-autotable` 5.0.9 (2026-10-15), MIT, peer `jspdf ^2||^3||^4`.

### (2b) pdf-lib

- Стандартните шрифтове са само WinAnsi. Кирилицата изисква `registerFontkit` + `embedFont`. Subset-ът „не работи за всички шрифтове“ (README).
- Няма SVG, а само `drawSvgPath` (низ с път). Няма HTML и таблици.
- Последна версия 1.17.1 от 2021-11-06, 321 отворени issues. Подходящ е за редактиране на съществуващи PDF файлове, не за чертежи. Не се препоръчва.

### (2c, 3b) PDFKit (браузър или Node)

- Шрифтът се вгражда чрез `registerFont` с TTF. Проверено: `CZZZZZ+NotoSans-Regular`, `sub yes`. Файлът с две страници е 9,6 KB.
- Размерите `A3`/`A4` и `layout: 'landscape'` се задават за всяка страница поотделно (проверено). `doc.table()` има от v0.17.0 (2025-04-12). v0.21.0 (2026-11-19) добавя `headerRows` (CHANGELOG).
- В браузъра се ползва ES module build. Стандартните шрифтове трябва да се импортират и регистрират ръчно (от v0.20.0). Файловата система не е достъпна.
- SVG става през SVG-to-PDFKit, но оригиналът е **неподдържан** („This repository is not updated anymore“, последна версия на npm 0.1.8 от 2019-11-24). pdfmake ползва поддържан fork `@pdfmake/svg-to-pdfkit` 0.2.0 (2026-11-13). Филтри, `foreignObject` и `vector-effect` не се поддържат.
- Има смисъл, ако някога PDF-ът трябва да се прави без браузър. Цената е ръчен layout на всичко.

### (3a) Headless Chromium: Playwright или Puppeteer `page.pdf()`

- `page.pdf()` генерира PDF „с print CSS media“. Опции: `format` (A0–A6, Letter…), `landscape`, `preferCSSPageSize` (CSS `@page` печели пред `format`), `printBackground`, `tagged` и `outline` (от v1.42), `pageRanges`, `scale` (Playwright API).
- Проверено с Playwright 1.65.1 + `chromium_headless_shell-1255` (Chromium 159): същият `print.html` дава идентичен резултат като (1). Добавя tagged PDF (`Tagged: yes`). Рендерирането отне ~0,1 s след старта на браузъра.
- Headless shell се инсталира отделно с `npx playwright install --only-shell chromium`. Системните зависимости се слагат с `--with-deps` (Playwright docs). На диска заема 282 MB.
- Docker: официалният образ е `mcr.microsoft.com/playwright:v1.6x-noble` (Ubuntu 24.04). Препоръчва се `--init` и `--ipc=host`. По подразбиране работи като root, което изключва sandbox-а на Chromium. За непроверено съдържание се ползва `--user pwuser` + seccomp профил (Playwright Docker docs). Нашето съдържание е собствено, рендерира се от собствен URL зад Tailscale, така че рискът е нисък.
- Проверено: `node:24-bookworm-slim` (333 MB) + `playwright-core` + headless shell + deps + `fonts-dejavu-core` дава слой 665 MB и образ 1,26 GB. PDF-ът се генерира вътре в контейнера с вградени DejaVu шрифтове. Със 62 GB RAM и 8 CPU на сървъра ресурсите не са проблем. Размерът на образа е основната цена.
- Puppeteer е равностоен: `Page.pdf()` по подразбиране изчаква шрифтовете (pptr.dev). Playwright е за предпочитане, защото дава headless shell с `--only-shell` и официален Docker образ.

## Препоръка

1. **Един източник на истина: SVG.** Чертожните функции (план, разгъната стена, трасета) да се пренапишат така, че да връщат SVG (низ или DOM) в световни координати (м → мм в мащаб). Екранът може да продължи с canvas или също да мине на SVG. Важното е печатът да има SVG генератор. Еднолинейната схема и легендата са SVG, количествената сметка е HTML `<table>`.
2. **Отделен print изглед** (напр. `print.html?project=…`): `@page` с A3 landscape по подразбиране и именувани страници за A4 (`page: a4l`). `break-after: page` за всяка стая/стена. Шрифт през `@font-face` с локален TTF (Noto Sans или DejaVu Sans, OFL / свободен лиценз), за да не зависим от системните шрифтове.
3. **Фаза 1:** бутон „Печат“ → `window.print()`. Без нови зависимости, векторен резултат, кирилицата е вградена (проверено в Chromium).
4. **Фаза 2 (по желание):** ендпойнт `GET /api/projects/:id/pdf` → отделен контейнер с `playwright-core` + headless shell, който отваря същия print изглед и вика `page.pdf({ preferCSSPageSize: true, printBackground: true, outline: true })`. Така се получава еднакъв файл без диалог, архивируем към версия на проекта. Струва ~1 GB образ. По-добре като отделен „renderer“ контейнер в compose, за да не се наду образът на API-то.
5. **Резервен вариант:** ако пренаписването на canvas → SVG се окаже скъпо, jsPDF `context2d` позволява същите canvas функции да рисуват директно в PDF (с `jspdf-autotable` за сметката). Цената е ръчен layout на страниците и шрифт без subset (по-голям файл).
6. pdf-lib и самостоятелен PDFKit не се препоръчват за тази задача. pdf-lib е неподдържан и без SVG. PDFKit изисква ръчен layout, а SVG пътят му е през fork.

## Непроверено

- **Firefox:** не съм печатал тестовата страница във Firefox. Не е потвърдено дали изходът е изцяло вектор, дали шрифтът е subset и дали `<thead>` се повтаря. BCD дава поддръжка на `@page size` от Firefox 95 и на `page` от Firefox 110.
- **Сложни SVG ефекти:** не съм тествал дали `opacity`, `mask`, `filter` и шарки (напр. щриховка) остават вектор в Chromium. Възможно е някои да се растеризират. Препоръчително е чертежите да ползват само `path`/`line`/`text`/`stroke-dasharray`.
- **svg2pdf.js** не е тестван (иска истински DOM). **pdf-lib** и **PDFKit в браузъра** не са тествани практически. PDFKit и jsPDF са тествани на Node.
- **Официалният образ** `mcr.microsoft.com/playwright` не е теглен. Размерът 1,26 GB е за собствен образ на база `node:24-bookworm-slim`.
- Печатът е тестван върху синтетична страница, не върху реалния проект „Рила“.

## Източници

- `index.html` в това repo (ред ~207 `<canvas id="cv">`, ~552 `getContext('2d')`, ~564 `draw2D`, ~1090 `drawElevation`, ~1156 `<canvas id="elev">`).
- MDN, `@page` `size`: https://developer.mozilla.org/en-US/docs/Web/CSS/@page/size
- MDN, свойство `page`: https://developer.mozilla.org/en-US/docs/Web/CSS/page
- MDN browser-compat-data: https://github.com/mdn/browser-compat-data/blob/main/css/at-rules/page.json, https://github.com/mdn/browser-compat-data/blob/main/css/properties/page.json
- Playwright `page.pdf()`: https://playwright.dev/docs/api/class-page#page-pdf
- Playwright браузъри / `--only-shell`: https://playwright.dev/docs/browsers
- Playwright Docker: https://playwright.dev/docs/docker
- Puppeteer PDF: https://pptr.dev/guides/pdf-generation
- jsPDF README (Unicode/шрифтове): https://github.com/parallax/jsPDF
- jsPDF context2d: https://raw.githack.com/MrRio/jsPDF/master/docs/module-context2d.html
- jsPDF v4.0.0 release notes: https://github.com/parallax/jsPDF/releases/tag/v4.0.0
- svg2pdf.js: https://github.com/yWorks/svg2pdf.js
- pdf-lib: https://github.com/Hopding/pdf-lib
- PDFKit: https://pdfkit.org/docs/getting_started.html, CHANGELOG: https://github.com/foliojs/pdfkit/blob/master/CHANGELOG.md
- SVG-to-PDFKit: https://github.com/alafr/SVG-to-PDFKit
- Версии, дати и лицензи: npm registry (`https://registry.npmjs.org/<pkg>`) и GitHub API (`repos/<owner>/<repo>`), четени на 2026-11-28.

## Експерименти (локално, не са в repo-то)

- HTML с inline SVG (план с кирилски надписи, пунктирно трасе) + 60-редова таблица. `@page` A3 landscape + именувана `@page tbl` A4 landscape. Резултатът е проверен с `pdfinfo`, `pdffonts`, `pdftotext`, `pdfimages` (poppler).
- Отпечатано с Chrome 158 (`--headless --print-to-pdf`), с Playwright 1.65.1 headless shell (на хоста и в Docker), с jsPDF 4.2.1 (`context2d` + Noto Sans) и с PDFKit 0.21.0 (Noto Sans + `table()`).
