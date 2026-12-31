/* BriefReady vocabulary. Data only: add a word here and the engine picks it up.
   Works as a plain <script> in the browser and through require() in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BriefLexicon = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [label, project type, pattern]. Order matters: specific before general.
  const DELIVERABLES = [
    ['Online store', 'web', /\b(?:online (?:store|shop)|e-?commerce (?:web ?site|site|store|shop)|web ?shop)\b/],
    ['Landing page', 'web', /\blanding pages?\b/],
    ['Mobile app', 'app', /\b(?:mobile|phone|ios|iphone|android) app(?:lication)?s?\b/],
    ['Web app', 'app', /\bweb app(?:lication)?s?\b/],
    ['Website', 'web', /\b(?:brochure (?:web ?)?sites?|web ?sites?|web ?page|sites?(?! ?map| visit))\b/],
    ['App', 'app', /\bapps?\b/],
    ['Tool', 'app', /\b(?:(?:internal|online|web) )?(?:tools?|portals?)\b/],
    ['Menu design', 'design', /\bmenu (?:card )?designs?\b|\bmenu cards?\b/],
    ['Dashboard', 'app', /\bdashboards?\b/],
    ['Brand guidelines', 'design', /\b(?:brand (?:guidelines|guide|book|identity)|style guide)\b/],
    ['Logo', 'design', /\blogos?(?: (?:concepts?|designs?|options?))?\b/],
    ['Business cards', 'design', /\bbusiness cards?\b/],
    ['Brochure', 'design', /\bbrochures?\b/],
    ['Flyer', 'design', /\b(?:flyers?|fliers?|leaflets?)\b/],
    ['Poster', 'design', /\bposters?\b/],
    ['Banner', 'design', /\bbanners?\b/],
    ['Packaging', 'design', /\bpackaging\b/],
    ['Presentation', 'design', /\b(?:pitch deck|slide deck|presentations?)\b/],
    ['Social media posts', 'design', /\b(?:social(?: media)?|instagram|facebook|linkedin) (?:posts?|graphics|templates?|content)\b/],
    ['Video', 'video', /\b(?:(?:promo(?:tional)?|explainer|product|marketing) )?(?:videos?|animations?|reels?)\b/],
    ['Blog posts', 'writing', /\bblog (?:posts?|articles?)\b/],
    ['Articles', 'writing', /\barticles?\b/],
    ['Email template', 'design', /\bemail templates?\b/]
  ];

  const FEATURES = [
    ['Contact form', /\b(?:contact|enquiry|inquiry) forms?\b/],
    ['Booking', /\b(?:(?:online |table |appointment )?(?:booking|reservation)s?(?: (?:system|form|calendar|page))?|book (?:a |an |their |our )?(?:tables?|appointments?|class(?:es)?|sessions?|rooms?|slots?|calls?|visits?|online)|appointment scheduling)\b/],
    ['Payments', /\b(?:online payments?|payments?(?: (?:gateway|system|processing))?|pay online|take payments?|card payments?|checkout)\b/, 'payments'],
    ['Shopping cart', /\b(?:shopping )?(?:cart|basket)\b/],
    ['Online ordering', /\b(?:online ordering|order online|place orders?|online orders?)\b/],
    ['Login or accounts', /\b(?:user accounts?|customer accounts?|member(?:s|ship)? area|log ?in|sign ?in|sign ?up(?! (?:to|for) (?:our |the |a )?(?:newsletter|mailing))|(?:\w+ )?registration(?: form)?)\b/, 'accounts'],
    ['Newsletter', /\b(?:(?:sign ?up (?:to|for) (?:our |the |a )?)?newsletters?(?: sign-?ups?)?|mailing list)\b/],
    ['Content management', /\b(?:admin (?:area|panel|page|login)|back ?end panel|cms|content management system)\b/],
    ['Client can edit content', /\b(?:(?:edit|update|change) (?:it|things|the (?:site|text|content|menu|prices|photos)|content|everything) (?:ourselves|myself|ourself|on (?:our|my) own))\b/],
    ['Search', /\bsearch (?:bar|box|function|feature|page)|\b(?:product |site )search\b/],
    ['Gallery', /\b(?:(?:photo|image|picture) )?galler(?:y|ies)\b/],
    ['Blog', /\bblogs?\b(?! (?:posts?|articles?))/],
    ['Map', /\b(?:google maps?|map(?: (?:to|of|showing|with))?)\b/],
    ['Chat', /\b(?:live chat|chat ?bot|chat widget)\b/],
    ['WhatsApp', /\bwhats ?app(?: (?:button|link|chat))?\b/],
    ['Reviews or testimonials', /\b(?:testimonials?|customer reviews|reviews section)\b/],
    ['FAQ', /\bfaqs?\b/],
    ['Social media', /\b(?:social(?: media)?|instagram|facebook) (?:links?|icons?|feeds?|buttons?)\b/],
    ['Notifications', /\b(?:email|sms|push) (?:notifications?|alerts?|reminders?|confirmations?)\b/],
    ['File upload', /\b(?:file uploads?|upload (?:files|documents|photos|images|videos)(?:(?:,| and|, and) (?:files|documents|photos|images|videos))*)\b/],
    ['Calendar', /\b(?:events? )?calendar\b/],
    ['Price list', /\bprice lists?\b/],
    ['Product catalogue', /\b(?:product )?catalog(?:ue)?s?\b/],
    ['Quantity', /(?<!\b(?:class|grade|year|room|level|standard|std|batch) )\b\d[\d,]* (?:products?|items?|listings?|courses?|properties|recipes|locations?|languages?|users?|members?|people|employees|staff|customers|students|visitors|guests)\b/],
    ['Donations', /\b(?:donations?|donate (?:button|online|page))\b/],
    ['Analytics', /\b(?:google )?analytics\b/],
    ['SEO', /\b(?:seo|search engine optimi[sz]ation)\b/],
    ['Hosting', /\b(?:web )?hosting\b/, 'hosting'],
    ['Domain name', /\bdomain(?: name)?s?\b/, 'hosting']
  ];

  const CONSTRAINTS = [
    ['Platform', /\b(?:word ?press|shopify|wix|squarespace|webflow|woocommerce|drupal|joomla|framer|figma|canva|react(?: native)?|next\.?js|vue|angular|laravel|django|flutter)\b/, 'platform'],
    ['Works on phones', /\b(?:mobile[- ]?(?:friendly|responsive|first|ready)|responsive(?: design| layout)?|works? (?:well )?on (?:mobiles?|phones?|tablets?)(?: and (?:mobiles?|phones?|tablets?|desktops?))?)\b/],
    ['Accessibility', /\b(?:wcag(?: ?2\.\d)?(?: ?a{1,3}\b)?|screen readers?|accessibility)\b/],
    ['Data protection', /\b(?:gdpr|dpdp|hipaa|data protection|cookie banner|privacy policy)\b/],
    ['Brand colours', /\b(?:(?:our|my|the) (?:brand|company|existing) (?:colou?rs?|fonts?|guidelines)|brand colou?rs?)\b/, 'style'],
    ['Colours', /\b(?:in |use |using |colou?rs? (?:should be |must be |are |is )|colou?rs?: )(?:(?:dark|light|navy|bright|pastel) )?(?:red|blue|green|yellow|black|white|orange|purple|pink|gold|grey|gray|teal|navy|brown|beige)(?:(?:,| and| &) (?:(?:dark|light|navy|bright) )?(?:red|blue|green|yellow|black|white|orange|purple|pink|gold|grey|gray|teal|navy|brown|beige))*\b|#[0-9a-f]{6}\b|\b(?:dark|light|white|black) (?:background|theme|mode)\b/, 'style'],
    ['Language', /\b(?:(?:in|both) (?:english|hindi|french|spanish|german|welsh|arabic|urdu|tamil|telugu|kannada|marathi|bengali|gujarati|punjabi|malayalam|portuguese|italian|dutch|polish|chinese|japanese)(?:(?:,| and| &) (?:english|hindi|french|spanish|german|welsh|arabic|urdu|tamil|telugu|kannada|marathi|bengali|gujarati|punjabi|malayalam|portuguese|italian|dutch|polish|chinese|japanese))*|bilingual|multi-?lingual)\b/]
  ];

  // [group, pattern, why it is unclear]. Groups become one question each.
  const VAGUE = [
    ['deadline', /\b(?:asap|a\.s\.a\.p|as soon as possible|urgent(?:ly)?|soon|right away|immediately|straight away|in a hurry|short notice|(?:in |within )?(?:a few|a couple of|several) (?:days|weeks|months))\b/, 'No calendar date is given.'],
    ['performance', /\b(?:loads? (?:fast|quickly)|fast[- ]loading|(?:fast|quick) (?:web ?site|site|app)|good performance|high performance)\b/, 'No measurable speed is given.'],
    ['deadline', /\b(?:quick(?:ly)?|fast|speedy)\b/, 'It does not say what date this means.'],
    ['style', /\b(?:modern|sleek|clean|fresh|stylish|elegant|beautiful(?:ly)?|attractive|good[- ]looking|look(?:s|ing)? (?:good|nice|great|cool|professional|amazing)|nice(?:-looking)?(?! to have)|cool|trendy|premium|classy|luxur(?:y|ious)|minimal(?:ist(?:ic)?)?|professional(?:-looking)?|eye[- ]catching|catchy|vibrant|friendly|welcoming|warm|fun|playful|bold|timeless|unique|creative|stunning|amazing|awesome|pops?(?= |$)|wow factor|contemporary|corporate)\b/, 'People picture different things when they read this.'],
    ['ease', /\b(?:user[- ]?friendly|easy to (?:use|navigate|manage|update)|intuitive|seamless|smooth|convenient)\b/, 'It does not say who must find it easy, or at which task.'],
    ['scope', /\b(?:simple|basic|standard|normal|small|straightforward|not (?:too )?(?:big|complicated|fancy|long|short))\b/, 'It does not say what is included and what is left out.'],
    ['scope', /\b(?:etc\b\.?|and so on|and more|and stuff|the usual(?: \w+)?|(?:usual|normal) (?:pages|features|stuff)|things like that|whatever you think|you know what i mean|everything we need|all the features|(?:some|a few|a couple of|several|many|multiple|various|a bunch of|lots of) (?:\w+ )?(?:features?|photos?|images?|posts?|sections?|products?|changes|designs?|options?|videos?|things|stuff|extras?))\b/, 'The full list or number is not stated.'],
    ['budget', /\b(?:cheap(?:ly)?|affordable|low[- ]cost|reasonabl[ey](?: price(?:d)?| cost| rate)?|good price|not (?:too )?expensive|small budget|tight budget|limited budget|low budget|competitive price)\b/, 'No amount is given.'],
    ['quality', /\b(?:high[- ]quality|good quality|top[- ]notch|best quality|world[- ]class|state[- ]of[- ]the[- ]art|scalable|robust|secure|engaging|interactive|dynamic|seo[- ]friendly|flexible|future[- ]proof)\b/, 'There is no way to check whether it has been met.']
  ];

  const HEDGE = /\b(?:maybe|perhaps|possibly|probably|might|may want|not (?:really |quite |100% )?sure|unsure|undecided|haven't decided|have not decided|if (?:possible|you can|there's time|time allows|budget allows|it's not too)|would be (?:nice|good|great|cool)|nice to have|ideally|optional(?:ly)?|i think|we think|i guess|thinking (?:of|about)|considering|something like|some (?:kind|sort) of|tbd|tbc|to be decided|could also|wondering)\b/;
  const LATER = /\b(?:(?<!no )later(?: on)?(?! than)|in (?:the )?future|eventually|phase (?:2|two)|down the line|at some point|next phase|after launch)\b/;
  const NEGATION = /(?<!\b(?:can|able to) (?=(?:delete|remove|drop|skip)\b))\b(?:no|not|don't|do not|doesn't|does not|without|never|skip|exclude|excluding|leave out|won't|will not|remove|removing|delete|drop|get rid of|take out|ditch|scrap|hate|dislike|tired of|sick of)\b(?! (?:only|just|forget|sure|hesitate|worry|problem|rush|later than|more than))/;
  const EXISTING = /\b(?:(?:my|our|the|an?) (?:current|existing|old|previous)|currently|at the moment|we already have|i already have|used to have|competitor'?s?|right now)\b/;
  const REQUEST = /\b(?:needs?|must|should|wants?|requires?|required|has to|have to|includ(?:e|es|ing)|please|(?:would|'d) like|looking for|make sure|able to|don't forget|do not|don't use|only|can (?:you|u)|could (?:you|u)|add|build|create|design|make|develop|redesign|set up|let (?:people|customers|users|visitors|us|parents|members|clients)|features?:)\b/;

  // "Employees apply for leave": who does what, said without "must" or "need".
  const ACTORS = '(?:employees|staff|managers?|admins?|administrators?|supervisors?|customers|clients|users|members|visitors|guests|people|students|pupils|teachers?|parents|patients|doctors?|nurses?|drivers?|riders|passengers|sellers|buyers|vendors|suppliers|volunteers|donors|tenants|landlords|owners|agents|applicants|candidates|authors|editors|readers|players|coaches|trainers|instructors|receptionists?|cashiers?|technicians?|accountants?|team leads?|hr)';
  const ACTIONS = '(?:apply|applies|approve|reject|accept|decline|book|reserve|order|pay|buy|sell|upload|download|submit|request|review|track|check|log|sign|register|enrol|enroll|join|choose|select|pick|add|edit|update|change|cancel|confirm|fill|search|browse|filter|compare|rate|comment|share|post|print|scan|assign|report|manage|enter|create|mark|record|export|message|delete|remove|block|invite|watch|play|follow|save|(?:see|view|get|receive|send)(?=s? (?:the|their|a|an|all|each|every|only|it|them)\\b))';
  const SYSTEM = '(?:it|the (?:system|app|site|website|tool|portal|page|dashboard|store|platform))';
  const SYSTEM_ACTIONS = '(?:sends?|shows?|displays?|calculates?|generates?|notif(?:y|ies)|emails?|reminds?|saves?|stores?|tracks?|lets?|allows?|syncs?|exports?|prints?|updates?|lists?|sorts?)';

  // Decisions a request normally has to settle. `types` limits where they apply.
  const DECISIONS = [
    { topic: 'deliverable', label: 'What is being made', priority: 1, why: 'The request does not name the thing to be delivered.', ask: 'What exactly should be delivered at the end of this project?' },
    { topic: 'pages', types: ['web'], label: 'Pages', priority: 1, why: 'The number and names of pages set most of the work.', ask: 'Which pages do you need? Please list them by name.' },
    { topic: 'platforms', types: ['app'], label: 'Devices', priority: 1, why: 'iPhone, Android and web are separate pieces of work.', ask: 'Where should it run: iPhone, Android, a web browser, or a mix?' },
    { topic: 'features', types: ['web', 'app'], label: 'Features', priority: 1, why: 'The request does not say what people should be able to do.', ask: 'What should people be able to do with it? For example: contact you, book, buy or read.' },
    { topic: 'length', types: ['video'], label: 'Length and format', priority: 1, why: 'Length and where it will be shown decide how it is made.', ask: 'How long should the video be, and where will it be shown?' },
    { topic: 'length', types: ['writing'], label: 'Length and topics', priority: 1, why: 'Word count and topics decide the amount of work.', ask: 'What topics should be covered, and roughly how many words is each piece?' },
    { topic: 'files', types: ['design'], label: 'Sizes and file formats', priority: 2, why: 'Print and screen need different files.', ask: 'Where will the design be used, and which sizes or file formats do you need?' },
    { topic: 'deadline', label: 'Deadline', priority: 1, why: 'No delivery date is stated.', ask: 'What date do you need this finished by, and is anything tied to that date?' },
    { topic: 'done', label: 'Definition of done', priority: 1, why: 'Without it, neither side can say when the work is finished.', ask: 'How will we both know the project is finished? What must be working or handed over?' },
    { topic: 'copy', types: ['web', 'app', 'design', 'video'], label: 'Who writes the text', priority: 1, why: 'Waiting for text is a common cause of delay, so someone should own it.', ask: 'Who will write the text, and when will it be ready?' },
    { topic: 'images', types: ['web', 'design', 'video'], label: 'Who supplies photos and images', priority: 2, why: 'Stock, new and existing photos have different costs.', ask: 'Who will supply the photos and images?' },
    { topic: 'budget', label: 'Budget', priority: 2, why: 'No amount is stated.', ask: 'What budget have you set aside for this?' },
    { topic: 'purpose', label: 'Purpose and audience', priority: 2, why: 'The request does not say who it is for or what it should achieve.', ask: 'Who is this mainly for, and what should it help them do?' },
    { topic: 'approval', label: 'Who approves the work', priority: 2, why: 'Several reviewers with no final decision-maker leads to rework.', ask: 'Who gives final approval, and how many rounds of changes do you expect?' },
    { topic: 'hosting', types: ['web'], label: 'Domain and hosting', priority: 3, why: 'Someone must own and pay for these.', ask: 'Do you already have a domain name and hosting? If not, who will arrange and pay for them?' },
    { topic: 'style', types: ['web', 'app', 'design', 'video'], label: 'Look and brand', priority: 3, why: 'No colours, brand rules or examples are given.', ask: 'Do you have a logo, brand colours or examples of designs you like?' },
    { topic: 'support', types: ['web', 'app'], label: 'Support after launch', priority: 3, why: 'The request does not say who looks after it once live.', ask: 'Who will make updates and fix problems after launch?' }
  ];

  return { DELIVERABLES, FEATURES, CONSTRAINTS, VAGUE, HEDGE, LATER, NEGATION, EXISTING, REQUEST, DECISIONS, ACTORS, ACTIONS, SYSTEM, SYSTEM_ACTIONS };
});
