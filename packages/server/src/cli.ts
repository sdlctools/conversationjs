#!/usr/bin/env node
import { findSessions, projectFolderFor, serveTranscripts } from './legacy';

/*
  conversationjs list [--project <cwd>]     the newest session logs
  conversationjs serve [--port 4777]        stream them to a browser (SSE)
*/

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? undefined : args[index + 1];
};
const projectsDir = flag('projects');

const main = async () => {
    switch (args[0]) {
        case 'list': {
            const cwd = flag('project');
            const sessions = await findSessions({ projectsDir, project: cwd ? projectFolderFor(cwd) : undefined, limit: Number(flag('limit')) || 20 });
            for (const session of sessions) {
                const when = new Date(session.mtime).toISOString().replace('T', ' ').slice(0, 16);
                console.log(`${when}  ${(session.size / 1024).toFixed(0).padStart(6)}KB  ${session.project}/${session.id}  ${session.title ?? ''}`);
            }
            return;
        }
        case 'serve': {
            const port = Number(flag('port')) || 4777;
            await serveTranscripts({ port, projectsDir });
            console.log(`Serving Claude Code session logs on http://127.0.0.1:${port}/sessions (localhost origins only). Ctrl+C to stop.`);
            console.log(`Follow one live: fromEventSource('http://127.0.0.1:${port}/sessions/<project>/<id>/stream')`);
            return;
        }
        default:
            console.log('Usage:\n  conversationjs list [--project <dir>] [--limit 20]\n  conversationjs serve [--port 4777] [--projects ~/.claude/projects]');
            process.exitCode = args[0] ? 1 : 0;
    }
};

main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
