// Narrative + job generation. The campaign ("The Archive Contract") is
// 10 calls: job N = N books. 55 books total, then Overtime never ends.
import { mulberry32, pick } from './rng.js';

export const GAME_NAME = 'PULP';
export const GAME_SUB = 'POST-SCAN DISPOSAL';
export const PAGES_PER_BOOK = 4;
export const CAMPAIGN_BOOKS = 55;

export const INTRO = [
  '2029. The AI labs ran out of internet to read.',
  'So they bought every book on Earth, and scanned them. Page by page.',
  'The words went into the machine.\nThe paper... didn\u2019t.',
  'Somebody has to get rid of it.',
  'That somebody is you.',
];

export const DISPATCHER = { name: 'DOT', org: 'Pulp & Sons Disposal Co.' };

// Hand-written calls for the campaign.
const CAMPAIGN = [
  {
    title: 'First Day',
    lines: ['Hey, new kid. Dot from Dispatch.', 'Omnivore finished scanning one book overnight. One.', 'Crumple the pages. Get them in the bin. Easy money.'],
    bins: [{ x: 0, z: -2.5 }],
  },
  {
    title: 'Double Shift',
    lines: ['Not bad for a rookie.', 'Two books this time. Some poetry thing. The machine called it "low signal".', 'Same deal. In the bin, kid.'],
    bins: [{ x: 0.35, z: -3.0 }],
  },
  {
    title: 'The Trilogy',
    lines: ['Three books. A whole trilogy. Fantasy. Dragons, probably.', 'Tip: page giving you grief? Swipe it DOWN into the shredder.', 'Pays less, but nobody misses a shredder.'],
    bins: [{ x: -0.45, z: -3.4 }],
  },
  {
    title: 'Air Conditioning',
    lines: ['Four books. Cookbooks.', 'Heads up: facilities left the big fan running down there.', 'Watch the wind. Paper\u2019s light. The fan doesn\u2019t care about your feelings.'],
    bins: [{ x: 0.2, z: -3.3 }],
    wind: 0.9,
  },
  {
    title: 'The Gold Can',
    lines: ['Five books. Self-help. Omnivore said they were "redundant".', 'Management put out a GOLD bin. Further back.', 'Triple pay if you can hit it. Your call.'],
    bins: [{ x: -0.55, z: -2.8 }, { x: 0.7, z: -4.6, kind: 'gold' }],
  },
  {
    title: 'Janitor Gary',
    lines: ['Six books. Encyclopedias. Heavy stuff, lighter after scanning.', 'Gary from janitorial is moving the bin around. Don\u2019t ask.', 'He\u2019s on the clock. So are you.'],
    bins: [{ x: 0, z: -3.6, vx: 0.35, minX: -0.9, maxX: 0.9 }],
  },
  {
    title: 'Crosswind',
    lines: ['Seven books. Romance novels. Lots of feelings in those pages.', 'Fan\u2019s turned the other way and somebody cranked it.', 'Long toss today. Lead your shots.'],
    bins: [{ x: 0.3, z: -4.4 }],
    wind: -1.4,
  },
  {
    title: 'Three Cans',
    lines: ['Eight books. Legal textbooks. Thousands of pages of "whereas".', 'You\u2019ve got three bins out there now.', 'Pick your shot. Keep the streak alive, the bonus stacks.'],
    bins: [{ x: -0.8, z: -2.9 }, { x: 0.1, z: -3.9 }, { x: 0.85, z: -5.0, kind: 'gold' }],
  },
  {
    title: 'Gary Got a Fan',
    lines: ['Nine books. Philosophy. The machine says it "already knew all of it".', 'Gary\u2019s moving the bin again. And the fan is back.', 'If you nail this you\u2019re basically management.'],
    bins: [{ x: 0, z: -3.8, vx: 0.45, minX: -1.0, maxX: 1.0 }],
    wind: 1.1,
  },
  {
    title: 'The Archive Contract',
    lines: ['Ten books. The last of the Archive Contract.', 'Everything. Gold can, moving can, wind. The works.', 'Finish this and you\u2019ve personally disposed of fifty-five books. No pressure.'],
    bins: [{ x: -0.75, z: -3.0 }, { x: 0.2, z: -4.2, vx: 0.4, minX: -0.6, maxX: 0.9 }, { x: 1.0, z: -5.4, kind: 'gold' }],
    wind: -1.0,
  },
];

export const ENDING = [
  'ARCHIVE CONTRACT COMPLETE.',
  '55 books. Every page, gone.',
  'Omnivore AI thanks you for your service to human knowledge.',
  '...',
  '*ring ring*',
  'Kid? It\u2019s Dot. They just bought another library.',
  'OVERTIME UNLOCKED. The calls never stop.',
];

const GENRES = ['westerns', 'tax codes', 'poetry anthologies', 'airport thrillers', 'phone books', 'diaries', 'manuals for fax machines', 'vampire sagas', 'children\u2019s books', 'textbooks', 'maps', 'sheet music', 'lost manuscripts', 'love letters', 'philosophy', 'cookbooks', 'grandma\u2019s recipes', 'atlases', 'comic books', 'dictionaries'];
const REASONS = ['the model "already understood them"', 'they scored low on vibes', 'the tokens were "mid"', 'legal said so', 'nobody will ever ask about them', 'the machine got bored', 'they were too long', 'they were "a training risk"', 'someone in the boardroom sneezed'];
const OPENERS = ['Dot again.', 'You awake? Good.', 'Another one, kid.', 'Bad news, more work. Good news, more pay.', 'Omnivore called. They\u2019re hungry.', 'It\u2019s Dot. Don\u2019t hang up.'];
const CLOSERS = ['Get tossing.', 'In the bin, kid.', 'Clock\u2019s running.', 'Make it rain paper.', 'Don\u2019t break your streak.', 'You know the drill.'];

export function jobDef(index) {
  // index: 0-based job number
  if (index < CAMPAIGN.length) {
    const c = CAMPAIGN[index];
    return { index, books: index + 1, title: c.title, lines: c.lines, bins: c.bins, wind: c.wind || 0, campaign: true };
  }
  const n = index - CAMPAIGN.length + 1; // overtime shift number
  const rng = mulberry32(index * 7717 + 3);
  const books = Math.min(10 + n, 20); // shifts stay short enough to finish in one sitting
  const genre = pick(rng, GENRES);
  const lines = [
    pick(rng, OPENERS),
    `${books} books. ${genre.charAt(0).toUpperCase() + genre.slice(1)}. Scrapped because ${pick(rng, REASONS)}.`,
    pick(rng, CLOSERS),
  ];
  const binCount = 1 + Math.floor(rng() * Math.min(3, 1 + n / 2));
  const bins = [];
  for (let i = 0; i < binCount; i++) {
    const far = 2.6 + rng() * Math.min(3, 1 + n * 0.25);
    const b = { x: (rng() - 0.5) * 2.0, z: -far };
    if (rng() < Math.min(0.5, n * 0.08)) { b.vx = (0.25 + rng() * 0.35) * (rng() < 0.5 ? 1 : -1); b.minX = -1; b.maxX = 1; }
    if (i === binCount - 1 && binCount > 1 && rng() < 0.6) b.kind = 'gold';
    bins.push(b);
  }
  const wind = rng() < Math.min(0.7, 0.25 + n * 0.06) ? (rng() - 0.5) * Math.min(3.2, 1.2 + n * 0.2) : 0;
  return { index, books, title: `Overtime #${n}`, lines, bins, wind, campaign: false };
}

export const RANKS = [
  [0, 'Intern'], [3, 'Paper Pusher'], [10, 'Crumple Tech'], [21, 'Senior Tosser'],
  [36, 'Bin Whisperer'], [55, 'Archive Breaker'], [100, 'Pulp Reaper'], [200, 'Paper God'], [500, 'Entropy Itself'],
];
export function rankFor(books) {
  let r = RANKS[0][1];
  for (const [n, name] of RANKS) if (books >= n) r = name;
  return r;
}
