# Find which log file holds a session

Claude Code keeps each session as one `.jsonl` file:

```
~/.claude/projects/<the project's path, every character but letters and digits as ->/<session id>.jsonl
```

So `/home/you/work/app` is `~/.claude/projects/-home-you-work-app/`. A session that ran sub-agents also has a folder
of their logs beside it. These files hold everything the sessions saw: open only the one you mean, and mask it before
it goes anywhere ([Mask the secrets in a log](mask-a-log.md)).

## On your machine

`conversationjs list` ([`@conversationjs/server`](../../packages/server)) lists one project's sessions, newest first,
with their titles and what each is doing (working, waiting or idle):

```sh
npx --yes -p @conversationjs/server@0.1 conversationjs list --project ~/work/app
```

`--limit` sets how many (20); without `--project` it lists the newest of all your projects.

## Online, on conversationjs.dev

Not online: a web page can't look through your folders. Find the file with the command above, or in your file
manager, then open it on the site: the [player](https://conversationjs.dev), [Redact](https://conversationjs.dev/redact),
[Export GIF](https://conversationjs.dev/export) or [Get the code](https://conversationjs.dev/code).
