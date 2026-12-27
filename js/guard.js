/* BriefReady guard: decides what AI output may be shown.
   The model is treated as an untrusted helper. It may point at words in the client's text;
   it may never supply words of its own to the brief.
   1. A quote that is not in the text is rejected.
   2. The model may lower confidence, never raise it above what the rules found.
   3. Everything that survives is only a suggestion until the user accepts it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lexicon.js'), require('./engine.js'));
  else root.BriefGuard = factory(root.BriefLexicon, root.BriefEngine);
})(typeof self !== 'undefined' ? self : this, function (L, E) {
  'use strict';

  // Fixed labels and reasons: the model picks a code, so its own prose never reaches the review.
  const TOPICS = {
    deliverable: 'What is being made', pages: 'Pages', features: 'Feature', deadline: 'Timing', budget: 'Budget',
    purpose: 'Purpose and audience', approval: 'Approval', done: 'Definition of done', copy: 'Text', images: 'Photos and images',
    style: 'Look and brand', platform: 'Platform', hosting: 'Domain and hosting', support: 'Support after launch',
    responsibilities: 'Stated responsibility', exclusions: 'Not included', other: 'Stated requirement'
  };
  const REASONS = {
    vague: 'People could read this in different ways.',
    undecided: 'The wording leaves it open.',
    options: 'More than one option is given, and the choice is not made.',
    implied: 'It is hinted at, not stated.',
    conflict: 'It seems to disagree with another part of the message.',
    incomplete: 'An important detail is left out.'
  };
  const DOUBTS = ['undecided', 'options', 'conflict'];
  const MIN_QUOTE = 3, MAX_QUOTE = 400;

  const same = s => E.normalise(String(s)).replace(/\s/g, ' ');
  function locate(text, quote) {
    if (typeof quote !== 'string') return null;
    const q = same(quote).trim();
    if (q.length < MIN_QUOTE || q.length > MAX_QUOTE || !/[\p{L}\d]/u.test(q)) return null;
    const hay = same(text);
    for (let at = hay.indexOf(q); at >= 0; at = hay.indexOf(q, at + 1)) {
      const edge = (a, b) => !(a && b && /[\p{L}\d]/u.test(a) && /[\p{L}\d]/u.test(b));   // whole words only
      if (edge(hay[at - 1], q[0]) && edge(q[q.length - 1], hay[at + q.length])) return { start: at, end: at + q.length };
    }
    return null;
  }

  function sentenceAround(text, start, end) {
    const t = same(text);
    const from = Math.max(text.lastIndexOf('\n', start - 1), t.lastIndexOf('. ', start - 1), t.lastIndexOf('? ', start - 1), t.lastIndexOf('! ', start - 1)) + 1;
    const rest = text.slice(end).search(/[.!?](?:\s|$)|\n/);
    return t.slice(from, rest < 0 ? t.length : end + rest + 1).toLowerCase();
  }
  const uncertain = s => L.HEDGE.test(s) || L.LATER.test(s) || L.VAGUE.some(v => v[1].test(s)) || /\?\s*$/.test(s) || /\b(?:about|around|roughly|approximately|or)\b/.test(s);

  /* items: [{topic, status, quote, reason}] -> { suggestions, rejected } */
  function checkFindings(result, items) {
    const suggestions = [];
    let rejected = 0;
    for (const item of Array.isArray(items) ? items.slice(0, 40) : []) {
      if (!item || !Object.hasOwn(TOPICS, item.topic) || !['confirmed', 'unclear'].includes(item.status)) { rejected++; continue; }
      const at = locate(result.text, item.quote);
      if (!at) { rejected++; continue; }
      while (at.end > at.start + 1 && /[\s.,;:!]/.test(result.text[at.end - 1])) at.end--;
      const overlap = result.findings.filter(f => f.quote && f.start < at.end && f.end > at.start);
      const firm = overlap.filter(f => f.status === 'confirmed');
      let status = item.status;
      if (result.english && status === 'confirmed' && uncertain(sentenceAround(result.text, at.start, at.end))) status = 'unclear';
      if (status === 'confirmed' && overlap.length) continue;                       // already covered, or rules say Unclear
      if (status === 'unclear' && overlap.some(f => f.status === 'unclear')) continue;
      if (item.status === 'confirmed' && firm.length) continue;                     // agrees with the rules
      if (firm.some(f => f.topic === item.topic) && !DOUBTS.includes(item.reason)) continue;                    // "could say more" is no reason to unsettle a plain statement
      if (suggestions.some(s => s.start < at.end && s.end > at.start)) continue;
      suggestions.push({
        topic: item.topic, status, start: at.start, end: at.end, quote: result.text.slice(at.start, at.end),
        reason: status === 'unclear' ? REASONS[Object.hasOwn(REASONS, item.reason) ? item.reason : 'undecided'] : result.english ? '' : 'The rules cannot read this language, so check the meaning yourself.',
        label: TOPICS[item.topic], replaces: firm.map(f => f.id)
      });
    }
    return { suggestions, rejected };
  }

  /* items: [{question_id, quote}] -> exact slices of the client's reply */
  function checkAnswers(reply, questions, items) {
    const known = new Set(questions.map(q => q.id));
    const answers = [];
    let rejected = 0;
    for (const item of Array.isArray(items) ? items.slice(0, 60) : []) {
      const at = item && known.has(item.question_id) && locateShort(reply, item.quote);
      if (!at) { rejected++; continue; }
      if (answers.some(a => a.id === item.question_id)) continue;
      answers.push({ id: item.question_id, text: reply.slice(at.start, at.end) });
    }
    return { answers, rejected };
  }
  // A reply can be as short as "no", so only the exact match matters here.
  function locateShort(text, quote) {
    if (typeof quote !== 'string' || !/[\p{L}\d]/u.test(quote)) return null;
    const q = same(quote).trim();
    const at = new RegExp('(?<![\\p{L}\\d])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\d])', 'u').exec(same(text));
    return at ? { start: at.index, end: at.index + q.length } : null;
  }

  /* No AI needed: "1. yes  2. by 4 May" matched to the order in which questions were copied. */
  function numberedAnswers(reply, ids) {
    const out = [];
    const re = /^[ \t]*(?:q(?:uestion)?\s*)?(\d{1,2})\s*[.):-]\s*/gim;
    const marks = [...reply.matchAll(re)];
    marks.forEach((m, i) => {
      const body = reply.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : reply.length).split(/\n\s*\n/)[0].trim();
      const id = ids[Number(m[1]) - 1];
      if (id && body && !out.some(a => a.id === id)) out.push({ id, text: body.slice(0, 1000) });
    });
    return out;
  }

  /* Chat prose cannot be proved, so flag quoted words and numbers that appear nowhere in the project. */
  function checkChat(reply, sources) {
    const hay = same(sources.join('\n')).toLowerCase();
    const flagged = [];
    for (const m of String(reply).matchAll(/[“"]([^”"\n]{3,300})[”"]/g)) if (!hay.includes(same(m[1]).toLowerCase().replace(/[.,!?]$/, ''))) flagged.push(m[1]);
    for (const m of String(reply).replace(/^\s*\d{1,2}[.)]\s/gm, '').matchAll(/\d[\d,.]*\d|\d/g)) if (!new RegExp('(?<!\\d)' + m[0].replace(/[.]/g, '\\.') + '(?!\\d)').test(hay)) flagged.push(m[0]);
    return [...new Set(flagged)];
  }

  /* A translation must keep every item, every number and every quoted client phrase. Returns the items to check. */
  function checkTranslation(source, items) {
    if (!Array.isArray(items) || items.length !== source.length || items.some(x => typeof x !== 'string' || !x.trim())) return null;
    const digits = s => (same(s).replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u0CE6-\u0CEF\u0BE6-\u0BEF\u0C66-\u0C6F\u09E6-\u09EF]/g, c => String(c.codePointAt(0) % 16 >= 6 && c.codePointAt(0) > 0x0900 ? c.codePointAt(0) % 16 - 6 : c.codePointAt(0) % 16)).match(/\d+/g) || []).join(' ');
    return source.map((s, i) => {
      const quotes = [...s.matchAll(/“([^”]+)”/g)].map(m => m[1]);
      return quotes.some(q => !same(items[i]).includes(same(q))) || digits(s) !== digits(items[i]) ? i : -1;
    }).filter(i => i >= 0);
  }

  return { checkTranslation, TOPICS, REASONS, locate, checkFindings, checkAnswers, numberedAnswers, checkChat };
});
