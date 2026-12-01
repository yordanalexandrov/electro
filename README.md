# Ремонт (POC)

Уеб приложение за проектиране на ремонт на апартамент в 3D, по Части (електро, ВиК, гипскартон, плочки, паркет и ламинат). Засега е готова само Част Електро: чертане на трасета на ел. инсталация.

- **3D изглед** (three.js) с въртене, мащаб и местене. Чертае се директно в сцената.
- **План отгоре** (2D) за прецизно чертане на стени. Двата изгледа ползват един и същ модел.
- **Стени**: клик по ъглите на пода, решетка 10 см, орто режим, затваряне на контур.
- **Табло, контакти, ключове** върху лицето на стена, на зададена височина или „по клика“.
- **Разклонителни кутии** на тавана или на стена. **Лампи** на тавана.
- **Кабели** по стени (на височина) и по тавана, от табло или кутия до крайни точки.
  Между точки на различна височина кабелът минава вертикално и хоризонтално.
- Метраж по тип кабел, проверки за несвързани елементи, разгънат изглед на стена.
- Мишка и клавиатура, таблет и телефон (докосване, 2 пръста за мащаб).
- Списък с Проекти на сървъра: създаване (празен, примерен, от JSON), отваряне, преименуване, дублиране като Вариант и изтриване. Изтритите стоят в свита секция „Изтрити“ с „Възстанови“ и „Изтрий завинаги“. Автоматичен запис на сървъра, експорт и импорт на JSON.

## Стартиране

Нужни са Node 24 и pnpm.

```sh
pnpm install
pnpm start      # сървърът: API и web/dist на http://127.0.0.1:18097
pnpm dev        # http://localhost:5173, /api отива към сървъра (PORT)
pnpm build      # web/dist, статични файлове
pnpm test       # vitest
pnpm typecheck
```

## Deploy на homesrv

```sh
scripts/deploy.sh
```

Скриптът пуска `master`: `git push`, после на homesrv `git pull` в `~/electro` и `docker compose up -d --build`, накрая проверява `/api/health` през HTTPS. При първото пускане клонира repo-то (то е public). Всеки път пуска и

```sh
tailscale serve --yes --service=svc:electro --https=443 http://127.0.0.1:18097
```

Приложението е на `https://electro.<tailnet>.ts.net`, само в Tailscale. Това е [Tailscale Service](https://tailscale.com/docs/features/tailscale-services) `svc:electro` със собствен адрес и име в MagicDNS. Контейнерът е с `network_mode: host` и Node слуша само на `127.0.0.1:18097`, затова портът не е достъпен отвън.

Еднократно в admin конзолата на Tailscale: homesrv е с tag (Services изискват tagged хост), `svc:electro` е дефиниран с порт `tcp:443`, homesrv е одобрен за хост, а grant в ACL дава достъп до service-а. Командата на `tailscale serve` изисква `yordan` да е operator (`sudo tailscale set --operator=yordan`). SQLite базата е в `~/electro/data`.

### Backup и нощно чистене

Всяка нощ в 03:30 UTC (извън 01:00–01:15 UTC, когато рутерът се рестартира) systemd user timer на homesrv пуска:

1. `scripts/backup.sh`: `sqlite3 .backup` на `~/electro/data/electro.db` в `~/electro/backups/electro-<UTC време>.db`. Пазят се последните 14.
2. Чистенето в контейнера (`server/src/prune.ts`): Именуваните Версии остават, Автоматичните се пазят всичките 7 дни, после само последната за деня (UTC) до 90 дни. Изтрит Проект, неотварян 90 дни, изчезва заедно с Версиите си. Изтриването се брои като отваряне, така че винаги има 90 дни за възстановяване.

Backup има само на homesrv, а резервата е ръчният JSON експорт. Еднократно на homesrv:

```sh
sudo apt install sqlite3
sudo loginctl enable-linger yordan    # user timer-ът да върви и без вход
systemctl --user link ~/electro/scripts/systemd/electro-backup.service ~/electro/scripts/systemd/electro-backup.timer
systemctl --user enable --now electro-backup.timer
systemctl --user start electro-backup.service    # проба; после journalctl --user -u electro-backup
```

Връщане на backup (на homesrv, в `~/electro`):

```sh
scripts/restore.sh                                # списък с backup-ите
scripts/restore.sh electro-20261201T033000Z.db    # спира контейнера, връща backup-а, пуска го пак
```

Текущата база първо се запазва в `backups/before-restore-<UTC време>.db`, а тези копия не се трият автоматично.

three.js 0.128 и шрифтовете идват от npm, затова приложението тръгва без интернет. Проектите се пазят на сървъра (SQLite), а не в браузъра.

## Код

- `shared/`: типовете на Проекта (схема v4: разпределението в `layout`, останалото до него), `readProject`, който чете запис от `localStorage` или JSON и мигрира по-старите схеми, и `sampleProject`: измисленият примерен апартамент (48 м²).
- `web/src/`: приложението, разделено на модули с поведение 1:1 с POC-а.
  - `geometry.ts`: стени, нормали, проекции, дължина на Кабел (чисти функции);
  - `validate.ts`: Проверките;
  - `model.ts`: undo/redo, мутации;
  - `api.ts`, `projects.ts`: заявките към `/api/projects`, списъкът с Проекти и отвореният Проект;
  - `sync.ts`: записът на сървъра ~1 s след последната промяна и при скриване на страницата;
  - `origin.ts`: произходът на Вариант в свойствата;
  - `snap.ts`, `tools.ts`: прилепване и чертане;
  - `view3d.ts`, `view2d.ts`, `planSvg.ts`: 3D сцената, Планът и чертежът му като SVG;
  - `panel.ts`: страничният панел и Разгъвката;
  - `ui.ts`: инструменти, клавиатура, бутони, модални прозорци;
  - `spen.ts`, `spenReport.ts`: тестовата страница за S Pen на `/s-pen.html` (issue #66), с наблюденията за десетте непроверени точки и JSON с резултата.

Оригиналният POC (един `index.html`) е в историята на git, преди commit-а с модулите.
