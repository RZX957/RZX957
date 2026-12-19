// DOM layer: overlays, HUD, popups. Kept dumb: game.js tells it what to show.
import { sfx } from './audio.js';
import { DISPATCHER, PAGES_PER_BOOK } from './story.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => el.classList.toggle('hidden', !on);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const ui = {
  async typewriter(el, text, cps = 38, isSkipped = () => false) {
    el.innerHTML = '';
    const span = document.createElement('span');
    const cur = document.createElement('span'); cur.className = 'cur'; cur.innerHTML = '&nbsp;';
    el.append(span, cur);
    for (let i = 0; i < text.length; i++) {
      if (isSkipped()) { span.textContent = text; break; }
      span.textContent += text[i];
      if (text[i] !== ' ' && i % 2 === 0) sfx.type();
      await wait(text[i] === '.' || text[i] === '\n' ? 220 : 1000 / cps);
    }
    return span;
  },

  // Story slides: tap advances (or completes the current line), skip ends.
  playSlides(lines) {
    return new Promise((resolve) => {
      const root = $('intro'), txt = $('intro-text');
      show(root);
      let i = 0, typing = false, skipLine = false, done = false;
      const finish = () => {
        if (done) return; done = true;
        root.removeEventListener('pointerdown', onTap);
        $('intro-skip').removeEventListener('pointerdown', onSkip);
        show(root, false); resolve();
      };
      const next = async () => {
        if (i >= lines.length) { finish(); return; }
        typing = true; skipLine = false;
        await ui.typewriter(txt, lines[i], 40, () => skipLine);
        typing = false; i++;
      };
      const onTap = (e) => {
        if (e.target.id === 'intro-skip') return;
        sfx.unlock();
        if (typing) skipLine = true; else next();
      };
      const onSkip = (e) => { e.stopPropagation(); sfx.click(); finish(); };
      root.addEventListener('pointerdown', onTap);
      $('intro-skip').addEventListener('pointerdown', onSkip);
      next();
    });
  },

  showTitle(stats, hasSave) {
    show($('title'));
    $('title-stats').innerHTML = stats || '';
    show($('btn-reset'), hasSave);
    return new Promise((resolve) => {
      const b = $('btn-start');
      b.textContent = hasSave ? 'BACK TO WORK' : 'CLOCK IN';
      const go = () => { b.removeEventListener('click', go); sfx.unlock(); sfx.click(); show($('title'), false); resolve(); };
      b.addEventListener('click', go);
    });
  },

  hideLoading() { const l = $('loading'); if (l) l.style.display = 'none'; },

  // Phone call: ring until answered, then Dot talks, then accept.
  call(job) {
    return new Promise((resolve) => {
      const root = $('call'), card = $('phone-card');
      show(root); card.classList.add('ringing');
      $('call-status').textContent = 'Incoming call\u2026';
      $('call-lines').innerHTML = '';
      show($('job-card'), false); show($('btn-accept'), false); show($('btn-answer'));
      sfx.ring();
      const ringT = setInterval(() => sfx.ring(), 2600);
      const answer = async () => {
        $('btn-answer').removeEventListener('click', answer);
        clearInterval(ringT);
        sfx.unlock(); sfx.click();
        card.classList.remove('ringing');
        show($('btn-answer'), false);
        $('call-status').textContent = `${DISPATCHER.name} \u00B7 on the line`;
        let skip = false;
        const skipper = () => { skip = true; };
        card.addEventListener('pointerdown', skipper);
        for (const line of job.lines) {
          const p = document.createElement('p');
          $('call-lines').appendChild(p);
          await ui.typewriter(p, line, 55, () => skip);
          p.querySelector('.cur')?.remove();
          if (!skip) await wait(250);
        }
        card.removeEventListener('pointerdown', skipper);
        $('job-title').textContent = `JOB #${job.index + 1} \u2014 ${job.title.toUpperCase()}`;
        const extras = [];
        if (job.wind) extras.push('wind');
        if (job.bins.some((b) => b.vx)) extras.push('moving bin');
        if (job.bins.some((b) => b.kind === 'gold')) extras.push('gold bin x3');
        $('job-meta').textContent = `${job.books} book${job.books > 1 ? 's' : ''} \u00B7 ${job.books * PAGES_PER_BOOK} pages${extras.length ? ' \u00B7 ' + extras.join(' \u00B7 ') : ''}`;
        show($('job-card')); show($('btn-accept'));
      };
      const accept = () => {
        $('btn-accept').removeEventListener('click', accept);
        sfx.click();
        show(root, false);
        resolve();
      };
      $('btn-answer').addEventListener('click', answer);
      $('btn-accept').addEventListener('click', accept);
    });
  },

  showHud(on = true) { show($('hud'), on); },

  setJob(job, booksDone, pageInBook, pagesDone, totalPages) {
    $('hud-title').textContent = `JOB #${job.index + 1} \u00B7 ${job.title.toUpperCase()}`;
    const curBook = Math.min(booksDone + 1, job.books);
    $('hud-sub').textContent = `BOOK ${curBook}/${job.books} \u00B7 PAGE ${Math.min(pageInBook + 1, PAGES_PER_BOOK)}/${PAGES_PER_BOOK}`;
    $('hud-fill').style.width = `${(pagesDone / totalPages) * 100}%`;
    const bk = $('hud-books');
    if (bk.childElementCount !== job.books) { bk.innerHTML = '<i></i>'.repeat(Math.min(job.books, 40)); }
  },

  setCash(cash, bump) {
    const el = $('hud-cash');
    el.textContent = '$' + Math.floor(cash).toLocaleString();
    if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  },
  setRank(r) { $('hud-rank').textContent = r; },

  setStreak(n, mult) {
    show($('chip-streak'), n >= 2);
    $('streak-n').textContent = n;
    $('streak-x').textContent = 'x' + mult;
    $('chip-streak').classList.toggle('hot', n >= 5);
  },

  setWind(w) {
    show($('chip-wind'), !!w);
    $('wind-v').textContent = Math.abs(w).toFixed(1);
    $('wind-arrow').style.transform = `rotate(${w < 0 ? 180 : 0}deg)`;
  },

  hint(text) {
    const h = $('hint');
    if (!text) { show(h, false); return; }
    if (h.textContent !== text || h.classList.contains('hidden')) {
      h.textContent = text; show(h, false); void h.offsetWidth; show(h);
    }
  },

  popup(x, y, text, sub, cls = '') {
    const el = document.createElement('div');
    el.className = 'pop ' + cls;
    el.style.left = Math.max(70, Math.min(window.innerWidth - 70, x)) + 'px';
    el.style.top = Math.max(110, Math.min(window.innerHeight - 80, y)) + 'px';
    el.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
    $('popups').appendChild(el);
    setTimeout(() => el.remove(), 1300);
  },

  flash(alpha = 0.35) {
    const f = $('flash');
    f.style.transition = 'none'; f.style.opacity = alpha;
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.35s'; f.style.opacity = 0; });
  },

  slowmo(on) { document.body.classList.toggle('slowmo', on); },

  summary(job, s, rank) {
    return new Promise((resolve) => {
      show($('summary'));
      $('sum-title').textContent = `Job #${job.index + 1}: ${job.title}`;
      const acc = s.throws ? Math.round((s.made / s.throws) * 100) : 100;
      $('sum-grid').innerHTML = `
        <span>Books disposed</span><b>${job.books}</b>
        <span>Pages binned</span><b>${s.made}</b>
        <span>Pages shredded</span><b>${s.shredded}</b>
        <span>Swishes</span><b>${s.swishes}</b>
        <span>Best streak</span><b>${s.bestStreak}</b>
        <span>Accuracy</span><b>${acc}%</b>`;
      $('sum-rank').textContent = `Rank: ${rank}`;
      const payEl = $('sum-pay');
      let shown = 0;
      const step = Math.max(1, Math.ceil(s.pay / 40));
      const tick = setInterval(() => {
        shown = Math.min(s.pay, shown + step);
        payEl.textContent = '$' + shown.toLocaleString();
        sfx.coin(shown % 5);
        if (shown >= s.pay) clearInterval(tick);
      }, 35);
      const next = () => {
        $('btn-next').removeEventListener('click', next);
        clearInterval(tick);
        sfx.click();
        show($('summary'), false);
        resolve();
      };
      $('btn-next').addEventListener('click', next);
    });
  },
};
