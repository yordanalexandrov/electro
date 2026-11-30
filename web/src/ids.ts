// Document-local ids and running names. Pure, so the server can build the sample too.
import type { Project } from '@electro/shared';

let _uid = 0;
export function uid(p: string): string { _uid++; return p + Date.now().toString(36).slice(-4) + _uid.toString(36); }
export function nextName(P: Project, kind: string, short: string): string { P.seq[kind] = (P.seq[kind] || 0) + 1; return short + P.seq[kind]; }
