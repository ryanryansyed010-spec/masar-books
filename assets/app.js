/* ==========================================================================
   Premium Bookstore — منطق المتجر (vanilla JS، بدون مكتبات)
   البيانات: جوجل شيت (كتب + إعدادات) مع fallback على data/books.js
   ========================================================================== */
(function () {
  "use strict";

  var CFG = window.SITE_CONFIG || {};
  var SET = window.SITE_SETTINGS || {};
  var LOCAL = Array.isArray(window.BOOKS) ? window.BOOKS : [];

  var PER_PAGE = 24;
  var LS_CART = "pb_cart_v2";
  var LS_CACHE = "pb_cache_v2_";

  var state = {
    items: [],
    view: [],
    page: 1,
    q: "",
    filter: "all",
    sort: "default",
    cart: {},
    source: "local"
  };

  /* ----------------------------- helpers ----------------------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  var AR_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
  function ar(n) {
    return String(n).replace(/[0-9]/g, function (d) { return AR_DIGITS[+d]; });
  }
  function money(n) { return ar(Math.round(Number(n) || 0)) + " ج.م"; }
  function toNum(v) {
    var s = String(v == null ? "" : v).replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/[^\d.\-]/g, "");
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }
  function isYes(v) {
    var s = String(v == null ? "" : v).trim().toLowerCase();
    return s === "نعم" || s === "yes" || s === "true" || s === "1" || s === "y" || s === "متوفر";
  }
  function norm(s) {
    return String(s == null ? "" : s).trim().replace(/\s+/g, " ").toLowerCase();
  }
  function hashId(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
    return Math.abs(h).toString(36);
  }
  function debounce(fn, ms) {
    var t;
    return function () {
      var a = arguments, c = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(c, a); }, ms);
    };
  }

  /* ----------------------------- data layer ----------------------------- */
  function sheetUrl(raw) {
    var u = String(raw || "").trim();
    if (!u) { return ""; }
    var m = u.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9\-_]+)/);
    if (m && !/output=csv|tqx=|\/export\?/.test(u)) {
      var gid = (u.match(/[#&?]gid=(\d+)/) || [])[1];
      return "https://docs.google.com/spreadsheets/d/" + m[1] + "/gviz/tq?tqx=out:csv" + (gid ? "&gid=" + gid : "");
    }
    return u;
  }

  function parseCSV(text) {
    var rows = [], row = [], cur = "", q = false, i = 0, c;
    text = String(text || "").replace(/^\uFEFF/, "");
    while (i < text.length) {
      c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        cur += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === ",") { row.push(cur); cur = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; i++; continue; }
      cur += c; i++;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ""; }); });
  }

  function fetchCSV(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) { throw new Error("csv " + r.status); }
      return r.text();
    }).then(parseCSV);
  }

  function cacheSet(key, val) {
    try { localStorage.setItem(LS_CACHE + key, JSON.stringify({ t: Date.now(), v: val })); } catch (e) {}
  }
  function cacheGet(key, ttl) {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_CACHE + key) || "null");
      if (raw && raw.t && (Date.now() - raw.t) < (ttl || 36e5)) { return raw.v; }
    } catch (e) {}
    return null;
  }

  function findCol(head, names) {
    var i, j;
    for (i = 0; i < head.length; i++) {
      var h = norm(head[i]).replace(/[\s_\-%]/g, "");
      for (j = 0; j < names.length; j++) {
        if (h === norm(names[j]).replace(/[\s_\-%]/g, "")) { return i; }
      }
    }
    return -1;
  }

  function rowsToItems(rows) {
    if (!rows || rows.length < 2) { return []; }
    var head = rows[0];
    var cols = {
      title: findCol(head, ["الاسم", "العنوان", "title", "name"]),
      author: findCol(head, ["المؤلف", "الكاتب", "author"]),
      category: findCol(head, ["القسم", "التصنيف", "category"]),
      price: findCol(head, ["السعر", "price"]),
      desc: findCol(head, ["الوصف", "desc", "description"]),
      available: findCol(head, ["متوفر", "المخزون", "available"]),
      image: findCol(head, ["صورة", "الصورة", "غلاف", "image", "cover"]),
      discount: findCol(head, ["خصم", "discount"]),
      qty: findCol(head, ["الكمية", "qty", "quantity"]),
      added: findCol(head, ["تاريخالإضافة", "added", "date"])
    };
    if (cols.title < 0 || cols.price < 0) { return []; }
    var out = [], seen = {};
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var title = String(r[cols.title] == null ? "" : r[cols.title]).trim();
      var price = Math.round(toNum(r[cols.price]));
      if (!title || price <= 0) { continue; }
      var author = cols.author >= 0 ? String(r[cols.author] || "").trim() : "";
      var id = "s" + hashId(norm(title) + "|" + norm(author));
      if (seen[id]) { var k = 2; while (seen[id + "_" + k]) { k++; } id = id + "_" + k; }
      seen[id] = 1;
      var qtyRaw = cols.qty >= 0 ? String(r[cols.qty] == null ? "" : r[cols.qty]).trim() : "";
      var qty = qtyRaw === "" ? null : Math.max(0, Math.round(toNum(qtyRaw)));
      out.push({
        id: id,
        title: title,
        author: author,
        category: (cols.category >= 0 ? String(r[cols.category] || "").trim() : "") || "كتب",
        price: price,
        desc: cols.desc >= 0 ? String(r[cols.desc] || "").trim() : "",
        available: (cols.available >= 0 ? isYes(r[cols.available]) : true) && (qty === null || qty > 0),
        qty: qty,
        image: cols.image >= 0 ? String(r[cols.image] || "").trim() : "",
        discount: cols.discount >= 0 ? Math.max(0, Math.min(95, toNum(r[cols.discount]))) : 0,
        addedAt: cols.added >= 0 ? String(r[cols.added] || "").trim() : ""
      });
    }
    return out;
  }

  function localItems() {
    return LOCAL.map(function (b, i) {
      return {
        id: b.id || ("l" + i),
        title: String(b.title || "").trim(),
        author: String(b.author || "").trim(),
        category: String(b.category || "كتب").trim(),
        price: Math.round(toNum(b.price)),
        desc: String(b.desc || "").trim(),
        available: b.available !== false,
        qty: typeof b.qty === "number" ? b.qty : null,
        image: String(b.image || "").trim(),
        discount: Math.max(0, Math.min(95, toNum(b.discount))),
        addedAt: ""
      };
    }).filter(function (b) { return b.title && b.price > 0; });
  }

  function settingsMap(rows) {
    var out = {};
    if (!rows || rows.length < 2) { return out; }
    var kc = findCol(rows[0], ["key", "المفتاح"]), vc = findCol(rows[0], ["value", "القيمة"]);
    if (kc < 0 || vc < 0) { kc = 0; vc = 1; }
    for (var i = 1; i < rows.length; i++) {
      var k = String(rows[i][kc] || "").trim();
      if (k) { out[k] = String(rows[i][vc] == null ? "" : rows[i][vc]).trim(); }
    }
    return out;
  }

  function loadData() {
    var booksUrl = sheetUrl((CFG.sheets || {}).books || CFG.sheetCsvUrl);
    var setUrl = sheetUrl((CFG.sheets || {}).settings);
    var jobs = [];

    if (booksUrl) {
      jobs.push(fetchCSV(booksUrl).then(function (rows) {
        var items = rowsToItems(rows);
        if (items.length) { cacheSet("books", items); state.source = "sheet"; return items; }
        return null;
      }).catch(function () { return null; }));
    } else { jobs.push(Promise.resolve(null)); }

    if (setUrl) {
      jobs.push(fetchCSV(setUrl).then(function (rows) {
        var m = settingsMap(rows);
        if (m && Object.keys(m).length) { cacheSet("settings", m); return m; }
        return null;
      }).catch(function () { return null; }));
    } else { jobs.push(Promise.resolve(null)); }

    return Promise.all(jobs).then(function (res) {
      var items = res[0] || cacheGet("books", 864e5) || localItems();
      var s = res[1] || cacheGet("settings", 864e5) || null;
      if (s) { applySettings(s); }
      return items;
    });
  }

  function applySettings(s) {
    if (s.site_name) { SET.site_name = s.site_name; }
    if (s.tagline) { SET.tagline = s.tagline; }
    if (s.hero_title) { SET.hero_title = s.hero_title; }
    if (s.hero_sub) { SET.hero_sub = s.hero_sub; }
    if (s.delivery_note) { SET.delivery_note = s.delivery_note; }
    if (s.whatsapp_number) { CFG.whatsapp = s.whatsapp_number; }
  }

  /* ----------------------------- branding ----------------------------- */
  function applyBrand() {
    var name = SET.site_name || CFG.brand || "Premium Bookstore";
    var tag = SET.tagline || CFG.tagline || "";
    var wa = String(CFG.whatsapp || SET.whatsapp_number || "201000000000").replace(/\D/g, "");
    CFG.whatsapp = wa;

    var el;
    if ((el = $("#brandName"))) { el.textContent = name; }
    if ((el = $("#ftrBrand"))) { el.textContent = name; }
    if ((el = $("#brandTag"))) { el.textContent = tag; }
    if ((el = $("#heroText")) && (SET.hero_sub || CFG.hero)) {
      el.textContent = SET.hero_sub || (CFG.hero && CFG.hero.text) || el.textContent;
    }
    if ((el = $("#ftrArea"))) { el.textContent = CFG.area || el.textContent; }
    if ((el = $("#year"))) { el.textContent = ar(new Date().getFullYear()); }
    if ((el = $("#ftrPhone"))) {
      if (CFG.demoWhatsapp) {
        el.textContent = "٠١٠٠ ٠٠٠ ٠٠٠٠ (نموذج)";
        el.removeAttribute("href");
      } else {
        el.textContent = CFG.phone || ("+" + wa);
        el.href = "tel:+" + wa;
      }
    }
    var waLink = "https://wa.me/" + wa + "?text=" + encodeURIComponent("السلام عليكم، عايز أستفسر عن كتاب من " + name);
    ["#ftrWa", "#mMenuWa"].forEach(function (sel) {
      var a = $(sel);
      if (!a) { return; }
      if (CFG.demoWhatsapp) {
        a.textContent = "واتساب (نموذج)";
        a.setAttribute("href", "#");
        a.onclick = function (ev) {
          ev.preventDefault();
          toast("ده نموذج — رقم واتساب المتجر بيتحط بعد الشراء.");
        };
      } else {
        a.href = waLink;
        a.target = "_blank";
        a.rel = "noopener";
        a.onclick = null;
      }
    });
    if (CFG.hero && CFG.hero.title) {
      var t = $("#heroTitleStatic");
      if (t) { t.textContent = CFG.hero.title; }
    }
  }

  /* ----------------------------- cover art ----------------------------- */
  var ART = [
    ["#173D30", "#2A6A52"], ["#33281E", "#5B4632"], ["#4F2626", "#8A4440"],
    ["#1E2C46", "#354A72"], ["#412744", "#6E476F"], ["#283422", "#4C5F45"],
    ["#6B3F18", "#A76A2E"], ["#1A333C", "#2E5A67"], ["#3A1F2B", "#6B3A4B"],
    ["#2B3A2A", "#5C7350"], ["#4A3418", "#8A6430"], ["#212B3B", "#455C7A"]
  ];
  function artColors(seed) {
    var h = 0;
    for (var i = 0; i < seed.length; i++) { h = (h * 31 + seed.charCodeAt(i)) % 9973; }
    return ART[h % ART.length];
  }
  function coverHTML(item, cls) {
    var c = artColors(item.title || item.id || "x");
    var inner = '<div class="' + cls + ' art" style="background:linear-gradient(158deg,' + c[1] + ' 0%,' + c[0] + ' 78%)">' +
      '<div class="art-in">' +
        '<div class="art-top"><span class="art-brand">' + esc((SET.site_name || "Premium Bookstore")) + '</span>' +
          '<span class="art-rule" style="width:26px"></span></div>' +
        '<div class="art-mid"><span class="art-title">' + esc(item.title) + '</span></div>' +
        '<div class="art-foot"><span class="art-rule" style="flex:1"></span>' +
          '<svg class="art-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H12v15H5.5A2.5 2.5 0 0 0 3 21.5z"/><path d="M21 6.5A2.5 2.5 0 0 0 18.5 4H12v15h6.5A2.5 2.5 0 0 1 21 21.5z"/></svg>' +
        '</div>' +
      '</div></div>';
    if (item.image) {
      return '<div class="' + cls + '"><img src="' + esc(item.image) + '" alt="غلاف ' + esc(item.title) + '" loading="lazy" decoding="async" ' +
        'onerror="this.parentNode.classList.add(\'art\');this.parentNode.style.background=\'linear-gradient(155deg,' + c[1] + ',' + c[0] + ')\';this.remove()"></div>';
    }
    return inner;
  }

  /* ----------------------------- pricing ----------------------------- */
  function finalPrice(it) {
    if (!it.discount) { return it.price; }
    return Math.max(1, Math.round(it.price * (100 - it.discount) / 100));
  }

  /* ----------------------------- filtering ----------------------------- */
  var BANDS = [
    { id: "all", label: "كل الكتب", test: function () { return true; } },
    { id: "cheap", label: "أقل من ٥٠", test: function (it) { return finalPrice(it) < 50; } },
    { id: "mid", label: "٥٠ – ٨٠", test: function (it) { var p = finalPrice(it); return p >= 50 && p <= 80; } },
    { id: "high", label: "أكثر من ٨٠", test: function (it) { return finalPrice(it) > 80; } }
  ];

  function buildChips() {
    var cats = {};
    state.items.forEach(function (it) { cats[it.category] = (cats[it.category] || 0) + 1; });
    var names = Object.keys(cats);
    var chips = [];
    chips.push({ id: "all", label: "كل الكتب", n: state.items.length });
    if (names.length > 1) {
      names.sort(function (a, b) { return cats[b] - cats[a]; }).forEach(function (c) {
        chips.push({ id: "cat:" + c, label: c, n: cats[c] });
      });
    } else {
      BANDS.slice(1).forEach(function (b) {
        chips.push({ id: b.id, label: b.label, n: state.items.filter(b.test).length });
      });
    }
    var avail = state.items.filter(function (it) { return it.available; }).length;
    chips.push({ id: "avail", label: "المتوفر بس", n: avail });

    $("#chips").innerHTML = chips.map(function (c) {
      return '<button class="chip' + (state.filter === c.id ? " on" : "") + '" data-filter="' + esc(c.id) + '" type="button">' +
        esc(c.label) + ' <span class="n">' + ar(c.n) + '</span></button>';
    }).join("");
  }

  function applyFilter() {
    var q = norm(state.q);
    var band = BANDS.filter(function (b) { return b.id === state.filter; })[0];
    var list = state.items.filter(function (it) {
      if (state.filter === "avail" && !it.available) { return false; }
      if (state.filter.indexOf("cat:") === 0 && it.category !== state.filter.slice(4)) { return false; }
      if (band && !band.test(it)) { return false; }
      if (!q) { return true; }
      return norm(it.title).indexOf(q) > -1 || norm(it.author).indexOf(q) > -1 || norm(it.category).indexOf(q) > -1;
    });

    if (state.sort === "cheap") { list.sort(function (a, b) { return finalPrice(a) - finalPrice(b); }); }
    else if (state.sort === "expensive") { list.sort(function (a, b) { return finalPrice(b) - finalPrice(a); }); }
    else if (state.sort === "az") { list.sort(function (a, b) { return a.title.localeCompare(b.title, "ar"); }); }

    state.view = list;
    state.page = 1;
    renderCatalog();
  }

  /* ----------------------------- render: cards ----------------------------- */
  function cardHTML(it) {
    var price = finalPrice(it);
    var badges = "";
    if (!it.available) { badges += '<span class="badge out">نافد</span>'; }
    else if (it.discount) { badges += '<span class="badge">خصم ' + ar(it.discount) + '٪</span>'; }
    var was = it.discount ? '<span class="was">' + ar(it.price) + '</span>' : "";
    return '<article class="card' + (it.available ? "" : " is-out") + '" data-id="' + esc(it.id) + '">' +
      '<div class="card-media">' +
        (badges ? '<div class="card-badges">' + badges + '</div>' : "") +
        '<button class="cover-btn" data-open="' + esc(it.id) + '" aria-label="تفاصيل ' + esc(it.title) + '" style="width:100%;display:block">' + coverHTML(it, "cover") + '</button>' +
      '</div>' +
      '<div class="card-body">' +
        '<span class="card-cat">' + esc(it.category) + '</span>' +
        '<h3 class="card-title"><button data-open="' + esc(it.id) + '" style="text-align:start">' + esc(it.title) + '</button></h3>' +
        '<span class="card-author">' + (it.author ? esc(it.author) : "&nbsp;") + '</span>' +
        '<div class="card-foot">' +
          '<span class="price"><b>' + ar(price) + '</b><span class="cur">ج.م</span>' + was + '</span>' +
          (it.available
            ? '<button class="add-btn" data-add="' + esc(it.id) + '" aria-label="أضف للسلة"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>'
            : '<button class="add-btn" disabled aria-label="نافد"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>') +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function renderCatalog() {
    var total = state.view.length;
    var shown = state.view.slice(0, state.page * PER_PAGE);
    $("#grid").innerHTML = shown.length
      ? shown.map(cardHTML).join("")
      : '<div class="empty" style="grid-column:1/-1"><b>مفيش نتائج للبحث ده</b>جرّب كلمة تانية أو شيل الفلاتر.</div>';
    $("#resultCount").innerHTML = total
      ? 'بيظهر <b>' + ar(shown.length) + '</b> من <b>' + ar(total) + '</b> كتاب'
      : 'مفيش كتب مطابقة';
    var more = $("#moreBtn");
    if (total > shown.length) {
      more.hidden = false;
      more.textContent = "اعرض " + ar(Math.min(PER_PAGE, total - shown.length)) + " كتب كمان";
    } else { more.hidden = true; }
    $$("#chips .chip").forEach(function (c) {
      c.classList.toggle("on", c.getAttribute("data-filter") === state.filter);
    });
  }

  function seededPick(list, n, seed) {
    // اختيار ثابت (مش عشوائي كل مرة) عشان يبان مقصود
    var step = 7 + (seed % 5);
    var out = [], i = seed % Math.max(1, step);
    var pool = list.slice();
    while (out.length < n && pool.length) {
      i = (i + step) % pool.length;
      out.push(pool.splice(i, 1)[0]);
    }
    return out;
  }

  function renderRails() {
    var avail = state.items.filter(function (it) { return it.available && it.image; });
    var all = state.items.filter(function (it) { return it.available; });
    var picks = seededPick(avail.length >= 4 ? avail : all, 4, 3);
    var cheap = all.slice().sort(function (a, b) { return finalPrice(a) - finalPrice(b); }).slice(0, 4);
    var cheapIds = cheap.map(function (x) { return x.id; });
    picks = picks.filter(function (x) { return cheapIds.indexOf(x.id) < 0; });
    if (picks.length < 4) {
      all.forEach(function (x) { if (picks.length < 4 && picks.indexOf(x) < 0 && cheapIds.indexOf(x.id) < 0) { picks.push(x); } });
    }
    $("#railPicks").innerHTML = picks.map(cardHTML).join("");
    $("#railCheap").innerHTML = cheap.map(cardHTML).join("");
  }

  function renderStats() {
    var n = state.items.length;
    var min = state.items.reduce(function (m, it) { return Math.min(m, finalPrice(it)); }, Infinity);
    if ($("#statBooks")) { $("#statBooks").textContent = ar(n); }
    if ($("#statFrom")) { $("#statFrom").textContent = ar(isFinite(min) ? min : 25) + " ج.م"; }
    if ($("#floatCount")) { $("#floatCount").textContent = "أكتر من " + ar(n) + " كتاب"; }
  }

  /* ----------------------------- cart ----------------------------- */
  function loadCart() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_CART) || "{}");
      if (raw && typeof raw === "object") { state.cart = raw; }
    } catch (e) { state.cart = {}; }
  }
  function saveCart() {
    try { localStorage.setItem(LS_CART, JSON.stringify(state.cart)); } catch (e) {}
  }
  function byId(id) {
    for (var i = 0; i < state.items.length; i++) { if (state.items[i].id === id) { return state.items[i]; } }
    return null;
  }
  function cartItems() {
    var out = [];
    Object.keys(state.cart).forEach(function (id) {
      var it = byId(id);
      if (it && state.cart[id] > 0) { out.push({ item: it, qty: state.cart[id] }); }
    });
    return out;
  }
  function cartCount() {
    return Object.keys(state.cart).reduce(function (n, id) {
      return byId(id) ? n + state.cart[id] : n;
    }, 0);
  }
  function cartTotal() {
    return cartItems().reduce(function (t, x) { return t + finalPrice(x.item) * x.qty; }, 0);
  }

  function addToCart(id, qty) {
    var it = byId(id);
    if (!it || !it.available) { return; }
    var q = qty || 1;
    var max = it.qty == null ? 99 : it.qty;
    state.cart[id] = Math.min(max, (state.cart[id] || 0) + q);
    saveCart();
    syncCart();
    toast("اتضاف للسلة: " + it.title);
  }
  function setQty(id, n) {
    var it = byId(id);
    if (!it) { return; }
    var max = it.qty == null ? 99 : it.qty;
    if (n <= 0) { delete state.cart[id]; } else { state.cart[id] = Math.min(max, n); }
    saveCart();
    syncCart();
  }

  function renderCart() {
    var items = cartItems();
    var body = $("#cartBody");
    if (!items.length) {
      body.innerHTML = '<div class="cart-empty">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7h12l-1.2 11.2a2 2 0 0 1-2 1.8H9.2a2 2 0 0 1-2-1.8L6 7Z"/><path d="M9 7V5.6A3 3 0 0 1 12 3a3 3 0 0 1 3 2.6V7"/></svg>' +
        '<b>السلة فاضية</b>اختار كتاب من المكتبة وابدأ.</div>';
      $("#cartFoot").hidden = true;
    } else {
      body.innerHTML = items.map(function (x) {
        return '<div class="cart-item">' +
          '<div class="ci-cover">' + coverHTML(x.item, "cover") + '</div>' +
          '<div class="ci-body">' +
            '<div class="ci-title">' + esc(x.item.title) + '</div>' +
            '<div class="ci-meta">' + esc(x.item.category) + (x.item.author ? " · " + esc(x.item.author) : "") + '</div>' +
            '<div class="ci-row">' +
              '<span class="qty"><button data-dec="' + esc(x.item.id) + '" aria-label="أقل">−</button>' +
              '<span>' + ar(x.qty) + '</span>' +
              '<button data-inc="' + esc(x.item.id) + '" aria-label="أكتر">+</button></span>' +
              '<span class="ci-price">' + money(finalPrice(x.item) * x.qty) + '</span>' +
            '</div>' +
            '<button class="ci-del" data-del="' + esc(x.item.id) + '">شيل من السلة</button>' +
          '</div>' +
        '</div>';
      }).join("");
      $("#cartFoot").hidden = false;
      $("#cartTotal").textContent = money(cartTotal());
    }
    var n = cartCount();
    $("#cartCount").textContent = ar(n);
    $("#cartCountTxt").textContent = n ? ar(n) + (n === 1 ? " كتاب" : " كتب") : "فاضية";
    var mbar = $("#mbar");
    if (mbar) {
      mbar.hidden = !n;
      if (n) { $("#mbarTotal").textContent = money(cartTotal()); }
    }
  }
  function syncCart() { renderCart(); }

  /* ----------------------------- drawer / modals ----------------------------- */
  function lock(on) { document.body.classList.toggle("is-locked", on); }

  function openCart() {
    renderCart();
    $("#overlay").classList.add("on");
    $("#cartDrawer").classList.add("on");
    $("#cartDrawer").setAttribute("aria-hidden", "false");
    lock(true);
  }
  function closeAll() {
    $("#overlay").classList.remove("on");
    $("#cartDrawer").classList.remove("on");
    $("#cartDrawer").setAttribute("aria-hidden", "true");
    $("#pmModal").classList.remove("on");
    $("#coModal").classList.remove("on");
    lock(false);
  }

  function openItem(id) {
    var it = byId(id);
    if (!it) { return; }
    var price = finalPrice(it);
    var was = it.discount ? '<span class="was">' + ar(it.price) + ' ج.م</span>' : "";
    $("#pmCard").innerHTML =
      '<button class="modal-close" data-close="1" aria-label="إغلاق">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
      '</button>' +
      '<div class="pm-in">' +
        '<div class="pm-media">' + coverHTML(it, "cover") + '</div>' +
        '<div class="pm-body">' +
          '<span class="pm-cat">' + esc(it.category) + '</span>' +
          '<h3>' + esc(it.title) + '</h3>' +
          (it.author ? '<div class="pm-author">' + esc(it.author) + '</div>' : "") +
          '<p class="pm-desc">' + (it.desc ? esc(it.desc) : "كتاب متاح في المكتبة. الأوردر بيتأكد على واتساب قبل الشحن، والدفع عند الاستلام.") + '</p>' +
          '<div class="pm-price"><b>' + ar(price) + '</b><span class="cur">ج.م</span>' + was + '</div>' +
          '<div class="pm-stock ' + (it.available ? "in" : "out") + '"><span class="dot"></span>' +
            (it.available ? (it.qty != null ? "متوفر — باقي " + ar(it.qty) + " نسخة" : "متوفر في المكتبة") : "نافد حاليًا") +
          '</div>' +
          '<div class="pm-actions">' +
            (it.available
              ? '<span class="qty"><button data-pmdec="1" aria-label="أقل">−</button><span id="pmQty">١</span><button data-pminc="1" aria-label="أكتر">+</button></span>' +
                '<button class="btn btn-primary" data-pmadd="' + esc(it.id) + '">أضف للسلة</button>'
              : '<button class="btn btn-ghost" disabled>نافد حاليًا</button>') +
            '<a class="btn btn-wa" target="_blank" rel="noopener" href="' + waAskLink(it) + '">اسأل عنه</a>' +
          '</div>' +
          '<div class="pm-meta">' +
            '<div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12.5 5 5L20 6.5"/></svg> الدفع عند الاستلام</div>' +
            '<div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12.5 5 5L20 6.5"/></svg> توصيل لكل محافظات مصر</div>' +
            '<div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12.5 5 5L20 6.5"/></svg> بيتأكد على واتساب قبل الشحن</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    $("#pmModal").classList.add("on");
    lock(true);
    pmQty = 1;
  }
  var pmQty = 1;

  function waAskLink(it) {
    var msg = "السلام عليكم، عايز أعرف أكتر عن كتاب «" + it.title + "» من " + (SET.site_name || CFG.brand);
    return "https://wa.me/" + CFG.whatsapp + "?text=" + encodeURIComponent(msg);
  }

  /* ----------------------------- checkout ----------------------------- */
  var GOVS = ["القاهرة", "الجيزة", "الإسكندرية", "القليوبية", "الشرقية", "الدقهلية", "البحيرة", "المنوفية",
    "الغربية", "كفر الشيخ", "دمياط", "بورسعيد", "الإسماعيلية", "السويس", "شمال سيناء", "جنوب سيناء",
    "الفيوم", "بني سويف", "المنيا", "أسيوط", "سوهاج", "قنا", "الأقصر", "أسوان", "البحر الأحمر",
    "الوادي الجديد", "مطروح"];

  function openCheckout() {
    if (!cartItems().length) { toast("السلة فاضية"); return; }
    var items = cartItems();
    $("#coCard").innerHTML =
      '<button class="modal-close" data-close="1" aria-label="إغلاق">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
      '</button>' +
      '<div class="form-head">' +
        '<h3>إتمام الطلب</h3>' +
        '<p>اكتب بياناتك، والأوردر هيتبعت لنا على واتساب جاهز.</p>' +
      '</div>' +
      '<form class="form-body" id="coForm" novalidate>' +
        '<div class="form-summary">' +
          items.slice(0, 4).map(function (x) {
            return '<div class="row"><span>' + esc(x.item.title) + ' × ' + ar(x.qty) + '</span><span>' + money(finalPrice(x.item) * x.qty) + '</span></div>';
          }).join("") +
          (items.length > 4 ? '<div class="row"><span>و ' + ar(items.length - 4) + ' كتب كمان</span><span></span></div>' : "") +
          '<div class="row total"><span>الإجمالي</span><span>' + money(cartTotal()) + '</span></div>' +
        '</div>' +
        '<div class="field" id="fName"><label for="coName">الاسم</label><input id="coName" name="name" autocomplete="name" placeholder="اسمك بالكامل"><span class="hint">اكتب اسمك</span></div>' +
        '<div class="field" id="fPhone"><label for="coPhone">رقم الموبايل (واتساب)</label><input id="coPhone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx"><span class="hint">اكتب رقم مصري صحيح (١١ رقم)</span></div>' +
        '<div class="field" id="fGov"><label for="coGov">المحافظة</label><select id="coGov" name="gov"><option value="">اختار المحافظة</option>' +
          GOVS.map(function (g) { return '<option>' + g + '</option>'; }).join("") + '</select><span class="hint">اختار المحافظة</span></div>' +
        '<div class="field" id="fAddr"><label for="coAddr">العنوان</label><input id="coAddr" name="addr" autocomplete="street-address" placeholder="الشارع، العلامة المميزة، المدينة"><span class="hint">اكتب العنوان بالتفصيل</span></div>' +
        '<div class="field"><label for="coNote">ملاحظات (اختياري)</label><textarea id="coNote" name="note" placeholder="أي حاجة تحب تقولها"></textarea></div>' +
        '<div class="demo-note">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/></svg>' +
          '<span>دي نسخة عرض: مفيش دفع أونلاين. الأوردر بيتبعت على واتساب للتوافق على الشحن، والدفع عند الاستلام.</span>' +
        '</div>' +
        '<button class="btn btn-primary btn-block" type="submit">' + (CFG.demoWhatsapp ? "جهّز الأوردر (نموذج)" : "ابعت الأوردر على واتساب") + '</button>' +
      '</form>';
    $("#coModal").classList.add("on");
    lock(true);
    setTimeout(function () { var n = $("#coName"); if (n) { n.focus(); } }, 180);
  }

  function orderId() {
    var d = new Date();
    var pad = function (v) { return String(v).padStart(2, "0"); };
    return "PB-" + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" +
      String(Math.floor(Math.random() * 9000) + 1000);
  }

  function submitCheckout(e) {
    e.preventDefault();
    var name = $("#coName").value.trim();
    var phone = $("#coPhone").value.replace(/[^\d]/g, "").replace(/^20/, "0").replace(/^0?1/, "01");
    var gov = $("#coGov").value;
    var addr = $("#coAddr").value.trim();
    var note = $("#coNote").value.trim();
    var ok = true;
    function mark(id, bad) {
      var f = $("#" + id);
      if (!f) { return; }
      f.classList.toggle("err", bad);
      if (bad) { ok = false; }
    }
    mark("fName", name.length < 3);
    mark("fPhone", !/^01[0-9]{9}$/.test(phone));
    mark("fGov", !gov);
    mark("fAddr", addr.length < 8);
    if (!ok) { return; }

    var id = orderId();
    var lines = ["*أوردر جديد — " + (SET.site_name || CFG.brand) + "*", "رقم الأوردر: " + id, "", "*الكتب:*"];
    cartItems().forEach(function (x) {
      lines.push("• " + x.item.title + " × " + x.qty + " — " + finalPrice(x.item) * x.qty + " ج.م");
    });
    lines.push("", "*الإجمالي:* " + cartTotal() + " ج.م");
    lines.push("", "*بيانات العميل:*", "الاسم: " + name, "الموبايل: " + phone, "المحافظة: " + gov, "العنوان: " + addr);
    if (note) { lines.push("ملاحظات: " + note); }
    lines.push("", "الشحن يتأكد على واتساب. الدفع عند الاستلام.");
    var url = "https://wa.me/" + CFG.whatsapp + "?text=" + encodeURIComponent(lines.join("\n"));

    $("#coCard").innerHTML =
      '<div class="done">' +
        '<div class="ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12.5 5 5L20 6.5"/></svg></div>' +
        '<h3>' + (CFG.demoWhatsapp ? "تم تجهيز الأوردر (نموذج)" : "تم تجهيز الأوردر") + '</h3>' +
        '<p>' + (CFG.demoWhatsapp
          ? "ده نموذج تجريبي — مفيش دفع حقيقي. الرسالة دي هي اللي بتوصل للمتجر على واتساب لما رقم المتجر يتحط في إعدادات الموقع."
          : "دوس تحت وهتفتح واتساب برسالة الأوردر جاهزة — ابعت الرسالة وهنأكد معاك الشحن.") + '</p>' +
        '<span class="order-no">' + esc(id) + '</span>' +
        (CFG.demoWhatsapp
          ? '<pre class="order-msg" id="orderMsg">' + esc(lines.join("\n")) + '</pre>' +
            '<div><button type="button" class="btn btn-wa btn-block" id="copyOrder">انسخ رسالة الأوردر</button></div>'
          : '<div><a class="btn btn-wa btn-block" target="_blank" rel="noopener" href="' + esc(url) + '">افتح واتساب وابعت الأوردر</a></div>') +
        '<div style="margin-top:10px"><button class="btn btn-ghost btn-block" data-close="1">رجوع للمتجر</button></div>' +
      '</div>';

    // نفتح واتساب في تاب جديد (لو المتصفح سمح) — والزرار فوق موجود لو اتمنع
    if (CFG.demoWhatsapp) {
      var cp = $("#copyOrder");
      if (cp) {
        cp.onclick = function () {
          var txt = lines.join("\n");
          function fb() {
            var ta = document.createElement("textarea");
            ta.value = txt;
            ta.setAttribute("readonly", "readonly");
            ta.style.position = "fixed";
            ta.style.top = "-1000px";
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand("copy"); toast("تم نسخ الرسالة"); }
            catch (e2) { toast("انسخ الرسالة باليد من الصندوق"); }
            document.body.removeChild(ta);
          }
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(txt).then(function () { toast("تم نسخ الرسالة"); }, fb);
            } else { fb(); }
          } catch (e) { fb(); }
        };
      }
    } else {
      try { window.open(url, "_blank", "noopener"); } catch (err) {}
    }

    state.cart = {};
    saveCart();
    renderCart();
  }

  /* ----------------------------- toast ----------------------------- */
  var toastTimer;
  function toast(msg) {
    var t = $("#toast");
    if (!t) { return; }
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("on"); }, 2200);
  }

  /* ----------------------------- events ----------------------------- */
  function bind() {
    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-add],[data-open],[data-inc],[data-dec],[data-del],[data-close],[data-pmadd],[data-pminc],[data-pmdec],[data-filter],[data-chip-link]");
      if (!t) { return; }

      if (t.hasAttribute("data-close")) { closeAll(); return; }

      if (t.hasAttribute("data-filter")) {
        state.filter = t.getAttribute("data-filter");
        state.page = 1;
        applyFilter();
        return;
      }
      if (t.hasAttribute("data-chip-link")) {
        state.filter = t.getAttribute("data-chip-link");
        state.page = 1;
        applyFilter();
        return;
      }
      if (t.hasAttribute("data-add")) { addToCart(t.getAttribute("data-add")); return; }
      if (t.hasAttribute("data-open")) { openItem(t.getAttribute("data-open")); return; }
      if (t.hasAttribute("data-inc")) { setQty(t.getAttribute("data-inc"), (state.cart[t.getAttribute("data-inc")] || 0) + 1); return; }
      if (t.hasAttribute("data-dec")) { setQty(t.getAttribute("data-dec"), (state.cart[t.getAttribute("data-dec")] || 0) - 1); return; }
      if (t.hasAttribute("data-del")) { setQty(t.getAttribute("data-del"), 0); return; }
      if (t.hasAttribute("data-pminc")) {
        pmQty = Math.min(99, pmQty + 1);
        if ($("#pmQty")) { $("#pmQty").textContent = ar(pmQty); }
        return;
      }
      if (t.hasAttribute("data-pmdec")) {
        pmQty = Math.max(1, pmQty - 1);
        if ($("#pmQty")) { $("#pmQty").textContent = ar(pmQty); }
        return;
      }
      if (t.hasAttribute("data-pmadd")) {
        addToCart(t.getAttribute("data-pmadd"), pmQty);
        return;
      }
    });

    $("#cartBtn").addEventListener("click", openCart);
    $("#cartClose").addEventListener("click", closeAll);
    $("#overlay").addEventListener("click", closeAll);
    $("#mbarBtn").addEventListener("click", openCart);
    $("#checkoutBtn").addEventListener("click", openCheckout);

    $("#pmModal").addEventListener("click", function (e) {
      if (e.target === this) { closeAll(); }
    });
    $("#coModal").addEventListener("click", function (e) {
      if (e.target === this) { closeAll(); }
    });

    document.addEventListener("submit", function (e) {
      if (e.target && e.target.id === "coForm") { submitCheckout(e); }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeAll(); }
    });

    var search = debounce(function (v, src) {
      state.q = v;
      if (src === "top") { $("#qCatalog").value = v; } else { $("#qTop").value = v; }
      applyFilter();
    }, 180);

    $("#qTop").addEventListener("input", function () {
      search(this.value, "top");
      if (this.value.length > 1) {
        var el = $("#books");
        var top = el.getBoundingClientRect().top + window.pageYOffset - 90;
        if (window.pageYOffset < top - 40) { window.scrollTo({ top: top, behavior: "smooth" }); }
      }
    });
    $("#qTop").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        $("#books").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    $("#qCatalog").addEventListener("input", function () { search(this.value, "cat"); });
    $("#sortSel").addEventListener("change", function () {
      state.sort = this.value;
      state.page = 1;
      applyFilter();
    });
    $("#moreBtn").addEventListener("click", function () {
      state.page++;
      renderCatalog();
    });
    $("#menuBtn").addEventListener("click", function () {
      var open = $("#mmenu").classList.toggle("open");
      this.setAttribute("aria-expanded", open ? "true" : "false");
    });
    $$("#mmenu a").forEach(function (a) {
      a.addEventListener("click", function () {
        $("#mmenu").classList.remove("open");
        $("#menuBtn").setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ----------------------------- boot ----------------------------- */
  function boot() {
    applyBrand();
    loadCart();
    bind();
    loadData().then(function (items) {
      state.items = items || [];
      state.view = state.items.slice();
      renderStats();
      buildChips();
      renderRails();
      renderCatalog();
      renderCart();
    }).catch(function () {
      state.items = localItems();
      state.view = state.items.slice();
      renderStats();
      buildChips();
      renderRails();
      renderCatalog();
      renderCart();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else { boot(); }
})();
