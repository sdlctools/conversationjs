import type { CatalogEntry } from '@conversationjs/core';
import type { ClaudeHome, SessionFile } from './claude-home';
import { DEFAULT_LIMITS, readLogInfo, stateOf, type LogInfo, type StateLimits } from './log-info';

/*
  The Catalog: every session log, with what each is doing, kept current and
  pushed to listeners as it changes.

  It stats files (cheap, all of them) and reads a log's head and tail (to
  know its title and whether a turn is open) only for the newest sessions,
  for new or changed logs, and for any session asked about. File events
  trigger a re-check; a periodic rescan catches what the events missed;
  a timer re-evaluates states as they age (working → idle past the stall
  limit, waiting → idle past the recent limit) without any write.
*/

export type CatalogChange = { type: 'added'; session: CatalogEntry } | { type: 'changed'; session: CatalogEntry } | { type: 'removed'; id: string };

export interface CatalogOptions extends Partial<StateLimits> {
    /** How often to rescan the folders, in ms (default 5000). */
    rescanMs?: number;
    /** How often to re-evaluate states as time passes, in ms (default 15000). */
    ageMs?: number;
    /** How many of the newest sessions to read at start (default 200); others are read when asked about or changed. */
    eager?: number;
    /** Coalesce a burst of writes to one re-read per session within this many ms (default 300). */
    settleMs?: number;
    now?: () => number;
}

interface Entry {
    file: SessionFile;
    info?: LogInfo;
    /** size:mtime:generation the info was read at. */
    infoKey?: string;
    published?: CatalogEntry;
}

const keyOf = (file: SessionFile) => `${file.size}:${file.mtime}:${file.generation}`;

export class Catalog {
    private readonly entries = new Map<string, Entry>();
    private readonly listeners = new Set<(change: CatalogChange) => void>();
    private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
    private readonly limits: StateLimits;
    private readonly now: () => number;
    private stopWatch: (() => void) | undefined;
    private timers: ReturnType<typeof setInterval>[] = [];
    private scanning: Promise<void> | undefined;
    private started = false;

    constructor(
        readonly home: ClaudeHome,
        private readonly options: CatalogOptions = {},
    ) {
        this.limits = { stallMs: options.stallMs ?? DEFAULT_LIMITS.stallMs, recentMs: options.recentMs ?? DEFAULT_LIMITS.recentMs };
        this.now = options.now ?? Date.now;
    }

    /** Scans, reads the newest sessions, and starts following changes. */
    async start(): Promise<void> {
        if (this.started) return;
        this.started = true;
        await this.scan(false);
        const newest = [...this.entries.values()].sort((a, b) => b.file.mtime - a.file.mtime).slice(0, this.options.eager ?? 200);
        await Promise.all(newest.map((entry) => this.refresh(entry, false)));
        this.stopWatch = this.home.watch((path) => {
            const match = path && /([^/\\]+)[/\\]([^/\\]+)\.jsonl$/.exec(path);
            if (match && this.entries.has(match[2]!)) this.schedule(match[2]!);
            else void this.scan(true);
        });
        this.timers.push(setInterval(() => void this.scan(true), this.options.rescanMs ?? 5000));
        this.timers.push(setInterval(() => this.age(), this.options.ageMs ?? 15_000));
        for (const timer of this.timers) timer.unref?.();
    }

    stop(): void {
        this.stopWatch?.();
        this.timers.forEach(clearInterval);
        this.timers = [];
        this.pending.forEach(clearTimeout);
        this.pending.clear();
        this.started = false;
    }

    subscribe(listener: (change: CatalogChange) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** The newest `limit` sessions, each read so its title and state are known. */
    async snapshot(limit = 100): Promise<CatalogEntry[]> {
        const newest = [...this.entries.values()].sort((a, b) => b.file.mtime - a.file.mtime).slice(0, limit);
        await Promise.all(newest.map((entry) => (entry.infoKey === keyOf(entry.file) ? undefined : this.refresh(entry, false))));
        return newest.map((entry) => this.publish(entry));
    }

    /** A session's log on disk (for the Hub), checking it is still there. */
    async file(id: string): Promise<SessionFile | undefined> {
        let entry = this.entries.get(id);
        if (!entry) {
            await this.scan(true);
            entry = this.entries.get(id);
        }
        if (!entry) return undefined;
        const file = await this.home.file(entry.file.project, id);
        return file;
    }

    get size(): number {
        return this.entries.size;
    }

    private emit(change: CatalogChange) {
        for (const listener of this.listeners) listener(change);
    }

    private publish(entry: Entry): CatalogEntry {
        const { file, info } = entry;
        const state = info ? stateOf(info, file.mtime, this.now(), this.limits) : this.now() - file.mtime > this.limits.recentMs ? 'idle' : 'waiting';
        const session: CatalogEntry = {
            id: file.id,
            project: file.project,
            ...(info?.cwd ? { cwd: info.cwd } : {}),
            ...(info?.kind ? { kind: info.kind } : {}),
            ...(info?.title ? { title: info.title } : {}),
            size: file.size,
            mtime: file.mtime,
            state,
            stateSince: info?.decidedAt ?? file.mtime,
        };
        entry.published = session;
        return session;
    }

    /** Publishes the entry if anything a client sees changed. */
    private announce(entry: Entry, type: 'added' | 'changed') {
        const before = entry.published;
        const after = this.publish(entry);
        if (type === 'added' || JSON.stringify(before) !== JSON.stringify(after)) this.emit({ type, session: after });
    }

    private async refresh(entry: Entry, announce = true) {
        const key = keyOf(entry.file);
        if (entry.infoKey !== key) {
            try {
                entry.info = await readLogInfo(entry.file.path, entry.file.size);
                entry.infoKey = key;
            } catch {
                // gone or unreadable: the next scan decides
            }
        }
        if (announce) this.announce(entry, 'changed');
    }

    /** Re-checks one session soon, once for a burst of writes. */
    private schedule(id: string) {
        if (this.pending.has(id)) return;
        const timer = setTimeout(async () => {
            this.pending.delete(id);
            const entry = this.entries.get(id);
            if (!entry) return;
            const file = await this.home.file(entry.file.project, id);
            if (!file) return void this.scan(true);
            entry.file = file;
            await this.refresh(entry);
        }, this.options.settleMs ?? 300);
        timer.unref?.();
        this.pending.set(id, timer);
    }

    /** Lists the files again: new ones are added, gone ones removed, changed ones re-read. */
    private scan(announce: boolean): Promise<void> {
        this.scanning ??= (async () => {
            const files = await this.home.list();
            const seen = new Set<string>();
            for (const file of files) {
                seen.add(file.id);
                const entry = this.entries.get(file.id);
                if (!entry) {
                    const added: Entry = { file };
                    this.entries.set(file.id, added);
                    if (announce) {
                        await this.refresh(added, false);
                        this.announce(added, 'added');
                    }
                } else if (keyOf(entry.file) !== keyOf(file)) {
                    entry.file = file;
                    if (announce && entry.info) await this.refresh(entry);
                    else if (announce) this.announce(entry, 'changed');
                }
            }
            for (const id of [...this.entries.keys()]) {
                if (seen.has(id)) continue;
                this.entries.delete(id);
                if (announce) this.emit({ type: 'removed', id });
            }
        })().finally(() => {
            this.scanning = undefined;
        });
        return this.scanning;
    }

    /** States change with time alone: re-evaluate the ones that might have. */
    private age() {
        for (const entry of this.entries.values()) {
            if (!entry.published || entry.published.state === 'idle') continue;
            this.announce(entry, 'changed');
        }
    }
}
