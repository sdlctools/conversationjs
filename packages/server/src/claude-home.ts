import { watch, type FSWatcher } from 'node:fs';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/*
  ClaudeHome: the only module that knows how Claude Code lays out its files
  (docs/design/live-streaming.md). Everything else asks it.

    ~/.claude/projects/<project>/<sessionId>.jsonl        a session's log (append-only JSONL)
    ~/.claude/projects/<project>/<sessionId>/subagents/   its sub-agents' logs (phase 2)

  `<project>` is the session's working directory with every character that
  isn't a letter or digit replaced by "-". Nothing here reads anything else
  under ~/.claude.
*/

export const DEFAULT_PROJECTS_DIR = join(homedir(), '.claude', 'projects');

/** A session's log on disk. */
export interface SessionFile {
    id: string;
    project: string;
    path: string;
    size: number;
    mtime: number;
    /** Identifies this file across renames and replacements: inode and birth time. */
    generation: string;
}

/** A sub-agent's log, and the call that started it (from its `.meta.json`). */
export interface AgentFile {
    id: string;
    path: string;
    size: number;
    mtime: number;
    toolUseId?: string;
    description?: string;
}

const SAFE_NAME = /^[\w.-]+$/;

/** Claude Code's project folder name for a working directory (`/home/me/app` → `-home-me-app`). */
export const projectFolderFor = (cwd: string): string => resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-');

export const generationOf = (info: { ino: number; birthtimeMs: number; ctimeMs?: number }): string => `${info.ino}-${Math.round(info.birthtimeMs || 0)}`;

export class ClaudeHome {
    constructor(
        readonly projectsDir: string = DEFAULT_PROJECTS_DIR,
        /** Only these project folders (default: all). */
        readonly projects?: readonly string[],
    ) {}

    /** Every session log, with its size and times (one `stat` each; no reading). */
    async list(): Promise<SessionFile[]> {
        let folders: string[];
        try {
            folders = this.projects ? [...this.projects] : await readdir(this.projectsDir);
        } catch {
            return [];
        }
        const found: SessionFile[] = [];
        await Promise.all(
            folders.map(async (project) => {
                if (!SAFE_NAME.test(project)) return;
                let names: string[];
                try {
                    names = await readdir(join(this.projectsDir, project));
                } catch {
                    return;
                }
                await Promise.all(
                    names
                        .filter((name) => name.endsWith('.jsonl'))
                        .map(async (name) => {
                            const file = await this.file(project, name.slice(0, -'.jsonl'.length));
                            if (file) found.push(file);
                        }),
                );
            }),
        );
        return found;
    }

    /** One session's log, or undefined if it isn't there. */
    async file(project: string, id: string): Promise<SessionFile | undefined> {
        if (!SAFE_NAME.test(project) || !SAFE_NAME.test(id)) return undefined;
        const path = join(this.projectsDir, project, `${id}.jsonl`);
        const info = await stat(path).catch(() => undefined);
        if (!info?.isFile()) return undefined;
        return { id, project, path, size: info.size, mtime: info.mtimeMs, generation: generationOf(info) };
    }

    /** A session's sub-agents' logs (`<project>/<sessionId>/subagents/agent-<id>.jsonl`), with their calls. */
    async subagentsOf(project: string, sessionId: string): Promise<AgentFile[]> {
        if (!SAFE_NAME.test(project) || !SAFE_NAME.test(sessionId)) return [];
        const dir = join(this.projectsDir, project, sessionId, 'subagents');
        let names: string[];
        try {
            names = await readdir(dir);
        } catch {
            return [];
        }
        const agents: AgentFile[] = [];
        await Promise.all(
            names
                .filter((name) => /^agent-[\w-]+\.jsonl$/.test(name))
                .map(async (name) => {
                    const id = name.slice('agent-'.length, -'.jsonl'.length);
                    const path = join(dir, name);
                    const info = await stat(path).catch(() => undefined);
                    if (!info?.isFile()) return;
                    let meta: { toolUseId?: unknown; description?: unknown } = {};
                    try {
                        meta = JSON.parse(await readFile(join(dir, `agent-${id}.meta.json`), 'utf8')) as typeof meta;
                    } catch {
                        // not written yet, or none: the parser can still link the agent once its call's result arrives
                    }
                    agents.push({
                        id,
                        path,
                        size: info.size,
                        mtime: info.mtimeMs,
                        ...(typeof meta.toolUseId === 'string' ? { toolUseId: meta.toolUseId } : {}),
                        ...(typeof meta.description === 'string' ? { description: meta.description } : {}),
                    });
                }),
        );
        return agents.sort((a, b) => a.mtime - b.mtime);
    }

    /**
     * Calls `onChange` when something under the projects folder may have
     * changed (with the path, when the system says). File events are a hint,
     * not the truth: callers re-check with `stat`, and should also rescan now
     * and then, since events can be missed or coalesced.
     */
    watch(onChange: (path?: string) => void): () => void {
        const watchers: FSWatcher[] = [];
        const add = (dir: string, recursive: boolean) => {
            try {
                const watcher = watch(dir, { recursive }, (_event, name) => onChange(name ? join(dir, String(name)) : undefined));
                watcher.on('error', () => watcher.close());
                watchers.push(watcher);
                return true;
            } catch {
                return false;
            }
        };
        if (!add(this.projectsDir, true)) add(this.projectsDir, false);
        return () => watchers.forEach((watcher) => watcher.close());
    }
}

/** Reads `length` bytes of a file from `position` (fewer at its end). */
export const readSlice = async (path: string, position: number, length: number): Promise<Buffer> => {
    const handle = await open(path, 'r');
    try {
        const buffer = Buffer.alloc(Math.max(0, length));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
        return buffer.subarray(0, bytesRead);
    } finally {
        await handle.close();
    }
};
