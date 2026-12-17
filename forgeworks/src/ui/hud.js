// DOM overlay HUD. Station panels are built from small declarative control specs so
// every station gets a consistent look:  hud.setPanel(title, controls[])
//   control: { type:'select', id, label, options:[[value,label]], value, onChange }
//            { type:'slider', id, label, min, max, step, value, unit, onChange }
//            { type:'buttons', label, buttons:[{id,label,onClick,active,key}] }
//            { type:'toggle', id, label, value, onChange }
//            { type:'text', html }
import { METALS } from '../core/metals.js';

export class Hud {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div id="topbar">
        <div id="logo">FORGE<b>WORKS</b></div>
        <div id="tabs"></div>
        <div id="wallet"><span id="mode"></span><span id="coins">0</span><span id="rep"></span></div>
      </div>
      <div id="panel" class="glass"><h3 id="panel-title"></h3><div id="panel-body"></div></div>
      <div id="readouts" class="glass"></div>
      <div id="contract" class="glass hidden"></div>
      <div id="hint"></div>
      <div id="meter" class="hidden"><div id="meter-fill"></div><div id="meter-sweet"></div><span id="meter-label"></span></div>
      <div id="pops"></div>
      <div id="toasts"></div>
      <div id="modal" class="hidden"><div class="glass" id="modal-body"></div></div>
      <div id="crosshair"></div>
    `;
    this.$ = (s) => root.querySelector(s);
    this.tabs = this.$('#tabs');
    this.panelTitle = this.$('#panel-title');
    this.panelBody = this.$('#panel-body');
    this.readouts = this.$('#readouts');
    this.hintEl = this.$('#hint');
    this.controls = {};
    this._readoutCache = '';
  }

  setTabs(stations, activeId, onSelect) {
    this.tabs.innerHTML = '';
    stations.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'tab' + (s.id === activeId ? ' active' : '');
      b.innerHTML = `<span class="k">${i + 1}</span>${s.icon} ${s.name}`;
      b.onclick = () => onSelect(s.id);
      this.tabs.appendChild(b);
    });
  }

  setWallet(coins, rep, mode) {
    this.$('#coins').textContent = `◈ ${Math.round(coins).toLocaleString()}`;
    this.$('#rep').textContent = rep != null ? `★ ${rep}` : '';
    this.$('#mode').textContent = mode === 'career' ? 'CAREER' : 'FREE FORGE';
  }

  setPanel(title, controls = []) {
    this.panelTitle.textContent = title;
    this.panelBody.innerHTML = '';
    this.controls = {};
    for (const c of controls) this.panelBody.appendChild(this._control(c));
  }

  _control(c) {
    const row = document.createElement('div');
    row.className = 'ctl';
    if (c.type === 'select') {
      row.innerHTML = `<label>${c.label}</label>`;
      const s = document.createElement('select');
      for (const [v, l, disabled] of c.options) {
        const o = document.createElement('option'); o.value = v; o.textContent = l; if (disabled) o.disabled = true; s.appendChild(o);
      }
      s.value = c.value;
      s.onchange = () => c.onChange && c.onChange(s.value);
      s.addEventListener('keydown', (e) => e.stopPropagation());
      row.appendChild(s);
      this.controls[c.id] = s;
    } else if (c.type === 'slider') {
      row.innerHTML = `<label>${c.label} <span class="val"></span></label>`;
      const s = document.createElement('input'); s.type = 'range';
      s.min = c.min; s.max = c.max; s.step = c.step ?? 1; s.value = c.value;
      const val = row.querySelector('.val');
      const fmt = () => { val.textContent = `${(+s.value).toFixed(c.decimals ?? 0)}${c.unit || ''}`; };
      fmt();
      s.oninput = () => { fmt(); c.onChange && c.onChange(+s.value); };
      s.addEventListener('keydown', (e) => e.stopPropagation());
      row.appendChild(s);
      this.controls[c.id] = { el: s, set: (v) => { s.value = v; fmt(); } };
    } else if (c.type === 'buttons') {
      if (c.label) row.innerHTML = `<label>${c.label}</label>`;
      const wrap = document.createElement('div'); wrap.className = 'btns';
      for (const b of c.buttons) {
        const el = document.createElement('button');
        el.className = 'btn' + (b.active ? ' active' : '') + (b.primary ? ' primary' : '');
        el.innerHTML = b.label + (b.key ? ` <span class="k">${b.key}</span>` : '');
        el.onclick = (e) => { e.stopPropagation(); b.onClick && b.onClick(el); };
        if (b.id) this.controls[b.id] = el;
        wrap.appendChild(el);
      }
      row.appendChild(wrap);
    } else if (c.type === 'toggle') {
      row.innerHTML = `<label class="tog"><input type="checkbox" ${c.value ? 'checked' : ''}/> ${c.label}</label>`;
      const cb = row.querySelector('input');
      cb.onchange = () => c.onChange && c.onChange(cb.checked);
      this.controls[c.id] = cb;
    } else if (c.type === 'text') {
      row.innerHTML = c.html;
    }
    return row;
  }

  /** Select of metals; locked metals greyed. */
  metalOptions(filter = () => true, unlocked = () => true) {
    return Object.entries(METALS).filter(([id, m]) => filter(m, id))
      .map(([id, m]) => [id, `${m.name}${unlocked(id) ? '' : ' 🔒'}`, !unlocked(id)]);
  }

  /** readouts: [{label, value, color?, bar? (0..1), barColor?}] */
  setReadouts(items) {
    const html = items.map((r) => {
      const sw = r.color ? `<i style="background:${r.color}"></i>` : '';
      const bar = r.bar != null ? `<div class="bar"><div style="width:${Math.max(0, Math.min(1, r.bar)) * 100}%;background:${r.barColor || '#f0a040'}"></div>${r.mark != null ? `<em style="left:${r.mark * 100}%"></em>` : ''}</div>` : '';
      return `<div class="ro"><span>${r.label}</span><b>${sw}${r.value}</b>${bar}</div>`;
    }).join('');
    if (html !== this._readoutCache) { this.readouts.innerHTML = html; this._readoutCache = html; }
  }

  setHint(html) { if (this.hintEl.innerHTML !== html) this.hintEl.innerHTML = html; }

  setContract(html) {
    const el = this.$('#contract');
    if (!html) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden'); el.innerHTML = html;
  }

  toast(text, kind = '') {
    const t = document.createElement('div');
    t.className = 'toast ' + kind; t.innerHTML = text;
    this.$('#toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3200);
  }

  /** Floating combat-text style pop at screen position. */
  pop(text, x, y, color = '#ffd27a', size = 1) {
    const p = document.createElement('div');
    p.className = 'pop'; p.textContent = text;
    p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.color = color;
    p.style.fontSize = (20 * size) + 'px';
    this.$('#pops').appendChild(p);
    setTimeout(() => p.remove(), 1100);
  }

  /** Charge / timing meter. value 0..1, sweet [a,b] */
  meter(show, value = 0, label = '', sweet = null) {
    const m = this.$('#meter');
    m.classList.toggle('hidden', !show);
    if (!show) return;
    this.$('#meter-fill').style.width = `${value * 100}%`;
    this.$('#meter-label').textContent = label;
    const s = this.$('#meter-sweet');
    if (sweet) { s.style.display = 'block'; s.style.left = `${sweet[0] * 100}%`; s.style.width = `${(sweet[1] - sweet[0]) * 100}%`; } else s.style.display = 'none';
  }

  /** Result card. r = {title, grade, stats:[[k,v]], reward, onClose, extra} */
  showResult(r) {
    const gradeColor = { S: '#ffd84a', A: '#7cf0a0', B: '#7cc8f0', C: '#c0a0f0', D: '#f07c7c', F: '#888' }[r.grade] || '#fff';
    this.modal(`
      <div class="result">
        <div class="grade" style="color:${gradeColor}">${r.grade}</div>
        <h2>${r.title}</h2>
        <table>${(r.stats || []).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
        ${r.reward ? `<div class="reward">+ ◈ ${r.reward}</div>` : ''}
        ${r.extra || ''}
        <button class="btn primary" id="modal-ok">Continue</button>
      </div>`, r.onClose);
  }

  modal(html, onClose) {
    const m = this.$('#modal');
    this.$('#modal-body').innerHTML = html;
    m.classList.remove('hidden');
    const ok = this.$('#modal-ok');
    const close = () => { m.classList.add('hidden'); onClose && onClose(); };
    if (ok) ok.onclick = close;
    this._closeModal = close;
    return this.$('#modal-body');
  }

  closeModal() { if (!this.$('#modal').classList.contains('hidden') && this._closeModal) this._closeModal(); }
  get modalOpen() { return !this.$('#modal').classList.contains('hidden'); }
}

export function tempColorCss(tempC) {
  // approximate display colour for UI swatches
  if (tempC < 450) return '#3a3a3a';
  const stops = [[450, [40, 5, 0]], [550, [110, 10, 0]], [700, [180, 25, 5]], [800, [230, 60, 10]], [900, [255, 110, 20]], [1000, [255, 150, 40]], [1100, [255, 200, 70]], [1250, [255, 235, 150]], [1400, [255, 250, 230]]];
  let a = stops[0], b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) if (tempC >= stops[i][0] && tempC < stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; break; }
  const k = Math.max(0, Math.min(1, (tempC - a[0]) / (b[0] - a[0] || 1)));
  const c = a[1].map((v, i) => Math.round(v + (b[1][i] - v) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
