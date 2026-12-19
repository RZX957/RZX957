// Procedural "almost English" text. Real glue words + invented words that
// follow English phonotactics and morphology, arranged by little grammar
// templates, so a page reads like a book you *should* understand but never
// quite do.
import { mulberry32, pick } from './rng.js';

const ONSETS = ['b','bl','br','c','ch','cl','cr','d','dr','f','fl','fr','g','gl','gr','h','j','k','l','m','n','p','ph','pl','pr','qu','r','s','sc','sh','sk','sl','sm','sn','sp','st','str','sw','t','th','tr','tw','v','w','wh','wr','y','z','','','','b','d','h','l','m','p','r','s','t','w'];
const VOWELS = ['a','e','i','o','u','a','e','i','o','a','e','ea','ee','oo','ou','ai','ie','oa','au','y','o','i'];
const CODAS = ['','','','','n','r','s','t','d','l','m','nd','nt','st','th','ck','ng','rn','sh','ll','ss','rd','lt','x','ve','ce','se','mb','rk','sp','ft','lk'];
const NOUN_SUF = ['','','','','','er','ness','ment','ance','ion','ow','et','ure','ing','ery','dom','ock','el'];
const ADJ_SUF = ['ous','ful','ish','y','less','en','ic','ant','ile','some','al','y','ly'];
const ADV_SUF = ['ly','ly','ly','wise','ward'];
const VERB_SUF = ['ed','ed','ed','ed','led','ened'];
const GERUND_SUF = ['ing'];

// Real words keep the rhythm English: articles, pronouns, prepositions,
// auxiliaries and a sprinkle of concrete nouns so meaning *almost* lands.
const DET = ['the','the','the','the','a','a','his','her','their','that','this','an old','every','some','no'];
const PREP = ['of','in','upon','beneath','through','across','toward','against','beside','under','over','into','from','behind','among','without','along'];
const PRON = ['he','she','it','they','we','I','you','one'];
const OBJ_PRON = ['him','her','it','them','us','me'];
const AUX = ['had','was','could not','would','had never','might','was not','did not','must have'];
const CONJ = ['and','but','for','yet','so','while','until','because','though','as if','when','before'];
const REAL_N = ['door','window','letter','road','morning','voice','light','table','house','river','hand','evening','coat','garden','bell','lamp','field','stair','room','candle','wind','clock','book','hill','ship','field','sea','fire'];
const REAL_ADJ = ['old','small','grey','long','cold','quiet','dark','pale','narrow','heavy','late','strange','soft'];
const REAL_ADV = ['slowly','once','again','still','never','almost','quietly','at last','perhaps','rather','suddenly'];
const SAID = ['said','whispered','muttered','cried','replied','asked','answered','murmured','observed','insisted','sighed'];
const NAMES_A = ['Mr.','Mrs.','Miss','Lady','Captain','Old','Father','Doctor','Sister','Lord','Aunt','Uncle','Madame'];
const END = ['.', '.', '.', '.', '.', '.', '!', '?', '\u2026'];
const ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX','XXI','XXII','XXIII','XXIV'];
const NUMWORD = ['One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen','Twenty','Twenty-One','Twenty-Two','Twenty-Three','Twenty-Four'];

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function makeWord(rng, syll = 0) {
  const n = syll || (rng() < 0.5 ? 1 : rng() < 0.8 ? 2 : 3);
  let w = '';
  for (let i = 0; i < n; i++) {
    w += pick(rng, ONSETS) + pick(rng, VOWELS);
    if (i === n - 1 || rng() < 0.3) w += pick(rng, CODAS);
  }
  if (w.length < 2) w += pick(rng, VOWELS) + pick(rng, CODAS);
  // collapse unpronounceable triples
  w = w.replace(/([aeiouy])\1\1+/g, '$1$1').replace(/([^aeiouy])\1\1+/g, '$1$1');
  return w;
}
const root = (rng) => makeWord(rng, rng() < 0.72 ? 1 : 2);
function suffixed(rng, base, suf) {
  if (!suf) return base;
  // drop a trailing 'e' before a vowel-initial suffix (like English does)
  if (/[aeiouy]/.test(suf[0]) && /e$/.test(base)) base = base.slice(0, -1);
  if (/[aeiou]$/.test(base) && /^e/.test(suf)) suf = suf.slice(1);
  return base + suf;
}
const noun = (rng) => (rng() < 0.2 ? pick(rng, REAL_N) : suffixed(rng, root(rng), pick(rng, NOUN_SUF)));
const nounPl = (rng) => { const n = noun(rng); return /(s|sh|ch|x)$/.test(n) ? n + 'es' : n + 's'; };
const adj = (rng) => (rng() < 0.22 ? pick(rng, REAL_ADJ) : suffixed(rng, root(rng), pick(rng, ADJ_SUF)));
const adv = (rng) => (rng() < 0.35 ? pick(rng, REAL_ADV) : suffixed(rng, root(rng), pick(rng, ADV_SUF)));
const verb = (rng) => suffixed(rng, root(rng), pick(rng, VERB_SUF));
const gerund = (rng) => suffixed(rng, root(rng), pick(rng, GERUND_SUF));
const np = (rng, names) => {
  const r = rng();
  if (r < 0.12 && names && names.length) return pick(rng, names);
  if (r < 0.2) return 'the ' + nounPl(rng);
  return pick(rng, DET) + ' ' + (rng() < 0.42 ? adj(rng) + ' ' : '') + noun(rng);
};
const pp = (rng, names) => pick(rng, PREP) + ' ' + np(rng, names);
const subj = (rng, names) => (rng() < 0.45 ? pick(rng, PRON) : np(rng, names));

function clause(rng, names) {
  switch (Math.floor(rng() * 10)) {
    case 0: return subj(rng, names) + ' ' + verb(rng) + ' ' + pp(rng, names);
    case 1: return subj(rng, names) + ' ' + pick(rng, AUX) + ' ' + verb(rng) + ' ' + np(rng, names);
    case 2: return subj(rng, names) + ' ' + verb(rng) + ' ' + adv(rng);
    case 3: return 'there was ' + np(rng, names) + ' ' + pp(rng, names);
    case 4: return subj(rng, names) + ' ' + verb(rng) + ' ' + pick(rng, OBJ_PRON) + ' ' + pp(rng, names);
    case 5: { const s = subj(rng, names); return s + (/^(they|we|you)$/.test(s) ? ' were ' : ' was ') + gerund(rng) + ' ' + pp(rng, names); }
    case 6: return np(rng, names) + ' ' + verb(rng) + ' ' + np(rng, names) + ' ' + pp(rng, names);
    case 7: return 'it was ' + adj(rng) + ', and ' + subj(rng, names) + ' ' + verb(rng);
    case 8: return subj(rng, names) + ' ' + verb(rng) + ' ' + np(rng, names) + ', ' + adv(rng);
    default: return subj(rng, names) + ' ' + pick(rng, AUX) + ' ' + verb(rng) + ' ' + pp(rng, names) + ' ' + pp(rng, names);
  }
}

export function makeName(rng) {
  return (rng() < 0.45 ? pick(rng, NAMES_A) + ' ' : '') + cap(makeWord(rng, 2));
}

function narrative(rng, names) {
  let s = clause(rng, names);
  const r = rng();
  if (r < 0.38) s += (rng() < 0.6 ? ', ' : ' ') + pick(rng, CONJ) + ' ' + clause(rng, names);
  else if (r < 0.48) s += '; ' + clause(rng, names);
  else if (r < 0.56) s += ' \u2014 ' + np(rng, names) + ' \u2014';
  else if (r < 0.64) s = cap(adv(rng)) + ', ' + s;
  else if (r < 0.7) s = cap(gerund(rng)) + ' ' + pp(rng, names) + ', ' + s;
  return s;
}

export function makeSentence(rng, names) {
  const s = narrative(rng, names);
  return cap(s.trim()) + (s.endsWith('\u2014') ? '' : pick(rng, END));
}

function dialogue(rng, names) {
  const who = names && names.length ? pick(rng, names) : cap(makeWord(rng, 2));
  const said = pick(rng, SAID);
  const a = cap(clause(rng, names));
  const q = rng() < 0.3 ? '?' : rng() < 0.15 ? '!' : '';
  const r = rng();
  if (r < 0.4) return '\u201C' + a + (q || ',') + '\u201D ' + said + ' ' + who + '.';
  if (r < 0.7) {
    const b = clause(rng, names);
    return '\u201C' + a + ',\u201D ' + said + ' ' + who + ', \u201C' + b + (q || '.') + '\u201D';
  }
  if (r < 0.85) return who + ' ' + said + ', \u201C' + a + (q || '.') + '\u201D';
  return '\u201C' + a + (q || '.') + '\u201D';
}

export function makeParagraph(rng, names) {
  if (rng() < 0.22) {
    // a dialogue paragraph, maybe followed by a little narration
    let p = dialogue(rng, names);
    if (rng() < 0.4) p += ' ' + makeSentence(rng, names);
    return p;
  }
  const n = 2 + Math.floor(rng() * 5);
  const out = [];
  for (let i = 0; i < n; i++) out.push(rng() < 0.1 ? dialogue(rng, names) : makeSentence(rng, names));
  return out.join(' ');
}

export function makeTitle(rng) {
  const forms = [
    () => 'The ' + cap(noun(rng)) + ' of ' + cap(makeWord(rng, 2)),
    () => cap(makeWord(rng, 2)) + ' & ' + cap(makeWord(rng, 2)),
    () => 'A ' + cap(adj(rng)) + ' ' + cap(noun(rng)),
    () => 'The ' + cap(makeWord(rng, 3)),
    () => cap(gerund(rng)) + ' ' + cap(makeWord(rng, 2)),
    () => 'The ' + cap(adj(rng)) + ' ' + cap(nounPl(rng)),
    () => cap(noun(rng)) + ' ' + cap(pick(rng, PREP)) + ' the ' + cap(noun(rng)),
  ];
  return pick(rng, forms)();
}

// A book is consistent across its pages: same title, author, cast of names.
export function makeBook(seed) {
  const rng = mulberry32(seed);
  const names = [];
  for (let i = 0; i < 4; i++) names.push(makeName(rng));
  return {
    seed,
    title: makeTitle(rng),
    author: cap(makeWord(rng, 1)) + '. ' + cap(makeWord(rng, 2)) + (rng() < 0.5 ? 'son' : ''),
    names,
    startPage: 3 + Math.floor(rng() * 380),
    hue: Math.floor(rng() * 360),
    // print style of this edition, so every page of a book looks consistent
    style: {
      age: rng(),                    // 0 crisp modern paperback .. 1 foxed old hardback
      size: 17.5 + rng() * 1.5,      // body type size (px on the 512-wide page)
      chapterStyle: Math.floor(rng() * 3),
      folioTop: rng() < 0.35,        // folio in the running head instead of the foot
      redHeads: rng() < 0.3,         // two-colour chapter heads (with misregistration)
    },
  };
}

export function makePage(book, index) {
  const rng = mulberry32(book.seed * 31 + index * 7919 + 17);
  const chapterStart = index === 0 || rng() < 0.12;
  const paragraphs = [];
  const n = 5 + Math.floor(rng() * 4);
  for (let i = 0; i < n; i++) paragraphs.push(makeParagraph(rng, book.names));
  const backParagraphs = [];
  for (let i = 0; i < 7; i++) backParagraphs.push(makeParagraph(rng, book.names));
  const ci = Math.floor(rng() * ROMAN.length);
  const epigraph = chapterStart && rng() < 0.55
    ? { text: makeSentence(rng, book.names), source: cap(makeWord(rng, 2)) + ', ' + makeTitle(rng) }
    : null;
  // a section break (* * *) somewhere on the back side or a non-opening front
  const sectionBreak = rng() < 0.25 ? { side: chapterStart ? 1 : (rng() < 0.5 ? 0 : 1), at: 1 + Math.floor(rng() * 3) } : null;
  const footnote = rng() < 0.18 ? { side: rng() < 0.5 ? 0 : 1, para: Math.floor(rng() * 2), text: makeSentence(rng, book.names) } : null;
  return {
    number: book.startPage + index * 2,
    chapter: chapterStart ? 'Chapter ' + ROMAN[ci] : null,
    chapterNum: chapterStart ? ci + 1 : 0,
    chapterWord: chapterStart ? NUMWORD[ci] : null,
    chapterTitle: chapterStart ? makeTitle(rng) : null,
    epigraph,
    sectionBreak,
    footnote,
    paragraphs,
    backParagraphs,
    stamp: rng() < 0.35,
    coffee: rng() < 0.18,
    rng: mulberry32(book.seed + index * 13),
  };
}
