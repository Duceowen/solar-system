  // Translation (Dec 2026). One language for everything on screen: the
  // "Language" setting (state.constellationLang; 0 automatic, 1 English with
  // Latin constellation names, 2.. the languages below). Constellation, star
  // and sky-object names keep their own tables in sky.js; everything else is
  // translated here as it reaches the page, so no code that writes text has to
  // know about it.
  //
  // Catalogues: data/i18n/en.json maps an id to the English text, and
  // data/i18n/<code>.json maps the same id to the translation. Lookup order:
  //   1. the exact text;
  //   2. the text with its numbers taken out (so "Up to about 120 meteors an
  //      hour" matches the entry written with any number), numbers put back in
  //      order;
  //   3. entries with {name} slots (e.g. "{body} greatest elongation"): the
  //      slot's own text is translated too, so names come out translated.
  // Text that matches nothing stays as it is. With ?dbg=1, misses are kept in
  // I18N.misses (text -> count) to find what is not yet translated.
  let I18N_LANGS = ["en", "es", "fr", "de", "pt", "it", "zh", "ja", "ru"];
  let I18N_LOCALES = { en: "en-GB", es: "es-ES", fr: "fr-FR", de: "de-DE", pt: "pt-BR", it: "it-IT", zh: "zh-CN", ja: "ja-JP", ru: "ru-RU" };
  // Numbers as written in the English text: 1,500 / 0.33 / 2026 / 15.
  let I18N_NUM = /\d+(?:[.,]\d+)*/g;
  let I18N = {
    lang: "en",
    want: "en",
    exact: null,
    nums: null,
    slots: [],
    cache: new Map(),
    misses: /[?&]dbg=1/.test(location.search) ? new Map() : null,
    _orig: new WeakMap(),
    _attr: new WeakMap(),
    _obs: null,
    _busy: false,
    // Language code for a setting value (see the top).
    codeFor(setting) {
      setting = setting | 0;
      if (setting >= 2) return I18N_LANGS[setting - 2] || "en";
      if (setting === 1) return "en";
      const sys = String(navigator.language || "en").slice(0, 2).toLowerCase();
      return I18N_LANGS.includes(sys) ? sys : "en";
    },
    locale() {
      return I18N_LOCALES[this.lang] || "en-GB";
    },
    // For dates in text: the chosen language's, or (in English) what the
    // code used before (fallback: "en-US", or undefined = the system's).
    dateLocale(fallback) {
      return this.lang === "en" ? fallback : this.locale();
    },
    // Called whenever the setting may have changed; loads and applies.
    async select(setting) {
      const code = this.codeFor(setting);
      if (code === this.want) return;
      this.want = code;
      let exact = null;
      if (code !== "en") {
        try {
          const get = async (c) => (await fetch(`data/i18n/${c}.json?v=1`, { cache: "no-cache" })).json();
          const [en, tl] = await Promise.all([get("en"), get(code)]);
          if (this.want !== code) return;
          exact = new Map();
          for (const [id, src] of Object.entries(en)) {
            if (id[0] === "_") continue;
            if (typeof tl[id] === "string" && tl[id]) exact.set(src, tl[id]);
            // Left out because it reads the same ("{body} ▾", "Kp 1.00"):
            // still a template, so its slots and numbers are translated.
            else if (/\{[a-z]\w*\}|\d/i.test(src)) exact.set(src, src);
          }
        } catch (err) {
          if (typeof note === "function") note(err);
          return;
        }
      }
      this._build(exact);
      this.lang = code;
      document.documentElement.lang = code;
      this.refresh();
    },
    _build(exact) {
      this.exact = exact;
      this.cache.clear();
      this.nums = null;
      this.slots = [];
      if (!exact) return;
      this.nums = new Map();
      for (const [src, out] of exact) {
        if (/\{[a-z]\w*\}/i.test(src)) {
          // Slots: {name} matches any text; the rest must match exactly.
          const names = [];
          const re = src.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{([a-z]\w*)\\?\}/gi, (m, n) => {
            names.push(n);
            return "(.+?)";
          });
          this.slots.push({ re: new RegExp("^" + re + "$"), names, out });
          continue;
        }
        // Only where the translation keeps the same numbers in the same order
        // (a date rewritten as 14.10.2024 is used exactly, as written).
        const a = src.match(I18N_NUM), b = out.match(I18N_NUM);
        const bare = (x) => x.replace(/[.,\u202F]/g, "");
        if (!a || !b || a.map(bare).join() !== b.map(bare).join()) continue;
        const k = src.replace(I18N_NUM, "\u0001");
        if (!this.nums.has(k)) this.nums.set(k, out.replace(I18N_NUM, "\u0001"));
      }
      // Longest first, so the most specific pattern wins.
      this.slots.sort((x, y) => y.re.source.length - x.re.source.length);
    },
    // Translate one piece of text (whitespace kept round it).
    t(text, vars) {
      if (text == null) return "";
      let s = String(text);
      if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? this.t(String(vars[k])) : m));
      if (!this.exact) return s;
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
      const core = m[2];
      if (!core || !/[A-Za-z]/.test(core)) return s;
      const hit = this._core(core);
      return hit == null ? s : m[1] + hit + m[3];
    },
    _core(core) {
      const c = this.cache.get(core);
      if (c !== undefined) return c;
      let out = this.exact.get(core);
      // With numbers, the template (when there is one) even for an exact
      // match, so the numbers are written the language's way.
      if (/\d/.test(core)) {
        const k = core.replace(I18N_NUM, "\u0001");
        const tpl = this.nums.get(k);
        if (tpl != null) {
          const n = core.match(I18N_NUM);
          let i = 0;
          out = tpl.replace(/\u0001/g, () => this._num(n[i++]));
        }
      }
      if (out == null) {
        for (const S of this.slots) {
          const mm = S.re.exec(core);
          if (!mm) continue;
          const v = {};
          S.names.forEach((n, i) => (v[n] = mm[i + 1]));
          out = S.out.replace(/\{(\w+)\}/g, (x, n) => (n in v ? this.t(v[n]) : x));
          break;
        }
      }
      // A bare measurement (the scale bar's "15,000 km"): just the number.
      if (out == null && /^[-+]?\d[\d.,]*\s?(km|m|km\/s|mag)$/.test(core)) {
        out = core.replace(I18N_NUM, (x) => this._num(x));
        if (this.lang === "ru") out = out.replace("km/s", "км/с").replace("km", "км").replace(/(\d\s?)m$/, "$1м");
      }
      if (out == null && this.misses && /[A-Za-z]{2}/.test(core)) this.misses.set(core, (this.misses.get(core) || 0) + 1);
      if (this.cache.size > 4000) this.cache.clear();
      this.cache.set(core, out == null ? null : out);
      return out == null ? null : out;
    },
    // A number written the English way (1,230.5) in the language's own way:
    // 1.230,5 (de es it pt) or 1 230,5 (fr ru); Chinese and Japanese as English.
    _num(s) {
      const sep = { de: ".,", es: ".,", it: ".,", pt: ".,", fr: "\u202F,", ru: "\u202F," }[this.lang];
      if (!sep || !/[.,]/.test(s)) return s;
      return s.replace(/[.,]/g, (c) => (c === "," ? sep[0] : sep[1]));
    },
    // ---- the page --------------------------------------------------------------
    _skip(el) {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const tag = e.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA" || tag === "INPUT") return true;
        if (e.hasAttribute && e.hasAttribute("data-noi18n")) return true;
      }
      return false;
    },
    _text(node) {
      const v = node.nodeValue;
      let rec = this._orig.get(node);
      if (!rec || v !== rec.out) rec = { src: v, out: v };
      const out = this.t(rec.src);
      rec.out = out;
      this._orig.set(node, rec);
      if (out !== v) node.nodeValue = out;
    },
    _attrs(el) {
      let recs = this._attr.get(el);
      for (const a of ["title", "placeholder", "aria-label"]) {
        if (!el.hasAttribute(a)) continue;
        const v = el.getAttribute(a);
        if (!recs) this._attr.set(el, (recs = {}));
        let rec = recs[a];
        if (!rec || v !== rec.out) rec = { src: v, out: v };
        rec.out = this.t(rec.src);
        recs[a] = rec;
        if (rec.out !== v) el.setAttribute(a, rec.out);
      }
    },
    _walk(root) {
      if (!root) return;
      if (root.nodeType === 3) {
        if (root.parentElement && !this._skip(root.parentElement)) this._text(root);
        return;
      }
      if (root.nodeType !== 1 || this._skip(root)) return;
      this._attrs(root);
      const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => n.nodeType === 1 && (n.tagName === "SCRIPT" || n.tagName === "STYLE" || n.hasAttribute("data-noi18n")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
      });
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (n.nodeType === 3) this._text(n);
        else this._attrs(n);
      }
    },
    // Everything on the page again (after a language change). Text written in
    // another language is put back to its English first.
    refresh() {
      if (!document.body) return;
      this._busy = true;
      this._walk(document.body);
      this._busy = false;
      if (this._obs) this._obs.takeRecords();
    },
    start() {
      if (this._obs || typeof MutationObserver === "undefined") return;
      this._obs = new MutationObserver((list) => {
        if (this._busy || !this.exact) return;
        this._busy = true;
        for (const m of list) {
          if (m.type === "childList") for (const n of m.addedNodes) this._walk(n);
          else if (m.type === "characterData") {
            if (m.target.parentElement && !this._skip(m.target.parentElement)) this._text(m.target);
          } else if (m.type === "attributes") this._attrs(m.target);
        }
        this._busy = false;
        this._obs.takeRecords();
      });
      this._obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["title", "placeholder", "aria-label"] });
    }
  };
  let tx = (s, vars) => I18N.t(s, vars);

