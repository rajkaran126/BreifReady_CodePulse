/* Chat answers without AI. Every sentence is a fixed phrase filled with quotes, values and
   questions from the review, so there is nothing to make up. Unknown questions get an honest "I can't". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.BriefAnswers = factory(root.BriefEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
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
      const clash = live.filter(f => f.status === 'unclear' && /more than one|disagree|rules it out|does not match/.test(f.reason));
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

  return { answer };
});
