# Browser check results

Run on 1 January 2027 by Kodanda Rama M with Claude Code. The checks are in [tests/browser](../tests/browser) and use the numbers in [TESTS.md](TESTS.md).

**106 of the 108 checks were run, and all passed in the end.** One of them, I8, was a single message sent to the real AI; the other 105 ran in the browser. Chrome: 207 passes. Edge: 207 passes. Most checks ran twice, on a computer-sized and a phone-sized screen.

"Phone size" means a phone-sized window on a computer. **No real phone was used.**

## Faults found and fixed

| Check | What happened | Fix |
|---|---|---|
| J5 | With "Keep projects" on, a second tab erased the first tab's new project | Tabs now pick up each other's projects (`js/app.js`) |
| F8, H3 | A pop-up message covered buttons for up to 9 seconds | It now sits above the message box, and lists have room below them (`js/app.js`, `css/style.css`) |

## Left for a person

- The main journey on a real Android phone and a real iPhone, and in Firefox (J8)
- Real WhatsApp and iPhone voice notes (I14)
- Opening the CSV in Excel, and the look of a printed page (H2, G9). The checks read the file and the print layout only
- Every button clicked twice (J4). Only Send, Save version, Record approval, a suggested question and Match answers were tried
- Groups C to G at 200% zoom and in dark mode (J7). Only width and text contrast were checked

Except in I8, AI was a stand-in, so these results do not show how good real AI answers are.

## Every check

| No. | Control | Computer size | Phone size |
|---|---|---|---|
| A1 | Overview, Projects, Review, Playbooks, Settings | Pass | Pass |
| A2 | Browser Back and refresh | Pass | Pass |
| A3 | New project | Pass | Pass |
| A4 | A project under Recent | Pass | Pass |
| A5 | × beside a project | Pass | Pass |
| A6 | Menu and Close (phone) | Not needed | Pass |
| B1 | Review request | Pass | Pass |
| B2 | Review request | Pass | Pass |
| B3 | Try a sample request | Pass | Pass |
| B4 | Turn on / Turn off (AI) | Pass | Pass |
| B5 | Load sample workspace | Pass | Pass |
| B6 | Remove samples | Pass | Pass |
| B7 | Four figures | Pass | Pass |
| B8 | Project names in every panel | Pass | Pass |
| C1 | Review button | Pass | Pass |
| C2 | Enter and Shift+Enter | Pass | Pass |
| C3 | One-line request, Bakery website, Messy shop request | Pass | Pass |
| C4 | AI switch | Pass | Pass |
| C5 | Use AI / Not now | Pass | Pass |
| D1 | Highlighted words | Pass | Pass |
| D2 | Unclear, Missing, Confirmed, Not used, AI suggestions | Pass | Pass |
| D3 | A quote | Pass | Pass |
| D4 | Remove | Pass | Pass |
| D5 | Accept | Pass | Pass |
| D6 | Ignore | Pass | Pass |
| D7 | Check again with AI | Pass | Pass |
| D8 | Review, Send questions, Add answers, Share brief | Pass | Pass |
| E1 | Client’s answer boxes | Pass | Pass |
| E2 | Show more / Show the first 7 only | Pass | Pass |
| E3 | Copy questions | Pass | Pass |
| E4 | Translate | Pass | Pass |
| E5 | Copy translation, Close | Pass | Pass |
| E6 | Last answer | Pass | Pass |
| F1 | What should I ask first?, What could go wrong?, Are we ready to start?, Draft a message to the client | Pass | Pass |
| F2 | Ask | Pass | Pass |
| F3 | Client’s reply, then Match answers | Pass | Pass |
| F4 | Use answer / Use all answers | Pass | Pass |
| F5 | Updated request, then Compare | Pass | Pass |
| F6 | Review both together | Pass | Pass |
| F7 | Start a new project from this | Pass | Pass |
| F8 | Copy (under an answer) | Pass | Pass |
| G1 | Show brief / Hide brief / Close | Pass | Pass |
| G2 | Title | Pass | Pass |
| G3 | Every text box | Pass | Pass |
| G4 | Undo my edits | Pass | Pass |
| G5 | Client, Owner | Pass | Pass |
| G6 | Playbook | Pass | Pass |
| G7 | Copy brief | Pass | Pass |
| G8 | Download | Pass | Pass |
| G9 | Print or PDF | Pass | Pass |
| G10 | Save this version | Pass | Pass |
| G11 | Record approval | Pass | Pass |
| G12 | Approval after an edit | Pass | Pass |
| G13 | Download (saved version), History | Pass | Pass |
| H1 | Search, Stage, Owner | Pass | Pass |
| H2 | Export list (CSV) | Pass | Pass |
| H3 | Use in project / Remove from project | Pass | Pass |
| H4 | Animations | Pass | Pass |
| H5 | Keep projects after I close this tab | Pass | Pass |
| H6 | Edit team checks, Save, Cancel | Pass | Pass |
| H7 | Export workspace, Import workspace | Pass | Pass |
| H8 | Import workspace | Pass | Pass |
| H9 | Use AI | Pass | Pass |
| I1 | No key | Pass | Pass |
| I2 | Wrong key | Pass | Pass |
| I3 | New key | Pass | Pass |
| I4 | Hidden key | Pass | Pass |
| I5 | No internet | Pass | Pass |
| I6 | Limit reached | Pass | Pass |
| I7 | Invented quote | Pass | Pass |
| I8 | Trick message | Pass, with the real Groq on the live site | Not run |
| I9 | Doubtful points | Pass | Pass |
| I10 | Long message | Pass | Pass |
| I11 | AI checks left today | Pass | Pass |
| I12 | Try again | Pass | Pass |
| I13 | Chat reply | Pass | Pass |
| I14 | Voice note | Needs real WhatsApp and iPhone recordings | |
| I15 | Voice note, wrong file | Pass | Pass |
| I16 | Voice note, reply | Pass | Pass |
| I17 | AI health | Pass | Pass |
| I18 | Why? | Pass | Pass |
| I19 | New message while AI works | Pass | Pass |
| J1 | Very long text | Pass | Pass |
| J2 | Code in a message | Pass | Pass |
| J3 | Other languages and emoji | Pass | Pass |
| J4 | Double clicks | Pass | Pass |
| J5 | Two tabs | Pass | Pass |
| J6 | Keyboard only | Pass | Not needed |
| J7 | Small phone, dark mode, 200% zoom | Pass | Pass |
| J8 | Chrome, Edge, Firefox, a phone browser | Chrome and Edge done. Firefox and a real phone are left | |
| K1 | Save on the server | Pass | Pass |
| K2 | Copy team link | Pass | Pass |
| K3 | Two devices | Pass | Pass |
| K4 | Two devices, same project | Pass | Pass |
| K5 | Send to client | Pass | Pass |
| K6 | Client page | Pass | Pass |
| K7 | Send answers | Pass | Pass |
| K8 | Draft answers | Pass | Pass |
| K9 | Update client page | Pass | Pass |
| K10 | Approve this brief | Pass | Pass |
| K11 | Different answers | Pass | Pass |
| K12 | End link | Pass | Pass |
| K13 | Wrong link | Pass | Pass |
| K14 | No internet | Pass | Pass |
| K15 | Stop on this device / Delete from the server | Pass | Pass |
| K16 | Archive, Restore, Copy | Pass | Pass |
| K17 | Table headings | Pass | Not needed |
| K18 | Needs attention | Pass | Pass |
