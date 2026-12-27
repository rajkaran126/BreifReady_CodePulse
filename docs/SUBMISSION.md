# Submission notes

Draft material for the three rounds. Lines starting **TEAM:** need facts only the team has. Do not submit them unfilled.

## Team: Code X Duty

| Member | Role | Assigned work | What they did |
|---|---|---|---|
| Kodanda Rama M | Product lead | Final decisions; publish the code and the live site | **TEAM:** fill in when done |
| Prajwal S. Hangaragi | Technical lead | Review the code, run the tests, answer technical questions | **TEAM:** fill in when done |
| Vishwas S | User research and testing | Run sessions with 3 to 5 freelancers and record the results | **TEAM:** fill in when done |
| Samvrith Singh | Presentation and documents | Check the sources, prepare the slides, rehearse the demo | **TEAM:** fill in when done |

The code, tests and documentation were written with Claude Code, an AI coding tool. List only work each person really did, such as directing the build, testing, interviews, research or presenting.

## Round 1: The plan

**Problem.** Freelancers and small teams get requests by chat or email that leave out pages, features, content, deadline or the definition of done. Each side fills the gaps with different guesses, and the mismatch appears after work has started.

**Evidence.**
- No outside statistic is quoted yet. Two were considered and dropped on 27 December 2026: the Deltek page does not contain the 51% figure, and the PMI page (47%) could not be opened to check. **TEAM:** use a figure only after reading it at its source.
- **TEAM:** add interviews with 3 to 5 freelancers: who, when, and one real (anonymised) request each.

**Users.** Freelance designers, developers and writers, and studios without a project manager. They use it between receiving a request and sending a quote.

**Value.** A first brief that shows its evidence, and questions ready to send. A general AI chat can produce a brief too, but it may fill gaps with plausible guesses. BriefReady quotes the request or says "To be confirmed". It uses AI only as a checked assistant: made-up quotes are thrown away by code, and a person accepts each suggestion.

**Workflow, technology and responsible design.** See the README.

**Three improvements to name** (suggestions). **TEAM:** if you already named three in Round 1, use those instead.
1. Built: paste the client's whole reply and match it to the open questions.
2. Built: compare a second message with the first and show what changed.
3. Built: let a team add its own vague words and standard questions.

**Expected impact.** To measure: minutes from request to brief, and the number of gaps found before work starts, with and without the tool. No results exist yet.

**Role allocation.** See Team above.

**TEAM:** development plan with dates.

## Round 2: The build

Architecture, decisions, services and tests are in the README.

**Demo, about three minutes.** Before you start, press "Load sample workspace" on the Overview screen. Show Overview for ten seconds and say that the figures come from made-up projects. Then press "New project".

1. Choose "One-line request". One word is confirmed; "modern" and "quickly" are flagged.
2. Choose "Bakery website". Click a quote to see it in the message. Point out "Maybe a blog" and "around £1,200".
3. Ask "Are we ready to start?" Then type an answer to the budget question and show the brief and progress bar updating.
4. Choose "Updated request", paste a changed message and show what is different.
5. Copy the brief, then type a name and press "Record approval". Change one word and show "Changed since approval".
6. With AI set up: open "Messy shop request", choose "Use AI" when asked, open the AI suggestions tab, and accept one suggestion. Explain that nothing enters the brief until you accept it.

Rehearse step 6 on the real AI first, because its suggestions vary. If it is slow or offline, skip it. The rest works without it.

**User testing.** None has been done. **TEAM:** ask 3 to 5 people to review a real request, and record what was missed, what was mislabelled and what confused them.

**TEAM:** repository link, deployed link and each member's contribution.

## Round 3: The finish

**Changes made after testing during development**
- "Push notifications" was labelled "Email notifications". The brief now uses only the client's words.
- "About 40 products" was confirmed as "40 products". Approximate numbers are now Unclear.
- "No later than 1 November" was read as "later". Fixed.
- A later "No blog" was ignored after "a blog" was confirmed. It is now reported as a contradiction.
- Short sentences could vanish without notice. They are now listed as not used.
- Unclear and Missing now come before Confirmed in the review.
- Added optional AI with a quote checker, after deciding that rules alone miss unusual phrasing.

- Added message comparison and team checks.
- Tested the AI on the live Groq model. Fixed chat answers that failed the strict format, pointless suggestions, and short usage limits, which are now waited out.
- Added a step guide and animations that explain the review, with a setting to turn them on or off.
- Tested the rules on 12 new messages and fixed false confirmations, such as "Remove the blog" being read as a request for a blog.
- Added a workspace for many projects: overview, playbooks, approvals with versions, and questions in 23 languages.
- Made AI automatic after one clear choice, instead of a switch people had to find each time.
- Rebuilt the interface as a chat workspace with projects, a live brief and answers that need no AI.

**Roadmap.** See "Scaling to a whole company" in the README. The first step, before any of it, is a labelled set of real requests to measure accuracy.

**TEAM:** results of user testing, final links and contribution details.
