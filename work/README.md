# Work that is not code

Everyone in the company works here, not only the people who build the software. You say what you need in your own words
and language. Claude looks up how your company does it and what is true, writes it, has a second reader check it, and shows
it to you. You decide, and you send it.

## Start

1. Open the link your colleague gave you, or [claude.ai/code](https://claude.ai/code) and choose this project. The first time, sign in to Claude
   and to GitHub.
2. Say what you need. A sentence is enough: Claude looks things up and asks when it has to.
3. Read what it shows you. Say what to change, or say yes. Somebody else decides about it? Then Claude puts it on their board.
4. Press **Create PR** on the card beside the chat, and **Squash and merge** on GitHub when the check is green. Now everyone has it.
   (With Claude Code on your own computer, type `/ship` instead of pressing **Create PR**. If GitHub does not let you merge, the owner of
   the project does.)

Nothing changes for anyone before step 4, so there is nothing you can break. Is there a company profile, a price list, a style guide already?
Attach it or paste it and say "file this": Claude puts what it says where everyone finds it, and asks about what contradicts.

## What you can say

| Area | For example | You get |
| --- | --- | --- |
| [Planning](planning/PLAYBOOK.md) | "Customers keep asking for team accounts. Is it worth it?" | The problem, the evidence, the smallest try, a recommendation |
| [Design](design/PLAYBOOK.md) | "Show me how the top-up screen could look." | Screens you can open in a browser, in every state |
| [Development](development/PLAYBOOK.md) | "The export is slow." | A checked change, and what to click to see it |
| [QA](qa/PLAYBOOK.md) | "Try to break the new sign-up." | What was tried, what broke, how to see it |
| [Operations](operations/PLAYBOOK.md) | "Tell customers about Sunday's maintenance." | A notice, or a routine anyone can follow |
| [Marketing](marketing/PLAYBOOK.md) | "We launch top-ups in March. Get people to try it." | A campaign, ads, a page, an announcement |
| [Content](content/PLAYBOOK.md) | "Turn this into five posts." | Articles, posts, scripts, a calendar |
| [Business](business/PLAYBOOK.md) | "What do the others charge?" | A comparison with links, a case with numbers, a report |
| [Sales](sales/PLAYBOOK.md) | "I meet a chain with 40 shops tomorrow. Prepare me." | Half a page to read on the way, a proposal, a follow-up |
| [Support](support/PLAYBOOK.md) | "She says she was charged twice. What do I answer?" | A reply to send, a help page, a digest of what people ask |
| [Data](data/PLAYBOOK.md) | "Why did sign-ups drop last week?" | An answer in one sentence, and how it was counted |
| [Finance](finance/PLAYBOOK.md) | "Compare March with the plan." "I need three laptops." | The difference, and what needs a decision. A request someone can approve |
| [Legal](legal/PLAYBOOK.md) | "They sent us a contract. What should worry me?" | The worst points first, and questions for a lawyer |
| [People](people/PLAYBOOK.md) | "Minji starts on Monday." | A plan for the first weeks, a job post, interview questions |

"What should I do today?", "Where are we with the launch?" and "Why is the limit 1,000?" work too.

## How a piece goes

| Step | What it means | Who |
| --- | --- | --- |
| `draft` | Being written. It may still be wrong | You and Claude |
| `ready` | Someone read it and said yes. Their name is in it | You, or whoever decides about it |
| `out` | It was sent or published, with the date and the link | You send it, Claude notes it |
| `retired` | No longer true or used. Kept as a record | |

Every piece says which facts it relies on. When a price, a rule or a claim changes, the check names every text that still
says the old thing, in every area, and a translation when its original changed. Nobody has to remember where it was written. And when the words of a text, or a picture
that goes out with it, change after your yes, the check asks for a new one.

## What everyone shares

| Where | What |
| --- | --- |
| [facts/company.md](facts/company.md) | Our name, address and numbers, who signs, how to reach us |
| [facts/customers.md](facts/customers.md) | Whom we talk to, in their own words |
| [facts/voice.md](facts/voice.md) | How we sound, and words we do not use |
| [facts/look.md](facts/look.md) | Colors, type, pictures |
| [facts/claims.yaml](facts/claims.yaml) | What we may say about ourselves, with the evidence |
| [facts/metrics.yaml](facts/metrics.yaml) | How we count |
| `openspec/specs/` | What the product does: rules, limits, prices |
| [projects/](projects/README.md) | Work that needs more than one area: who, what, by when, what waits for what |
| [../docs/requests/](../docs/requests/README.md) | What one area asks of another |

## Three rules
1. **No personal data here.** No customer names with addresses, mails or phone numbers, no applications, no salaries. What is
   written here stays in the history for good, and everyone who works here can read it. If the project is public on GitHub, the whole
   internet can: offers, contracts, budgets and plans need a private one. Personal data stays in the tool it is in, and you work on it in
   the conversation.
2. **No Word, Excel, PowerPoint or PDF files here**, because nobody can check or compare them. The text is here. Claude makes the PDF, the
   slides or the picture from it when you need one ("give me this quote as a PDF"). You put it on your drive, and the piece links to it.
3. **Claude does not pay, order, sign, accept terms or give anyone access.** You do. It does not send, publish, post, book a time or change
   something in another account either, unless you connected that tool, have seen the final version and say "send this one".

## Words you will hear
- **Workspace**: your own copy to work in. Nothing you do there changes what others see.
- **Pull request**: handing it in. **Create PR** in the browser does it, or `/ship` in a terminal.
- **Check, gate**: a machine reads it: missing parts, wrong prices, personal data. Green means it may go in.
- **Merge**: the button on GitHub that puts it with everyone else's work.

## When something is in the way
Say it to Claude in the same chat, as you see it:
- "The check is red." It reads why, fixes what it can and tells you what only you can decide. In the browser, **Auto-fix** (in the ⋯ menu
  next to the pull request's title) has Claude do that by itself.
- "GitHub says there are conflicts." Somebody changed the same lines meanwhile. Claude puts both together and shows you what differs.
- "It asks for an approval." The change touches prices, stored data or the like: the people listed on that page are asked. Nothing for
  you to do but wait, or to write to them.
- "That was wrong, take it back." It makes a change that undoes it, and you hand that in like any other.

## Make it yours
The playbooks are yours to change: say "from now on, always ..." and Claude writes it down for everyone. A new kind of piece is a few
lines in the header of a playbook. A new area is a folder here with a `PLAYBOOK.md`: copy the closest one.
