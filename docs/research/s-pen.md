# Писалка S Pen в браузъра на Samsung таблет

Проучване по issue #26. Дата: 2026-11-29.

**Въпрос.** Как се държи S Pen на Samsung Galaxy Tab в Chrome и Samsung Internet на Android, сравнено с мишка? Какво трябва да се промени, за да работят редакцията (#21) и чертането (#22) на таблета „почти като на компютър“? Десктоп дизайнът разчита на hover (направляващите за прихващане светват, докато е активен инструментът за кабел, а при посочване на опция в картата за избор пътят ѝ се показва с пунктир), на дърпане на дръжки и на клавиатура: Shift (временно изключва прихващането), Tab (сменя нивото), Esc (отказва сегмента), Enter (затваря полигона), цифрите 1/2/3 (избор на опция).

Означения: **[проверено]** е проверено в първоизточник (спецификация, изходен код на Chromium, документация на Android/MDN). **[извод]** е мой извод от източниците. **[тест]** може да се потвърди само на самия таблет.

## Резюме

- **Писалката е отделен `pointerType: "pen"` с натиск и наклон.** [проверено] Chromium превръща Android `TOOL_TYPE_STYLUS` в `pen`, а `TOOL_TYPE_ERASER` в `eraser`, и подава `pressure`, `tiltX/Y` и `twist` само за stylus. Работят `getCoalescedEvents` (Chrome 58), `getPredictedEvents` (77) и `pointerrawupdate` (77, от Chrome 142 само в secure context, т.е. HTTPS или localhost).
- **Hover работи.** [проверено в кода, [тест] на устройството] Android праща `ACTION_HOVER_MOVE` за писалка, която е над екрана, без да го докосва. Chrome ги подава на страницата като `pointermove` с `pointerType: "pen"` и `buttons: 0`. Направляващите и пунктирният преглед при посочване ще работят с писалката, но **не и с пръст**. Сегашният POC вече ползва hover за всеки `pointerType`, различен от `touch`.
- **CSS media queries „лъжат“ в полза на тъча.** [проверено] На таблет (не DeX) Chrome отчита `pointer: coarse`, `hover: none`, `any-pointer: fine`, `any-hover: none`. Писалката добавя `fine`, но **не** добавя `hover`. Затова UI-ят не бива да се избира по `@media (hover: hover)`, а по реално полученото събитие (`pointerType` на последния pointer).
- **Бутонът отстрани НЕ е десен бутон в Chrome.** [проверено в кода] Chromium превежда `BUTTON_STYLUS_PRIMARY` в **ляв** бутон (`button: 0`, `buttons: 1`), а не в `button: 2`/`buttons: 2`, както препоръчва спецификацията. Освен това ускорява long-press: при допир с натиснат бутон веднага идва long-press жест (контекстно меню или селекция на текст). При hover с натиснат бутон One UI отваря **Air command**, освен ако не е изключено в настройките. Извод: бутонът не може да се ползва като надежден модификатор (вместо Shift) или като десен клик.
- **Палец и длан.** [проверено] Palm rejection се прави от Android/One UI. Отхвърлен допир идва като `ACTION_CANCEL` / `FLAG_CANCELED`, което в браузъра е `pointercancel`. Спецификацията позволява устройството да игнорира тъча, докато писалката е активна, и страницата не може да спре това. Приложението обаче трябва само да не брои „пръст + писалка“ за жест с два пръста. Сегашният POC го брои: всеки втори pointer стартира pinch.
- **Мащаб и завъртане с два пръста** работят при `touch-action: none` (вече зададено на `#cv`/`#cv3`). [проверено] `touch-action` важи и за писалката. Без него писалката скролва и мащабира страницата, а потокът завършва с `pointercancel`. Pinch с два пръста, докато писалката е на екрана, е отделен [тест].
- **Клавиатура няма.** Shift, Tab, Esc, Enter и цифрите не съществуват без физическа клавиатура (Book Cover Keyboard или Bluetooth). Екранната клавиатура се появява само при фокус в текстово поле. Трябват **екранни бутони** за всяко от тях. Excalidraw и tldraw решават палеца и дланта с **„pen mode“**: когато дойде `pen`, пръстите по платното спират да рисуват и само местят/мащабират.
- **S24 Ultra** се държи като таблета в браузъра (същият път в Android/Chrome). Писалката му **има** Bluetooth/Air actions (махнати са от S25 Ultra нататък), но това не стига до страницата. Разликата е малкият екран. **В DeX** мишката и клавиатурата са истински (`mouse`, десен бутон, `keydown`), но `(hover: hover)` вероятно пак е false, защото телефонът има тъчскрийн.
- **Samsung Internet** е на Chromium и по BCD (MDN) има същата поддръжка на Pointer Events. Конкретните разлики (собствено подаване на hover, Air view, жестове на браузъра) не са документирани и са [тест].

## Как стига S Pen до страницата (Chrome на Android)

Пътят в Chromium (main, проверен на 2026-11-29):

| Стъпка | Къде | Какво става |
|---|---|---|
| Допир (`ACTION_DOWN/MOVE/UP`) | `EventForwarder.java` → touch път → `blink_event_util.cc` | Превръща се в `WebTouchEvent`. `ToWebPointerType(STYLUS)` дава `kPen`, `ERASER` дава `kEraser`. Минава през gesture detector-а, затова `touch-action` и скролът важат. |
| Hover (`ACTION_HOVER_MOVE`) | `EventForwarder.onHoverEvent()` → `sendNativeMouseEvent()` | Подава се като mouse event с `tool_type` = stylus. На страницата е `pointermove` с `pointerType: "pen"`, `buttons: 0`. `HOVER_ENTER/EXIT` от Android се **игнорират** (crbug.com/715114), защото Android ги праща около всеки допир. Затова `pointerover/out` при доближаване/отдалечаване може да не съвпадат с физическото влизане в обхвата [тест]. |
| Бутон отстрани | `event_flags_android.cc`, `blink_event_util.cc` `ToWebPointerButton()` | `BUTTON_STYLUS_PRIMARY` дава `EF_LEFT_MOUSE_BUTTON` и `Button::kLeft`. `BUTTON_STYLUS_SECONDARY` дава `kRight`. `BUTTON_SECONDARY` (истински десен) дава `kRight` и има предимство. |
| Бутон + допир | `gesture_detector.cc` (`stylus_button_accelerated_longpress_enabled_`) | Ако stylus е с `EF_LEFT_MOUSE_BUTTON` и се движи, long-press се активира веднага. Резултатът е `contextmenu` или селекция на текст. |
| Натиск, наклон | `SetWebPointerPropertiesFromMotionEventData()` | `pressure`, `tilt_x/y`, `twist`, `tangential_pressure` се подават само за stylus. За пръст са 0. |
| Media queries | `TouchDevice.java`, `pointer_device_android.cc` | `SOURCE_STYLUS` дава `FINE` pointer, но **не** `HOVER`. Hover дава само „истинска“ външна мишка/тъчпад (или DeX/desktop режим). Основният pointer е `COARSE`, ако има тъчскрийн, а основният hover е `NONE`. |

### Спецификация срещу Chrome

- Pointer Events 3 [проверено]: за писалка, допирът е `button 0 / buttons 1`, бутонът на тялото (barrel) е `button 2 / buttons 2`, гумичката е `button 5 / buttons 32`. Писалка в hover има `buttons 0`. Hover-ът генерира `pointermove`, а излизането от обхвата на дигитайзера генерира `pointerout/pointerleave`.
- Chrome на Android **се отклонява** за бутона отстрани: дава ляв (`buttons: 1`), не barrel (`2`). [проверено в кода] Потвърждава го независимо наблюдение на Galaxy Tab (Air command изключен): „`buttons` goes from 0 to 1 when the side button is pressed“ при hover (форум на Obsidian, 2026-10-30). [извод] Последствие: hover с натиснат бутон изглежда за страницата почти като допир (`buttons: 1`, но `pressure` е около 0). Дали Chrome праща `pointerdown` в този момент, е [тест].
- S Pen за Galaxy Tab няма гумичка в другия край, затова `eraser` / `buttons 32` не са приложими [извод].
- `pressure` е в [0,1]. Ако хардуерът не отчита натиск, е 0.5 при натиснат бутон. При `pointerup` винаги е 0 (спецификация).

## Hover и „Air view“

- Android: `ACTION_HOVER_*` се праща, когато „the stylus is hovering over the screen … but has not touched it“. Обхватът (`AXIS_DISTANCE`) зависи от производителя и „не трябва да се разчита на точни стойности“ (developer.android.com) [проверено].
- Chrome: hover идва като `pointermove` с `pen` [проверено в кода]. CSS `:hover` вероятно също се обновява, защото събитието минава по пътя на мишката [извод, тест].
- One UI **Air view** (системни прегледи при hover) е функция на Samsung за собствените ѝ приложения. Не намерих документация, че влияе на браузъра [тест: включено/изключено].
- Пръстът няма hover. Всичко, което разчита на hover (пунктирен преглед на опция, направляващи преди първия клик), трябва да има заместител за пръст: преглед при натискане, който се потвърждава при пускане, или „натисни веднъж за преглед, втори път за избор“.

## Бутонът отстрани и Air command

- Samsung: Air command се отваря, като писалката е над екрана и се натисне бутонът отстрани. Има настройка **„Open Air command with Pen button“** (Settings → Advanced features → S Pen). При задържане на бутона може да се отвори избрано приложение (Air actions) [проверено, страници за поддръжка на Samsung/Verizon]. При включена настройка системата прихваща натискането при hover и страницата най-вероятно не го получава [извод, тест].
- Извод за приложението: **не ползваме бутона отстрани за нищо важно.** Ако работи, може да е бонус (например „временно без прихващане“, докато е натиснат при hover), но винаги трябва да има екранен еквивалент. `contextmenu` от long-press трябва да се спира с `preventDefault` (POC-ът вече го прави за `#cv` и `#cv3`).

## Палец, длан и смесен вход

- Android отхвърля дланта с `ACTION_CANCEL` или `ACTION_POINTER_UP` + `FLAG_CANCELED` (Android 13+). Приложението трябва да „върне“ ефекта от този pointer [проверено]. В браузъра това е `pointercancel` [извод: Chromium подава `CANCEL` като touch cancel].
- Pointer Events 3: „devices that support both touch and pen interactions may ignore touch inputs while the pen is actively being used … it is not possible for authors to suppress this behavior.“ Има по един primary pointer **за всеки** тип, т.е. pen и touch могат да са primary едновременно [проверено].
- **Проблем в сегашния POC:** `pointers` е общ `Map` за всички типове и при `pointers.size===2` започва pinch. Длан или палец, докоснали екрана, докато писалката чертае, прекъсват сегмента и мащабират плана. Решение като при tldraw/Excalidraw:
  - **tldraw:** при `pointerType: 'pen'` върху тъч устройство включва `isPenMode` и „drops pointer down, move, and up events from any non-pen input“ на платното. Бутоните в UI-я остават достъпни за пръст. Има бутон „Exit pen mode“ [проверено, документация на tldraw].
  - **Excalidraw:** при първия `pen` включва `penMode`. Тогава пръстът с инструмент за рисуване не рисува (`allowOnPointerDown` е false за `touch`), а служи за местене и мащаб. Има превключвател `PenModeButton` [проверено, `App.tsx`].
  - За нас: в pen mode жестът с два пръста да брои **само** `touch` pointers, а инструментът да слуша **само** `pen`. Един пръст да мести плана.

## Мащаб, завъртане и `touch-action`

- Pointer Events 3, §8: `touch-action` „does in fact apply to all forms of pointer inputs that allow direct manipulation for panning and zooming“, включително скрол със stylus. Panning и zoom не могат да се спрат с `preventDefault` на pointer събитие. Като браузърът поеме жеста, идва `pointercancel` [проверено].
- В Chromium допирът с писалка минава по touch пътя и през gesture detector-а (с отделен, по-малък `stylus_slop`) [проверено]. Затова `touch-action: none` е задължително за платната (2D, 3D, разгъвка) и за всяка дръжка, която се дърпа.
- `#cv` и `#cv3` вече имат `touch-action:none`. Новите SVG план и разгъвка трябва да го наследят.
- 3D: three.js r128 `OrbitControls` слуша pointer/touch. Дали двата пръста за orbit/zoom работят заедно с писалка, е [тест]. При pen mode писалката да върти, а пръстите да мащабират.

## Клавиатурата

| Десктоп | Значение | Таблет без клавиатура (предложение) |
|---|---|---|
| Shift (задържан) | временно без прихващане | Превключвател „Прихващане“ в HUD-а (вкл./изкл.). По желание задържан екранен бутон (с палеца на другата ръка, работи с pen mode, защото е UI, не платно). |
| Tab | следващо ниво (стена ↔ таван) | Сегментиран бутон „Стена / Таван“ в HUD-а на кабела |
| Esc | откажи сегмента | Бутон „✕ Откажи“, видим само докато има чернова |
| Enter | затвори полигона | Бутон „✓ Готово“. Като алтернатива, допир върху първата точка затваря полигона. |
| Backspace | последната точка назад | Бутон „↶ Точка“ |
| 1 / 2 / 3 | избор на опция | Самите карти за избор да са големи цели за докосване (≥ 44–48 px) |
| Ctrl+Z / Y | undo / redo | Бутони в лентата |

- Физическа клавиатура (Book Cover Keyboard, Bluetooth) подава `keydown` със `shiftKey` и пр. [проверено: `EventFlagsFromAndroidMetaState` превежда `AMETA_SHIFT_ON` в `EF_SHIFT_DOWN`]. Ако е закачена, десктоп поведението остава.
- Екранната клавиатура не помага: появява се само във фокусирано поле и няма Tab/Esc надеждно.
- Нито Excalidraw, нито tldraw разчитат на модификатори на тъч устройство. Имат мобилна лента с инструменти, undo/redo бутони и pen mode (горе). Onshape и Figma не проверих (затворен код) и не ги цитирам.

## Chrome срещу Samsung Internet

- BCD (MDN): `getCoalescedEvents`, `getPredictedEvents`, `pointerrawupdate`, `altitudeAngle`, `setPointerCapture` и media features `hover`/`pointer`/`any-*` при Samsung Internet са „mirror“ на Chrome Android, т.е. същата поддръжка по версия на Chromium [проверено].
- BCD бележка за `hover` в Chrome Android: „On some Android devices, such as certain Samsung models, the `(hover: hover)` media query may incorrectly match“ (crbug.com/41445959). Сегашният код на Chromium филтрира фалшивите вградени „мишки“ с `isExternal()` [проверено]. Още една причина да не се разчита на media queries.
- Firefox за Android исторически не подава pen hover и `getCoalescedEvents` връща празен масив (BCD). Не е цел.
- Samsung Internet има собствени жестове и настройки (напр. навигация с плъзгане). Влиянието им е [тест].

## Galaxy S24 Ultra (вградена S Pen) срещу Galaxy Tab

- **Пътят на събитията е същият.** [извод] И двете са Android + One UI с EMR дигитайзер, а изводите горе идват от кода на Chrome за Android, не от модела. На телефона също ще има `pen`, hover като `pointermove`, бутон отстрани като ляв бутон, `pointer: coarse` / `hover: none` и Air command при hover + бутон.
- **Bluetooth / Air actions.** [проверено, Samsung support] S Pen на **S24 Ultra има** Bluetooth и Air actions (жестове във въздуха, бутонът като дистанционно за камерата, обхват 10 m). Махнати са едва при **S25 Ultra и S26 Ultra**. Писалката на S24 Ultra ползва Air actions само със S24 Ultra. За браузъра това е без значение: Air actions са системни/App actions, не pointer събития. Дали „General app actions“ пращат клавиши към Chrome (напр. Back), е [тест] и не трябва да се разчита на тях.
- **Размерът е разликата, която има значение.** Viewport-ът на телефона е около 384–412 CSS px в портрет [извод от типичния DPR, тест]. Десктоп оформлението няма да се побере, дори да се изключи телефонното оформление. Дланта по-често докосва ръба на малкия екран, така че pen mode е още по-нужен. Системните жестове от ръба са по-близо до платното.
- [тест] Hover обхватът и Air view на S24 Ultra могат да се различават от таблета. Да се пусне същата тестова страница и на двете устройства.

## Samsung DeX (S24 Ultra + монитор, мишка, клавиатура)

- **Viewport.** В DeX браузърът е прозорец с променлив размер на външния монитор. Viewport-ът е размерът на прозореца в CSS px, т.е. десктоп оформлението ще се ползва [извод, тест].
- **Media queries.** [проверено в кода, тест] Chromium брои вградения pointer за „истински“ в DeX чрез `UI_MODE_TYPE_DESK`, а външна USB/Bluetooth мишка чрез `isExternal()`. Така с мишка `any-hover: hover` и `any-pointer: fine`. **Основните** `hover`/`pointer` обаче идват от `GetPrimaryHoverType()`: ако има тъчскрийн (`COARSE`), основният hover е `none`, освен ако устройството не е `FEATURE_PC` (Android desktop/ChromeOS). DeX не е `FEATURE_PC` [извод]. Затова в DeX `(hover: hover)` най-вероятно е **false**, дори с мишка. Още причина входът да се определя по `pointerType` на реалните събития. Известен пропуск в Chromium: в DeX, когато телефонът е тъчпад, `isExternal()` и `UI_MODE_TYPE_DESK` са false, т.е. няма hover capability (crbug.com/502461774, коментар в `TouchDevice.java`).
- **Мишка.** Външната мишка е `pointerType: "mouse"` с истински `button 0/1/2` (`BUTTON_SECONDARY` дава `kRight`). Hover минава през `onHoverEvent` като при десктоп. Сегашният POC (pan с десен/среден бутон, hover преглед) ще работи [извод].
- **Клавиатура.** Физическата клавиатура подава `keydown` с `key`, `shiftKey` и пр. (meta state се превежда в `EF_SHIFT_DOWN` и т.н.) [проверено]. Tab, Esc, Enter и цифрите стигат до страницата, освен ако DeX/One UI не ги прихване като системни шорткъти. Samsung документира Alt+Tab (смяна на прозорци), Win+Tab и Win+Backspace като системни [проверено, Samsung developer]. Нашите клавиши (Shift, Tab, Esc, Enter, 1–3, Ctrl+Z/Y) не се засичат с тях [извод]. Дали Esc в DeX стига до страницата или се тълкува като „назад“, е [тест].
- **Известна странност** (форум, не първоизточник): в някои версии на DeX десният бутон на мишката е минимизирал приложенията вместо да отвори контекстно меню [тест].

## Какво трябва да добави приложението

1. **Входът по `pointerType`, не по media query.** Пазим „последен тип pointer“ (`mouse` / `pen` / `touch`) и по него показваме подсказки и размера на целите. `pen` и `mouse` ползват hover прегледа, а `touch` ползва преглед при натискане.
2. **Pen mode** (автоматично при първия `pen`, с превключвател в UI): на платното писалката чертае/избира, пръстите само местят/мащабират, а pinch брои само `touch`. Без pen mode остава сегашното поведение.
3. **Екранна лента с модификатори и команди** (таблицата горе): Прихващане вкл./изкл. (замества Shift), Стена/Таван (Tab), Откажи (Esc), Готово (Enter), Точка назад (Backspace), Undo/Redo. Лентата се показва, когато последният pointer е `pen`/`touch` или няма засечена клавиатура.
4. **Hover заместител за пръст** при картите за избор и направляващите: преглед при натискане, потвърждение при пускане.
5. **`touch-action: none`** на всички платна и дръжки (и в новия SVG). **`pointercancel`** да връща започнатото действие (не просто да го приключва, както прави `endPointer2` сега).
6. **По-големи дръжки и прагове при допир:** `pressure`/`pointerType` да не се ползват за логика, но прагът за „движение“ да е 4 px за pen/mouse и 8 px за touch (POC-ът вече го прави). Hit area на дръжките ≥ 24 px за pen, ≥ 44 px за touch.
7. **Бутонът отстрани е само бонус**, никога единствен път. `contextmenu` остава спрян.
8. `getCoalescedEvents` не е нужен за чертане с прави сегменти и прихващане. Може да се пропусне [извод].

## Непроверено (тест на таблета)

1. Идва ли `pointermove` (`pen`, `buttons 0`) при hover в **Chrome** и в **Samsung Internet**, от какво разстояние, и обновява ли се CSS `:hover`.
2. Кога идват `pointerover/enter/out/leave` при доближаване/отдалечаване на писалката (Chromium игнорира Android `HOVER_ENTER/EXIT`).
3. Бутонът отстрани: при hover, с Air command включен и изключен. Какви са `button`/`buttons`, идва ли `pointerdown` без допир. При допир: идва ли веднага `contextmenu`.
4. Palm rejection: длан на екрана, докато писалката чертае. Идва ли `pointerdown` от `touch` изобщо, или `pointercancel`.
5. Пръст + писалка едновременно (pinch с два пръста, докато писалката е долу) в 2D и в three.js OrbitControls.
6. `matchMedia` за `hover`, `any-hover`, `pointer`, `any-pointer` в двата браузъра, със и без Book Cover Keyboard / тъчпад.
7. `pressure`, `tiltX/Y`, `altitudeAngle` за S Pen (само за пълнота).
8. Системни жестове от ръба (навигация, Edge panel) при чертане близо до ръба на екрана.
9. Същото на **S24 Ultra**: hover обхват, бутон отстрани, Air command, ширина на viewport-а.
10. В **DeX**: `matchMedia` (очаквано `hover: none`, `any-hover: hover`), стигат ли Tab, Esc и десен бутон до страницата, размер на viewport-а в прозорец и на цял екран.

### Скица на тестова страница

Една HTML страница (по HTTPS или `localhost` през USB debugging, заради `pointerrawupdate`):

- платно на цял екран с `touch-action:none` и `contextmenu` → `preventDefault`;
- слушане на `pointerover/enter/down/move/rawupdate/up/cancel/out/leave`, `contextmenu`, `keydown` на `window`;
- за всяко събитие ред в лог: `type`, `pointerId`, `pointerType`, `isPrimary`, `button`, `buttons`, `pressure`, `tiltX/Y`, `getCoalescedEvents().length`;
- горе таблица с `matchMedia('(hover:hover)')` и т.н. и с текущо натиснатите pointers по тип;
- бутон „копирай лога“ (за да се пусне в issue-то).

Може да се ползва и готовият pen-tracker на Patrick H. Lauke, но той не покрива media queries и смесения вход.

## Източници

- W3C, Pointer Events Level 3: `pointerType`, таблици `button`/`buttons` (pen contact 0/1, barrel 2/2, eraser 5/32), hover, `pointerrawupdate`, `getCoalescedEvents`/`getPredictedEvents`, primary pointer за всеки тип, `touch-action` за всички директни входове, `pointercancel` при pan/zoom. https://www.w3.org/TR/pointerevents3/
- Chromium (main, 2026-11-29):
  - `components/input/web_input_event_builders_android.cc` (Build на mouse event от MotionEvent): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/input/web_input_event_builders_android.cc
  - `ui/events/blink/blink_event_util.cc` (`ToWebPointerType`, `ToWebPointerButton`, tilt само за stylus): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/events/blink/blink_event_util.cc
  - `ui/events/android/event_flags_android.cc` (`BUTTON_STYLUS_PRIMARY` дава `EF_LEFT_MOUSE_BUTTON`, meta state за Shift): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/events/android/event_flags_android.cc
  - `ui/events/android/motion_event_android.cc`: https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/events/android/motion_event_android.cc
  - `ui/android/java/src/org/chromium/ui/base/EventForwarder.java` (`onHoverEvent`, игнорирани `HOVER_ENTER/EXIT`, crbug.com/715114): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/android/java/src/org/chromium/ui/base/EventForwarder.java
  - `ui/events/gesture_detection/gesture_detector.cc` (stylus button accelerated long-press, `stylus_slop`): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/events/gesture_detection/gesture_detector.cc
  - `ui/android/java/src/org/chromium/ui/base/TouchDevice.java` и `ui/base/pointer/pointer_device_android.cc` (pointer/hover типове за media queries): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/android/java/src/org/chromium/ui/base/TouchDevice.java , https://chromium.googlesource.com/chromium/src/+/refs/heads/main/ui/base/pointer/pointer_device_android.cc
- Android: MotionEvent (`ACTION_HOVER_MOVE`, `BUTTON_STYLUS_PRIMARY`, `TOOL_TYPE_ERASER`, `FLAG_CANCELED`): https://developer.android.com/reference/android/view/MotionEvent ; Advanced stylus features (hover distance, palm rejection): https://developer.android.com/develop/ui/views/touch-and-input/stylus-input/advanced-stylus-features
- MDN browser-compat-data (`api/PointerEvent.json`, `api/Element.json`, `css/at-rules/media.json`): https://github.com/mdn/browser-compat-data
- Samsung support, Air command и бутонът на S Pen: https://www.samsung.com/us/support/answer/ANS00077674 ; Air actions: https://www.samsung.com/us/support/answer/ANS00084724/ ; Verizon, S Pen settings (Tab S9+): https://www.verizon.com/support/knowledge-base-305294
- Samsung, S Pen features on the Galaxy S24 Ultra: https://www.samsung.com/us/support/answer/ANS10000758/ ; S24 Ultra S Pen само със S24 Ultra, обхват: https://www.samsung.com/ae/support/mobile-devices/why-cant-the-s24-ultra-s-pen-be-used-with-other-devices-and-what-is-the-maximum-supported-distance
- Samsung DeX за разработчици: https://developer.samsung.com/samsung-dex/how-it-works , https://developer.samsung.com/samsung-dex/modify-optional.html ; Chromium `base/android/java/src/org/chromium/base/DeviceInfo.java` (`isDesktop` = `FEATURE_PC`): https://chromium.googlesource.com/chromium/src/+/refs/heads/main/base/android/java/src/org/chromium/base/DeviceInfo.java
- tldraw, Pen mode: https://github.com/tldraw/tldraw/blob/main/apps/docs/content/sdk-features/pen-mode.mdx
- Excalidraw, `penMode`/`penDetected` в `packages/excalidraw/components/App.tsx`: https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/components/App.tsx
- Вторичен (наблюдение на устройство, не първоизточник): форум на Obsidian, „Android Hover Support“, 2026-10-30: https://forum.obsidian.md/t/android-hover-support/112778
