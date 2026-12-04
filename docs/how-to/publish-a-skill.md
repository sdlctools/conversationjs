# Give your Claude Code skill a landing page

A page of its own for your skill: what it does, a real conversation where Claude uses it, playing, the `SKILL.md`
itself, and a one-command install. It is plain HTML, published from your own GitHub account on GitHub Pages.

## On your machine

The [skill page template](https://github.com/sdlctools/skill-page-template) does it:

1. Make your copy: [Use this template](https://github.com/new?template_name=skill-page-template&template_owner=sdlctools).
   Its name becomes the address, `https://<you>.github.io/<repository>/`. Keep it public, then clone it.
2. Put your skill in `skill/`: its `SKILL.md` and any files beside it.
3. Add the conversation where you used it, masked, as `conversation/session.jsonl`:

    ```sh
    npx --yes -p @conversationjs/redact@0.1 conversationjs-redact ~/.claude/projects/<project>/<session>.jsonl \
        -o conversation/session.jsonl --mask "$HOME" --viewable-only --drop thinking
    ```

    Read the result before you push: the repository is public ([Mask the secrets in a log](mask-a-log.md)).

4. Say what it does in `page.json`: the headline, three promises, three features, a prompt to try. Every field is
   optional.
5. `npm run preview` shows it at http://localhost:8000/; `npm run check` must print `✓ Ready to publish`.
6. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**, once, then push to `main`.

Or let Claude Code do it: `npx skills add conversationjs.dev -g -a claude-code` installs the conversationjs skill,
then say "Publish my skill <name or path> on a landing page, with the conversation where I used it."

## Online, on conversationjs.dev

[Publish a skill](https://conversationjs.dev/publish-a-skill) walks through the same steps, with the template's
example page, how people install your skill, and how to put the page on your own domain. To mask the conversation in
the browser instead of the command line, open it in [Redact](https://conversationjs.dev/redact), tick **All the player
doesn't show** and **Claude's thinking** under Take out, add your home folder under Mask, and save the download as
`conversation/session.jsonl`.
