# BriefReady: four build modules

| Module | Owner | Owns these files |
|---|---|---|
| 1. Groq AI | Prajwal S. Hangaragi | `server/ai.mjs` (split out of `server.mjs`), `js/ai.js`, `js/guard.js` |
| 2. Server, client page and workspace | Kodanda Rama M | `server.mjs`, `server/store.mjs`, `client.html`, `js/clientlink.js`, `js/workspace.js`, `js/metrics.js`, `js/playbooks.js` |
| 3. Reading engine and review screen | Vishwas S | `js/engine.js`, `js/lexicon.js`, `js/app.js`, `js/answers.js`, `js/export.js`, `index.html`, `css/` |
| 4. Testing, every button from A to Z | Planned for Samvrith Singh. Done by Kodanda Rama M with Claude Code: see [results](TEST-RESULTS.md) | `tests/`, `docs/TESTS.md` |

Modules 1 to 3 list only work that does not exist in the code yet. Module 4 tests everything, old and new.

## Module 1: Groq AI (Prajwal)

**How the key works.** The key (`gsk_...`) sits only in `.env` on the server. The browser calls our server (`/api/find`, `/reply`, `/chat`, `/translate`). The server adds the key and calls `api.groq.com`. The answer goes through `guard.js`, which throws away any quote that is not in the message, and a person accepts the rest. The key must never reach the browser, GitHub or a log.

**Our real limits, read from the account on 30 December 2026:** 100 requests a day and 8,000 tokens a minute. Groq counts them for the **whole account**, so a second key adds nothing. A token is about four characters, and the space reserved for the answer counts too.

**Build:**
1. **Quota manager.** The app now allows 500 a day and 20 a minute, which is wrong. Read Groq's `x-ratelimit-remaining-*` headers, show "AI checks left today", and queue requests.
2. **Spend less.** Remember answers for the same message. Keep the fixed instructions first, because Groq does not count reused text towards the limit. Shorten or split long messages: at about 15,000 characters one request can pass the minute limit.
3. **Two models.** `gpt-oss-120b` for finding points, `gpt-oss-20b` for simple jobs. If one is busy or fails, try the other.
4. **Voice notes.** Clients send voice messages. Turn them into text with `whisper-large-v3-turbo` (files up to 25 MB), show the text for checking, then review it.
5. **Live chat replies** that appear word by word. Groq cannot do this with strict JSON, so use it only for chat.
6. **Key health page** for the team: key accepted, model available, checks left, last error. It never shows the key.
7. **Recover from failures.** Show when AI will be back, add a "Try again" button, and switch to the rules-only answer when AI fails.

## Module 2: Server, client page and workspace (Kodanda)

1. **Save projects on the server** with Node's built-in SQLite, so work survives a restart and opens on another device.
2. **Private client page.** "Send to client" creates a link. The client reads the questions, answers on a phone and presses Approve. Answers land in the brief marked "client's answer".
3. **Safe links:** impossible to guess, end after 14 days, can be switched off.
4. **Shared team checks.** One list of warning words and questions, stored on the server, that every team member sees.
5. **Stronger workspace:** archive, copy a project, sort the table, and reminders for dates that are close.
6. **Put it online**, with the Groq key in the host's secret settings. Use a host that keeps files, or the database is lost.

## Module 3: Reading engine and review screen (Vishwas)

1. **Read more.** Today it misses "Employees apply for leave, managers approve" and "Keep the logo as is".
2. **Match free-form replies without AI,** when the client does not number the answers.
3. **Catch more conflicts:** a launch before the content is due, or two people with the final say.
4. **Confirm or change a label by hand,** so a user can correct a misread point instead of only removing it.
5. **Side-by-side comparison.** Show both messages next to each other with the changed words marked.
6. **Export to Word** (`.docx`).
7. **Split `app.js`** (603 lines) into review, conversation and brief files. Do this first, so others can attach their buttons.

## Module 4: Testing from A to Z (Samvrith)

1. **Test every control by hand** with [TESTS.md](TESTS.md), on a computer and a phone. Record pass or fail and a screenshot of each failure.
2. **Automate the main journeys** in `tests/browser/`: paste, review, copy questions, add the reply, compare, approve, export and import.
3. **Test each new feature** the day it is merged, and add its rows to the list.
4. **Try to break it:** empty text, emoji, 20,000 characters, other languages, fast double clicks, no internet, two tabs.
5. **Use a stand-in for Groq in automated tests.** With 100 requests a day, real AI tests would use up the team's limit. Save the real key for one planned round a day.
6. **Report clearly:** what you did, what happened, what should happen. The file's owner fixes it, and you test it again.

## Order and rules

**Day 1:** Vishwas splits `app.js`, Prajwal fixes the limits and splits out `server/ai.mjs`, Kodanda sets up storage, Samvrith runs the full list on today's version. **Then** build features 1 to 3 of each module, join them, test, and finish the rest. If time runs short, drop the last feature in each module.

- One owner per file. Commit from your own GitHub account, on your own branch, in small steps.
- `npm test` passes before every merge, and Samvrith checks the feature.
- Each person uses their own `.env`. Never paste a key in chat or code. If a key leaks, delete it at once.
- Three promises never break: quotes are exact, AI only suggests, and unknown points say "To be confirmed".
- Module 2 stores client text on the server, so the privacy wording must change with it.
