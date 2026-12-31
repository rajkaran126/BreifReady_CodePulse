/* BriefReady engine: request text in, findings + questions + brief out.
   Pure functions, no DOM, no network. The two promises it keeps:
   1. Every Confirmed or Unclear finding carries an exact slice of the request.
   2. Only Confirmed findings, or answers the user typed in, reach the brief as facts. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./lexicon.js'));
  else root.BriefEngine = factory(root.BriefLexicon);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  const TBC = 'To be confirmed';
  const MAX_CHARS = 20000;
  const SHORT_LIST = 7;

  const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  const NUM = '(?:\\d{1,3}|' + NUMBER_WORDS.slice(1).join('|') + ')';
  const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
  const APPROX_BEFORE = /(?:about|around|roughly|approximately|approx\.?|circa|nearly|almost|up to|at least|more than|less than|under|~)\s*$/;

  const STOPWORDS = new Set(('a an the and or but so to of in on at for with from by as is are was be been it its this that these those there here we us our i me my you your he she they them their will would can could should must need needs want wants like looking please have has had do does make made get also just then than all any some very really hi hello hey dear thanks thank regards cheers best kind let know if when what which who how out up new able include including includes add build create design develop sure able im id ive etc other thing things something project work job help someone done u ya ur').split(' '));
  const COURTESY = /^(?:(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b.{0,40}|(?:many |kind |best |warm )?(?:thanks|thank you|regards|cheers|wishes|sincerely|yours)\b.{0,40}|hope (?:you|this|all).*|(?:let me know|looking forward|talk soon|speak soon|sent from).*|(?:subject|from|to|sent|cc|date):.*)$/i;
  const SIGNATURE = /^[A-Z][\w.'-]*(?: [A-Z][\w.'-]*)?$/;

  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const globalise = re => new RegExp(re.source, 'gi');
  const quoteList = arr => {
    const q = arr.map(x => '“' + x + '”');
    return q.length < 2 ? q.join('') : q.slice(0, -1).join(', ') + ' and ' + q[q.length - 1];
  };
  const toNumber = s => /^\d+$/.test(s) ? Number(s) : NUMBER_WORDS.indexOf(s.toLowerCase());

  /* Same length as the input, so offsets found here are valid in the original. */
  function normalise(text) {
    return text.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00A0\u2009\u202F\t]/g, ' ');
  }

  function splitSentences(text) {
    const out = [];
    let start = 0;
    const push = end => {
      let a = start, b = end;
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
      if (b > a) {
        const bullet = /^(?:[-*•·▪]|\d{1,2}[.)])\s+/.exec(text.slice(a, b));
        if (bullet) a += bullet[0].length;
        if (b > a) out.push({ start: a, end: b, bullet: !!bullet, text: text.slice(a, b) });
      }
      start = end;
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\n' || c === '\r') { push(i); continue; }
      if (/[.!?]/.test(c)) {
        while (i + 1 < text.length && /[.!?)"']/.test(text[i + 1])) i++;
        const next = text[i + 1];
        if (next !== undefined && !/\s/.test(next)) continue;
        const before = text.slice(start, i + 1);
        if (/\b(?:e\.g|i\.e|approx|no|vs|mr|mrs|ms|dr|st|rs)\.$/i.test(before)) continue;
        if (/^\s*\d{1,2}\.$/.test(before)) continue;          // "1." list marker
        if (/\betc\.$/i.test(before) && /^\s+[a-z]/.test(text.slice(i + 1, i + 4))) continue;
        push(i + 1);
      }
    }
    push(text.length);
    return out;
  }

  /* How firmly is the thing at [a,b) of sentence s stated? */
  function stance(s, a, b) {
    const t = s.low;
    const before = t.slice(0, a), after = t.slice(b);
    const breaks = [...before.matchAll(/[,;]| but | - /g)];
    const segA = breaks.length ? breaks[breaks.length - 1].index + breaks[breaks.length - 1][0].length : 0;
    const cut = after.search(/[,;]| but | - /);
    const segEnd = cut < 0 ? t.length : b + cut;
    const seg = t.slice(segA, segEnd);
    const result = (status, reason, from, to) => ({ status, reason, from: from === undefined ? a : from, to: to === undefined ? b : to });

    // Exclusion: "no blog", "we don't need a login"
    const negs = [...before.slice(segA).matchAll(globalise(L.NEGATION))];
    if (negs.length) {
      const n = negs[negs.length - 1];
      const gap = before.slice(segA + n.index + n[0].length);
      if (gap.trim().split(/\s+/).length <= 7 && !/\b(?:because|so|until|unless|but|just)\b/.test(gap)) return result('excluded', '', segA + n.index, b);
    }
    // "no blog, shop or login": cannot tell whether "no" still applies
    const priorNeg = [...before.slice(0, segA).matchAll(globalise(L.NEGATION))].pop();
    if (priorNeg) {
      const gap = before.slice(priorNeg.index + priorNeg[0].length);
      if (!/\b(?:need|want|but|just|only|have|include|add|should|with|must|is|are|will)\b/.test(gap.replace(/^\s*(?:need|want|include|have|add)\b/, '')) && /\b(?:or|nor)\b/.test(t.slice(priorNeg.index))) {
        return result('unclear', 'It follows a “no”, so it may be something to leave out.', priorNeg.index, b);
      }
    }
    // Hedge earlier in the sentence keeps applying until a firm verb or "but"
    const h = [...before.matchAll(globalise(L.HEDGE))].pop();
    if (h && !/\b(?:need|must|definitely|require)\b|;| but /.test(before.slice(h.index + h[0].length))) return result('unclear', 'The wording leaves it open.', h.index, b);
    const h2 = globalise(L.HEDGE).exec(t.slice(b, segEnd));
    if (h2) return result('unclear', 'The wording leaves it open.', a, b + h2.index + h2[0].length);
    const later = globalise(L.LATER).exec(seg);
    if (later) return result('unclear', 'It may belong to a later stage, not this project.', Math.min(a, segA + later.index), Math.max(b, segA + later.index + later[0].length));
    // "WordPress or Shopify"
    const orAfter = /^\s+or\s+(?:an? |the )?[\w-]+/.exec(after);
    if (orAfter && !/^\s+or (?:so|more|less)/.test(after)) return result('unclear', 'It is one of two options, and the choice is not made.', a, b + orAfter[0].length);
    const orBefore = /[\w-]+ or (?:an? |the )?$/.exec(before);
    if (orBefore) return result('unclear', 'It is one of two options, and the choice is not made.', orBefore.index, b);
    // Questions, except polite requests ("can you add a blog?")
    if (/\?\W*$/.test(t) && !/\b(?:can|could|would|will) (?:you|u|ya)\b/.test(t)) return result('unclear', 'It is asked as a question, not stated.', a, b);
    if (/^\s*(?:(?:right )?now\b(?! (?:need|want))|today\b|at the moment\b|currently\b|(?:keeps?|is|are) (?:failing|broken|crashing|breaking|slow|not working|down)\b)/.test(after)) return result('existing', 'It describes how things are today, not clearly part of this project.', a, b);
    if (L.EXISTING.test(before.slice(segA)) && !L.REQUEST.test(before.slice(segA))) return result('existing', 'It describes something that exists today, not clearly part of this project.', a, b);
    return result('confirmed', '');
  }

  function analyse(input) {
    const original = String(input == null ? '' : input).slice(0, MAX_CHARS);
    const text = normalise(original);
    const low = text.toLowerCase();
    const sentences = splitSentences(text);
    let theSite = null;
    const findings = [];
    let taken = [];            // spans already claimed by a specific match
    let heading = '';

    const overlaps = (a, b) => taken.some(x => a < x[1] && b > x[0]);
    const claim = (a, b) => taken.push([a, b]);
    function add(f) {
      while (f.end > f.start && /[\s,;:]/.test(text[f.end - 1])) f.end--;
      while (f.start < f.end && /[\s,;:]/.test(text[f.start])) f.start++;
      f.quote = original.slice(f.start, f.end);
      const dup = findings.find(x => x.topic === f.topic && x.label === f.label && x.status === f.status && x.quote.toLowerCase() === f.quote.toLowerCase());
      if (!dup) findings.push(f);
      return dup || f;
    }
    /* Record a match, letting its wording decide between Confirmed and Unclear. */
    function addWithStance(s, m, base) {
      const a = m.index, b = a + m[0].length;
      let st = base.force || stance(s, a, b);
      const approx = /^\d/.test(m[0]) && APPROX_BEFORE.exec(s.low.slice(0, a));
      if (approx && st.status === 'confirmed') st = { status: 'unclear', reason: 'The number is approximate.', from: a - approx[0].length, to: b };   // "about 40 products" is not 40
      const f = Object.assign({ start: s.start + st.from, end: s.start + st.to, reason: st.reason, item: original.slice(s.start + a, s.start + b) }, base);
      delete f.force;
      if (!f.value) f.value = cap(f.item);
      if (st.status === 'excluded') Object.assign(f, { status: 'confirmed', topic: 'exclusions', label: 'Not included', excluded: base.label, value: cap(original.slice(f.start, f.end)), reason: '' });
      else f.status = st.status === 'confirmed' ? 'confirmed' : 'unclear';
      claim(s.start + a, s.start + b);
      return add(f);
    }

    for (const s of sentences) s.low = s.text.toLowerCase();

    /* ---------- pass 1: specific patterns ---------- */
    for (const s of sentences) {
      const t = s.low;
      if (/:$/.test(t)) heading = /pages?/.test(t) ? 'pages' : /feature|need|includ|require|want/.test(t) ? 'list' : '';
      else if (!s.bullet && !(heading && t.split(/\s+/).length <= 4)) heading = '';
      s.heading = /:$/.test(t) ? '' : heading;

      // URLs first, so words inside addresses are never read as requirements
      for (const m of t.matchAll(/\b(?:https?:\/\/|www\.)[^\s,)]+|\b[a-z0-9-]+\.(?:com|org|net|co\.uk|in|io|co)\b(?:\/[^\s,)]*)?/g)) {
        if (/^next\.js|^node\.js/.test(m[0])) continue;
        claim(s.start + m.index, s.start + m.index + m[0].length);
        const own = /\b(?:our|my) (?:current |existing |old )?(?:site|website|page|domain)\b/.test(t);
        add({ topic: own ? 'existing' : 'reference', label: own ? 'Existing site' : 'Example site', status: own ? 'confirmed' : 'unclear', reason: own ? '' : 'It does not say what to copy from it: look, layout or features.', start: s.start + m.index, end: s.start + m.index + m[0].length });
      }

      keeps(s);
      responsibilities(s);
      dates(s);
      money(s);
      pages(s);
      people(s);

      // Deliverables
      for (const [label, type, re] of L.DELIVERABLES) {
        for (const m of t.matchAll(globalise(re))) {
          const a = s.start + m.index, b = a + m[0].length;
          if (overlaps(a, b)) continue;
          const lead = new RegExp('(?:' + NUM + '|an?|one)\\s+(?:[\\w-]+\\s+){0,2}$').exec(t.slice(0, m.index));
          const count = lead && new RegExp('^' + NUM + '\\b').exec(lead[0]);
          const before = t.slice(0, m.index);
          const owned = /\b(?:my|our|the|your|their|this) (?:(?:current|existing|old|own|company|business|previous|wordpress|shopify|wix|squarespace|webflow) )*$/.exec(before);
          const change = /\b(?:redesign|redo|rebuild|refresh|revamp|update|replace)\b/.test(before);
          if (label === 'Logo' && (owned || /\b(?:have|send|provide|use|with|the) (?:an? |the |our )?$/.test(before)) && !change) continue;
          if (owned && !change) {
            claim(a, b); taken[taken.length - 1][2] = 'context';
            if (type === 'web' && !theSite) theSite = { start: a - owned[0].length, end: b };
            if (type === 'web' && /\b(?:my|our) /.test(owned[0])) add({ topic: 'existingSite', label: 'Existing ' + label.toLowerCase(), status: 'unclear', reason: 'It could mean a new one or changes to the one that exists.', start: a - owned[0].length, end: b, type });
            continue;
          }
          if (/\b(?:upload|watch|view|see|share|play|post|stream|browse)(?:ing)? (?:(?:the|their|our|a|all|short) )?(?:[\w-]+(?:,| and|, and) )*$/.test(before) && ['Video', 'Articles', 'Blog posts'].includes(label)) continue;   // "watch videos" is what people do, not a video to make
          if (/^(?:for|on|to) /.test(t.slice(m.index - 4, m.index)) && findings.some(f => f.topic === 'deliverable')) { claim(a, b); continue; }
          const verb = change && /\b(?:redesign|redo|rebuild|refresh|revamp|update|replace)\b[^,;]*$/.exec(before);
          const m2 = verb ? { index: verb.index, 0: t.slice(verb.index, m.index + m[0].length) }
            : count ? { index: lead.index, 0: t.slice(lead.index, m.index + m[0].length) } : m;
          const value = verb || count ? cap(original.slice(s.start + m2.index, b)) : '';
          if (findings.some(f => f.topic === 'deliverable' && f.label === label && f.status === 'confirmed')) { claim(a, b); continue; }
          addWithStance(s, m2, { topic: 'deliverable', label, value, type });
        }
      }
      // Features and constraints
      const lexical = [...L.FEATURES.map(x => ['features', ...x]), ...L.CONSTRAINTS.map(x => ['constraints', ...x])];
      for (const [topic, label, re, tag] of lexical) {
        for (const m of t.matchAll(globalise(re))) {
          const a = s.start + m.index, b = a + m[0].length;
          if (overlaps(a, b)) continue;
          if (findings.some(f => f.topic === topic && f.label === label && f.status === 'confirmed') && label !== 'Platform' && /confirmed|existing/.test(stance(s, m.index, m.index + m[0].length).status)) { claim(a, b); continue; }
          const f = { topic, label, tag };
          if (tag === 'hosting') {
            f.topic = 'hosting';
            const have = /\b(?:have|got|own|bought)\b[^,;]*$/.exec(t.slice(0, m.index));
            if (have) {
              const neg = /\b(?:don't|do not|haven't|no)\b[^,;]*$/.exec(t.slice(0, m.index));
              const from = neg ? neg.index : have.index;
              f.force = { status: neg ? 'unclear' : 'confirmed', reason: neg ? 'It is not there yet, and nobody is named to arrange it.' : '', from, to: m.index + m[0].length };
              f.value = cap(original.slice(s.start + from, b));
            }
          }
          if (label === 'Platform') { f.topic = 'platform'; f.value = original.slice(a, b); }
          if (tag === 'style' || label === 'Language') f.value = original.slice(a, b);
          if (tag === 'style') f.topic = 'style';
          const made = addWithStance(s, m, f);
          if (made.topic === 'features' && made.status === 'confirmed') keepDetail(s, m, made);
        }
      }
    }

    if (theSite && !findings.some(f => f.topic === 'deliverable' || f.topic === 'existingSite')) add(Object.assign({ topic: 'existingSite', label: 'Website', status: 'unclear', reason: 'It does not say whether this is a new site or one that exists.', type: 'web' }, theSite));

    /* ---------- pass 2: vague words ---------- */
    for (const s of sentences) {
      const spans = [];
      for (const [group, re, why] of L.VAGUE) {
        for (const m of s.low.matchAll(globalise(re))) {
          const a = s.start + m.index, b = a + m[0].length;
          if (spans.some(x => a < x[1] && b > x[0])) continue;
          if (taken.some(x => a >= x[0] && b <= x[1] && x[2] === 'hard')) continue;
          if (m[0] === 'small' && s.client && a >= s.client[0] && b <= s.client[1]) continue;   // "a small bakery" is not project scope
          spans.push([a, b]);
          if (/\b(?:not|no|nothing)(?: \w+)? $/.test(s.low.slice(0, m.index)) && group === 'deadline') {
            add({ topic: 'deadline', label: 'Timing', status: 'unclear', reason: 'It says what is not needed, but gives no date.', start: s.start + s.low.slice(0, m.index).search(/(?:not|no|nothing)(?: \w+)? $/), end: b, vague: true });
            continue;
          }
          add({ topic: group, label: { deadline: 'Timing', style: 'Look and feel', ease: 'Ease of use', scope: 'Scope', budget: 'Cost', performance: 'Speed', quality: 'Quality' }[group], status: 'unclear', reason: why, start: a, end: b, vague: true });
        }
      }
      s.vagueSpans = spans;
      const rush = /\b(?:no|not in a|there's no) (?:rush|hurry)\b/.exec(s.low);
      if (rush && !spans.length) add({ topic: 'deadline', label: 'Timing', status: 'unclear', reason: 'It says what is not needed, but gives no date.', start: s.start + rush.index, end: s.start + rush.index + rush[0].length, vague: true });
    }

    /* ---------- pass 3: stated requirements the vocabulary does not know ---------- */
    const unused = [];
    const polite = s => COURTESY.test(s.text) || (s === sentences[sentences.length - 1] && sentences.length > 1 && SIGNATURE.test(s.text));
    for (const s of sentences) {
      const cue = L.REQUEST.exec(s.low);
      const isList = s.bullet || !!s.heading;
      const clauses = [];
      const re = /[,;]\s*(?:and\s+)?|\s+[+&]\s+|\s+(?:and|plus|but|where)\s+/g;
      let from = 0, m;
      while ((m = re.exec(s.text))) { clauses.push([from, m.index]); from = m.index + m[0].length; }
      clauses.push([from, s.text.length]);
      const hits = () => findings.some(f => f.start < s.end && f.end > s.start);
      const optional = /^(?:nice to have|optional(?:ly)?|ideally|bonus|(?:maybe|perhaps|possibly) (?:an?|some|also|add|with|even))\b/.test(s.low);
      if ((cue || isList || optional) && !/:$/.test(s.low) && !(polite(s) && !isList)) {
        for (const [a, b] of clauses) {
          if (!isList && cue && b <= cue.index) continue;
          const abs = [s.start + a, s.start + b];
          if (findings.some(f => !f.vague && f.topic !== 'existingSite' && f.start < abs[1] && f.end > abs[0])) continue;
          if (taken.some(x => x[2] !== 'context' && x[0] < abs[1] && x[1] > abs[0])) continue;
          let body = s.low.slice(a, b);
          const vagueHere = s.vagueSpans.filter(x => x[0] < abs[1] && x[1] > abs[0]);
          for (const v of vagueHere) body = body.replace(text.slice(v[0], v[1]).toLowerCase(), ' ');
          const words = body.replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(w => w && !STOPWORDS.has(w.replace(/'/g, '')));
          if (words.length < (vagueHere.length ? 2 : isList || L.REQUEST.test(s.low.slice(a, b)) ? 1 : 2)) continue;
          const end = s.text.slice(a, b).replace(/[.!?\s]+$/, '').length;
          const st = stance(s, a, a + end);
          const own = L.HEDGE.test(s.low.slice(a, b));
          const neg = L.NEGATION.test(s.low.slice(a, b));
          const f = { topic: 'other', label: 'Stated requirement', start: abs[0], end: abs[0] + end };
          if (own || st.status === 'unclear' || st.status === 'existing') Object.assign(f, { status: 'unclear', reason: st.reason || 'The wording leaves it open.' });
          else if (vagueHere.length) Object.assign(f, { status: 'unclear', reason: 'It depends on ' + quoteList(vagueHere.map(v => original.slice(v[0], v[1]))) + ', which is open to interpretation.' });
          else Object.assign(f, { status: 'confirmed', topic: neg ? 'exclusions' : 'other', label: neg ? 'Stated limit' : 'Stated requirement', reason: '' });
          f.value = cap(original.slice(f.start, f.end));
          add(f);
        }
      }
      if (!polite(s) && !/[?:]\W*$/.test(s.low)) flow(s, clauses);
      if (!hits() && !polite(s) && !/:$/.test(s.text)) unused.push({ start: s.start, end: s.end, quote: original.slice(s.start, s.end) });
    }

    /* "class booking" or "booking form that emails the manager": keep the detail around the keyword,
       unless that detail is itself vague or hedged. */
    function keepDetail(s, m, f) {
      let a = m.index, b = m.index + m[0].length;
      if ((s.bullet || s.heading) && !/[,;]/.test(s.text) && s.text.split(/\s+/).length <= 10) { a = 0; b = s.text.length; }
      else {
        const tail = /^ (?:that|which|where|so|for|with|showing|linked) (?:(?! and | but )[^,.;!?\n]){2,80}/.exec(s.low.slice(b));
        if (tail) b += tail[0].length;
      }
      const words = s.low.slice(a, b);
      if (L.HEDGE.test(words) || L.VAGUE.some(v => v[1].test(words))) return;
      f.start = s.start + a;
      f.end = s.start + b - (/[.!?]+$/.exec(words) || [''])[0].length;
      f.quote = original.slice(f.start, f.end);
      f.value = cap(f.quote);
    }

    /* "Employees apply for leave, managers approve": who does what. With "can" or "will" it is a request.
       In the plain present it could just as well describe today, so the client is asked. */
    function flow(s, clauses) {
      const lead = '^(?:(?:and|then|so) )*(?:maybe |perhaps )?';
      const actor = new RegExp(lead + "(?:(?:the|our|each|every|all) )?(?:(?!(?:our|my|the|when|if|because|some|most|many|other|no)\\b)[\\w-]+ )?" + L.ACTORS + ' (?:(will|can|should|must|may)(?: also| then)?(?: be able to)? |(?:then|also|first|usually|always|often) )?' + L.ACTIONS + '(?:s|es)?\\b');
      const system = new RegExp(lead + L.SYSTEM + ' (?:(will|can|should|must|may)(?: also| then)? |(?:then|also) )?' + L.SYSTEM_ACTIONS + '\\b');
      const free = ([a, b]) => b > a && !findings.some(f => !f.vague && f.topic !== 'existingSite' && f.start < s.start + b && f.end > s.start + a) && !taken.some(x => x[2] !== 'context' && x[0] < s.start + b && x[1] > s.start + a);
      for (let i = 0; i < clauses.length; i++) {
        const from = clauses[i][0], hit = actor.exec(s.low.slice(...clauses[i])) || system.exec(s.low.slice(...clauses[i]));
        if (!hit || !free(clauses[i])) continue;
        while (i + 1 < clauses.length && free(clauses[i + 1])) i++;                       // "..., managers approve" belongs with it
        const end = from + s.text.slice(from, clauses[i][1]).replace(/[.!\s]+$/, '').length, said = s.low.slice(from, end);
        const vague = s.vagueSpans.filter(x => x[0] < s.start + end && x[1] > s.start + from);
        const st = stance(s, from, end);
        const today = /\b(?:now|today|currently|at the moment|on paper|by hand|manually|by phone|over the phone|(?:in|on|with|using) (?:a |an )?(?:excel|spreadsheets?|whatsapp))\b/.test(said);
        const f = { topic: 'other', label: 'Who does what', start: s.start + from, end: s.start + end, status: 'unclear' };
        if (L.HEDGE.test(said) || hit[1] === 'may') f.reason = 'The wording leaves it open.';
        else if (today || st.status === 'existing') Object.assign(f, { reason: 'It describes how things are today, not clearly part of this project.', flow: true });
        else if (st.status === 'unclear') f.reason = st.reason;
        else if (vague.length) f.reason = 'It depends on ' + quoteList(vague.map(v => original.slice(v[0], v[1]))) + ', which is open to interpretation.';
        else if (!hit[1]) Object.assign(f, { reason: 'It says what happens, but not whether this project must do it.', flow: true });
        else Object.assign(f, { status: 'confirmed', reason: '' });
        f.value = cap(original.slice(f.start, f.end));
        add(f);
      }
    }

    /* ---------- extractors that need more than one word ---------- */
    /* "Keep the logo as is", "don't change the phone number": something that must stay as it is. */
    function keeps(s) {
      const what = "(?:(?! but | and (?:we|i|you|please|add|make)\\b)[^.,;!?\\n]){1,60}?";
      const same = "(?:as (?:it|they) (?:is|are)(?: now| today)?|as[- ]is|the same|unchanged|untouched|alone)";
      const forms = [
        new RegExp("\\b(?:keep|leave|retain) " + what + " " + same + "\\b", 'g'),
        new RegExp("\\b(?:everything else|the rest|(?:the|our|my) " + what + ") (?:should|must|has to|have to|needs? to|will|can) (?:stay|remain|be kept|be left) (?:exactly )?" + same + "(?=\\W|$)", 'g'),
        new RegExp("\\b(?:do not|don't|never|please don't) (?:change|touch|alter|modify) (?:the|our|my|any|anything|this|that) ?(?:(?! but )[^.,;!?\\n]){0,60}", 'g'),
        new RegExp("(?:^|[,;] |\\b(?:please|and|must|should|to) )(?:keep|retain) (?:the|our|my) (?:existing |current |old |same )?(?:logo|brand(?:ing)?|colou?rs?|fonts?|name|domain(?: name)?|phone number|address|url|menu|layout|header|footer|photos?|content|text|pages?|blog|gallery)\\b(?= *(?:[.,;!]|$| and | but ))", 'g')
      ];
      for (const re of forms) for (const m of s.low.matchAll(re)) {
        const skip = /^(?:[,;] |(?:please|and|must|should|to) )(?=keep|retain)/.exec(m[0]);
        const from = m.index + (skip ? skip[0].length : 0), a = s.start + from, b = s.start + m.index + m[0].length;
        if (overlaps(a, b) || L.VAGUE.some(v => v[1].test(s.low.slice(from, m.index + m[0].length)))) continue;
        const st = stance(s, from, m.index + m[0].length), open = st.status === 'unclear';
        if (st.status === 'excluded') continue;
        const f = add({ topic: 'other', label: 'Keep as it is', status: open ? 'unclear' : 'confirmed', reason: open ? st.reason : '', start: open ? s.start + st.from : a, end: open ? s.start + st.to : b });
        f.value = cap(f.quote);
        claim(a, b);                                       // here, even when the same words came up before
      }
    }

    function responsibilities(s) {
      const t = s.low;
      const kinds = q => [
        /\b(?:text|copy|content|wording|words|descriptions?|articles?|script)\b/.test(q) && 'copy',
        /\b(?:photos?|photography|images?|pictures?|pics|content)\b/.test(q) && 'images',
        /\b(?:logo|brand|colou?rs|fonts)\b/.test(q) && 'style'
      ].filter(Boolean);
      const verbs = 'provide|send|supply|write|give|share|prepare|take|handle|upload|email|source|arrange|pay(?! ?(?:you |up to |about |around |max |rs|inr)?[\\d£$€₹])|cover|host|maintain|look after';
      const run = (re, label, status, reason) => {
        for (const m of t.matchAll(re)) {
          const a = s.start + m.index, b = a + m[0].length;
          if (overlaps(a, b)) continue;
          let st = { status, reason, from: m.index, to: m.index + m[0].length };
          if (status === 'confirmed') {
            const hedge = L.HEDGE.exec(m[0]) || L.HEDGE.exec(t.slice(0, m.index));
            if (hedge) st = { status: 'unclear', reason: 'The wording leaves it open.', from: Math.min(m.index, t.search(L.HEDGE)), to: m.index + m[0].length };
            else if (/\?\W*$/.test(t) && !/\b(?:can|could|would|will) (?:you|u|ya)\b/.test(t)) st = { status: 'unclear', reason: 'It is asked as a question, not stated.', from: m.index, to: m.index + m[0].length };
          }
          const covers = kinds(m[0]);
          const f = add({ topic: 'responsibilities', label, status: st.status, reason: st.reason, covers, start: s.start + st.from, end: s.start + st.to });
          f.value = cap(f.quote);
          // Only claim the material words, so features and dates nearby are still read.
          for (const w of t.matchAll(/\b(?:logos?|photos?|images?|pictures?|text|copy|content|articles?|videos?)\b/g)) {
            if (w.index >= m.index && w.index < m.index + m[0].length) claim(s.start + w.index, s.start + w.index + w[0].length);
          }
          s.resp = { from: m.index, to: m.index + m[0].length, client: label.startsWith('Client') };
        }
      };
      const material = '(?:logos?|photos?|images?|pictures?|pics|text|copy|content|wording|brand (?:colou?rs|guidelines)|descriptions?|script)';
      run(new RegExp("\\b(?:i|we|the client|(?:my|our) (?:\\w+ )?\\w+)(?:'ll| will| can| shall| am going to| are going to) (?:also |then )?(?:" + verbs + ")\\b(?:(?! but | you(?:'ll| will| can| should| need| must) )[^.;?!\\n])*", 'g'), 'Client will do', 'confirmed', '');
      run(new RegExp("\\b(?:(?:i|we)(?:'ve got| have| already have|'ve already got)|(?:my|our) \\w+ (?:already )?has) (?:(?!\\b(?:no|not|to)\\b)[^.;,?!]){0,40}?\\b" + material + "\\b(?:(?:,| and|,? and) (?:the |our |some )?" + material + ')*(?: ready)?', 'g'), 'Client already has', 'confirmed', '');
      run(new RegExp("\\b(?:i'm|i am|we're|we are|(?:my|our) \\w+(?: \\w+)? is) (?:doing|taking|writing|providing|supplying|sending|handling|sorting|arranging) (?:(?! but )[^.;?!\\n])*", 'g'), 'Client will do', 'confirmed', '');
      run(new RegExp('\\b(?:the |our |all )?' + material + ' (?:is|are) (?:already |all )?(?:written|ready|done|finished)\\b', 'g'), 'Client already has', 'confirmed', '');
      run(new RegExp("\\b(?:i|we)? ?(?:don't|do not|haven't) (?:have|got)(?:(?! but )[^.;,?!]){0,30}?\\b" + material + '\\b', 'g'), 'Material not available', 'unclear', 'Nobody is named to supply it.');
      run(new RegExp("\\b(?:you(?:'ll| will|'d| would| should| must| can)?(?: need to| have to)?|(?:please|can you|could you)(?: also)?) (?:" + verbs + ")\\b(?:(?! but | we'll | i'll )[^.;?!,\\n])*", 'g'), 'Asked of the builder', 'confirmed', '');
      run(new RegExp('\\b' + material + '(?:(?:,| and) ' + material + ')* (?:will be|to be|is to be|can be) (?:provided|sent|supplied|written|shared)(?: by (?:us|me|the client|you)\\b)?(?: (?:by|before|on) (?:the )?(?:\\d{1,2}(?:st|nd|rd|th)?(?: of)? ' + MONTH + '|' + MONTH + ' \\d{1,2}(?:st|nd|rd|th)?)\\b(?:,? 20\\d\\d)?)?', 'g'), 'Content', 'unclear', 'It does not say who will do this.');
      const last = findings[findings.length - 1];
      if (last && last.label === 'Content' && / by (?:us|me|the client|you)\b/i.test(last.quote)) Object.assign(last, { status: 'confirmed', reason: '', label: / by you\b/i.test(last.quote) ? 'Asked of the builder' : 'Client will do' });
    }

    function dates(s) {
      const t = s.low;
      const hard = [
        new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?(?: of)? ' + MONTH + '\\b,?(?: 20\\d\\d\\b)?', 'g'),
        new RegExp('\\b' + MONTH + ' \\d{1,2}(?:st|nd|rd|th)?\\b(?:,? 20\\d\\d\\b)?', 'g'),
        /\b20\d\d-\d{2}-\d{2}\b/g,
        /\b\d{1,2}[\/.]\d{1,2}[\/.](?:20)?\d\d\b/g
      ];
      const soft = [
        new RegExp('\\b(?:(?:by|before|on|until|this|next|coming) )+' + DAY + '\\b', 'g'),
        /\b(?:(?:by|before|at|in|the) )*(?:(?:the )?(?:end|middle|start|beginning) of (?:the |this |next )?(?:week|month|year|quarter|\w+)|(?:this|next) (?:week|month|year|weekend|summer|winter|spring|autumn|fall)|tomorrow|tonight|today|christmas|diwali|easter|new year|ugadi|eid|holi|pongal|onam|dussehra|dasara|navratri|sankranti|ramadan|ganesh chaturthi|raksha bandhan|(?:the )?wedding season)\b/g,
        new RegExp('\\b(?:in|within|over)(?: the next)? (?:about |around )?' + NUM + '(?:\\s*(?:-|to|or)\\s*' + NUM + ')?[ -](?:days?|weeks?|months?)\\b', 'g'),
        new RegExp('^' + NUM + ' (?:days?|weeks?|months?)(?= ?(?:only|max)?[.!]?$)', 'g'),
        new RegExp('\\b' + NUM + '[ -](?:days?|weeks?|months?)(?: (?:deadline|turnaround|max(?:imum)?))', 'g'),
        new RegExp('\\b(?:by|before|in|mid|early|late)[ -](?:early |late |mid-? ?)?' + MONTH + '\\b(?: 20\\d\\d)?(?! \\d)', 'g')
      ];
      const cue = /\b(?:by|before|deadline|due|launch|live|deliver(?:ed|y)?|finish(?:ed)?|ready|complete(?:d)?|done|until|no later than|need (?:it|this|everything)|start)\b/;
      const each = (list, fn) => { for (const re of list) for (const m of t.matchAll(re)) { const a = s.start + m.index, b = a + m[0].length; if (!overlaps(a, b)) fn(m, a, b); } };
      const role = (m) => {
        if (s.resp && s.resp.client && m.index >= s.resp.from && m.index < s.resp.to + 2) return 'handover';
        if (/\b(?:content|text|copy|photos?|images?|pictures?|logo)\b[^,;]*$/.test(t.slice(0, m.index)) && !/\b(?:site|website|app|launch|live|everything)\b/.test(t.slice(0, m.index).replace(/\bfor the .*?(?:site|website|app)\b/, ''))) return 'material';
        const near = t.slice(Math.max(0, m.index - 45), m.index + m[0].length + 30);
        if (/\b(?:start(?:ing|s)?|begin(?:ning)?|kick ?off)\b[^,;]{0,20}$/.test(t.slice(0, m.index))) return 'start';
        if (/\b(?:opens?|opening|event|party|wedding|conference|exam|festival|sale|exhibition) (?:day |night )?(?:is|are|on|starts?|happens)?\s*(?:on )?(?:the )?$/.test(t.slice(0, m.index))) return 'event';
        if (/\b(?:approve|sign (?:it )?off|review|meet(?:ing)?|call)\b[^,;]*$/.test(t.slice(0, m.index))) return 'event';
        return cue.test(near) || /^(?:by|before)/.test(m[0]) ? 'deadline' : 'event';
      };
      each(hard, (m, a, b) => {
        claim(a, b); taken[taken.length - 1][2] = 'hard';
        const r = role(m);
        if (/^may \d/.test(m[0]) && text[a] === 'm' && !/\b(?:by|before|on|until) $/.test(t.slice(0, m.index))) { taken.pop(); return; }   // the verb "may"
        const numeric = /^(\d{1,2})[\/.](\d{1,2})[\/.]/.exec(m[0]);
        const value = original.slice(a, b);
        if (r === 'handover') return;                       // already quoted in the responsibility
        if (r === 'material') {                             // "content will come from our office by 10 January" is not the launch date
          if (s.resp) return;
          const from = t.search(/\b(?:the )?(?:content|text|copy|photos?|images?|pictures?|logo)\b/), what = t.slice(from, m.index);
          const hedged = L.HEDGE.test(t.slice(0, m.index));
          const f = add({ topic: 'responsibilities', label: 'Content due', status: hedged ? 'unclear' : 'confirmed', reason: hedged ? 'The wording leaves it open.' : '', covers: [/\b(?:content|text|copy)\b/.test(what) && 'copy', /\b(?:photos?|images?|pictures?)\b/.test(what) && 'images', /\blogo\b/.test(what) && 'style'].filter(Boolean), start: s.start + from, end: b });
          f.value = cap(f.quote);
          return;
        }
        if (numeric && Number(numeric[1]) <= 12 && Number(numeric[2]) <= 12 && numeric[1] !== numeric[2]) {
          add({ topic: 'deadline', label: 'Date', status: 'unclear', reason: 'The day and month could be either way round.', start: a, end: b, date: value });
        } else if (r === 'event') {
          add({ topic: 'deadline', label: 'Date', status: 'unclear', reason: 'A date is mentioned, but it is not clearly the delivery date.', start: a, end: b, date: value });
        } else {
          const st = stance(s, m.index, m.index + m[0].length);
          const approx = APPROX_BEFORE.exec(t.slice(0, m.index));
          const open = st.status !== 'confirmed' || approx;
          const f = { topic: r === 'start' ? 'start' : 'deadline', label: r === 'start' ? 'Start date' : 'Deadline', status: open ? 'unclear' : 'confirmed', reason: open ? (approx ? 'The date is approximate.' : st.reason || 'The wording leaves it open.') : '', value, date: value };
          const lead = /\b(?:by|before|deadline(?: is)?|due(?: on| by)?|no later than|on)(?: the)? $/.exec(t.slice(0, m.index));
          f.start = open && st.from < m.index ? s.start + st.from : approx ? a - approx[0].length : lead ? a - lead[0].length : a;
          f.end = Math.max(b, open ? s.start + st.to : b);
          if (!/20\d\d|[\/.]\d\d$/.test(m[0])) f.note = 'No year is stated.';
          add(f);
        }
      });
      each(soft, (m, a, b) => {
        if (s.resp && s.resp.client && role(m) === 'handover') { claim(a, b); return; }
        claim(a, b);
        if (role(m) === 'event' && !/^(?:in|within|over) |^\w+ (?:days?|weeks?|months?)$/.test(m[0]) && !L.REQUEST.test(t)) return;
        add({ topic: 'deadline', label: 'Timing', status: 'unclear', reason: 'The exact calendar date is not stated.', start: a, end: b, vague: true });
      });
    }

    function money(s) {
      const t = s.low;
      const amount = '(?:(?:\\$|£|€|₹|rs\\.? ?|inr ?|usd ?|gbp ?|eur ?)\\d[\\d,]*(?:\\.\\d+)?(?: ?(?:k|lakhs?|crores?)\\b)?|\\b\\d[\\d,]*(?:\\.\\d+)? ?(?:k|lakhs?)?(?: ?(?:dollars|pounds|euros|rupees|usd|gbp|eur|inr)\\b|/-)|\\b\\d[\\d,]*(?:\\.\\d+)? ?(?:k|lakhs?|crores?)\\b|(?<=\\bbudget(?: is| of|:)? )\\d[\\d,]*k?\\b)';
      const re = new RegExp(amount + '(?:\\s*(?:-|to|and)\\s*(?:' + amount + '|\\d[\\d,]*k?))?', 'g');
      for (const m of t.matchAll(re)) {
        const a = s.start + m.index, b = a + m[0].length;
        claim(a, b); taken[taken.length - 1][2] = 'hard';
        const isBudget = /\b(?:budget|spend|(?:can|will|could) pay|pay you|afford|go (?:over|above)|quote|exceed|cost(?:s|ing)? (?:up to|under|around|no more)|price for (?:this|the)|maximum|max)\b/.test(t);
        const approx = APPROX_BEFORE.exec(t.slice(0, m.index));
        const limit = approx && /up to|under|less than|more than/.test(approx[0]);
        const st = stance(s, m.index, m.index + m[0].length);
        const ceiling = /\b(?:can't|cannot|can not|don't want to|do not want to|must not|not) (?:go (?:over|above)|spend (?:over|more than)|exceed) $/.exec(t.slice(0, m.index));
        const from = ceiling ? ceiling.index : approx ? m.index - approx[0].length : m.index;
        if (!isBudget) add({ topic: 'budget', label: 'Amount', status: 'unclear', reason: 'An amount is mentioned, but it is not clearly the project budget.', start: a, end: b });
        else if (!/[$£€₹]|rs|inr|usd|gbp|eur|dollars|pounds|rupees/.test(m[0])) add({ topic: 'budget', label: 'Budget', status: 'unclear', reason: 'The currency is not stated.', start: s.start + from, end: b });
        else if ((approx && !limit) || st.status === 'unclear') add({ topic: 'budget', label: 'Budget', status: 'unclear', reason: approx ? 'The amount is approximate.' : st.reason, start: s.start + Math.min(from, st.from), end: s.start + Math.max(st.to, m.index + m[0].length) });
        else { const f = add({ topic: 'budget', label: 'Budget', status: 'confirmed', reason: '', start: s.start + from, end: b }); f.value = cap(f.quote); }
      }
    }

    function pages(s) {
      const t = s.low;
      const count = new RegExp('\\b(' + NUM + ')(?:\\s*(-|to|or)\\s*(' + NUM + '))?[ -]?(?:(?!landing|web)[a-z]+ )?pages?\\b(?:[ -](?:web ?site|site))?', 'g');
      for (const m of t.matchAll(count)) {
        const a = s.start + m.index, b = a + m[0].length;
        if (overlaps(a, b)) continue;
        const nounEnd = m.index + m[0].search(/pages?/) + /pages?/.exec(m[0])[0].length;
        const mm = { index: m.index, 0: t.slice(m.index, nounEnd) };
        const approx = APPROX_BEFORE.exec(t.slice(0, m.index));
        const base = { topic: 'pages', label: 'Page count', value: m[3] ? cap(original.slice(a, s.start + nounEnd)) : toNumber(m[1]) + (toNumber(m[1]) === 1 ? ' page' : ' pages'), count: m[3] ? null : toNumber(m[1]) };
        if (m[3]) base.force = { status: 'unclear', reason: 'It is a range, not a number.', from: m.index, to: nounEnd };
        else if (approx) base.force = { status: 'unclear', reason: 'The number is approximate.', from: m.index - approx[0].length, to: nounEnd };
        addWithStance(s, mm, base);
      }
      const fuzzy = /\b(?:a few|a couple of|several|some|many|multiple|various)(?: \w+)? pages\b/.exec(t);
      if (fuzzy) { claim(s.start + fuzzy.index, s.start + fuzzy.index + fuzzy[0].length); add({ topic: 'pages', label: 'Page count', status: 'unclear', reason: 'No number or list of pages is given.', start: s.start + fuzzy.index, end: s.start + fuzzy.index + fuzzy[0].length }); }

      // Names listed after "pages:" / "pages (" / "pages including"
      const name = (from, to, examples) => {
        const raw = t.slice(from, to);
        const lead = /^\s*(?:and |an? |the )*/.exec(raw)[0].length;
        const body = raw.slice(lead).replace(/[\s.!?)]+$/, '').replace(/ pages?$/, '');
        if (!body || body.split(/\s+/).length > 4 || /^(?:etc|so on|more|maybe|perhaps)\b/.test(body)) return;
        const m = { index: from + lead, 0: body };
        const f = { topic: 'pages', label: 'Page', value: cap(original.slice(s.start + m.index, s.start + m.index + body.length)), named: true };
        if (examples) f.force = { status: 'unclear', reason: 'It is given as an example, not a full list.', from: m.index, to: m.index + body.length };
        const hedged = /^(.*?)\b(?:if possible|maybe|perhaps)\b/.exec(body);
        if (hedged) return;
        addWithStance(s, m, f);
      };
      const list = /\bpages?(?:(?: [\w-]+){0,2} (?:web ?site|site))?(?: (?:are|should be|will be|includes?|including|called|named|such as|like)|\s*[:(]| -)\s*/.exec(t);
      if (list) {
        const examples = /such as|like/.test(list[0]);
        let from = list.index + list[0].length;
        const stop = t.slice(from).search(/\)|;| with | plus | but |\. /);
        const end = stop < 0 ? t.length : from + stop;
        const sep = /,\s*(?:and |& )?| and | & /g;
        sep.lastIndex = from;
        let m;
        while ((m = sep.exec(t)) && m.index < end) { name(from, m.index, examples); from = m.index + m[0].length; }
        name(from, end, examples);
      } else if (s.heading === 'pages') {
        const sep = /,\s*(?:and |& )?/g; let from = 0, m;
        while ((m = sep.exec(t))) { name(from, m.index); from = m.index + m[0].length; }
        name(from, t.length);
      } else {
        // "home, about and contact pages" / "an about page"
        const known = '(?:home|about(?: us)?|contact(?: us)?|services?|products?|pricing|gallery|blog|faqs?|portfolio|menu|team|testimonials?|events?|news|careers|shop|booking|location)';
        const chain = /\b(?:[\w'-]+(?: us)?(?:, (?:and )?| and | & ))+[\w'-]+(?: us)? pages\b/.exec(t);
        if (chain && new RegExp('\\b' + known + '\\b').test(chain[0])) {
          for (const n of chain[0].replace(/ pages$/, '').matchAll(/\b(?!and\b)[\w'-]+(?: us)?/g)) name(chain.index + n.index, chain.index + n.index + n[0].length);
        }
        const re = new RegExp('\\b' + known + '(?:(?:,? and |, | & )(?:an? |the )?' + known + ')* pages?\\b', 'g');
        for (const m of t.matchAll(re)) {
          if (overlaps(s.start + m.index, s.start + m.index + m[0].length)) continue;
          for (const n of m[0].replace(/ pages?$/, '').matchAll(new RegExp('\\b' + known + '\\b', 'g'))) name(m.index + n.index, m.index + n.index + n[0].length);
        }
      }
    }

    function people(s) {
      const t = s.low;
      const simple = (re, topic, label) => {
        const m = re.exec(t);
        if (!m) return;
        const st = stance(s, m.index, m.index + m[0].length);
        if (st.status === 'excluded') return;
        if (topic === 'client') m[0] = m[0].replace(/ (?:looking|needing|wanting|trying|hoping|seeking)\b.*$/, '').replace(/(?: (?:and|or|but|that|which|who|to|with|by|in|on|at|for|so|my|our|we|i|i'd|we'd|like|it|need|needs|want|wants))+\s*$/, '');
        const f = add({ topic, label, status: st.status === 'confirmed' ? 'confirmed' : 'unclear', reason: st.reason, start: s.start + m.index, end: s.start + m.index + m[0].length });
        f.value = cap(f.quote);
        if (topic === 'done' || topic === 'approval') claim(s.start + m.index, s.start + m.index + m[0].length);
        if (topic === 'client') s.client = [f.start, f.end];
      };
      if (!findings.some(f => f.topic === 'client')) simple(/\b(?:(?:i|we) (?:run|own|have|are|manage)|we're|i'm) (?:an? )(?:(?!(?:website|site|app|logo|deadline|budget|few|new|current|domain|limited|small budget|tight|look|bit)\b)[\w'-]+ ?){1,5}(?=[ ,.;!?\n]|$)/, 'client', 'Who it is for');
      if (!findings.some(f => f.topic === 'client')) simple(/\bfor (?:my|our) (?:(?!(?:website|site|app|new)\b)[\w'-]+ ?){1,4}(?=[ ,.;!?\n]|$)/, 'client', 'Who it is for');
      simple(/\b(?:so (?:that )?(?:people|customers|clients|users|visitors|parents|students|members|guests|patients|we|they)\b|(?:the )?(?:main )?(?:goal|aim|purpose|point|idea) (?:is|of (?:it|this|the \w+) is)\b|target(?:ed)? (?:audience|at|users)|aimed at|mainly for|audience is|is for (?!my\b|our\b|the\b))[^.;!?\n]*/, 'purpose', 'Purpose and audience');
      simple(/\b(?:(?:it's |it is |consider(?:ed)? (?:it |this )?|we're |project is )?(?:done|finished|complete) (?:when|once|if)|definition of done|acceptance criteria|success (?:means|is|looks like))\b[^.;!?\n]*/, 'done', 'Definition of done');
      approvals(s);
      const rounds = new RegExp('\\b' + NUM + ' (?:rounds? of )?(?:revisions?|changes|amends|feedback rounds?|rounds? of (?:revisions?|changes|feedback))\\b');
      simple(rounds, 'approval', 'Revisions');
      simple(/\b(?:(?:monthly|ongoing) (?:support|maintenance|updates)|(?:support|maintenance|maintain it|look after it) (?:after|for|once)[^.;,!?\n]*)/, 'support', 'Support after launch');
      if (/\b(?:videos?|reels?|animations?|articles?|posts?|copy)\b/.test(low)) simple(new RegExp('\\b' + NUM + '[ -](?:seconds?|secs?|minutes?|mins?|words?)(?: long)?\\b'), 'length', 'Length');
      simple(/\b(?:png|svg|pdf|jpe?g|ai|eps|psd|a[3-6](?: size)?)\b(?:(?:,| and|,? and) (?:png|svg|pdf|jpe?g|ai|eps|psd|a[3-6])\b)*(?: (?:files?|format))?/, 'files', 'File formats');
      if (/\b(?:ios|iphone|android|web browser)\b/.test(t)) simple(/\b(?:ios|iphone|android|web browser)\b(?:(?: and|,|,? and| &) (?:the )?(?:ios|iphone|android|web browser))*/, 'platforms', 'Devices');
    }

    /* Who decides. Each person is a separate point, so two of them can be compared below. */
    function approvals(s) {
      const verb = '(?:will|has to|needs to|must|have to|need to) (?:approve|sign (?:it |this )?off|give (?:final )?approval)|(?:has|have|gets?) (?:the )?final (?:say|decision)|makes? the final decision';
      const who = '(?:i|we|(?:my|our|the) \\w+(?: \\w+)?|(?:(?:mr|mrs|ms|dr)\\.? )?\\w+)';
      const next = '(?:(?! but | and (?:(?:my|our|the) )?\\w+(?: \\w+)? (?:' + verb + '))[^.;,!?\\n])*';
      const re = new RegExp('\\b(?:' + who + ' (?:' + verb + ')|(?:my|our) \\w+ (?:approves|signs (?:it |this )?off)|(?:approved|signed off) by|final (?:approval|say|decision) (?:is|rests|lies|sits) with)\\b' + next, 'g');
      for (const m of s.low.matchAll(re)) {
        const lead = /^(?:but|and|then|so|that|because) /.exec(m[0]);
        let from = m.index + (lead ? lead[0].length : 0);
        const to = m.index + m[0].length, quote = s.low.slice(from, to);
        // "Managers must approve it" is a step in the client's process, not a sign-off on our work.
        if (new RegExp('^(?:the |our )?' + L.ACTORS + ' ').test(quote) && !/^(?:the |our )?[\w ]*?(?:manager|hr|lead|supervisor|owner|admin|administrator) /.test(quote) && !/\b(?:final|design|site|website|work|logo|brief)\b/.test(quote)) continue;
        const st = stance(s, from, to);
        if (st.status === 'excluded') continue;
        const pair = /(?:^|[,;:] |\bboth )((?:(?:my|our|the) \w+(?: \w+)?|\w+)) (?:and|&) $/.exec(s.low.slice(0, from));
        const joint = pair && (/^(?:my|our|the) /.test(pair[1]) || (/^[A-Z]/.test(s.text.slice(from - pair[1].length - 5).trim()) && !L.REQUEST.test(pair[1])));
        if (joint) from = from - / (?:and|&) $/.exec(s.low.slice(0, from))[0].length - pair[1].length;
        const f = add({ topic: 'approval', label: 'Approval', status: joint || st.status !== 'confirmed' ? 'unclear' : 'confirmed', reason: joint ? 'More than one person is named, so it is not clear who decides.' : st.reason, start: s.start + from, end: s.start + to });
        f.value = cap(f.quote);
        if (joint) f.clash = 'You wrote “' + f.quote + '”. If they disagree, who has the final say?';
        claim(s.start + from, s.start + to);
      }
    }
    /* The person in an approval point, as a set of words, or null for "she" or "they". */
    function approver(f) {
      const q = normalise(f.quote).toLowerCase(), by = /^(?:approved|signed off|final \w+ \w+) (?:by|with) (.+?)(?: (?:before|on|after|when|for|by|in|at)\b.*)?$/.exec(q);
      const name = by ? by[1] : (/^(.+?) (?:will|has|have|must|needs?|gets?|makes?|approves|signs)\b/.exec(q) || [])[1];
      const words = String(name || '').replace(/^we$/, 'i').split(/[^\p{L}\d]+/u).filter(w => w && !/^(?:my|our|the|mr|mrs|ms|dr)$/.test(w));
      return !words.length || /^(?:he|she|they|it|who|someone|somebody|that|this)$/.test(words[0]) ? null : words;
    }

    /* A day and month, with the year if there is one. "3/4/2027" is not guessed. */
    function day(text) {
      const t = text.toLowerCase(), month = m => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m.slice(0, 3)) / 3 + 1;
      let m;
      if ((m = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (' + MONTH + ')\\b,?(?: (20\\d\\d))?').exec(t))) return { d: +m[1], m: month(m[2]), y: +m[3] || 0 };
      if ((m = new RegExp('\\b(' + MONTH + ') (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (20\\d\\d))?').exec(t))) return { d: +m[2], m: month(m[1]), y: +m[3] || 0 };
      if ((m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(t))) return { d: +m[3], m: +m[2], y: +m[1] };
      if ((m = /\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b/.exec(t)) && (+m[1] > 12 || +m[2] > 12 || m[1] === m[2])) return +m[2] > 12 ? { d: +m[2], m: +m[1], y: +m[3] } : { d: +m[1], m: +m[2], y: +m[3] };
      return null;
    }
    /* Is a after b? Where a year is missing, the nearest one is meant: 20 December comes before 10 January. */
    function after(a, b) {
      const n = (a.m - b.m) * 31 + a.d - b.d;
      if (a.y && b.y) return (a.y - b.y) * 372 + n > 0;
      return n > 186 ? false : n < -186 ? true : n > 0;
    }

    /* ---------- consistency checks ---------- */
    const type = projectType(findings, text);
    const is = (topic, status) => findings.filter(f => f.topic === topic && (!status || f.status === status));
    const contradict = (list, key, reason) => {
      if (new Set(list.map(key)).size > 1) list.forEach(f => { f.status = 'unclear'; f.reason = reason; });
    };
    contradict(is('pages', 'confirmed').filter(f => f.count), f => f.count, 'The request gives more than one page count.');
    contradict(is('deadline', 'confirmed'), f => f.date.toLowerCase().replace(/(\d)(?:st|nd|rd|th)|\bof\b|[ ,]/g, '$1'), 'The request gives more than one deadline.');
    contradict(is('budget', 'confirmed'), f => f.quote.toLowerCase().replace(/[, ]/g, ''), 'The request gives more than one budget.');
    contradict(is('platform', 'confirmed'), f => f.value.toLowerCase().replace(/ /g, ''), 'More than one platform is named.');
    for (const ex of is('exclusions', 'confirmed').filter(f => f.excluded)) {
      for (const f of findings.filter(f => f.label === ex.excluded && f.status === 'confirmed')) {
        f.status = ex.status = 'unclear';
        f.reason = ex.reason = 'The request both asks for this and rules it out.';
        f.conflict = true; ex.topic = f.topic; ex.label = f.label;
      }
    }

    // Launch before the content is due.
    const late = is('responsibilities').filter(f => (f.status === 'confirmed' || f.label === 'Content') && f.covers && f.covers.length).map(f => ({ f, on: day(normalise(f.quote)) })).filter(x => x.on);
    for (const f of is('deadline', 'confirmed')) {
      const on = day(f.date || ''), x = on && late.find(c => after(c.on, on));
      if (!x) continue;
      Object.assign(f, { status: 'unclear', reason: 'This is before the date the content is due.', clash: 'You want this finished “' + f.quote + '”, but you also wrote “' + x.f.quote + '”. Which date should change?' });
      x.f.note = 'This is after the date the project is due.';
    }
    // Two people with the final say. Approving two different things is not a conflict.
    const deciders = is('approval').filter(f => f.label === 'Approval' && !f.clash).map(f => ({ f, who: approver(f), of: normalise(f.quote).toLowerCase().match(/\b(?:text|copy|content|photos?|images?|budget|costs?|prices?|design|logo|colou?rs?)\b/g) || [] })).filter(x => x.who);
    const differ = (a, b) => !a.who.every(w => b.who.includes(w)) && !b.who.every(w => a.who.includes(w)) && !(a.of.length && b.of.length && !a.of.some(o => b.of.includes(o)));
    const rivals = deciders.filter(a => deciders.some(b => b !== a && differ(a, b)));
    rivals.forEach(x => Object.assign(x.f, { status: 'unclear', reason: 'More than one person is named, so it is not clear who decides.', clash: 'You wrote ' + quoteList(rivals.map(r => r.f.quote)) + '. If they disagree, who has the final say?' }));

    // "A video on top. Actually no, a slideshow." The earlier sentence no longer stands as confirmed.
    sentences.forEach((s, i) => {
      if (!i || !/^(?:actually,? (?:no|not|scrap|forget)|(?:no|oh),? wait|wait,? no|scratch that|scrap that|on second thoughts?|forget (?:that|it)|ignore that|never ?mind)\b/.test(s.low)) return;
      const prev = sentences[i - 1];
      findings.filter(f => f.status === 'confirmed' && f.start >= prev.start && f.end <= prev.end).forEach(f => { f.status = 'unclear'; f.reason = 'The client seems to change their mind in the next sentence.'; });
    });

    findings.sort((a, b) => a.start - b.start || a.end - b.end);
    const count = is('pages', 'confirmed').find(f => f.count);
    const named = is('pages', 'confirmed').filter(f => f.named);
    if (count && named.length > count.count) {
      count.status = 'unclear'; count.reason = 'The request names ' + named.length + ' pages, which does not match this number.';
    }

    /* ---------- missing decisions ---------- */
    const missing = [];
    const covered = kind => findings.some(f => f.topic === 'responsibilities' && f.covers && f.covers.includes(kind));
    const settled = topic => {
      if (is(topic).length) return true;
      if (topic === 'copy' || topic === 'images') return covered(topic);
      if (topic === 'style') return covered('style') || is('reference').length > 0;
      if (topic === 'pages') return findings.some(f => f.label === 'Landing page' && f.status === 'confirmed');
      if (topic === 'platforms') return findings.some(f => /ios|iphone|android|web app/i.test(f.quote));
      if (topic === 'features') return is('other').length > 0;
      if (topic === 'deliverable') return is('existingSite').length > 0;
      if (topic === 'hosting') return is('platform').some(f => /wix|shopify|squarespace|webflow/i.test(f.quote));
      return false;
    };
    if (sentences.length) {
      for (const d of L.DECISIONS) {
        if (d.types && !d.types.includes(type)) continue;
        if (!settled(d.topic)) missing.push({ topic: d.topic, label: d.label, status: 'missing', reason: d.why, ask: d.ask, priority: d.priority });
      }
      if (count && named.length === 0 && count.count > 1 && !is('pages', 'unclear').some(f => f.named)) missing.push({ topic: 'pageNames', label: 'Names of the pages', status: 'missing', reason: 'A page count is given, but the pages are not listed.', ask: 'You asked for ' + count.value + '. What are they called?', priority: 1 });
      else if (count && named.length && named.length < count.count) missing.push({ topic: 'pageNames', label: 'Remaining pages', status: 'missing', reason: 'The request says ' + count.quote + ' but names ' + named.length + '.', ask: 'You asked for ' + count.value + ' and named ' + named.length + ': ' + named.map(f => f.value).join(', ') + '. What are the others?', priority: 1 });
      if (findings.some(f => f.tag === 'payments' && f.status === 'confirmed' && f.topic === 'features')) missing.push({ topic: 'payments', label: 'Payment provider', status: 'missing', reason: 'Payments are requested, but not how they are taken.', ask: 'Which payment methods or provider should be used, and do you already have an account?', priority: 2 });
    }

    // "Redesign our website" or "a new website" already answers "new or changed?"
    const site = is('deliverable', 'confirmed').some(f => f.type === 'web' && (/^(?:redesign|redo|rebuild|refresh|revamp|update|replace)/i.test(f.value) || /\bnew (?:[\w-]+ ){0,3}$/i.test(text.slice(0, f.start))));
    if (site) is('existingSite').forEach(f => findings.splice(findings.indexOf(f), 1));

    const all = findings.concat(missing);
    const seen = {};
    all.forEach(f => {                                       // ids stay the same across re-runs of the same text
      const key = [f.status[0], f.topic, f.start === undefined ? 'x' : f.start].join('-');
      seen[key] = (seen[key] || 0) + 1;
      f.id = key + (seen[key] > 1 ? '-' + seen[key] : '');
    });
    return { text: original, type, findings: all, unused, english: looksEnglish(text), words: (text.match(/\S+/g) || []).length };
  }

  /* Add suggestions the user accepted. They carry exact slices too (see guard.js). */
  function merge(result, accepted) {
    const extra = (accepted || []).filter(a => result.text.slice(a.start, a.end) === a.quote)
      .map(a => Object.assign({}, a, { id: ['ai', a.status[0], a.topic, a.start].join('-'), value: cap(a.quote), ai: true }));
    const settled = new Set(extra.map(f => f.topic));
    const findings = result.findings.filter(f => !(f.status === 'missing' && settled.has(f.topic))).concat(extra)
      .sort((a, b) => (a.start === undefined) - (b.start === undefined) || a.start - b.start);
    const unused = result.unused.filter(u => !extra.some(f => f.start < u.end && f.end > u.start));
    return Object.assign({}, result, { findings, unused });
  }

  /* Labels the user changed by hand: { findingId: 'confirmed' | 'unclear' | 'excluded' }. The quote never changes. */
  const labelOf = f => f.topic === 'exclusions' && f.status === 'confirmed' ? 'excluded' : f.status;
  function relabel(result, marks) {
    if (!marks || !Object.keys(marks).length) return result;
    return Object.assign({}, result, { findings: result.findings.map(f => {
      const to = Object.hasOwn(marks, f.id) ? marks[f.id] : '';
      if (!f.quote || !['confirmed', 'unclear', 'excluded'].includes(to) || to === labelOf(f)) return f;
      const out = Object.assign({}, f, { hand: true, reason: '', note: '', value: f.value || cap(f.quote) });
      delete out.clash; delete out.conflict; delete out.flow;
      if (to === 'excluded') return Object.assign(out, { status: 'confirmed', topic: 'exclusions', label: 'Not included', value: cap(f.quote) });
      if (to === 'unclear') return Object.assign(out, { status: 'unclear', reason: 'You marked this as unclear.' });
      return Object.assign(out, { status: 'confirmed' }, f.topic === 'exclusions' ? { topic: 'other', label: 'Stated requirement' } : {});
    }) });
  }

  /* Two texts, word by word. Each side comes back as pieces that join up to exactly the original text. */
  function wordDiff(older, newer) {
    const cutUp = (t, re) => [...t.matchAll(re)].map(m => ({ a: m.index, b: m.index + m[0].length, k: normalise(m[0]).trim() }));
    const WORD = /[\p{L}\p{M}\d]+(?:[.,:\/'’-][\p{L}\p{M}\d]+)*|[^\s\p{L}\p{M}\d]/gu;
    let x = cutUp(older, WORD), y = cutUp(newer, WORD);
    if (x.length * y.length > 9e6) { const LINE = /[^\n.!?]+[.!?]*/g; x = cutUp(older, LINE).filter(w => w.k); y = cutUp(newer, LINE).filter(w => w.k); }   // very long: whole sentences
    let head = 0, n = x.length, m = y.length;
    while (head < n && head < m && x[head].k === y[head].k) x[head].same = y[head++].same = true;
    while (n > head && m > head && x[n - 1].k === y[m - 1].k) x[--n].same = y[--m].same = true;
    const wide = m - head + 1, rows = n - head + 1;
    if (rows * wide <= 9.1e6) {
      const t = new Uint16Array(rows * wide);                       // longest run of shared words from here on
      for (let i = rows - 2; i >= 0; i--) for (let j = wide - 2; j >= 0; j--) t[i * wide + j] = x[head + i].k === y[head + j].k ? t[(i + 1) * wide + j + 1] + 1 : Math.max(t[(i + 1) * wide + j], t[i * wide + j + 1]);
      for (let i = 0, j = 0; i < rows - 1 && j < wide - 1;) {
        if (x[head + i].k === y[head + j].k) x[head + i++].same = y[head + j++].same = true;
        else if (t[(i + 1) * wide + j] >= t[i * wide + j + 1]) i++; else j++;
      }
    }
    const pieces = (text, list) => {
      const out = [];
      let at = 0;
      const put = (to, same) => { if (to <= at) return; const last = out[out.length - 1]; if (last && last.same === same) last.text += text.slice(at, to); else out.push({ text: text.slice(at, to), same }); at = to; };
      list.forEach((w, i) => { const before = i && !list[i - 1].same && !w.same; put(w.a, !before); put(w.b, !!w.same); });
      put(text.length, true);
      return out;
    };
    return { before: pieces(older, x), after: pieces(newer, y) };
  }

  /* The team's own watch words and standard questions. */
  const MAX_WORDS = 50, MAX_OWN = 5;
  const ownId = q => { let h = 7; for (const c of q.toLowerCase()) h = (h * 31 + c.codePointAt(0)) >>> 0; return 'own' + h.toString(36); };
  function applyTeam(result, team) {
    const extra = [], hay = normalise(result.text);
    for (const w of [...new Set(((team && team.words) || []).map(x => normalise(String(x)).trim().toLowerCase()))].filter(Boolean).slice(0, MAX_WORDS)) {
      const re = new RegExp('(?<![\\p{L}\\d])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\d])', 'giu');
      for (const m of hay.matchAll(re)) {
        const start = m.index, end = start + m[0].length;
        if (result.findings.concat(extra).some(f => f.status === 'unclear' && f.start < end && f.end > start)) continue;
        extra.push({ topic: 'watch', label: 'Watch word', status: 'unclear', reason: 'This is on your team’s list.', start, end, quote: result.text.slice(start, end), id: 'u-watch-' + start });
      }
    }
    if (result.text.trim()) for (const q of [...new Set(((team && team.questions) || []).map(x => String(x).trim()))].filter(Boolean).slice(0, MAX_OWN)) {
      extra.push({ topic: ownId(q), own: true, label: q, status: 'missing', reason: 'Your team always asks this.', ask: q, priority: 0, id: 'm-' + ownId(q) });
    }
    const pb = team && team.playbook;
    if (pb && result.text.trim()) for (const q of pb.questions) {
      if (!extra.some(f => f.topic === ownId(q))) extra.push({ topic: ownId(q), own: true, label: q, status: 'missing', reason: 'Part of the “' + pb.name + '” playbook.', ask: q, priority: 2, id: 'm-' + ownId(q) });
    }
    return extra.length ? Object.assign({}, result, { findings: result.findings.concat(extra), unused: result.unused.filter(u => !extra.some(f => f.start < u.end && f.end > u.start)) }) : result;
  }

  /* What differs between two reviewed messages. Compares the points found, not the raw wording. */
  function compare(older, newer) {
    const SINGLE = { deadline: 'Deadline', budget: 'Budget', platform: 'Platform', approval: 'Approval', done: 'Definition of done', purpose: 'Purpose and audience', length: 'Length', start: 'Start date' };
    const index = r => {
      const map = new Map();
      for (const f of r.findings) {
        if (!f.quote || f.topic === 'client') continue;
        let key, label;
        if (SINGLE[f.topic]) key = label = SINGLE[f.topic];
        else if (f.topic === 'pages' && f.label === 'Page count') key = label = 'Page count';
        else if (f.excluded || ['features', 'constraints', 'deliverable', 'hosting'].includes(f.topic) || f.label === 'Colours') { label = f.excluded || f.label; key = 'item ' + label; }
        else { label = f.label; key = f.topic + ' ' + (f.value || f.quote).toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim(); }
        const status = f.topic === 'exclusions' && f.status === 'confirmed' ? 'excluded' : f.status;
        const e = map.get(key) || { label, status, quotes: [], single: key === label || label === 'Colours' };
        if (status === 'unclear') e.status = 'unclear';       // one open point leaves the whole entry open
        if (!e.quotes.includes(f.quote)) e.quotes.push(f.quote);
        map.set(key, e);
      }
      return map;
    };
    const a = index(older), b = index(newer);
    const flat = e => e.quotes.map(q => q.toLowerCase().replace(/^(?:by|before|on|deadline(?: is)?|due(?: on| by)?) (?:the )?/, '').replace(/\s+/g, ' ')).sort().join('|');
    const digits = e => (e.quotes.join(' ').match(/\d[\d,.]*/g) || []).join(' ');
    const out = { changed: [], added: [], gone: [] };
    for (const [k, after] of b) {
      const before = a.get(k);
      if (!before) out.added.push({ label: after.label, after });
      else if (before.status !== after.status || digits(before) !== digits(after) || (after.single && flat(before) !== flat(after))) out.changed.push({ label: after.label, before, after });
    }
    for (const [k, before] of a) if (!b.has(k)) out.gone.push({ label: before.label, before });
    return out;
  }

  function projectType(findings, text) {
    const d = findings.find(f => f.type && f.status === 'confirmed') || findings.find(f => f.type);
    if (d) return d.type;
    return /\b(?:web|online|pages?)\b/i.test(text) ? 'web' : 'general';
  }

  function looksEnglish(text) {
    const words = text.toLowerCase().match(/\p{L}+/gu) || [];
    if (words.length < 6) return true;
    const common = words.filter(w => /^(?:the|a|an|and|to|of|for|in|on|is|it|we|i|you|need|want|with|by|our|my|be|website|page|pages|please|have|will|no|or)$/.test(w)).length;
    return common / words.length > 0.08;
  }

  /* ---------- questions ---------- */
  const VAGUE_PRIORITY = { deadline: 1, pages: 1, deliverable: 1, existingSite: 1, scope: 1, features: 1, other: 2, responsibilities: 1, budget: 2, style: 2, reference: 2, platform: 2, ease: 3, performance: 3, quality: 3 };

  function questions(result, dismissed) {
    const skip = new Set(dismissed || []);
    const live = result.findings.filter(f => !skip.has(f.id));
    const groups = new Map();
    for (const f of live) {
      if (f.status === 'confirmed') continue;
      const key = f.status === 'missing' ? f.topic : f.topic === 'constraints' ? 'features' : f.topic;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f);
    }
    const out = [];
    for (const [topic, list] of groups) {
      const gaps = list.filter(f => f.status === 'missing');
      const open = list.filter(f => f.status === 'unclear');
      let text, priority;
      if (open.length) { text = wording(topic, open, live); priority = VAGUE_PRIORITY[topic] || 2; }
      else { text = gaps[0].ask; priority = gaps[0].priority; }
      out.push({ id: topic, topic, text, priority, findings: list.map(f => f.id), order: orderOf(topic) });
    }
    out.sort((a, b) => a.priority - b.priority || a.order - b.order);
    return out;
  }

  const ORDER = ['deliverable', 'existingSite', 'pages', 'pageNames', 'platforms', 'length', 'features', 'deadline', 'done', 'responsibilities', 'copy', 'scope', 'other', 'images', 'budget', 'purpose', 'approval', 'style', 'reference', 'platform', 'payments', 'files'];
  const orderOf = t => { const i = ORDER.indexOf(t); return i < 0 ? 99 : i; };

  function wording(topic, open, live) {
    const q = quoteList([...new Set(open.map(f => f.quote))]);
    const many = open.length > 1;
    const conflict = open.find(f => f.conflict);
    if (conflict) return 'You wrote ' + q + ', which seem to disagree. Which is right?';
    const clash = open.find(f => f.clash);
    if (clash) {
      const rest = [...new Set(open.filter(f => !f.clash).map(f => f.quote))];
      return clash.clash + (rest.length ? ' You also wrote ' + quoteList(rest) + '.' : '');
    }
    if (open.every(f => f.flow)) return 'You wrote ' + q + '. Should this project handle ' + (many ? 'each of these' : 'this') + ': yes, no or later?';
    const firm = live.find(f => f.topic === topic && f.status === 'confirmed');
    switch (topic) {
      case 'deadline':
        if (firm) return 'You gave ' + firm.value + ' and also wrote ' + q + '. Is ' + firm.value + ' the deadline, or do you need it earlier?';
        if (open.some(f => /more than one/.test(f.reason))) return 'You mentioned ' + q + '. Which one is the deadline?';
        return 'You wrote ' + q + '. What exact date do you need this finished by?';
      case 'style': return 'You described the look as ' + q + '. Can you share two or three examples you like, and say what you like about each?';
      case 'scope': return 'When you say ' + q + ', what must be included, and what can be left out?';
      case 'ease': return 'You asked for ' + q + '. Who will use it, and which task should be easiest for them?';
      case 'performance': return 'You asked for ' + q + '. Is there a speed target, or a site whose speed you are happy with?';
      case 'quality': return 'You asked for ' + q + '. How would you check that this has been met?';
      case 'budget': return open.some(f => f.vague) ? 'You wrote ' + q + '. What is the most you want to spend?' : 'You mentioned ' + q + '. What is the budget for this project?';
      case 'pages': return 'You wrote ' + q + '. Which pages do you need, by name?';
      case 'features': return 'You mentioned ' + q + '. Should ' + (many ? 'each of these' : 'this') + ' be part of this project: yes, no or later?';
      case 'deliverable': return 'You mentioned ' + q + '. Should ' + (many ? 'each of these' : 'this') + ' be delivered as part of this project?';
      case 'existingSite': return 'You mentioned ' + q + '. Is this a new site, or changes to one you already have?';
      case 'platform': return 'You mentioned ' + q + '. Which platform should be used, or is the choice open?';
      case 'reference': return 'You mentioned ' + q + '. What should be similar: the look, the layout or the features?';
      case 'responsibilities': return 'You wrote ' + q + '. Who will be responsible for this, and by when?';
      case 'done': return 'You wrote ' + q + '. Can you say exactly what must be true for the project to be finished?';
      case 'hosting': return 'You mentioned ' + q + '. Who will arrange and pay for the domain and hosting?';
      default: return 'You wrote ' + q + '. Can you say more exactly what you need?';
    }
  }

  /* ---------- brief ---------- */
  /* state: { dismissed: [findingId], answers: { questionId: text } } */
  function brief(result, state) {
    const skip = new Set((state && state.dismissed) || []);
    const answers = (state && state.answers) || {};
    const live = result.findings.filter(f => !skip.has(f.id));
    const yes = topic => live.filter(f => f.topic === topic && f.status === 'confirmed');
    const has = topic => live.some(f => f.topic === topic);
    const said = topic => (answers[topic] || '').trim();
    const shown = f => f.value || cap(f.quote);
    const uniq = arr => [...new Set(arr)];
    // One field: confirmed values, then the client's answer, otherwise "To be confirmed".
    const field = (label, topics, extra) => {
      const t = [].concat(topics);
      const vals = uniq(t.flatMap(yes).map(f => (extra ? extra(f) : shown(f))).concat(t.map(said).filter(Boolean).map(a => a + ' (client’s answer)')));
      const open = t.some(x => !said(x) && live.some(f => f.topic === x && f.status !== 'confirmed'));
      if (!vals.length) return open || t.some(has) ? label + ': ' + TBC : null;
      return label + ': ' + vals.join('; ') + (open ? '. Rest: ' + TBC.toLowerCase() : '');
    };
    const lines = arr => arr.filter(Boolean).join('\n');
    const bullets = (topics, none) => {
      const t = [].concat(topics);
      const out = uniq(t.flatMap(yes).map(shown)).map(v => '- ' + v);
      t.map(said).filter(Boolean).forEach(a => out.push('- ' + a + ' (client’s answer)'));
      const open = t.some(x => !said(x) && live.some(f => f.topic === x && f.status !== 'confirmed'));
      if (open) out.push(out.length ? '- Other points: ' + TBC.toLowerCase() : '- ' + TBC);
      return out.length ? out.join('\n') : none;
    };

    const checklist = [];
    yes('deliverable').forEach(f => checklist.push(shown(f)));
    const names = yes('pages').filter(f => f.named);
    (names.length ? names.map(f => f.value + ' page').concat(yes('pages').filter(f => f.ai).map(f => f.value)) : yes('pages').map(f => f.value)).forEach(v => checklist.push(v));
    yes('features').concat(yes('constraints'), yes('other')).forEach(f => checklist.push(shown(f)));
    ['deliverable', 'pages', 'pageNames', 'features', 'other'].forEach(t => said(t) && checklist.push(said(t) + ' (client’s answer)'));

    const qs = questions(result, [...skip]).filter(q => !said(q.id));
    const sections = [
      { id: 'overview', title: 'Overview', body: lines([
        field('Deliverable', ['deliverable', 'existingSite']) || 'Deliverable: ' + TBC,
        field('Client', 'client'), field('Purpose and audience', 'purpose'), field('Devices', 'platforms'), field('Length', 'length'), field('Files', 'files'), field('Existing site', 'existing')]) },
      { id: 'scope', title: 'Pages and features', body: lines([
        field('Pages', ['pages', 'pageNames'], f => f.value), 'Features and requirements:', bullets(['features', 'constraints', 'other', 'scope', 'payments', 'ease', 'performance', 'quality', 'watch'], '- ' + TBC)]) },
      { id: 'look', title: 'Look and platform', body: lines([field('Look and brand', ['style', 'reference']), field('Platform', 'platform'), field('Domain and hosting', 'hosting')]) },
      { id: 'people', title: 'Content and responsibilities', body: lines([
        ...yes('responsibilities').map(f => '- ' + f.label + ': “' + f.quote + '”'),
        said('responsibilities') ? '- ' + said('responsibilities') + ' (client’s answer)' : live.some(f => f.topic === 'responsibilities' && f.status === 'unclear') ? '- Other responsibilities: ' + TBC.toLowerCase() : null,
        ...[['copy', 'Text'], ['images', 'Photos and images'], ['support', 'Support after launch']].map(([t, l]) => { const v = field(l, t); return v && '- ' + v; })]) },
      { id: 'dates', title: 'Dates and budget', body: lines([field('Start', 'start'), field('Deadline', 'deadline', f => f.value + (f.note ? ' (year to be confirmed)' : '')), field('Budget', 'budget')]) },
      { id: 'done', title: 'Done and approved', body: lines([field('Definition of done', 'done'), field('Approval and changes', 'approval')]) },
      { id: 'own', title: 'Standard questions', body: lines(live.filter(f => f.own).map(f => '- ' + f.label + ' ' + (said(f.topic) ? said(f.topic) + ' (client’s answer)' : TBC))) },
      { id: 'out', title: 'Not included', body: bullets('exclusions', 'Nothing is ruled out in the request.') },
      { id: 'checklist', title: 'Deliverables checklist', body: uniq(checklist).map(v => '- [ ] ' + v).join('\n') || '- [ ] ' + TBC },
      { id: 'open', title: 'Waiting for the client', body: qs.length ? qs.map((q, i) => (i + 1) + '. ' + q.text).join('\n') : 'Nothing is waiting.' }
    ];
    return sections.filter(s => s.body);
  }

  const briefText = (title, sections) => '# ' + title + '\n\n' + sections.map(s => '## ' + s.title + '\n' + s.body.trim()).join('\n\n') + '\n';
  const questionText = list => 'Thanks for your message. Before work starts, please could you answer these questions?\n\n' + list.map((q, i) => (i + 1) + '. ' + q.text).join('\n') + '\n';

  /* Sentences of a reply, without greetings and sign-offs. */
  function sentences(text) {
    const all = splitSentences(normalise(text));
    return all.filter((s, i) => !COURTESY.test(s.text) && !(i && i === all.length - 1 && SIGNATURE.test(s.text) && /\n/.test(text.slice(all[i - 1].end, s.start))));
  }

  return { sentences, analyse, merge, relabel, labelOf, wordDiff, applyTeam, compare, MAX_WORDS, MAX_OWN, normalise, questions, brief, briefText, questionText, TBC, MAX_CHARS, SHORT_LIST };
});
