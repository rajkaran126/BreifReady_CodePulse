# BriefReady

Paste a client's project request. BriefReady shows what is confirmed, what is unclear and what is missing, then gives you an editable brief and a list of questions to send back.

## Team: Code X Duty

| Member | Role | GitHub |
|---|---|---|
| Kodanda Rama M | Product lead | [rajkaran126](https://github.com/rajkaran126) |
| Prajwal S. Hangaragi | Technical lead | |
| Vishwas S | User research and testing | |
| Samvrith Singh | Presentation and documents | |

## Run it

**Without AI:** open `index.html` in a browser. There is nothing to install.

**With AI, saving and client pages** (Node 22.13 or later):

```
npm start
```

Copy `.env.example` to `.env` and paste a key from https://console.groq.com/keys after `GROQ_API_KEY=`. The server picks it up without a restart; reload the page.

Then open http://localhost:5173. AI use counts towards your Groq account's limits and billing. `.env` is ignored by git. Never put a key anywhere else in the project.

**Tests:** `npm test`. They use a stand-in for the AI, so they cost nothing. `npm run test:browser` clicks through the app in Chrome or Edge ([results](docs/TEST-RESULTS.md)).

**Deploy:** for the version without AI or saving, upload `index.html`, `icon.svg`, `css/` and `js/` to any static host. For everything, use a host that runs containers and keeps a disk:

1. Point the host at this repository. It builds the `Dockerfile`.
2. Attach a persistent disk at `/storage`. Without it, saved projects and client links are lost at every restart. On Railway, also set the variable `RAILWAY_RUN_UID` to `0`, so the app can write to the disk.
3. Add `GROQ_API_KEY` in the host's secret settings, never in the code.
4. Use the host's `https` address. Client links and copying need it.

`TRUST_PROXY=1` is set in the `Dockerfile` because hosts put a proxy in front. Leave it off when visitors reach the server directly. Check your Groq plan first, because anyone who can open the site can use the AI.

**AI limits.** Our Groq account allows 100 requests a day and 8,000 tokens a minute, for each model, shared by everyone who uses the account. The server reads what is left from Groq's answers, queues requests, remembers answers to the same message, and tries the other model when one is busy. **AI health** in Settings shows the key's state, the models, the checks left and the last problem. It never shows the key. Optional settings are listed in `.env.example`.

## How it works

BriefReady has five screens.

| Screen | What it is for |
|---|---|
| Overview | Paste a request, and see progress, common gaps, confirmed deadlines and recent activity across all projects |
| Projects | Search and filter by stage or owner, and export the list as CSV |
| Review | Work through one request and its brief |
| Playbooks | Ten sets of standard questions, by kind of project. They add questions, never facts |
| Settings | Saving on the server, the team link, animations, storage, team checks, and workspace export and import |

Every figure is calculated from the projects in the workspace. "Load sample workspace" adds six made-up projects, marked as samples.

### Review

Review works like a chat: projects on the left, the conversation in the middle, and a live brief on the right. A row of steps above the conversation (Review, Send questions, Add answers, Share brief) shows what to do next.

1. **Paste.** The original wording stays on screen with each cited phrase highlighted.
2. **Review.** Each point is Confirmed, Unclear or Missing. Confirmed and Unclear points quote the request. Unclear and Missing points say why. Any finding can be removed, with undo.
3. **Send questions.** The seven most important questions are shown first, ready to copy.
4. **Record answers.** Type the client's replies next to the questions, or paste the whole reply. They go into the brief marked "client's answer".
5. **Match a reply.** Numbered answers are matched without AI, and free-form replies can be matched with AI.
6. **Compare an updated message.** See what changed, what is new and what is no longer mentioned. Then review both messages together or only the new one.
7. **Ask anything.** Questions such as "What is missing?" or "Are we ready to start?" are answered from the review, without AI. With AI on, the helper can also give advice.
8. **Use the brief.** A progress bar shows how many open points are answered. Edit any section, then copy, download, print or save it as a PDF. Open fields say "To be confirmed".
9. **Record approval.** Save versions of the brief and record who approved it. If the text changes later, the project shows "Changed since approval". Each project keeps a history. This is the team's own record, not an electronic signature.
10. **Send to client.** Creates a private page. The client answers and approves on a phone, without an account. Answers arrive marked "client's answer", and an approval counts only for the exact text the client saw.

**Working as a team.** In Settings, "Save on the server" stores projects and team checks. The team link opens the same workspace on another device. If two people change one project at the same time, both versions are kept.

**Languages.** With AI on, the questions can be translated into 23 languages. Code checks that no item, number or quoted client phrase was lost, and marks any line that needs a look. The AI check can also read messages that are not in English.

## Architecture

| File | Job |
|---|---|
| `js/lexicon.js` | Vocabulary: deliverables, features, vague words, and the decisions a request should settle |
| `js/engine.js` | Pure functions: `analyse(text)`, `questions(result)`, `brief(result, state)` |
| `js/app.js` | Interface, projects and AI requests |
| `js/ai.js` | Calls to our AI routes, checks left, voice notes, AI problems and the AI health screen |
| `js/guard.js` | Checks everything the AI returns before it is shown |
| `js/metrics.js` | Portfolio logic: stages, figures, dates, CSV, import checks, samples |
| `js/playbooks.js` | The ten playbooks |
| `js/workspace.js` | Overview, Projects, Playbooks and Settings screens |
| `js/sync.js` | Saves projects on the server and brings in changes from teammates |
| `js/clientlink.js`, `client.html`, `js/client.js` | "Send to client", and the client's own page |
| `server/store.mjs`, `server/share.mjs` | SQLite storage, and the addresses for workspaces and client pages |
| `js/answers.js` | Chat answers without AI, built from the review |
| `server.mjs` | Serves the site and its routes |
| `server/ai.mjs` | All contact with Groq: choosing a model, splitting long text, remembering, live chat, voice, key health. The key never leaves the server |
| `server/quota.mjs` | Keeps requests inside Groq's limits |
| `server/prompts.mjs` | The instructions for each AI job, and checks on what may be sent |
| `tests/` | Engine, guard, chat answer, portfolio and server tests |

`analyse` splits the text into sentences while keeping character positions. It then finds specific items, vague words, and requirements it has no vocabulary for. The words around each item decide its label: "maybe", "or", "later", "about" and questions make it Unclear, and "no" or "without" make it an exclusion. Contradictions, such as two deadlines, are marked Unclear.

**Team checks.** A team can add its own watch words and up to five questions it always asks. They run on every review in that browser.

### How the AI is kept honest

AI is optional. It finds points the rules missed, matches a client's reply to the questions, translates questions, chats, and turns voice notes into text. If it fails, the reason is shown with "Try again", and the rules answer instead.

- **Exact quotes only.** Each finding and matched answer must be copied from the client's text. Code checks this and throws away anything that does not match.
- **No AI wording in the review.** The AI picks from fixed topics and reasons. The labels and explanations are ours.
- **It can lower confidence, not raise it.** If the rules say Unclear, the AI cannot make it Confirmed. In a live check the model tried to confirm the ambiguous date "03/04/2027" and "60k" with no currency, and both were blocked.
- **A person decides.** Suggestions stay out of the brief until accepted, and accepting can be undone.
- **Voice notes are checked first.** A person listens and corrects the text before it is reviewed. After that, quotes are exact copies of the checked text, not of the recording.
- **Chat is separate.** It cannot change the brief. Quotes and numbers in a reply that are not in the project are flagged.

These checks prove that a quote is real. They cannot prove that the AI understood it, or that general chat advice is right.

### Main decisions

- **Rules first, AI second.** The main risk is stating something the client never said. Rules can only point at existing text, so a quote cannot be made up. They also give the same result every time and need no key, server or fee. The cost is that unusual phrasing can be missed, which is what the AI second look is for.
- **When in doubt, Unclear.** A needless question costs less than a false fact.
- **The brief uses the client's words.** Category names appear only in the review.
- **Nothing is dropped silently.** Sentences with no finding are listed as "not used". Within a used sentence, unmatched words stay unhighlighted.

### What the tests check

Every quote is an exact slice of the request. Confirmed values contain only words and numbers from the request. Unclear and missing items never enter the checklist. Every answer reaches the brief. Tests also cover dates, budgets, exclusions, contradictions, informal wording and a 20,000 character limit.

## Privacy, security and accessibility

- The normal review runs in the browser and sends nothing. The page can only connect to its own server.
- AI is off until the user chooses it. The first review asks once, explains what is sent and to whom, and remembers the answer in that browser. While AI is on, each new message is checked automatically, and Ask, Match answers and Translate also send the relevant text (message, review, answers or reply) through the server to Groq. [Groq says](https://console.groq.com/docs/your-data) it does not store requests by default, but may log them for up to 30 days to fix errors or investigate abuse. Zero Data Retention can be turned on in Groq's Data Controls. Get the client's agreement before sending confidential text. A voice note is sent only when the user chooses the file and presses the button.
- To save requests, the server remembers AI answers in memory for up to a day. They can contain client quotes. They are never written to disk or logged, and a restart clears them.
- The BriefReady server never logs client text. It stores text only after the user chooses "Save on the server" or "Send to client", and says so first. "Delete from the server" erases the projects, team checks and client links.
- Team links and client links hold 192 random bits. The server keeps only their hashes, and they are sent in a header, not in a web address. Client links end after 14 days, when switched off, or when the project is deleted. Saved text is not encrypted on the server's disk.
- It accepts AI requests only from its own pages and limits their size and number.
- Client text is sent to the AI as data, with an instruction not to follow anything written in it. If that fails, the checks above still apply.
- Projects are kept in `sessionStorage`, so they survive a refresh and are removed when the tab closes. A checkbox lets the user keep them in the browser instead (`localStorage`, not encrypted). Each project can be deleted.
- Team checks are kept in `localStorage`, so they stay until deleted. They should not contain client details.
- Client text is never inserted as HTML.
- Labels use text and line style as well as colour. Fields are labelled, controls are standard buttons and inputs, and light and dark settings are followed. Animations follow the device's reduced-motion setting, and an Animations checkbox overrides it. It has not had a screen-reader test or a formal accessibility audit.

- An imported workspace file is rebuilt field by field, and exported CSV cells cannot run as spreadsheet formulas.

## Known limitations

- There are no accounts or roles. Anyone with the team link can read and change everything in that workspace, and a lost link cannot be recovered.
- An approval typed by the team is only a note. One made on the client page records a name, time and exact text, but does not prove who typed it.
- The interface is in English only. Translations have not been checked by speakers of each language.
- In a small check on six new messages, 25 of 30 points marked Confirmed were right. All quotes were real, but five were misread, for example "class 10 students" as "10 students". Those five kinds of mistake were then fixed, so the figure is from before the fix. The messages were written and judged by the AI tool that built the product, so this is a rough guide, not proof of accuracy.
- The AI features have had a small live check on a handful of made-up requests, not a measured accuracy test. Answers can differ from one run to the next.
- The rules read English only. Other languages trigger a warning, and only the optional AI can read them. In one live check on a Spanish message it found four points and missed the budget.
- The rules match patterns and do not understand meaning. It can miss or mislabel unusual phrasing, so a person must check the result.
- It cannot judge whether a deadline or budget is realistic.
- It reads pasted text and voice notes, not other attachments. Voice notes can be misheard, so names, dates and amounts need checking.
- A very long message is read by the AI in parts, so it can miss a link between two distant parts. A long chat uses a shortened message, and says so.
- Comparing covers the points the rules recognise, so a change in unusual wording can be missed.

## Scaling to a whole company

Not built yet. This is the order we would do it in:

1. **Accounts.** Sign-in, with company single sign-on, in place of a shared team link.
2. **Permissions and a protected history.** Roles, and an activity log that users cannot edit.
3. **Verified clients.** Confirm the client by email before they approve.
4. **Regions.** A choice of where data is stored, retention rules, and the interface in more languages.
5. **Measured quality.** A labelled set of real requests for each language and kind of project, checked before every release.

## Disclosures

- **AI assistance:** the code, tests and documentation were written with Claude Code (Anthropic).
- **AI in the product:** optional. `openai/gpt-oss-120b`, `openai/gpt-oss-20b` and `whisper-large-v3-turbo`, open-weight models from OpenAI, run by Groq through the Groq API.
- **Libraries, templates and datasets:** none. Fonts come from the user's device.
