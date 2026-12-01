// Runs the nightly cleanup once against DB_PATH (see prune.ts). The systemd timer
// on homesrv calls it in the running container, after scripts/backup.sh:
//   docker compose exec -T electro node server/src/prune-main.ts
import { existsSync } from 'node:fs';
import { readConfig } from './config.ts';
import { openDb } from './db.ts';
import { prune } from './prune.ts';

const { dbPath } = readConfig(process.env);
// openDb would make an empty database where there is none
if (!existsSync(dbPath)) throw new Error(`Няма база на ${dbPath}.`);
const db = openDb(dbPath);
const { versions, projects } = prune(db, new Date());
db.close();
console.log(`prune: ${dbPath}: изтрити ${versions} Автоматични Версии и ${projects} Изтрити Проекта`);
