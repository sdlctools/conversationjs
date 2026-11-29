#!/usr/bin/env node
import { Catalog } from './catalog';
import { ClaudeHome, DEFAULT_PROJECTS_DIR, projectFolderFor } from './claude-home';
import { serve } from './server';

/*
  conversationjs list  [--project <dir>]… [--limit 20]   the newest sessions and what each is doing
  conversationjs serve [--port 4777] [--project <dir>]…  serve them to the browser, live (this machine only)

  --projects <folder>: where Claude Code keeps its logs (default ~/.claude/projects).
*/

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? undefined : args[index + 1];
};
const flags = (name: string): string[] => args.flatMap((arg, index) => (arg === `--${name}` && args[index + 1] ? [args[index + 1]!] : []));
const projectsDir = flag('projects') ?? DEFAULT_PROJECTS_DIR;
const projects = flags('project');

const main = async () => {
    switch (args[0]) {
        case 'list': {
            const catalog = new Catalog(new ClaudeHome(projectsDir, projects.length ? projects.map(projectFolderFor) : undefined), { eager: 0 });
            await catalog.start();
            const sessions = await catalog.snapshot(Number(flag('limit')) || 20);
            catalog.stop();
            for (const session of sessions) {
                const when = new Date(session.mtime).toISOString().replace('T', ' ').slice(0, 16);
                console.log(
                    `${when}  ${session.state.padEnd(7)}  ${(session.size / 1024).toFixed(0).padStart(6)}KB  ${session.id}  ${session.title ?? session.cwd ?? session.project}`,
                );
            }
            return;
        }
        case 'serve': {
            const { url } = await serve({ port: Number(flag('port')) || 4777, projectsDir, projects: projects.length ? projects : undefined });
            console.log(`Serving the Claude Code sessions in ${projectsDir}${projects.length ? ` (${projects.join(', ')})` : ''}`);
            console.log(`  catalog    ${url}/v1/sessions`);
            console.log(`  live       ws://${url.slice('http://'.length)}/v1/ws  ·  SSE ${url}/v1/sessions/<id>/stream`);
            console.log('Only this machine may connect. Ctrl+C to stop.');
            return;
        }
        default:
            console.log(
                'Usage:\n  conversationjs list  [--project <dir>]… [--limit 20]\n  conversationjs serve [--port 4777] [--project <dir>]…\n  (--projects <folder>: where the logs are; default ~/.claude/projects)',
            );
            process.exitCode = args[0] ? 1 : 0;
    }
};

main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
