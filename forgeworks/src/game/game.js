// Game layer: Free Forge (sandbox, everything unlocked) and Career (contracts, coins,
// reputation, metal tiers). Persists to localStorage. Contract design from
// research/07-game-design.md.
import { METALS } from '../core/metals.js';

export const TIERS = [
  { tier: 0, name: 'Soft Metals', rep: 0 },
  { tier: 1, name: 'Copper Age', rep: 3 },
  { tier: 2, name: 'Precious & Iron', rep: 8 },
  { tier: 3, name: 'Carbon Steels', rep: 15 },
  { tier: 4, name: 'Alloys of Industry', rep: 24 },
  { tier: 5, name: 'Legendary', rep: 36 },
];

// station, metal, target (station-specific), reward, minimum grade
export const CONTRACTS = [
  { id: 'lead-ingot', title: 'Fishing Weights', client: 'Old Marta, harbour', station: 'foundry', metal: 'lead', target: { mold: 'ingot' }, reward: 40, rep: 1, text: 'Melt lead scrap and pour a clean ingot. No cold shuts!' },
  { id: 'tin-coins', title: 'Pewter Tokens', client: 'The Brass Lantern tavern', station: 'foundry', metal: 'tin', target: { mold: 'coin' }, reward: 60, rep: 1, text: 'Cast a tray of tavern tokens in tin.' },
  { id: 'cu-press', title: 'Crush Test: Copper', client: 'Materials Lab', station: 'press', metal: 'copper', target: { test: 'compress' }, reward: 50, rep: 1, text: 'Show the apprentices how ductile copper flows under 20 tonnes.' },
  { id: 'al-bar', title: 'Aluminium Billet', client: 'Kite & Sons', station: 'foundry', metal: 'aluminum', target: { mold: 'bar' }, reward: 80, rep: 1, text: 'Pour an aluminium bar. Skim your dross.' },
  { id: 'cu-bar', title: 'Copper Bus Bar', client: 'Eastside Electric', station: 'forge', metal: 'copper', target: { shape: 'flat' }, reward: 90, rep: 1, text: 'Forge a copper bar flat to the template.' },
  { id: 'spark-id', title: 'Mystery Scrap', client: 'Scrapyard Sal', station: 'grind', metal: 'c1095', target: { mode: 'identify' }, reward: 70, rep: 1, text: 'Identify the steel by its spark signature.' },
  { id: 'bronze-bell', title: 'Ship\'s Bell Blank', client: 'Harbour Master', station: 'foundry', metal: 'bronze', target: { mold: 'gear' }, reward: 160, rep: 2, text: 'Cast a bronze blank. Bronze sings when it\'s sound.' },
  { id: 'mild-taper', title: 'Tent Stakes', client: 'Ridge Outfitters', station: 'forge', metal: 'mild', target: { shape: 'taper' }, reward: 110, rep: 2, text: 'Draw a mild steel bar to a point.' },
  { id: 'butt-weld', title: 'Gate Repair', client: 'Mrs. Okafor', station: 'weld', metal: 'mild', target: { process: 'mig' }, reward: 120, rep: 2, text: 'MIG a full-length butt weld. Even ripples, no burn-through.' },
  { id: 'cut-stock', title: 'Cut to Length', client: 'Delgado Fabrication', station: 'grind', metal: 'mild', target: { mode: 'cut' }, reward: 80, rep: 1, text: 'Cut the bar through with the cut-off wheel.' },
  { id: 'mild-twist', title: 'Fire Poker', client: 'Hearth & Home', station: 'forge', metal: 'mild', target: { shape: 'twist' }, reward: 150, rep: 2, text: 'Forge a decorative twist into a square bar.' },
  { id: 'castiron-snap', title: 'Brittle Fracture Demo', client: 'Materials Lab', station: 'press', metal: 'castiron', target: { test: 'compress' }, reward: 100, rep: 2, text: 'Show why you never hammer cast iron.' },
  { id: 'silver-polish', title: 'Mirror Finish', client: 'Lune Jewellers', station: 'grind', metal: 'silver', target: { mode: 'polish' }, reward: 220, rep: 2, text: 'Buff sterling to a flawless mirror.' },
  { id: 'chisel', title: 'Cold Chisel', client: 'Stonecutters Guild', station: 'forge', metal: 'c1045', target: { shape: 'taper', heatTreat: true }, reward: 260, rep: 3, text: 'Forge a taper, harden it, temper to purple-blue.' },
  { id: 'gold-ingot', title: 'Bullion Bar', client: 'Vault 9', station: 'foundry', metal: 'gold', target: { mold: 'ingot' }, reward: 600, rep: 3, text: 'Pour a 24k ingot. Every gram counts.' },
  { id: 'knife', title: 'Chef\'s Knife Blank', client: 'Bistro Fennel', station: 'forge', metal: 'c1095', target: { shape: 'blade', heatTreat: true }, reward: 380, rep: 3, text: 'Forge a blade profile, quench in oil, temper to straw.' },
  { id: 'tig-ss', title: 'Brewery Pipe Weld', client: 'Hopworks Brewing', station: 'weld', metal: 'stainless', target: { process: 'tig' }, reward: 420, rep: 3, text: 'TIG stainless with a straw-to-blue heat tint. Stack those dimes.' },
  { id: 'stick-plate', title: 'Excavator Bucket', client: 'Granite Quarry', station: 'weld', metal: 'mild', target: { process: 'stick' }, reward: 300, rep: 3, text: 'Stick-weld the seam and chip the slag.' },
  { id: 'ti-crush', title: 'Aerospace Coupon', client: 'Skyline Aero', station: 'press', metal: 'titanium', target: { test: 'compress' }, reward: 400, rep: 3, text: 'Crush-test a titanium coupon.' },
  { id: 'damascus', title: 'Damascus Billet', client: 'A collector', station: 'forge', metal: 'damascus', target: { shape: 'flat', fold: true }, reward: 900, rep: 4, text: 'Draw out and fold a pattern-welded billet, then etch it.' },
  { id: 'tungsten-shatter', title: 'Penetrator Test', client: 'Ministry of Defence (hush)', station: 'press', metal: 'tungsten', target: { test: 'compress' }, reward: 700, rep: 4, text: 'Find out what 3400°C-melting tungsten does under load.' },
  { id: 'meteor', title: 'Sky-Iron Blade', client: 'The Astronomer', station: 'forge', metal: 'meteoric', target: { shape: 'blade' }, reward: 2400, rep: 6, text: 'Forge iron that fell from the sky. Do not waste a gram.' },
];

const KEY = 'forgeworks.save.v1';

export class Game {
  constructor() {
    this.mode = 'free';
    this.coins = 150;
    this.rep = 0;
    this.done = {};
    this.activeContract = null;
    this.stats = { hits: 0, welds: 0, pours: 0, sparks: 0, breaks: 0 };
    this.listeners = new Set();
    this.load();
  }

  load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s) Object.assign(this, { coins: s.coins, rep: s.rep, done: s.done || {}, mode: s.mode || 'free', stats: { ...this.stats, ...(s.stats || {}) } });
    } catch (e) { /* ignore */ }
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify({ coins: this.coins, rep: this.rep, done: this.done, mode: this.mode, stats: this.stats })); } catch (e) { /* ignore */ }
  }

  on(fn) { this.listeners.add(fn); }
  emit() { for (const f of this.listeners) f(this); }

  get tier() { let t = 0; for (const T of TIERS) if (this.rep >= T.rep) t = T.tier; return t; }

  metalUnlocked(id) {
    if (this.mode === 'free') return true;
    return (METALS[id]?.tier ?? 99) <= this.tier;
  }

  availableContracts() {
    return CONTRACTS.map((c) => ({ ...c, locked: !this.metalUnlocked(c.metal), done: !!this.done[c.id] }));
  }

  accept(id) {
    this.activeContract = CONTRACTS.find((c) => c.id === id) || null;
    this.emit();
    return this.activeContract;
  }

  /**
   * Stations report finished work here.
   * r = { station, metal, quality: 0..1, title, stats:[[k,v]] }
   * Returns {grade, reward, contract}
   */
  complete(r) {
    const q = Math.max(0, Math.min(1, r.quality));
    const grade = q >= 0.92 ? 'S' : q >= 0.8 ? 'A' : q >= 0.65 ? 'B' : q >= 0.5 ? 'C' : q >= 0.3 ? 'D' : 'F';
    const c = this.activeContract;
    let reward = 0, contract = null;
    const m = METALS[r.metal];
    if (c && c.station === r.station && c.metal === r.metal && q >= 0.3) {
      const mult = { S: 1.5, A: 1.2, B: 1.0, C: 0.8, D: 0.5, F: 0 }[grade];
      reward = Math.round(c.reward * mult);
      if (!this.done[c.id] || this.done[c.id] < q) { this.rep += c.rep * (grade === 'S' ? 2 : 1); }
      this.done[c.id] = Math.max(this.done[c.id] || 0, q);
      contract = c;
      this.activeContract = null;
    } else {
      // free work still sells for scrap/material value
      reward = Math.round(q * 25 * Math.max(0.5, Math.log10((m?.price || 1) * 10)));
    }
    this.coins += reward;
    this.save();
    this.emit();
    return { grade, reward, contract };
  }

  bump(stat, n = 1) { this.stats[stat] = (this.stats[stat] || 0) + n; }
}
