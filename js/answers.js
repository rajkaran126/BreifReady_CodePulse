/* Two jobs, both without AI: answer the user's questions, and match a client's reply to our questions.
   Chat answers: every sentence is a fixed phrase filled with quotes, values and
   questions from the review, so there is nothing to make up. Unknown questions get an honest "I can't". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), require('./lexicon.js'));
  else root.BriefAnswers = factory(root.BriefEngine, root.BriefLexicon);
})(typeof self !== 'undefined' ? self : this, function (E, L) {
  'use strict';

  // [name in a sentence, topics, words that point to it]
  const SUBJECTS = [
    ['the budget', ['budget'], /\b(?:budget|cost|price|money|pay(?:ing)?|spend|afford)\b/],
    ['the deadline', ['deadline', 'start'], /\b(?:deadline|when|dates?|launch|due|timeline|how long)\b/],
    ['the pages', ['pages', 'pageNames'], /\bpages?\b/],
    ['the text', ['copy', 'responsibilities'], /\b(?:text|copy|content|words|writes?|writing)\b/],
    ['photos and images', ['images', 'responsibilities'], /\b(?:photos?|images?|pictures?)\b/],
    ['approval', ['approval'], /\b(?:approv\w*|sign(?:s|ed)? off|decides?|revisions?|rounds?)\b/],
    ['the look', ['style', 'reference'], /\b(?:look|style|design|colou?rs?|brand|logo)\b/],
    ['the platform', ['platform', 'platforms'], /\b(?:platform|wordpress|shopify|tech|technology|devices?)\b/],
    ['domain and hosting', ['hosting'], /\b(?:hosting|domain)\b/],
    ['support after launch', ['support'], /\b(?:support|maintenance|after launch)\b/],
    ['what is ruled out', ['exclusions'], /\b(?:excluded?|exclusions?|ruled out|not included|out of scope)\b/],
    ['the features', ['features', 'constraints', 'other'], /\b(?:features?|functions?|functionality|requirements?)\b/],
    ['the audience', ['purpose', 'client'], /\b(?:audience|who is (?:it|this) for|customers?|purpose|goal)\b/],
    ['what counts as finished', ['done'], /\b(?:definition of done|finished|complete|done)\b/]
  ];
  const quote = q => '“' + q + '”';
  const uniq = a => [...new Set(a)];

  function answer(text, result, state) {
    const t = E.normalise(String(text)).toLowerCase();
    const skip = new Set(state.dismissed || []);
    const said = id => ((state.answers || {})[id] || '').trim();
    const live = result.findings.filter(f => !skip.has(f.id));
    const all = E.questions(result, state.dismissed);
    const open = all.filter(q => !said(q.id));
    const numbered = list => list.map((q, i) => (i + 1) + '. ' + q.text).join('\n');
    const nothing = 'Every open point has an answer. Read the brief through once more, then send it to the client to agree.';

    if (/\b(?:draft|email|e-mail|message (?:to|for)|reply to|write (?:a|to|back))\b/.test(t)) return open.length ? E.questionText(open.slice(0, E.SHORT_LIST)).trim() : nothing;

    if (/\b(?:ready|can (?:i|we) start|good to go)\b/.test(t)) {
      const urgent = open.filter(q => q.priority <= 1);
      if (!open.length) return nothing;
      return urgent.length ? 'Not yet. ' + open.length + ' open ' + (open.length === 1 ? 'point is' : 'points are') + ' unanswered. Settle these first:\n' + numbered(urgent.slice(0, 5))
        : 'Nearly. The most important points are settled, but these are still open:\n' + numbered(open.slice(0, 5));
    }
    if (/\b(?:ask|priorit\w*|first|next|most important)\b/.test(t)) return open.length ? 'Start with these:\n' + numbered(open.slice(0, 3)) : nothing;
    if (/\b(?:risk\w*|go wrong|problems?|worr\w+|red flags?)\b/.test(t)) {
      const clash = live.filter(f => f.status === 'unclear' && /more than one|disagree|rules it out|does not match|before the date/i.test(f.reason));
      const list = uniq(clash.map(f => quote(f.quote) + ': ' + f.reason).concat(live.filter(f => f.status === 'missing' && f.priority <= 1 && !said(f.topic)).map(f => f.label + ': ' + f.reason)));
      return list.length ? 'These could cause trouble if work starts now:\n' + list.slice(0, 6).map(x => '- ' + x).join('\n') : 'I see no contradictions or important gaps in the points I recognise.';
    }
    if (/\b(?:missing|left out|not (?:said|mentioned)|gaps?)\b/.test(t)) {
      const m = live.filter(f => f.status === 'missing' && !said(f.topic));
      return m.length ? 'The client has not mentioned:\n' + m.map(f => '- ' + f.label).join('\n') : 'Nothing on my list is missing.';
    }
    if (/\b(?:unclear|vague|ambiguous|confus\w+)\b/.test(t)) {
      const u = live.filter(f => f.status === 'unclear');
      return u.length ? 'These words are open to interpretation:\n' + u.map(f => '- ' + quote(f.quote) + ': ' + f.reason).join('\n') : 'I found no unclear wording.';
    }

    for (const [name, topics, re] of SUBJECTS) {
      if (!re.test(t)) continue;
      const here = live.filter(f => topics.includes(f.topic));
      const firm = here.filter(f => f.status === 'confirmed'), unclear = here.filter(f => f.status === 'unclear');
      const replies = topics.map(said).filter(Boolean);
      const parts = [];
      if (firm.length) parts.push('The client wrote ' + uniq(firm.map(f => quote(f.quote))).join(', ') + '.');
      if (replies.length) parts.push('They answered: ' + replies.map(quote).join(', ') + '.');
      if (unclear.length) parts.push((firm.length ? 'They also wrote ' : 'They wrote ') + uniq(unclear.map(f => quote(f.quote))).join(', ') + ', which is unclear.');
      if (!parts.length) parts.push('I found nothing in the message about ' + name + '.');
      const q = open.find(x => topics.includes(x.topic));
      if (q) parts.push('You could ask: ' + q.text);
      return parts.join(' ');
    }

    if (/^\W*(?:hi|hello|hey|thanks?|thank you)\b/.test(t)) return 'Hello! Ask me what is missing, what to ask first, or whether the project is ready to start.';
    return 'I can only answer from the review, and I have no answer for that. Try “What is missing?”, “What did they say about the budget?” or “Are we ready to start?”';
  }

  /* ---------- matching a reply that is not numbered ---------- */
  const DATE = /\b(?:\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:january|february|march|april|june|july|august|september|october|november|december)(?: \d{1,2})?|\d{1,2}[/.]\d{1,2}[/.]\d{2,4}|20\d\d-\d\d-\d\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day|the \d{1,2}(?:st|nd|rd|th)|(?:this|next|end of(?: the)?) (?:week|month|year|spring|summer|autumn|winter)|(?:in|within) (?:\w+ ){1,3}(?:days?|weeks?|months?))\b/;
  const GIVES = /\b(?:write|writing|send|sending|supply|provide|take|taking|share|have|has|got|ready|done|need you|you)\b/;
  // What an answer to each question usually contains. 3 is clear evidence on its own, 1 only helps.
  const SIGNS = {
    deadline: [[DATE, 3], [/\bdeadline\b/, 3], [/\b(?:launch|live|finish\w*|ready|need it|due|no later)\b/, 1.5]],
    budget: [[/(?:[£$€₹]|\brs\.? ?|\binr |\busd )\d|\b\d[\d,.]* ?(?:k|lakhs?|crores?|dollars|pounds|euros|rupees|usd|gbp|eur|inr)\b/, 3], [/\b(?:budget|spend|afford|cost)\b/, 3]],
    pages: [[/\b(?:home|about|contact|services?|gallery|pricing|menu|blog|shop|team|faqs?)\b.*(?:,| and | & ).*\b(?:home|about|contact|services?|gallery|pricing|menu|blog|shop|team|faqs?)\b/, 3], [/\bpages?\b/, 3]],
    copy: [[/\b(?:text|copy|content|wording|write|writing|words)\b/, 3], [GIVES, 1]],
    images: [[/\b(?:photos?|photograph\w*|images?|pictures?|pics)\b/, 3], [GIVES, 1]],
    approval: [[/\b(?:approv\w*|sign\w* (?:it |this |everything )?off|final (?:say|word|decision)|decides?)\b/, 4], [/\b(?:rounds?|revisions?)\b/, 3]],
    done: [[/^\W*(?:it(?:'s| is) )?(?:done |finished |complete )?(?:when|once|as soon as)\b/, 4], [/\b(?:done|finished|complete)\b/, 1.5], [/\b(?:live|working|works|handed over|tested)\b/, 1]],
    purpose: [[new RegExp('\\b(?:for|help|helps|aimed at|reach|so that|so)\\b.*\\b(?:' + L.ACTORS + '|families|locals|tourists|businesses|children|kids|women|men)\\b'), 3], [/\b(?:audience|mainly|goal|aim)\b/, 2]],
    style: [[/\b(?:colou?rs?|logo|brand(?:ing)?|fonts?|style|looks?(?! after)|minimal\w*|https?:\/\/\S+|\w+\.(?:com|in|co\.uk|org))\b/, 3]],
    reference: [[/\b(?:layout|the look|their look|features?)\b/, 3]],
    hosting: [[/\b(?:domain|hosting|hosted|godaddy|namecheap|hostinger|bluehost)\b/, 3]],
    support: [[/\b(?:support|maintenance|maintain\w*|after (?:the )?launch|look(?:s|ing)? after|updates?)\b/, 3]],
    platforms: [[/\b(?:iphones?|ios|android|browsers?|tablets?)\b/, 3], [/\b(?:web|phones?|mobiles?)\b/, 1.5]],
    platform: [[/\b(?:wordpress|shopify|wix|squarespace|webflow|woocommerce)\b/, 3]],
    payments: [[/\b(?:stripe|paypal|razorpay|paytm|phonepe|gpay|google pay|apple pay|upi|cards?|cash|bank transfer)\b/, 3]],
    files: [[/\b(?:png|svg|pdf|jpe?g|ai|eps|psd|a[3-6])\b/, 3], [/\b(?:print\w*|instagram|online|signs?)\b/, 1.5]],
    length: [[/\b\d+[ -]?(?:s|secs?|seconds?|mins?|minutes?|words?)\b/, 3]],
    existingSite: [[/\b(?:brand new|from scratch|new (?:site|one|website)|already have (?:a|one)|existing|old site|redesign|don't have (?:a|one)(?: site| website)?)\b/, 3]]
  };
  const COMMON = new Set('about after again all also and any are ask asked before both but can client could did does each else for from get give given has have how into just know like made make may mean mentioned more most must need not now off one only other our out please project said same say share should some such tell than that the their them then there these they thing this used want was way what when where which who will with work would write written wrote yes you your'.split(' '));
  const stem = w => w.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, '');
  const words = t => new Set((t.match(/[\p{L}\d]{3,}/gu) || []).filter(w => !COMMON.has(w)).map(stem));

  function scorer(questions) {
    const known = questions.map(q => {
      const t = E.normalise(q.text).toLowerCase().replace(/[“”]/g, '"');
      return { id: q.id, own: !SIGNS[q.id], quoted: words((t.match(/"[^"]*"/g) || []).join(' ')), asked: words(t.replace(/"[^"]*"/g, ' ')) };
    });
    return low => {
      const here = words(low), firm = {}, all = {};
      for (const q of known) {
        let n = (SIGNS[q.id] || []).reduce((sum, [re, worth]) => sum + (re.test(low) ? worth : 0), 0);
        firm[q.id] = n;
        for (const w of here) n += q.quoted.has(w) ? 2.5 : q.asked.has(w) ? (q.own ? 1.5 : 0.75) : 0;
        all[q.id] = n;
      }
      // "Photos by 3 March" answers who sends the photos. It is not the project's deadline.
      if ((firm.copy >= 3 || firm.images >= 3 || SIGNS.copy[0][0].test(low) || SIGNS.images[0][0].test(low)) && firm.deadline && !SIGNS.deadline[1][0].test(low) && !SIGNS.deadline[2][0].test(low)) all.deadline = 0;
      // "Call me on Friday" is not a deadline either.
      if (/\b(?:call|ring|phone me|contact me|meet|speak|talk|chat|away|holiday|available|free on|busy)\b/.test(low) && !SIGNS.deadline[1][0].test(low) && !SIGNS.deadline[2][0].test(low)) all.deadline = firm.deadline = 0;
      const rank = Object.entries(all).sort((a, b) => b[1] - a[1]);
      return { all, firm, id: rank[0] && rank[0][1] >= 2.5 && (!rank[1] || rank[0][1] - rank[1][1] >= 0.5) ? rank[0][0] : null, score: rank[0] ? rank[0][1] : 0 };
    };
  }

  /* questions: [{id, text}]; asked: ids in the order the client saw them. Returns exact slices of the reply. */
  function matchReply(reply, questions, asked) {
    const text = String(reply), low = E.normalise(text).toLowerCase();
    const parts = E.sentences(text);
    if (!parts.length || !questions.length) return [];
    // A question back, or "I don't know", leaves the point open.
    const open = s => /\?\W*$/.test(s.text) || /\b(?:don't know|do not know|not sure|no idea|unsure|haven't decided|get back to you|let me check)\b/i.test(s.text);
    const cut = (a, b) => text.slice(a, b).trim().slice(0, 1000);
    const rate = scorer(questions);
    const order = (asked || []).filter(id => questions.some(q => q.id === id));

    // One line for each question, in the same order.
    const lines = [];
    for (const m of text.matchAll(/[^\n]+/g)) { const inside = parts.filter(s => s.start < m.index + m[0].length && s.end > m.index); if (inside.length) lines.push([inside[0].start, inside[inside.length - 1].end]); }
    if (order.length > 1 && lines.length === order.length && lines.every(([a, b], i) => { const r = rate(low.slice(a, b)); return !r.id || r.id === order[i] || r.score < 3 || r.all[order[i]] >= r.score - 1; })) return lines.map(([a, b], i) => ({ id: order[i], text: cut(a, b) }));
    // Only one question was asked, so a short reply is its answer.
    if (order.length === 1 && parts.length <= 2 && parts.every(s => { if (open(s)) return false; const r = rate(low.slice(s.start, s.end)); return !r.id || r.id === order[0]; })) return [{ id: order[0], text: cut(parts[0].start, parts[parts.length - 1].end) }];

    const found = new Map();
    const place = (id, start, end, score) => {
      const was = found.get(id);
      if (was && /^[\s.,;!?)"']*(?:and|but|plus)?\s*$/i.test(text.slice(was.end, start))) { was.end = end; was.score = Math.max(was.score, score); return; }
      if (!was || score > was.score) found.set(id, { start, end, score });
    };
    for (const s of parts) {
      if (open(s)) continue;
      // "£900 max, and we need it by 28 March" answers two questions, so try its clauses first.
      const pieces = [];
      const re = /[;]\s*|,\s+(?:and |but |plus )?|\s+(?:and|but|plus)\s+/g;
      let from = s.start, m;
      while ((m = re.exec(low.slice(s.start, s.end)))) { pieces.push([from, s.start + m.index]); from = s.start + m.index + m[0].length; }
      pieces.push([from, s.end]);
      const groups = [];
      for (const [a, b] of pieces) {
        const r = b > a ? rate(low.slice(a, b)) : { id: null }, last = groups[groups.length - 1];
        if (r.id && r.firm[r.id] >= 3 && !(last && last.id === r.id)) { if (last && !last.id) Object.assign(last, { id: r.id, end: b, score: r.score }); else groups.push({ id: r.id, start: a, end: b, score: r.score }); }
        else if (last) last.end = b;
        else groups.push({ id: null, start: a, end: b, score: 0 });
      }
      const whole = rate(low.slice(s.start, s.end));
      const together = ['copy', 'images'].filter(id => whole.firm[id] >= 3);        // "we'll send the text and photos"
      const list = pieces.map(([a, b]) => rate(low.slice(a, b)).firm);
      if (together.length === 2 && !Object.keys(whole.firm).some(id => !together.includes(id) && list.some(f => f[id] >= 3 && !(id === 'deadline' && !whole.all.deadline)))) together.forEach(id => place(id, s.start, s.end, whole.all[id]));
      else if (groups.length > 1) groups.forEach(g => g.id && place(g.id, g.start, g.end, g.score));
      else if (whole.id) place(whole.id, s.start, s.end, whole.score);
    }
    return questions.filter(q => found.has(q.id)).map(q => ({ id: q.id, text: cut(found.get(q.id).start, found.get(q.id).end) }));
  }
  /* What the client wrote that no answer uses, so nothing in a reply is silently lost. */
  function unplaced(reply, matches) {
    return E.sentences(String(reply)).map(s => String(reply).slice(s.start, s.end)).filter(t => /[\p{L}\d]/u.test(t) && !matches.some(m => m.text.includes(t) || t.includes(m.text)));
  }

  return { answer, matchReply, unplaced };
});
