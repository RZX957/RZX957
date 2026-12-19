// Procedural "almost English" text. Real glue words + invented words that
// follow English phonotactics, so a page reads like a book you *should*
// understand but never quite do.
import { mulberry32, pick } from './rng.js';

const ONSETS = ['b','bl','br','c','ch','cl','cr','d','dr','f','fl','fr','g','gl','gr','h','j','k','l','m','n','p','ph','pl','pr','qu','r','s','sc','sh','sk','sl','sm','sn','sp','st','str','sw','t','th','tr','tw','v','w','wh','wr','y','z','','',''];
const VOWELS = ['a','e','i','o','u','a','e','i','o','ea','ee','oo','ou','ai','ie','oa','au','y'];
const CODAS = ['','','','n','r','s','t','d','l','m','nd','nt','st','th','ck','ng','rn','sh','ll','ss','rd','lt','x','ve','ce','se'];
const SUFFIXES = ['','','','','ed','ing','ly','er','ness','ish','ous','ment','less','ful','ow','en','ance'];
const GLUE = ['the','the','the','of','and','and','a','to','in','was','he','she','it','that','his','her','with','for','as','had','on','but','not','at','by','they','from','we','I','would','could','all','there','were','then','upon','so','no','like','when','into','its','one','what','now'];
const NAMES_A = ['Mr.','Mrs.','Lady','Captain','Old','Father','Doctor','Sister','Lord','Aunt'];
const PUNCT = [',', ',', ',', ';', ' —', ':'];
const END = ['.', '.', '.', '.', '!', '?', '…'];

export function makeWord(rng, syll = 0) {
  const n = syll || (rng() < 0.45 ? 1 : rng() < 0.75 ? 2 : 3);
  let w = '';
  for (let i = 0; i < n; i++) {
    w += pick(rng, ONSETS) + pick(rng, VOWELS);
    if (i === n - 1 || rng() < 0.35) w += pick(rng, CODAS);
  }
  if (rng() < 0.22) w += pick(rng, SUFFIXES);
  if (w.length < 2) w += pick(rng, VOWELS) + pick(rng, CODAS);
  return w;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function makeName(rng) {
  return (rng() < 0.4 ? pick(rng, NAMES_A) + ' ' : '') + cap(makeWord(rng, 2));
}

export function makeSentence(rng, names) {
  const len = 6 + Math.floor(rng() * 16);
  const words = [];
  let quote = rng() < 0.12;
  for (let i = 0; i < len; i++) {
    let w;
    const r = rng();
    if (r < 0.44) w = pick(rng, GLUE);
    else if (r < 0.48 && names.length) w = pick(rng, names);
    else w = makeWord(rng);
    if (i > 2 && i < len - 2 && rng() < 0.09) w += pick(rng, PUNCT);
    words.push(w);
  }
  words[0] = cap(words[0]);
  let s = words.join(' ') + pick(rng, END);
  if (quote) s = '\u201C' + s + '\u201D ' + pick(rng, ['said','whispered','muttered','cried','replied']) + ' ' + pick(rng, names) + '.';
  return s;
}

export function makeParagraph(rng, names) {
  const n = 2 + Math.floor(rng() * 5);
  const out = [];
  for (let i = 0; i < n; i++) out.push(makeSentence(rng, names));
  return out.join(' ');
}

export function makeTitle(rng) {
  const forms = [
    () => 'The ' + cap(makeWord(rng)) + ' of ' + cap(makeWord(rng, 2)),
    () => cap(makeWord(rng, 2)) + ' & ' + cap(makeWord(rng, 2)),
    () => 'A ' + cap(makeWord(rng)) + ' ' + cap(makeWord(rng, 2)),
    () => 'The ' + cap(makeWord(rng, 3)),
    () => cap(makeWord(rng, 2)) + ' ' + cap(makeWord(rng)) + 'ing',
  ];
  return pick(rng, forms)();
}

const ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII'];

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
  };
}

export function makePage(book, index) {
  const rng = mulberry32(book.seed * 31 + index * 7919 + 17);
  const chapterStart = index === 0 || rng() < 0.12;
  const paragraphs = [];
  const n = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < n; i++) paragraphs.push(makeParagraph(rng, book.names));
  return {
    number: book.startPage + index * 2,
    chapter: chapterStart ? 'Chapter ' + pick(rng, ROMAN) : null,
    chapterTitle: chapterStart ? makeTitle(rng) : null,
    paragraphs,
    backParagraphs: [makeParagraph(rng, book.names), makeParagraph(rng, book.names), makeParagraph(rng, book.names), makeParagraph(rng, book.names), makeParagraph(rng, book.names)],
    stamp: rng() < 0.35,
    coffee: rng() < 0.18,
    rng: mulberry32(book.seed + index * 13),
  };
}
