<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/art/banner-light.svg">
  <img src="docs/art/banner-dark.svg" width="800" alt="Hero Factory: a small pixel-art factory sends out one robot hero with a cape and a sword. He hops over a rock, chops a little red bug with his sword and walks off; then the factory sends out the next hero.">
</picture>

Hero Factory lets Claude work on a big job in your project across many sessions, without
forgetting where it was. It writes down its plan, your decisions and its notes as it goes, hands
the coding to helper agents, checks each step, and shows you the changes as pull requests before
anything goes in.

You don't need to know how it works to try it. Claude sets it up for you: you paste a few
messages.

## What you need

- Your project on GitHub
- A Claude plan that includes Claude Code
- About ten minutes

## Try it

**1. Ask Claude what it is, if you'd like to check first.** Optional. In any Claude chat, paste
this:

```text
Read https://github.com/joshuawwbrown/hero-factory/blob/main/AI.md and explain in plain English what Hero Factory is, what installing it would change in my project, and how I'd remove it.
```

**2. Open your project in Claude Code.** Go to [claude.ai/code](https://claude.ai/code), connect
GitHub if it asks, and choose your project's repository. Pick just that one repository.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/where-to-paste-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/art/where-to-paste-light.svg">
  <img src="docs/art/where-to-paste-light.svg" width="460" alt="A simplified sketch of Claude Code on the web: your project's repository chosen at the top, and the install message pasted into the message box at the bottom.">
</picture>

<sub>A simplified sketch; the real screen has more on it, and its layout may differ.</sub>

**3. Paste the install message.** Claude installs the kit and puts the new files up for your
approval as a pull request.

```text
Install Hero Factory with `npx github:joshuawwbrown/hero-factory install`, then commit what it adds on a branch and open a pull request.
```

Then, on GitHub, open the pull request and press Merge. If Claude gives you a link to create the
pull request instead, follow it, then merge.

**4. Start a hero on a real job.** Start a new Claude Code session on the same repository and say
what you want done. Give the job a short name with no spaces. The hero plans first and asks
before it changes anything.

```text
hero new tidy-docs: our setup instructions are out of date and confusing. Make a plan to fix them, in small pieces I can say yes to one by one.
```

That job is an example. Write your own after the colon.

**5. Come back any time.** In any later session, even days later or on another computer, say the
hero's name and it picks up where it stopped.

```text
hero tidy-docs: where are we?
```

Using Claude Code in a terminal, the desktop app or an editor? The same messages work there, in
your project's folder. The [guide](GUIDE.md#install) has the other cases.

## What it changes in your project

- **One pull request to start.** The install adds about 60 small files: the tool, its checks,
  and instructions for Claude. You see them all in the pull request before you merge.
- **Its notes live on their own branch.** The hero keeps its memory on a separate `heroes`
  branch, which never mixes with your code. That is why it remembers across sessions and
  computers.
- **You merge, it doesn't.** Code changes come to you as pull requests. Merging, deleting and
  anything else that can't be undone stay with you.
- **Your own work is left alone.** Its rules apply only while a hero is running. Your own commits
  and your other Claude sessions work as before, and your own git hooks keep running. If a file
  of yours has a name the kit uses, the install stops and lists it instead of overwriting it.

The full list, with its limits and how to remove it, is in [AI.md](AI.md). To try it on something
unimportant first, use a spare copy of a project.

## Learn more

- [GUIDE.md](GUIDE.md): the full guide. What a real two-day run looks like, how it works, other
  ways to install, adding your own checks, and what it doesn't do.
- [AI.md](AI.md): exactly what it installs and changes, for you or your AI to check.
- [docs/design.md](docs/design.md): the design, and why it's built this way.
- [docs/e2e/](docs/e2e/README.md): the latest end-to-end test, with full transcripts.

Free and open source under the MIT licence ([LICENSE](LICENSE)).
