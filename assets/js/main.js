/* ============================================================
   michelelana.it — galleria in stile mikematas.com
   Timeline di miniature e progetto aperto: due stati soltanto.
   L'apertura usa un FLIP: l'immagine cresce dove si trova, senza
   lo scorrimento del track. In timeline ricevono il click solo i
   dispositivi, perché le card si sovrappongono.
   ============================================================ */
(function () {
  'use strict';

  /* La lingua è applicata subito: i testi dell'HTML vengono tradotti prima
     che questo script legga label e tooltip. */
  if (window.MicheleI18n) window.MicheleI18n.applyBody();

  function tr(key) {
    return window.MicheleI18n ? window.MicheleI18n.t(key) : key;
  }
  function format(key, values) {
    var text = tr(key);
    Object.keys(values).forEach(function (k) {
      text = text.replace('{' + k + '}', function () { return values[k]; });
    });
    return text;
  }
  function focusableIn(el) {
    return Array.prototype.slice.call(el.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])'));
  }

  var yearEl = document.getElementById('year');

  var gallery = document.querySelector('.gallery');
  var viewport = gallery.querySelector('.gallery__viewport');
  var track = gallery.querySelector('.gallery__track');
  var slides = Array.prototype.slice.call(gallery.querySelectorAll('.slide'));
  // le card con un visual diverso dal laptop: vanno riallineate su tablet
  var pairSlides = Array.prototype.slice.call(gallery.querySelectorAll('.slide--pachamar'));
  var phoneSlides = Array.prototype.slice.call(gallery.querySelectorAll('.slide--phone'));
  var thumbs = Array.prototype.slice.call(gallery.querySelectorAll('.timeline button'));
  gallery.style.setProperty('--slide-count', slides.length);
  var navButtons = Array.prototype.slice.call(document.querySelectorAll('.nav button[data-panel]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('.panel'));
  var back = document.querySelector('.back');
  var cursor = document.querySelector('.cursor');

  var index = 0;
  var zoomed = false;
  var activePanel = null;
  var panelTrigger = null;
  var FLY = 520;            // durata scattante e fluida dell'enlargement (GPU composited)
  var EASE = 'cubic-bezier(.16,1,.3,1)';
  var touchX = null, touchY = null;
  var pinchDist = null;
  var edgeSwipeConsumed = false;
  var HISTORY_KEY = 'michelelanaView';
  var HOME_STATE = { michelelanaView: 'home' };
  var restoring = false;   // true mentre rimetiamo una vista dopo Back/Forward
  var flipAnim = null, fadeAnims = [];
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mobilePortrait = window.matchMedia('(max-width:600px) and (orientation:portrait)');
  /* Sotto i 600 px (layout mobile, orientazione compresa) resta più
     reattivo solo l'asse dello swipe: soglia di lock più bassa, nessun
     guadagno sulla distanza (1x). Desktop e tablet restano invariati. */
  var mobileSwipe = window.matchMedia('(max-width:600px)');
  var TOUCH_AXIS_PX = 10;
  var MOBILE_TOUCH_AXIS_PX = 6;
  /* Su mobile lo swipe parte solo da una regione centrale, non dai bordi:
     72% di larghezza/altezza con inset simmetrico. */
  var MOBILE_SWIPE_REGION = 0.72;

  /* ---------- tema: auto / chiaro / scuro ---------- */
  var root = document.documentElement;
  var THEME_KEY = 'michelelana-theme';
  var themeToggle = document.querySelector('[data-theme-toggle]');
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  /* ---------- popup info (solo telefono) ---------- */
  var infoToggle = document.querySelector('[data-info-toggle]');
  var infoPopover = document.getElementById('info-popover');
  var infoBackdrop = document.getElementById('info-backdrop');
  var infoClose = infoPopover ? infoPopover.querySelector('[data-info-close]') : null;

  function infoIsOpen() { return !!(infoPopover && !infoPopover.hidden); }
  function closeInfo(restoreFocus) {
    if (!infoIsOpen()) return;
    infoPopover.hidden = true;
    if (infoBackdrop) infoBackdrop.hidden = true;
    if (infoToggle) infoToggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus && infoToggle) infoToggle.focus({ preventScroll: true });
  }
  function openInfo() {
    if (!infoPopover || infoIsOpen() || !mobilePortrait.matches) return;
    infoPopover.hidden = false;
    if (infoBackdrop) infoBackdrop.hidden = false;
    if (infoToggle) infoToggle.setAttribute('aria-expanded', 'true');
    if (infoClose) infoClose.focus({ preventScroll: true });
  }
  if (infoToggle) {
    infoToggle.addEventListener('click', function () {
      if (infoIsOpen()) closeInfo(true);
      else openInfo();
    });
  }
  if (infoClose) infoClose.addEventListener('click', function () { closeInfo(true); });
  document.addEventListener('pointerdown', function (e) {
    if (!infoIsOpen()) return;
    if (infoPopover.contains(e.target) || (infoToggle && infoToggle.contains(e.target))) return;
    closeInfo(false);
  });
  function onMobileChange() { closeInfo(false); }
  if (mobilePortrait.addEventListener) mobilePortrait.addEventListener('change', onMobileChange);
  else if (mobilePortrait.addListener) mobilePortrait.addListener(onMobileChange);

  /* Auto è solo il punto di partenza: al primo clic si passa al tema opposto
     a quello che il sistema sta mostrando, poi si alterna chiaro/scuro. */
  function nextTheme(choice) {
    if (choice === 'auto') return darkQuery.matches ? 'light' : 'dark';
    return choice === 'light' ? 'dark' : 'light';
  }
  function currentChoice() {
    var value = root.getAttribute('data-theme');
    return value === 'light' || value === 'dark' ? value : 'auto';
  }

  function applyTheme(choice, save) {
    choice = choice === 'light' || choice === 'dark' ? choice : 'auto';
    if (choice === 'auto') {
      root.removeAttribute('data-theme');
      if (save) { try { localStorage.removeItem(THEME_KEY); } catch (e) {} }
    } else {
      root.setAttribute('data-theme', choice);
      if (save) { try { localStorage.setItem(THEME_KEY, choice); } catch (e) {} }
    }
    if (themeToggle) {
      var label = tr('theme.' + choice);
      themeToggle.setAttribute('data-state', choice);
      themeToggle.setAttribute('title', tr('theme.prefix') + label);
      themeToggle.setAttribute('aria-label', tr('theme.prefix') + label +
        tr('theme.action') + tr('theme.' + nextTheme(choice)));
    }
    /* Le varianti light/dark seguono il tema scelto, non solo il sistema.
       La funzione è definita nell'head, prima del primo paint. */
    if (window.__themeMedia) window.__themeMedia(choice);
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', function () {
      applyTheme(nextTheme(currentChoice()), true);
    });
  }
  function onSchemeChange() { if (currentChoice() === 'auto') applyTheme('auto', false); }
  if (darkQuery.addEventListener) darkQuery.addEventListener('change', onSchemeChange);
  else if (darkQuery.addListener) darkQuery.addListener(onSchemeChange);
  applyTheme(currentChoice(), false);

  /* Tooltip delle miniature: titolo e anno presi dalla slide corrispondente.
     Il tooltip è un elemento fisso, così non cambia la larghezza della striscia. */
  var tooltip = document.getElementById('thumb-tooltip');
  var hoverCapable = window.matchMedia('(hover:hover) and (pointer:fine)');

  function hideThumbTip() {
    if (!tooltip) return;
    tooltip.classList.remove('is-visible');
  }

  function showThumbTip(button) {
    if (!tooltip) return;
    var rect = button.getBoundingClientRect();
    tooltip.textContent = button.getAttribute('data-tip') || '';
    tooltip.style.left = Math.round(rect.left + rect.width / 2) + 'px';
    tooltip.style.top = Math.round(rect.top - 10) + 'px';
    tooltip.classList.add('is-visible');
  }

  /* Il titolo di ogni miniatura resta anche dopo che l'aria-label è diventato
     "titolo · anno": serve per ricalcolare il tooltip quando cambia lingua. */
  function refreshThumbTips() {
    thumbs.forEach(function (b) {
      if (window.MicheleI18n) {
        var translated = window.MicheleI18n.current(b, 'aria-label');
        if (translated) b.setAttribute('data-title', translated);
      }
      var slide = slides[Number(b.getAttribute('data-go'))];
      var date = slide && slide.querySelector('.slide__date');
      var title = b.getAttribute('data-title') || '';
      var tip = title + (date ? ' · ' + date.textContent.trim() : '');
      b.setAttribute('data-tip', tip);
      b.setAttribute('aria-label', tip);
    });
  }
  refreshThumbTips();

  /* Etichette, annuncio e preload: non toccano lo scroll né la geometria. */
  function slideLabel(i) {
    var h2 = slides[i].querySelector('.slide__text h2');
    return format('gallery.slide', {
      n: i + 1, total: slides.length,
      title: h2 ? h2.textContent.trim() : ''
    });
  }
  function refreshSlideLabels() {
    slides.forEach(function (s, i) { s.setAttribute('aria-label', slideLabel(i)); });
  }
  function updateSlideUi() {
    var fill = gallery.querySelector('.gallery__progress-fill');
    if (fill) fill.style.width = ((index + 1) / slides.length * 100) + '%';
    var status = document.getElementById('gallery-status');
    var text = slideLabel(index);
    if (status && status.textContent !== text) status.textContent = text;
  }
  function preloadNeighbours() {
    [index - 1, index + 1].forEach(function (i) {
      var s = slides[i];
      if (!s) return;
      Array.prototype.forEach.call(s.querySelectorAll('img'), function (img) {
        img.loading = 'eager';
      });
    });
  }
  function refreshHelp() {
    var help = document.getElementById('gallery-help');
    if (help) help.textContent = format('nav.help', { n: slides.length });
  }
  refreshSlideLabels();
  refreshHelp();

  thumbs.forEach(function (b) {
    b.addEventListener('pointerenter', function () {
      if (hoverCapable.matches) showThumbTip(b);
    });
    b.addEventListener('pointerleave', hideThumbTip);
    b.addEventListener('focus', function () { showThumbTip(b); });
    b.addEventListener('blur', hideThumbTip);
  });
  window.addEventListener('resize', hideThumbTip);

  var lastSlideTime = 0;
  var lastWheelTime = 0;
  var yearDigits = [];
  var prevDeltaY = 0;
  var wheelAccumY = 0;

  /* Scorrimento continuo: durante il gesto il track segue il puntatore/delta
     senza transizione; al rilascio si aggancia alla card più vicina al centro. */
  var slideOffsets = [0];
  var centerPx = 0;
  var trackBasePx = 0;
  var dragPx = 0;
  var scrolling = false;
  var snapTimer = null;
  var touchStartOffset = 0;
  var touchAxis = null;

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  /* La distanza del gesto non è amplificata: 1x su tutte le viewport. */
  function gestureDelta(dx) {
    return dx;
  }

  /* Su mobile lo swipe è "armato" solo se parte dentro la regione centrale. */
  function isMobileSwipeStart(touch) {
    if (!mobileSwipe.matches) return true;
    var rect = viewport.getBoundingClientRect();
    var insetX = rect.width * (1 - MOBILE_SWIPE_REGION) / 2;
    var insetY = rect.height * (1 - MOBILE_SWIPE_REGION) / 2;
    return touch.clientX >= rect.left + insetX &&
      touch.clientX <= rect.right - insetX &&
      touch.clientY >= rect.top + insetY &&
      touch.clientY <= rect.bottom - insetY;
  }

  /* ---------- galleria ---------- */
  // 601–1240 px è la viewport tablet: stesse regole fluide del CSS.
  function innerWidth() {
    var w = window.innerWidth;
    if (w <= 600) return w - 40;
    if (w <= 1240) return w - 40;
    return clamp(w - 120, 1000, 1440);
  }

  function cardWidth() {
    var w = window.innerWidth;
    if (w <= 600) return Math.round(w * 0.78);
    if (w <= 1240) return Math.max(220, Math.round((w - 40) * 0.74));
    // la card è una frazione dell'inner: k<1 rende visibile l'enlargement
    var iw = innerWidth();
    return clamp(Math.round(iw * 0.78), 780, 1120);
  }

  // il dispositivo è limitato dall'altezza utile; sui compact lo scala in JS
  function visualMax() {
    var w = window.innerWidth, h = window.innerHeight;
    if (w <= 1240) return Math.min(700, Math.round(h * 1.1));
    return 700;
  }

  // le card si sovrappongono: resta un piccolo spazio tra le immagini
  function overlap(cw, iw) {
    var w = window.innerWidth;
    if (w <= 600) return -16; // 16px di spazio pulito tra card in mobile portrait
    var dev = visualMax() * cw / iw;
    return Math.max(0, Math.round(cw - dev - 60));
  }

  // Strati ha solo il telefono su desktop/tablet: la card si compatta di più
  // Su mobile portrait tutte le card hanno larghezza e spaziatura uniformi
  function isPhoneSlide(s) {
    if (window.innerWidth <= 600) return false;
    return s.classList.contains('slide--phone');
  }

  function extraPhone() {
    if (window.innerWidth <= 600) return 0;
    return window.innerWidth <= 1240 ? 50 : 134;
  }

  /* In timeline il visual sta a destra della colonna di testo: centro la card
     spostando l'inner, non il track, così l'immagine (non il riquadro) resta
     esattamente al centro dello schermo. Pachamar e Strati ricevono lo stesso
     spostamento più la correzione della loro larghezza: gruppi e spaziature
     restano allineati ai laptop. Nessuna misura del DOM (funziona a metà FLIP);
     in zoom e su telefono i valori inline vengono rimossi. */
  function cardAlign() {
    var w = window.innerWidth, h = window.innerHeight;
    if (zoomed || w <= 600) return null;

    var desktop = w > 1240;
    var iw = innerWidth(), cw = cardWidth(), k = cw / iw;
    var ov = overlap(cw, iw), e = extraPhone(), pv = 1.6;
    var col, dnCss, dn, pairW, phoneW;

    if (desktop) {
      // la prima colonna desktop è minmax(260px,360px): si espande a 360
      col = iw - 360 - clamp(w * .05, 40, 90);
      dnCss = Math.min(col, 700);
      dn = dnCss * k;
      pairW = Math.min(col, 540) + clamp(w * .02, 12, 28) + Math.min(col * .22, 130);
      phoneW = Math.min(col, 210);
    } else {
      // il landscape compatto alza il padding inferiore (vedi @media nel CSS)
      var padBottom = (w > h && h <= 520) ? clamp(h * .18, 78, 100) : clamp(h * .11, 64, 104);
      var usableH = h - clamp(h * .09, 56, 96) - padBottom;
      col = iw - clamp(w * .32, 112, 300) - clamp(w * .022, 8, 26);
      dnCss = Math.min(col, 700, usableH * 1.45);
      dn = dnCss * k;
      pairW = Math.min(col * .7, usableH * 1.45) +
              clamp(w * .015, 6, 20) + Math.min(col * .24, usableH * .52);
      phoneW = Math.min(col, 250, usableH * .52);
    }

    // il visual è fissato a destra della colonna: il suo centro è a
    // (iw - dnCss)/2 dall'inner. Il translate parte dal centro dell'inner,
    // quindi lo spostamento va moltiplicato per k (non per k²).
    var pxBase = -k * (iw - dnCss) / 2;

    // Sui tablet più stretti 250px * 1.6 supera la colonna del visual e il
    // telefono verrebbe tagliato dal .slide{overflow:hidden}. Limito lo scale
    // alla larghezza disponibile: il bordo destro torna dentro la card senza
    // toccare i margini che allineano i gruppi. Desktop e mobile invariati.
    if (phoneW > 0) pv = Math.min(pv, dnCss / phoneW);

    var gap = cw - ov - dn;                    // passo tra due laptop vicini
    var phoneShift = (pv - 1) * col * k / 2;   // lo scale sposta il bordo destro

    function slot(ee, gw, shift) {
      var step = 2 * (cw - ov - ee) - dn;      // spazio disponibile tra i vicini
      return {
        px: pxBase + (gw - dn) / 2 - shift,
        margin: (gw + 2 * gap - step) / 2
      };
    }

    return {
      ov: ov, extra: e, pv: pv, pxBase: pxBase,
      pair: slot(0, pairW * k, 0),
      phone: slot(e, phoneW * pv * k, phoneShift)
    };
  }

  function applyCardAlign(a) {
    // tutte le card ricevono lo spostamento che centra il visual; le due
    // speciali lo sovrascrivono qui sotto con il loro valore corretto
    slides.forEach(function (s) {
      var inner = s.querySelector('.slide__inner');
      if (!inner) return;
      if (!a) inner.style.removeProperty('--px');
      else inner.style.setProperty('--px', a.pxBase.toFixed(2) + 'px');
    });
    var special = [
      { list: pairSlides, e: 0, cfg: a && a.pair, ov: a && a.ov },
      { list: phoneSlides, e: a && a.extra, cfg: a && a.phone, ov: a && a.ov }
    ];
    special.forEach(function (s) {
      s.list.forEach(function (el) {
        var inner = el.querySelector('.slide__inner');
        if (!a || !s.cfg) {
          el.style.marginLeft = '';
          el.style.marginRight = '';
          if (inner) inner.style.removeProperty('--px');
          return;
        }
        el.style.marginLeft = (-s.e + s.cfg.margin) + 'px';
        el.style.marginRight = (-(s.ov + s.e) + s.cfg.margin) + 'px';
        if (inner) inner.style.setProperty('--px', s.cfg.px.toFixed(2) + 'px');
      });
    });
  }

  function centerActiveThumb(i) {
    if (i < 0 || i >= thumbs.length) return;
    var thumb = thumbs[i];
    var tl = gallery.querySelector('.timeline');
    if (!thumb || !tl) return;
    if (tl.scrollWidth > tl.clientWidth) {
      var target = thumb.offsetLeft - (tl.clientWidth - thumb.clientWidth) / 2;
      tl.scrollTo({ left: Math.max(0, target), behavior: reduce.matches ? 'auto' : 'smooth' });
    }
  }

  /* L'anno scorre tutti gli anni intermedi in su o in giù, con il tempo che
     si accorcia in modo esponenziale. Ogni cambio di cifra ha un battito da
     calendario: la vecchia esce, un istante vuoto, la nuova entra. */
  var ROLL_START_MS = 120;
  var ROLL_ACCEL = 0.86;
  var ROLL_MIN_MS = 30;
  var ROLL_FADE_MS = 48;
  var ROLL_BLANK_MS = 16;
  var yearRoll = 0;
  var yearTimer = 0;

  function rollDelay(i) {
    return Math.max(ROLL_MIN_MS, Math.round(ROLL_START_MS * Math.pow(ROLL_ACCEL, i)));
  }

  function clearDigitAnim(d) {
    if (d.faceAnim) { d.faceAnim.cancel(); d.faceAnim = null; }
    if (d.ghostAnim) { d.ghostAnim.cancel(); d.ghostAnim = null; }
    if (d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    d.ghost = null;
  }

  function clearYearRoll() {
    yearRoll += 1;
    if (yearTimer) window.clearTimeout(yearTimer);
    yearTimer = 0;
    yearDigits.forEach(clearDigitAnim);
  }

  function setYearDigits(value) {
    var str = String(value);
    if (yearDigits.length === str.length) {
      for (var i = 0; i < yearDigits.length; i++) {
        yearDigits[i].face.textContent = yearDigits[i].yearValue = str.charAt(i);
      }
      return;
    }
    yearEl.textContent = '';
    yearDigits = [];
    for (var j = 0; j < str.length; j++) {
      var digit = document.createElement('span');
      var face = document.createElement('span');
      digit.className = 'year__digit';
      digit.setAttribute('aria-hidden', 'true');
      face.className = 'year__face';
      face.textContent = str.charAt(j);
      digit.appendChild(face);
      digit.face = face;
      digit.yearValue = str.charAt(j);
      yearEl.appendChild(digit);
      yearDigits.push(digit);
    }
  }

  // Aggiorna solo le cifre che cambiano: 18->19 tocca l'ultima, 19->20 tocca
  // le ultime due. Le altre restano ferme.
  function showYear(year, dir, fade) {
    var str = String(year);
    for (var i = 0; i < yearDigits.length; i++) {
      var ch = str.charAt(i);
      var d = yearDigits[i];
      if (d.yearValue === ch) continue;
      clearDigitAnim(d);

      var ghost = document.createElement('span');
      ghost.className = 'year__ghost';
      ghost.textContent = d.yearValue;
      d.appendChild(ghost);
      d.face.textContent = ch;
      d.yearValue = ch;
      d.ghost = ghost;

      if (reduce.matches || !fade || !d.face.animate || !ghost.animate) {
        if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
        d.ghost = null;
        continue;
      }
      var coming = dir > 0 ? '0.35em' : '-0.35em';
      var leaving = dir > 0 ? '-0.35em' : '0.35em';
      var half = Math.round((fade - ROLL_BLANK_MS) / 2);
      var timing = { duration: half, easing: EASE, fill: 'both' };
      (function (digit, oldFace) {
        digit.ghostAnim = oldFace.animate([
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(' + leaving + ')' }
        ], timing);
        digit.faceAnim = digit.face.animate([
          { opacity: 0, transform: 'translateY(' + coming + ')' },
          { opacity: 1, transform: 'translateY(0)' }
        ], { duration: half, delay: half + ROLL_BLANK_MS, easing: EASE, fill: 'both' });
        digit.faceAnim.onfinish = function () {
          if (digit.ghost !== oldFace) return;
          digit.ghostAnim.cancel();
          digit.ghostAnim = null;
          digit.faceAnim.cancel();
          digit.faceAnim = null;
          digit.ghost = null;
          if (oldFace.parentNode) oldFace.parentNode.removeChild(oldFace);
        };
      })(d, ghost);
    }
  }

  function setYear(value) {
    if (!yearEl) return;
    var next = String(value || '');
    var prev = yearEl.getAttribute('data-year');
    if (prev === next) return;
    clearYearRoll();
    var token = yearRoll;
    yearEl.setAttribute('data-year', next);
    yearEl.setAttribute('aria-label', next);

    if (!prev || !yearDigits.length || prev.length !== next.length) {
      setYearDigits(next);
      return;
    }
    // Un roll interrotto riparte dall'anno visibile: data-year contiene già
    // il target della transizione annullata, non quello che l'utente vede.
    var visible = yearDigits.map(function (d) { return d.yearValue; }).join('');
    var from = parseInt(visible, 10), to = parseInt(next, 10);
    if (reduce.matches || isNaN(from) || isNaN(to) || from === to) {
      showYear(next, 0, 0);
      return;
    }
    var dir = to > from ? 1 : -1;
    var years = [];
    for (var y = from + dir; dir > 0 ? y <= to : y >= to; y += dir) years.push(y);
    var i = 0;
    function step() {
      if (token !== yearRoll || i >= years.length) return;
      var hold = rollDelay(i++);
      var fade = Math.min(ROLL_FADE_MS, hold);
      showYear(years[i - 1], dir, fade);
      yearTimer = window.setTimeout(function () {
        if (token !== yearRoll) return;
        step();
      }, hold + fade);
    }
    step();
  }

  function apply() {
    cancelScroll();
    var cw = cardWidth(), iw = innerWidth();
    var k = cw / iw;
    var vw = window.innerWidth, vh = window.innerHeight;
    var ov = overlap(cw, iw);
    var align = cardAlign();
    // il telefono in timeline resta ingrandito; su telefono in portrait lo si
    // riduce perché la filmstrip sta al centro e il telefono alto la coprirebbe.
    // Su tablet/desktop cardAlign limita lo scale ai tablet stretti, così il
    // telefono non esce dalla card; in zoom torna sempre a 1.
    var pv = zoomed ? 1 : (align ? align.pv : (mobilePortrait.matches ? 1.1 : 1.6));
    var extra = extraPhone();
    gallery.style.setProperty('--card-w', cw + 'px');
    gallery.style.setProperty('--inner-w', iw + 'px');
    gallery.style.setProperty('--overlap', ov + 'px');
    gallery.style.setProperty('--extra', extra + 'px');
    gallery.style.setProperty('--pv', String(pv));
    gallery.style.setProperty('--k', zoomed ? '1' : k.toFixed(4));
    gallery.style.setProperty('--slide-w', (zoomed ? vw : cw) + 'px');
    gallery.style.setProperty('--slide-h', Math.round(vh) + 'px');
    applyCardAlign(align);
    // posizioni cumulative: Strati occupa meno spazio dei vicini su desktop
    var shift = function (s) {
      if (align && s.classList.contains('slide--pachamar')) return align.pair.margin;
      if (align && isPhoneSlide(s)) return align.phone.margin;
      return 0;
    };
    var pos = 0, offsets = [0];
    for (var j = 0; j < slides.length - 1; j++) {
      if (!zoomed) {
        var ej = isPhoneSlide(slides[j]) ? extra : 0;
        var en = isPhoneSlide(slides[j + 1]) ? extra : 0;
        pos += cw - ov - ej - en + shift(slides[j]) + shift(slides[j + 1]);
      } else {
        pos += vw;
      }
      offsets.push(pos);
    }
    centerPx = zoomed ? 0 : (vw - cw) / 2;
    slideOffsets = offsets;
    trackBasePx = Math.round(centerPx - offsets[index]);
    dragPx = trackBasePx;
    track.style.transform = 'translate3d(' + trackBasePx + 'px,0,0)';
    gallery.classList.toggle('is-zoomed', zoomed);
    var date = slides[index].querySelector('.slide__date');
    var newYear = date ? date.textContent.trim() : '';
    setYear(newYear);
    if (back) {
      back.hidden = !zoomed && !activePanel;
      back.setAttribute('aria-label', activePanel ? tr('nav.brandBack') : tr('nav.backTimeline'));
    }
    slides.forEach(function (s, i) {
      var on = i === index;
      s.style.zIndex = zoomed ? '' : String(slides.length - i);
      s.style.setProperty('--d', Math.min(Math.abs(i - index), 4));
      s.classList.toggle('is-active', on);
      s.toggleAttribute('inert', zoomed && !on);
      s.setAttribute('aria-hidden', (zoomed && !on) ? 'true' : 'false');
      s.querySelector('.slide__text').toggleAttribute('inert', !zoomed);
    });
    thumbs.forEach(function (b, i) {
      if (i === index) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    centerActiveThumb(index);
    updateSlideUi();
    preloadNeighbours();
  }

  function cancelScroll() {
    if (snapTimer !== null) { window.clearTimeout(snapTimer); snapTimer = null; }
    var wasScrolling = scrolling;
    scrolling = false;
    viewport.classList.remove('is-scrolling');
    dragPx = trackBasePx;
    // Se move() non cambia indice, apply() non passa: ripristina qui il transform.
    if (wasScrolling) setTrackPx(trackBasePx);
  }

  function setTrackPx(px) {
    track.style.transform = 'translate3d(' + px + 'px,0,0)';
  }

  function clampTrackPx(px) {
    var min = centerPx - slideOffsets[slideOffsets.length - 1];
    var max = centerPx - slideOffsets[0];
    return Math.max(min, Math.min(max, px));
  }

  function beginScroll() {
    if (!scrolling) {
      scrolling = true;
      viewport.classList.add('is-scrolling');
    }
  }

  // Legge la posizione davvero visibile: durante lo snap il transform sta ancora
  // viaggiando verso trackBasePx. Va chiamata una volta all'inizio di un gesto.
  function currentTrackX() {
    var t = getComputedStyle(track).transform;
    return t && t !== 'none' ? new DOMMatrixReadOnly(t).m41 : trackBasePx;
  }

  function startGesture() {
    if (snapTimer !== null) { window.clearTimeout(snapTimer); snapTimer = null; }
    dragPx = currentTrackX();
  }

  function scrollBy(delta) {
    beginScroll();
    dragPx = clampTrackPx(dragPx + delta);
    setTrackPx(dragPx);
    if (snapTimer !== null) window.clearTimeout(snapTimer);
    snapTimer = window.setTimeout(finishScroll, reduce.matches ? 60 : 110);
  }

  function nearestSlide() {
    var atCenter = centerPx - dragPx;
    var best = 0, bestDistance = Infinity;
    for (var i = 0; i < slideOffsets.length; i++) {
      var d = Math.abs(slideOffsets[i] - atCenter);
      if (d < bestDistance) { bestDistance = d; best = i; }
    }
    return best;
  }

  function finishScroll() {
    if (snapTimer !== null) { window.clearTimeout(snapTimer); snapTimer = null; }
    if (!scrolling) return;
    scrolling = false;
    viewport.classList.remove('is-scrolling');
    // Rilegge il transform corrente con la transizione già attiva: il ritorno
    // allo snap deve essere animato, a differenza del gesto che lo precede.
    void track.offsetWidth;
    var dest = nearestSlide();
    if (dest === index) {
      dragPx = trackBasePx;
      setTrackPx(trackBasePx);
    } else move(dest);
  }

  /* Apre/chiude (e/o cambia progetto) con FLIP sull'inner: è lui che contiene
     l'immagine e che cambia posizione/scala tra timeline e aperto. Viene
     misurato prima, la geometria viene scambiata a transizioni spente,
     poi l'inner è riportato al rettangolo iniziale e rilasciato.
     Il track non scorre: la card cresce esattamente dov'è. */
  function transitionTo(to, open) {
    to = clamp(to, 0, slides.length - 1);
    open = !!open;
    if (activePanel || (to === index && open === zoomed)) return false;
    cancelScroll();

    var target = slides[to];
    var inner = target.querySelector('.slide__inner');
    var canFlip = !reduce.matches && typeof inner.animate === 'function';
    var before = canFlip ? inner.getBoundingClientRect() : null;
    var beforeOp = canFlip ? slides.map(function (s) { return getComputedStyle(s).opacity; }) : null;
    var pvBefore = gallery.style.getPropertyValue('--pv') || '1';

    if (canFlip) gallery.classList.add('no-transitions');
    index = to;
    zoomed = open;
    if (open) closeInfo(false);
    if (open) markAway({ type: 'slide', index: to });
    else if (!activePanel) markHome();
    apply();

    if (canFlip) {
      // obbliga il browser a registrare la nuova geometria a transizioni spente,
      // altrimenti rimettendole riparte la transizione del track (lo scorrimento)
      void gallery.offsetWidth;
      var after = inner.getBoundingClientRect();
      var afterOp = slides.map(function (s) { return getComputedStyle(s).opacity; });
      gallery.classList.remove('no-transitions');

      if (flipAnim) { flipAnim.cancel(); flipAnim = null; }
      fadeAnims.forEach(function (a) { a.cancel(); });
      fadeAnims = [];

      var iw = inner.offsetWidth, ih = inner.offsetHeight;
      var sx = after.width ? before.width / after.width : 1;
      var sy = after.height ? before.height / after.height : 1;
      var dx = (before.left + before.width / 2) - (after.left + after.width / 2) + (sx - 1) * iw / 2;
      var dy = (before.top + before.height / 2) - (after.top + after.height / 2) + (sy - 1) * ih / 2;
      var moved = Math.abs(sx - 1) > .01 || Math.abs(sy - 1) > .01 ||
                  Math.abs(dx) > 1 || Math.abs(dy) > 1;
      var base = 'translate(-50%,-50%) scale(' + (gallery.style.getPropertyValue('--k') || '1') + ')';

      // la trasformazione CSS di partenza è sempre translate(-50%,-50%) scale(k):
      // il FLIP si compone davanti, con transform-origin al centro (quello di default)
      var start = 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(' + sx + ',' + sy + ') ' + base;
      flipAnim = inner.animate(
        [{ transform: moved ? start : base }, { transform: base }],
        { duration: FLY, easing: EASE, fill: 'none' }
      );
      flipAnim.onfinish = flipAnim.oncancel = function () {
        if (flipAnim && flipAnim.playState !== 'running') flipAnim = null;
      };

      // Strati (e Pachamar su telefono) ha il telefono ingrandito in timeline:
      // accompagno anche quel cambio di scala, altrimenti l'immagine si accorcia
      // di colpo all'inizio
      var visual = target.querySelector('.slide__visual--phone');
      if (!visual && isPhoneSlide(target)) visual = target.querySelector('.slide__visual');
      var pvAfter = gallery.style.getPropertyValue('--pv') || '1';
      if (visual && pvBefore !== pvAfter) {
        visual.style.transformOrigin = 'center center';
        var pvAnim = visual.animate(
          [{ transform: 'scale(' + pvBefore + ')' }, { transform: 'scale(' + pvAfter + ')' }],
          { duration: FLY, easing: EASE, fill: 'none' }
        );
        pvAnim.onfinish = pvAnim.oncancel = function () { visual.style.transformOrigin = ''; };
        fadeAnims.push(pvAnim);
      }

      slides.forEach(function (s, i) {
        if (beforeOp[i] === afterOp[i]) return;
        fadeAnims.push(s.animate(
          [{ opacity: beforeOp[i] }, { opacity: afterOp[i] }],
          { duration: 650, easing: EASE, fill: 'none' }
        ));
      });
    }
    return true;
  }

  function setZoom(on) { return transitionTo(index, on); }

  /* Il back di sistema del browser è gestito fuori dalla pagina: gli diamo
     una voce nella history solo quando si esce dalla home, senza cambiare URL. */
  function isAwayState() {
    return !!(history.state && history.state[HISTORY_KEY] === 'away');
  }
  function markAway(view) {
    /* La vista salvata permette a Forward di riaprire esattamente il progetto
       o il pannello che Back aveva chiuso. */
    var state = { michelelanaView: 'away', view: view || { type: 'slide', index: index } };
    if (restoring) return;
    if (isAwayState()) history.replaceState(state, '', location.href);
    else history.pushState(state, '', location.href);
  }
  function markHome() {
    history.replaceState(HOME_STATE, '', location.href);
  }

  function move(to) {
    cancelScroll();
    var dest = clamp(to, 0, slides.length - 1);
    if (dest === index) return false;
    index = dest;
    if (zoomed && !activePanel && isAwayState()) markAway({ type: 'slide', index: index });
    apply();
    var onThumb = document.activeElement && document.activeElement.closest &&
      document.activeElement.closest('.timeline button');
    if (onThumb) thumbs[index].focus({ preventScroll: true });
    return true;
  }

  function step(dir) {
    if (activePanel) return;
    move(index + dir);
  }

  function distance(touches) {
    var dx = touches[0].clientX - touches[1].clientX;
    var dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function wheel(e) {
    if (activePanel || e.ctrlKey) return;

    var now = performance.now();
    var timeSinceLastEvent = now - lastWheelTime;
    lastWheelTime = now;
    if (!scrolling) startGesture();

    var dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 20; dy *= 20; }
    else if (e.deltaMode === 2) { dx *= window.innerWidth; dy *= window.innerHeight; }

    var absX = Math.abs(dx);
    var absY = Math.abs(dy);

    if (timeSinceLastEvent > 150) {
      wheelAccumY = 0;
      prevDeltaY = 0;
    }

    // Asse verticale prevalente: Zoom. La coda di inerzia non deve ripeterlo.
    if (absY > absX * 1.3) {
      var isDecayingY = prevDeltaY > 0 && absY <= prevDeltaY && timeSinceLastEvent < 100;
      prevDeltaY = absY;
      if (!isDecayingY) {
        wheelAccumY += dy;
        if (Math.abs(wheelAccumY) > 48) {
          setZoom(wheelAccumY > 0);
          lastSlideTime = now;
          wheelAccumY = 0;
          prevDeltaY = 0;
        }
      }
      e.preventDefault();
    } else if (absX > 1) {
      // Asse orizzontale: il track segue il delta, poi si aggancia al centro.
      prevDeltaY = 0;
      scrollBy(gestureDelta(-dx));
      e.preventDefault();
    }
  }
  viewport.addEventListener('wheel', wheel, { passive: false });

  viewport.addEventListener('touchstart', function (e) {
    if (e.touches.length === 2) {
      startGesture();
      pinchDist = distance(e.touches);
      touchX = touchY = null;
      touchAxis = null;
      return;
    }
    pinchDist = null;
    touchAxis = null;
    if (e.touches.length !== 1) return;
    if (!isMobileSwipeStart(e.touches[0])) {
      touchX = touchY = null;
      touchAxis = null;
      return;
    }
    startGesture();
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
    touchStartOffset = dragPx;
  }, { passive: true });

  viewport.addEventListener('touchmove', function (e) {
    if (e.touches.length === 2 && pinchDist !== null) {
      var d = distance(e.touches);
      if (Math.abs(d - pinchDist) > 40) {
        setZoom(d > pinchDist);
        pinchDist = d;
      }
      return;
    }
    if (activePanel || e.touches.length !== 1 || touchX === null) return;
    var dx = e.touches[0].clientX - touchX;
    var dy = e.touches[0].clientY - touchY;
    var axisPx = mobileSwipe.matches ? MOBILE_TOUCH_AXIS_PX : TOUCH_AXIS_PX;
    if (!touchAxis && (Math.abs(dx) > axisPx || Math.abs(dy) > axisPx)) {
      touchAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (touchAxis === 'x') {
      beginScroll();
      dragPx = clampTrackPx(touchStartOffset + gestureDelta(dx));
      setTrackPx(dragPx);
    }
  }, { passive: true });

  viewport.addEventListener('touchend', function (e) {
    if (edgeSwipeConsumed) {
      edgeSwipeConsumed = false;
      touchX = touchY = null;
      touchAxis = null;
      return;
    }
    if (pinchDist !== null && e.touches.length < 2) { pinchDist = null; return; }
    if (touchX === null || !e.changedTouches.length) return;
    var dx = e.changedTouches[0].clientX - touchX;
    var dy = e.changedTouches[0].clientY - touchY;
    touchX = touchY = null;
    if (activePanel) return;
    if (touchAxis === 'x') {
      touchAxis = null;
      finishScroll();
      return;
    }
    touchAxis = null;
    if (Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx)) { setZoom(dy < 0); return; }
    if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) {
      scrollBy(gestureDelta(-dx));
      finishScroll();
    } else if (scrolling) {
      // Un tap durante lo snap ha già fermato il timer in touchstart.
      finishScroll();
    }
  }, { passive: true });

  viewport.addEventListener('touchcancel', function () {
    touchX = touchY = null;
    touchAxis = null;
    finishScroll();
  }, { passive: true });

  // drag-to-pan orizzontale con mouse sulla timeline
  var isMouseDown = false;
  var dragStartX = 0, dragStartY = 0, dragStartOffset = 0;
  var hasDragged = false;

  viewport.addEventListener('mousedown', function (e) {
    if (activePanel || zoomed || e.button !== 0) return;
    if (e.target.closest('a,button')) return;
    isMouseDown = true;
    hasDragged = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startGesture();
    dragStartOffset = dragPx;
  });

  window.addEventListener('mousemove', function (e) {
    if (!isMouseDown) return;
    var dx = e.clientX - dragStartX;
    var dy = e.clientY - dragStartY;
    if (!hasDragged && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      hasDragged = true;
      viewport.classList.add('is-dragging');
      if (cursor) cursor.classList.add('is-dragging');
    }
    if (hasDragged) {
      beginScroll();
      dragPx = clampTrackPx(dragStartOffset + gestureDelta(dx));
      setTrackPx(dragPx);
    }
  });

  window.addEventListener('mouseup', function (e) {
    if (!isMouseDown) return;
    isMouseDown = false;
    viewport.classList.remove('is-dragging');
    if (cursor) cursor.classList.remove('is-dragging');
    if (scrolling) finishScroll();
    if (hasDragged) {
      setTimeout(function () { hasDragged = false; }, 60);
    }
  });

  // click sull'immagine (in timeline solo lei riceve il click: le card si sovrappongono)
  slides.forEach(function (s, i) {
    s.addEventListener('click', function (e) {
      if (activePanel || hasDragged) return;
      if (e.target.closest('a,button')) return;
      transitionTo(i, i !== index || !zoomed);
    });
  });

  thumbs.forEach(function (b) {
    b.addEventListener('click', function () {
      var to = Number(b.getAttribute('data-go'));
      if (to === index && !zoomed) return;
      transitionTo(to, false);
      b.focus({ preventScroll: true });
    });
  });

  /* ---------- pannelli ---------- */
  panels.forEach(function (p) {
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-modal', 'true');
    p.setAttribute('tabindex', '-1');
  });

  function setNav(id) {
    navButtons.forEach(function (b) {
      if (b.getAttribute('data-panel') === id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  function openPanel(id, trigger) {
    closeInfo(false);
    if (id === 'lavori') { goHome(); return; }
    var panel = document.getElementById(id);
    if (!panel || activePanel === id) return;
    if (!activePanel) panelTrigger = trigger || document.activeElement;
    if (activePanel) {
      var old = document.getElementById(activePanel);
      old.classList.remove('is-open');
      old.hidden = true;
    }
    activePanel = id;
    markAway({ type: 'panel', panel: id });
    panel.hidden = false;
    void panel.offsetWidth; // fa partire la transizione dallo stato chiuso
    panel.classList.add('is-open');
    void panel.offsetWidth; // rende visibile il pannello prima di spostare il focus
    back.hidden = false;
    gallery.toggleAttribute('inert', true);
    setNav(id);
    var first = focusableIn(panel)[0] || panel;
    first.focus({ preventScroll: true });
  }

  function closePanel() {
    if (!activePanel) return;
    var panel = document.getElementById(activePanel);
    var id = activePanel;
    panel.classList.remove('is-open');
    window.setTimeout(function () { if (activePanel !== id) panel.hidden = true; }, reduce.matches ? 20 : 750);
    activePanel = null;
    back.hidden = !zoomed;
    if (zoomed) back.setAttribute('aria-label', tr('nav.backTimeline'));
    gallery.removeAttribute('inert');
    setNav('lavori');
    if (panelTrigger && panelTrigger.isConnected) panelTrigger.focus({ preventScroll: true });
    panelTrigger = null;
  }

  navButtons.forEach(function (b) {
    b.addEventListener('click', function () { openPanel(b.getAttribute('data-panel'), b); });
  });

  /* Percorso: su telefono le tre sezioni diventano tab; su desktop e tablet
     restano tutte visibili nella griglia. */
  var cvTabs = Array.prototype.slice.call(document.querySelectorAll('[data-cv-tab]'));
  var cvGroups = Array.prototype.slice.call(document.querySelectorAll('.cv-group'));
  var cvCurrent = 'esperienza';

  function showCv(name) {
    cvCurrent = name;
    var mobile = window.innerWidth <= 600;
    cvTabs.forEach(function (b) {
      var on = b.getAttribute('data-cv-tab') === name;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    cvGroups.forEach(function (g) {
      g.hidden = mobile && g.getAttribute('data-cv') !== name;
    });
  }

  function syncCv() {
    if (window.innerWidth > 600) {
      cvTabs.forEach(function (b) {
        b.setAttribute('aria-selected', 'false');
      });
      cvGroups.forEach(function (g) { g.hidden = false; });
    } else {
      showCv(cvCurrent);
    }
  }

  cvTabs.forEach(function (b) {
    b.addEventListener('click', function () { showCv(b.getAttribute('data-cv-tab')); });
  });
  window.addEventListener('resize', syncCv);
  syncCv();

  /* ---------- copia email ---------- */
  var copyButton = document.querySelector('.copy-mail');
  var copyStatus, copyLabel, copyTimer, lastCopyOk;
  if (copyButton) {
    copyStatus = document.getElementById('copy-status');
    copyLabel = copyButton.textContent.trim();
    copyTimer = null;
    lastCopyOk = false;

    function copyFeedback(message, ok) {
      lastCopyOk = !!ok;
      copyButton.textContent = message;
      copyButton.classList.toggle('is-done', lastCopyOk);
      if (copyStatus) {
        copyStatus.textContent = lastCopyOk
          ? tr('contact.copiedStatus')
          : tr('contact.copyFailedStatus');
      }
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(function () {
        copyTimer = null;
        copyButton.textContent = copyLabel;
        copyButton.classList.remove('is-done');
        if (copyStatus) copyStatus.textContent = '';
      }, 1800);
    }

    function copyFallback(text) {
      var field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      field.style.userSelect = 'text';
      document.body.appendChild(field);
      field.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(field);
      copyFeedback(ok ? tr('contact.copied') : tr('contact.copyFailed'), ok);
    }

    copyButton.addEventListener('click', function () {
      var mail = document.querySelector('.panel__mail');
      var text = mail ? mail.getAttribute('href').replace(/^mailto:/, '') : '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          copyFeedback(tr('contact.copied'), true);
        }, function () { copyFallback(text); });
      } else {
        copyFallback(text);
      }
    });
  }

  function goHome() {
    if (activePanel) closePanel();
    if (zoomed) setZoom(false);
    markHome();
  }
  back.addEventListener('click', goHome);

  /* Back/forward del browser: lo stato "away" porta con sé la vista aperta,
     così Forward può riaprirla. Qualunque altro stato torna ai lavori. */
  function restoreView(view) {
    if (!view) return false;
    if (view.type === 'panel') {
      if (!document.getElementById(view.panel)) return false;
      openPanel(view.panel);
      return true;
    }
    if (view.type === 'slide' && typeof view.index === 'number') {
      transitionTo(view.index, true);
      return true;
    }
    return false;
  }

  window.addEventListener('popstate', function (e) {
    if (e.state && e.state[HISTORY_KEY] === 'away') {
      restoring = true;
      var restored = restoreView(e.state.view);
      restoring = false;
      if (restored) return;
    }
    if (activePanel) closePanel();
    if (zoomed) setZoom(false);
    markHome();
  });

  /* Swipe dal bordo sinistro: usa goHome() come il back del browser e la
     freccia. Si attiva solo con un progetto o un pannello aperto. */
  var edgeX = null, edgeY = null, edgeArmed = false;
  window.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { edgeArmed = false; return; }
    edgeSwipeConsumed = false;
    if (e.target.closest && e.target.closest('a,button')) { edgeArmed = false; return; }
    edgeX = e.touches[0].clientX;
    edgeY = e.touches[0].clientY;
    edgeArmed = edgeX <= 48 && (zoomed || !!activePanel);
  }, { passive: true });
  window.addEventListener('touchmove', function (e) {
    if (!edgeArmed || edgeX === null || e.touches.length !== 1) return;
    var dx = e.touches[0].clientX - edgeX;
    var dy = e.touches[0].clientY - edgeY;
    if (dx > 45 && dx > Math.abs(dy) * 1.3) {
      edgeArmed = false;
      edgeSwipeConsumed = true;
      goHome();
    }
  }, { passive: true });
  window.addEventListener('touchend', function () {
    edgeArmed = false;
    edgeX = edgeY = null;
    edgeSwipeConsumed = false;
  }, { passive: true });

  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      if (infoIsOpen()) { closeInfo(true); return; }
      goHome();
      return;
    }
    if (activePanel) {
      if (e.key !== 'Tab') return;
      var items = focusableIn(document.getElementById(activePanel));
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.shiftKey) return;
    var el = document.activeElement;
    /* Le frecce devono funzionare anche quando il focus è su una miniatura:
       è il modo normale di navigare la galleria da tastiera. Space/Invio
       restano al pulsante, così selezionano la slide come al solito. */
    var onThumb = !!(el && el.closest && el.closest('.timeline button'));
    if (el && el !== document.body && el !== document.documentElement &&
        el.closest('a,button,input,textarea,select,[contenteditable="true"]') && !onThumb) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    /* le verticali seguono lo swipe: su entra nella card, giù ne esce */
    else if (e.key === 'ArrowUp') { e.preventDefault(); setZoom(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setZoom(false); }
    else if (e.key === ' ' || e.key === 'Enter') {
      if (!onThumb) { e.preventDefault(); setZoom(!zoomed); }
    }
    else if (e.key === 'Home') { e.preventDefault(); move(0); }
    else if (e.key === 'End') { e.preventDefault(); move(slides.length - 1); }
  });

  /* Etichette generate dal JS: vanno aggiornate quando cambia la lingua. */
  function refreshLanguage() {
    applyTheme(currentChoice(), false);
    refreshThumbTips();
    refreshSlideLabels();
    refreshHelp();
    updateSlideUi();
    if (back) {
      back.setAttribute('aria-label', activePanel ? tr('nav.brandBack') : tr('nav.backTimeline'));
    }
    if (copyButton) {
      copyLabel = tr('contact.copy');
      if (copyTimer) {
        copyButton.textContent = lastCopyOk ? tr('contact.copied') : tr('contact.copyFailed');
        if (copyStatus) {
          copyStatus.textContent = lastCopyOk ? tr('contact.copiedStatus') : tr('contact.copyFailedStatus');
        }
      } else {
        copyButton.textContent = copyLabel;
        if (copyStatus) copyStatus.textContent = '';
      }
    }
    document.querySelectorAll('a[data-apk][data-apk-version]').forEach(function (link) {
      link.title = tr('apk.version') + link.getAttribute('data-apk-version');
    });
  }
  if (window.MicheleI18n) {
    document.addEventListener(window.MicheleI18n.event, refreshLanguage);
  }

  window.addEventListener('resize', apply);
  markHome();
  apply();

  /* ---------- cursore invertito, solo con mouse ---------- */
  if (cursor && !/[?&]nocursor=1/.test(location.search) &&
      window.matchMedia('(hover:hover) and (pointer:fine)').matches && !reduce.matches) {
    var tx = window.innerWidth / 2, ty = window.innerHeight / 2;
    var cx = tx, cy = ty, raf = 0, last = performance.now();
    var isDrawing = false;

    // inerzia indipendente dal refresh rate: si addormenta quando il cursore è fermo
    function draw(now) {
      var dt = Math.min(3, (now - last) / 16.667) || 1;
      last = now;
      var a = 1 - Math.pow(.82, dt);
      cx += (tx - cx) * a;
      cy += (ty - cy) * a;
      cursor.style.transform = 'translate3d(' + (cx - 24) + 'px,' + (cy - 24) + 'px,0)';
      if (Math.abs(tx - cx) > 0.15 || Math.abs(ty - cy) > 0.15) {
        raf = requestAnimationFrame(draw);
      } else {
        cx = tx; cy = ty;
        cursor.style.transform = 'translate3d(' + (cx - 24) + 'px,' + (cy - 24) + 'px,0)';
        isDrawing = false;
      }
    }

    function wake() {
      if (!isDrawing) {
        isDrawing = true;
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    }

    wake();
    window.addEventListener('pointermove', function (e) {
      tx = e.clientX; ty = e.clientY;
      wake();
      var el = e.target;
      var isInteractive = el && el.closest && (
        el.closest('a, button, [role="button"], .brand') ||
        (!zoomed && el.closest('.device, .slide.is-active'))
      );
      cursor.classList.toggle('is-over', !!isInteractive);
    }, { passive: true });
    document.addEventListener('mouseleave', function () { cursor.style.opacity = '0'; });
    document.addEventListener('mouseenter', function () { cursor.style.opacity = '1'; wake(); });
    window.addEventListener('blur', function () { cursor.style.opacity = '0'; });
    window.addEventListener('focus', function () { cursor.style.opacity = '1'; wake(); });
  }

  /* ---------- download APK ---------- */
  document.querySelectorAll('a[data-apk]').forEach(function (link) {
    var repo = link.getAttribute('data-apk');
    var risolto = null, inCorso = null;

    function risolvi() {
      if (risolto) return Promise.resolve(risolto);
      if (inCorso) return inCorso;
      inCorso = fetch('https://api.github.com/repos/' + repo + '/releases/latest')
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (d) {
          var apk = (d.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); });
          if (!apk.length) throw new Error('nessun apk');
          apk.sort(function (a, b) {
            return (/release/i.test(b.name) ? 1 : 0) - (/release/i.test(a.name) ? 1 : 0);
          });
          risolto = apk[0].browser_download_url;
          link.href = risolto;
          if (d.tag_name) {
            link.setAttribute('data-apk-version', d.tag_name);
            link.title = tr('apk.version') + d.tag_name;
          }
          return risolto;
        })
        .catch(function () { inCorso = null; return null; });
      return inCorso;
    }

    link.addEventListener('pointerenter', risolvi);
    link.addEventListener('focus', risolvi);
  });
})();
