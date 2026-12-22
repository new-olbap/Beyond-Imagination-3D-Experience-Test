import { STRINGS } from './strings.js';

const STORE = 'please-do-not-touch', QUALITY = ['auto', 'ultra', 'high', 'balanced', 'performance'], IDLE = 4000;
// The corner of the page, cracked: a hairline at rest, the gold seam that mends it. x = 0 is the right edge of the window.
const HAIR = 'M-53 -2.0Q-42.9 4.9 -36 15.0Q-24.8 24.7 -11 30.0Q1.3 36.2 11 46.0Q34 70.1 62 88.0M-24.2 23.6Q-29.2 31.6 -28.5 41';
const GOLD = 'M-53.4 -1.4Q-43.5 5.6 -36.7 15.6Q-25.3 25.4 -11.3 30.7Q0.8 36.9 10.4 46.6Q33.5 70.7 61.6 88.6L62.4 87.4Q34.4 69.5 11.6 45.4Q1.8 35.6 -10.7 29.3Q-24.3 24 -35.3 14.4Q-42.4 4.3 -52.6 -2.6ZM-25.2 23.0Q-30.2 31.4 -29.2 41.1Q-22.3 63 -21.3 85.9Q-27.8 118.3 -24.6 151.1Q-18 182.2 -19.4 213.9Q-22.7 238.9 -22.1 264.0Q-18 290.9 -19.1 318.0L-18.9 318.0Q-17.3 290.9 -20.9 264.0Q-21.2 238.9 -17.6 214.1Q-16.5 182.1 -23.4 150.9Q-26.3 118.2 -19.7 86.1Q-20.7 62.9 -27.8 40.9Q-28.3 31.8 -23.2 24.3ZM-25.5 133.6Q-16.6 138.9 -9.4 146.4Q-1.6 155.4 8.6 161.5Q34 181.6 61.7 198.5L62.3 197.5Q34.7 180.6 9.4 160.5Q-0.7 154.4 -8.6 145.6Q-15.5 137.6 -24.4 131.8ZM-21.3 234.6Q-16.8 238.4 -11.3 240.5Q1.3 249.2 10.6 261.4Q34.9 283.5 61.7 302.4L62.3 301.6Q35.6 282.6 11.4 260.6Q2 248.3 -10.7 239.5Q-15.9 237.2 -20 233.2Z';
const page = document.documentElement;

// One line of the label changes: the old words leave first, pinned where they were whatever the new ones do to the layout.
const now = line => line.querySelector('span:not(.out)');
const leave = (span, pin = 0) => { span.className = 'out'; span.style.cssText = `bottom: ${pin}px`; setTimeout(() => span.remove(), 400); };
const enter = (line, text) => { const span = Object.assign(document.createElement('span'), { className: 'next', textContent: text }); line.append(span); return span; };
const show = (span, wait = 350) => { span.getBoundingClientRect(); span.className = 'in'; span.style.transitionDelay = `${wait}ms`; }; // it has to be laid out once, unseen, to fade in

/** The museum label: the only voice and the only interface of the work.
 *  Lines are keys ('moon.note'), keys with variables (['count', { k, n }]) or plain text; keys follow a change of language by themselves. */
export class UI {
  #label; #live; #caption; #mark; #menu; #stats; #timer; #saved = {}; #said = 'wait'; #told = {}; #before = null; #passing;

  constructor(root) {
    try { Object.assign(this.#saved, JSON.parse(localStorage.getItem(STORE))); } catch { /* a sandboxed frame has no storage */ }
    this.onChange = {}; // sound(on) quality(id) fullscreen(on) motion(calm) lang(code) restart()
    this.state = { sound: true, quality: 'auto', motion: matchMedia('(prefers-reduced-motion: reduce)').matches, ...this.#saved, lang: page.lang };
    if (!QUALITY.includes(this.state.quality)) this.state.quality = 'auto';
    this.ready = document.fonts.load('24px Label'); // drawLabel needs the face

    const toggle = (name, i) => `<label style="--i:${i}"><input type="checkbox" role="switch" name="${name}"><span data-t="menu.${name}"></span></label>`;
    const choice = (name, value, attr) => `<label><input type="radio" name="${name}" value="${value}"><span ${attr}</span></label>`;
    root.insertAdjacentHTML('beforeend', `
      <div id="shade"></div><div id="caption" aria-hidden="true"><p class="title"></p><p class="note"></p><p class="hint"></p></div>
      <div id="chrome">
        <button id="mark" type="button" aria-label="Menu" aria-expanded="false" aria-controls="menu"><svg viewBox="-60 0 120 340" aria-hidden="true"><path d="${HAIR}"/></svg><svg class="gilt" viewBox="-60 0 120 340" aria-hidden="true"><path d="${GOLD}"/></svg></button>
        <form id="menu">
          ${toggle('sound', 0)}
          <div class="row" style="--i:1" role="radiogroup" aria-labelledby="picture"><span id="picture" data-t="menu.picture"></span>${QUALITY.map(q => choice('quality', q, `data-t="quality.${q}">`)).join('')}</div>
          ${toggle('full', 2)}
          ${toggle('motion', 3)}
          <div class="row" style="--i:4" role="radiogroup" aria-label="English / Français">${choice('lang', 'en', 'lang="en">English')}${choice('lang', 'fr', 'lang="fr">Français')}</div>
          <button type="button" name="restart" style="--i:5"><span data-t="menu.restart"></span></button>
        </form>
      </div>
      <p id="stats" aria-hidden="true"></p>`);
    const $ = s => root.querySelector(s);
    this.#label = $('#label'); this.#live = $('#live'); this.#caption = $('#caption'); this.#mark = $('#mark'); this.#menu = $('#menu'); this.#stats = $('#stats');
    this.#label.ariaHidden = 'true'; // from now on the live region speaks for it
    if (!document.fullscreenEnabled) this.#menu.elements.full.parentNode.remove(); // iPhone, sandboxed frame
    this.#translate();

    this.#mark.onclick = () => this.#open(!this.#isOpen);
    this.#menu.onchange = ({ target: { name, type, value, checked } }) => name === 'full' ? this.#fullscreen() : this.#set(name, type === 'radio' ? value : checked);
    this.#menu.elements.restart.onclick = () => { this.#open(false); this.onChange.restart?.(); };
    document.addEventListener('fullscreenchange', () => { this.#sync(); this.onChange.fullscreen?.(!!document.fullscreenElement); });
    // The chrome never strikes the page behind it. The window listeners below capture, so they still hear everything.
    for (const type of ['pointerdown', 'keydown']) $('#chrome').addEventListener(type, e => e.stopPropagation());
    addEventListener('pointerdown', e => { if (this.#isOpen && !e.target.closest('#menu, #mark')) this.#open(false); }, true);
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const key = e.key.toLowerCase();
      if (key === 'm') this.#set('sound', !this.state.sound);
      if (key === 'f' && document.fullscreenEnabled) this.#fullscreen();
      if (key === 'escape') this.#isOpen ? (this.#open(false), this.#mark.focus()) : document.activeElement.blur(); // the second one gives the keyboard back to the page
    }, true);
    for (const type of ['pointermove', 'pointerdown', 'keydown']) addEventListener(type, () => this.idle(), { capture: true, passive: true });
    this.idle();
  }

  get lang() { return this.state.lang; }

  t(key, vars) {
    const s = STRINGS[this.lang][key] ?? key, v = { ...vars };
    for (const k in v) {
      if (v[k] instanceof Date) v[k] = v[k].toLocaleDateString(this.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, this.lang === 'fr' ? '1er ' : '1 ').replaceAll(' ', '\u00a0');
      else if (typeof v[k] === 'number') v[k] = v[k].toLocaleString(this.lang);
    }
    if (v.k && v.n) v.k = v.n.slice(0, Math.max(0, v.n.length - v.k.length)).replace(/\d/g, '\u2007').replace(',', '\u2008') + v.k; // a running count is as wide as its total
    return s.replaceAll('|', ' ').replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
  }

  /** The label in the middle of the page. */
  page(key) {
    this.#said = key;
    const text = this.#live.textContent = this.t(key), old = now(this.#label);
    if (old?.textContent === text) return;
    if (old) leave(old);
    show(enter(this.#label, text));
  }

  /** While the page says "Please wait.": a hairline under the words, as long as the share of the work that has arrived. */
  progress(k) { now(this.#label)?.style.setProperty('--got', k); }

  /** Immediate: the porcelain underneath carries the same words at the same place (see drawLabel). */
  hidePage() { this.#said = null; this.#label.replaceChildren(); page.classList.remove('blank'); }

  /** For screen readers: a sentence that the picture shows by itself. */
  say(key) { this.#live.textContent = this.t(key); }

  /** The page label as a texture: black on transparent, every glyph where the DOM puts it. Await `ready` first. */
  drawLabel(key, scale = devicePixelRatio) {
    const groups = (STRINGS[this.lang][key] ?? key).split('|'), text = groups.join(' '), dpr = devicePixelRatio;
    const probe = Object.assign(document.createElement('span'), { textContent: text }), foot = document.createElement('i'), range = document.createRange();
    probe.style.visibility = 'hidden'; foot.style.cssText = 'display:inline-block'; this.#label.append(probe);
    const x = [...text].map((_, i) => { range.setStart(probe.firstChild, i); range.setEnd(probe.firstChild, i + 1); return range.getBoundingClientRect().left; });
    probe.append(foot); // an empty inline block stands on the baseline
    const base = Math.round(foot.getBoundingClientRect().bottom * dpr) / dpr, { fontSize, fontFamily } = getComputedStyle(probe), pad = parseFloat(fontSize) / 2; probe.remove();

    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'), type = () => { ctx.font = `${fontSize} ${fontFamily}`; ctx.textRendering = 'geometricPrecision'; };
    type();
    let at = 0;
    const words = groups.map(word => {
      const ink = [...word].map((c, i) => { const m = ctx.measureText(c), o = x[at + i]; return [o - m.actualBoundingBoxLeft, base - m.actualBoundingBoxAscent, o + m.actualBoundingBoxRight, base + m.actualBoundingBoxDescent]; }).filter((_, i) => word[i] !== ' ');
      at += word.length + 1;
      const [l, t, r, b] = [Math.min, Math.min, Math.max, Math.max].map((f, i) => f(...ink.map(box => box[i])));
      return { text: word, x: l, y: t, w: r - l, h: b - t };
    });
    const whole = f => Math.ceil(f * dpr) / dpr, l = -whole(pad - Math.min(...words.map(w => w.x))), t = -whole(pad - Math.min(...words.map(w => w.y))); // the box sits on the pixel grid of the screen
    const w = whole(Math.max(...words.map(w => w.x + w.w)) + pad - l), h = whole(Math.max(...words.map(w => w.y + w.h)) + pad - t);
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    type(); ctx.scale(canvas.width / w, canvas.height / h); [...text].forEach((c, i) => ctx.fillText(c, x[i] - l, base - t));
    return { canvas, rect: { x: l, y: t, w, h }, words };
  }

  /** The narrator, bottom left. Only the lines that change move. */
  caption({ title, note, hint } = {}) {
    clearTimeout(this.#passing); this.#before = null; this.#told = { title, note, hint };
    const floor = this.#caption.getBoundingClientRect().bottom, height = span => floor - span.getBoundingClientRect().bottom;
    const rows = [...this.#caption.children].map(line => { const old = now(line); return { line, old, text: this.#text(this.#told[line.className]), pin: old && height(old) }; });
    const turn = row => { row.turned = true; if (row.old) leave(row.old, row.pin); if (row.text) row.next = enter(row.line, row.text); };
    for (const row of rows) if ((row.old?.textContent ?? '') !== row.text) turn(row);
    for (const row of rows) if (!row.turned && row.old && height(row.old) !== row.pin) turn(row); // a longer note has pushed the title: it crosses too, it does not jump
    let wait = 350;
    rows.forEach((row, i) => { if (row.next) show(row.next, wait); if (row.turned) wait += [150, 750, 0][i]; }); // the instruction comes after a pause, like a good guide
    this.#live.textContent = [title && this.#text(title) + '.', this.#text(note), this.#text(hint)].filter(Boolean).join(' ');
  }

  /** A live note: figures change in place and in silence, any other sentence crosses. */
  update(note) {
    if (this.#before) return void (this.#before.note = note);
    const text = this.#text(note), span = now(this.#caption.children[1]), shape = s => s.replace(/[\d\s,]+/g, '#');
    if (!span || shape(span.textContent) !== shape(text)) return this.caption({ ...this.#told, note });
    this.#told.note = note;
    if (span.textContent !== text) span.firstChild.data = text;
  }

  clear() { this.caption(); }

  /** Said in passing: whatever the label was saying comes back afterwards. */
  aside(note, ms = 5500) { const before = this.#before ?? this.#told; this.caption({ note }); this.#before = before; this.#passing = setTimeout(() => this.caption(before), ms); }

  /** 0 = white page, 1 = night. The inks swap at the middle, quickly: a grey label on a grey image would be readable by nobody. */
  theme(t) {
    page.classList.toggle('night', t > .5);
    document.querySelector('meta[name=theme-color]').content = t > .5 ? '#0b0d12' : '#f3f1ec'; // the bars of a phone browser follow
  }

  /** Shows the chrome and the cursor, then lets them go. Runs by itself on every movement. */
  idle(ms = IDLE) { clearTimeout(this.#timer); page.classList.remove('idle'); this.#timer = setTimeout(() => page.classList.add('idle'), ms); }

  stats(text) { this.#stats.textContent = text ?? ''; }

  fatal(key = 'nogl') { this.theme(0); page.classList.add('fatal'); this.page(key); }

  get #isOpen() { return this.#mark.ariaExpanded === 'true'; }
  #open(on) { this.#mark.ariaExpanded = on; }
  #text(line) { return line ? this.t(...[line].flat()) : ''; }

  #set(name, value) {
    this.state[name] = this.#saved[name] = value; try { localStorage.setItem(STORE, JSON.stringify(this.#saved)); } catch { /* kept for this visit only */ }
    if (name === 'lang') this.#translate(); else this.#sync();
    this.onChange[name]?.(value);
  }

  #sync() {
    const { sound, motion, quality, lang, full } = this.#menu.elements;
    sound.checked = this.state.sound; motion.checked = this.state.motion; quality.value = this.state.quality; lang.value = this.lang;
    if (full) full.checked = !!document.fullscreenElement;
  }

  #translate() {
    page.lang = this.lang; this.#sync();
    for (const e of this.#menu.querySelectorAll('[data-t]')) e.textContent = this.t(e.dataset.t);
    if (this.#said) this.page(this.#said);
    const told = this.#before ?? this.#told; if (told.title || told.note || told.hint) this.caption(told);
  }

  #fullscreen() { (document.fullscreenElement ? document.exitFullscreen() : page.requestFullscreen()).catch(() => this.#sync()); }
}
