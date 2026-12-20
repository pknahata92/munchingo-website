// Stall tally (stall.html, munchingo.com/stall). One entry per CUSTOMER: tap the packs into the basket, then Paid UPI or
// Paid Cash, so each entry matches one UPI payment in the Eazypay report. Saved on this device only, one list per IST day
// (the basket in progress too), so a reload or a dropped connection loses nothing. Discount box (1 Nov 2026): the seller taps a
// tier the customer has reached; only loose boxes count and only loose boxes are discounted (no discount on gift boxes or
// hampers). Customers can see the iPad, so every dashboard card starts hidden and the gear ticks each one on for this iPad (6 Nov
// 2026). Contribution uses costs typed on the iPad: this file is public, so no cost is ever written here.
// 20 Dec 2026: a Custom discount (rupees or percent, loose boxes only, held at 50%), a Past days card (opening, sold, expected left and a
// counted figure for any day, to check stock and sales), and a Stall expenses log. Expenses and counts stay on this iPad (the server copy is sales only).
(function () {
  'use strict';
  var KEY = 'munchingo-stall-v1';
  // Saving to the server (backend routes/stall.js): the whole day goes after every change and again every 30 s until it is
  // accepted, so offline selling just catches up later. The key is typed on the iPad once (never in this file).
  var KEY_STORE = 'munchingo-stall-key', SYNC_URL = 'https://munchingo-whatsapp-webhook.onrender.com/api/stall/sync';
  var VIEW_STORE = 'munchingo-stall-view', COST_STORE = 'munchingo-stall-costs', GST = 0.05;
  var CARDS = ['today', 'contrib', 'packs', 'log', 'days', 'history', 'expenses'], COSTS = ['original', 'ajwain', 'kesari', 'lite', 'h3', 'h4'];
  var CONSENT = 'OK to send me new Flavors and offers on WhatsApp? A few messages a month at most. Reply STOP any time to stop.';   // must match the box on the page
  var FLAV = [
    { id: 'original', name: 'Original' },
    { id: 'ajwain', name: 'Ajwain' },
    { id: 'kesari', name: 'Kesari' },
    { id: 'lite', name: 'Sugar-Lite' },
  ];
  // Single boxes follow the website's live prices (js/prices.js, the same book the shop reads), read at every tap and never frozen at
  // page load; the numbers here are the offline fallback (the same launch prices as prices.js). Hampers are fixed (9 Nov 2026).
  var ITEMS = {
    original: { name: 'Original', slug: 'atta-original', fallback: 259, mix: { original: 1 } },
    ajwain: { name: 'Ajwain', slug: 'atta-ajwain', fallback: 259, mix: { ajwain: 1 } },
    kesari: { name: 'Kesari', slug: 'atta-kesari', fallback: 299, mix: { kesari: 1 } },
    lite: { name: 'Sugar-Lite', slug: 'atta-lite-sugar', fallback: 329, mix: { lite: 1 } },
    h3: { name: 'Hamper of 3', price: 899, hamper: true, pick: 3 },
    h4: { name: 'Hamper of 4', price: 1149, hamper: true, pick: 4 },
  };
  function priceOf(id) {
    var it = ITEMS[id];
    if (!it.slug) return it.price;
    var p = window.MunchingoPrices && window.MunchingoPrices.price ? window.MunchingoPrices.price(it.slug, null) : null;
    return typeof p === 'number' && p > 0 ? p : it.fallback;
  }
  function renderLabels() {
    Array.prototype.forEach.call(document.querySelectorAll('button[data-item]'), function (b) {
      var span = b.querySelector('span'); if (span && ITEMS[b.dataset.item]) span.textContent = rupees(priceOf(b.dataset.item));
    });
  }
  var TIERS = [{ min: 500, off: 50 }, { min: 1000, off: 100 }, { min: 2000, off: 250 }];   // loose-box total -> rupees off
  var CUSTOM_MAX_PCT = 50, CUSTOM_ASK_PCT = 25;   // a custom discount is held at 50% of the loose boxes; above 25% the seller is asked first
  var EXP_CATS = ['Stall fee', 'Travel', 'Food', 'Staff', 'Packaging', 'Other'];
  var $ = function (id) { return document.getElementById(id); };
  var rupees = function (n) { return '₹' + Math.round(n).toLocaleString('en-IN'); };

  // ── storage ──
  var saved = true, mem = { days: {} };
  function load() {
    try { var raw = window.localStorage.getItem(KEY); mem = raw ? JSON.parse(raw) : { days: {} }; if (!mem.days) mem.days = {}; window.localStorage.setItem(KEY, JSON.stringify(mem)); }
    catch (e) { saved = false; }
    Object.keys(mem.days).forEach(function (k) { normalise(mem.days[k]); });
  }
  function persist() { try { window.localStorage.setItem(KEY, JSON.stringify(mem)); saved = true; } catch (e) { saved = false; } scheduleSync(); }
  // Days saved before 25 Oct 05:00 IST hold single taps in `sales`; each becomes a one-pack customer.
  function normalise(day) {
    if (!day.orders) day.orders = [];
    if (!day.opening) day.opening = {};
    if (!day.basket) day.basket = [];
    if (!day.expenses) day.expenses = [];
    if (!day.counted) day.counted = {};
    if (day.sales && day.sales.length) {
      day.sales.forEach(function (s) { day.orders.push({ id: s.id, n: day.orders.length + 1, t: s.t, pay: s.pay, lines: [{ item: s.item, name: s.name, price: s.price, hamper: !!s.hamper, mix: s.mix }] }); });
    }
    delete day.sales;
    if (!day.seq) day.seq = day.orders.reduce(function (a, o) { return Math.max(a, o.n || 0); }, 0);
    return day;
  }

  function istParts(ms) {
    var iso = new Date(ms + 5.5 * 3600 * 1000).toISOString();
    return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
  var today = istParts(Date.now()).day;
  function dayData(day) { if (!mem.days[day]) mem.days[day] = normalise({}); return mem.days[day]; }
  function niceDay(day) { var p = day.split('-'); return Number(p[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1] + ' ' + p[0]; }

  var looseTotal = function (lines) { return lines.reduce(function (a, l) { return a + (l.hamper ? 0 : l.price); }, 0); };
  // A custom discount: rupees or percent of the LOOSE boxes only, held at CUSTOM_MAX_PCT. Hampers are never discounted.
  function customOff(dd, loose) {
    var c = dd.custom; if (!c || !(c.v > 0) || !loose) return 0;
    var cap = Math.floor(loose * CUSTOM_MAX_PCT / 100);
    var off = c.kind === 'pct' ? Math.round(loose * c.v / 100) : Math.round(c.v);
    return Math.max(0, Math.min(off, cap));
  }
  var customRaw = function (dd, loose) { var c = dd.custom; return !c || !(c.v > 0) ? 0 : (c.kind === 'pct' ? Math.round(loose * c.v / 100) : Math.round(c.v)); };
  // The chosen discount: a tapped tier (dropped automatically if packs come out and the customer falls below that tier) or the custom one.
  function chosenOff(dd) {
    var loose = looseTotal(dd.basket);
    if (dd.custom) return customOff(dd, loose);
    var off = dd.off || 0, t = TIERS.filter(function (x) { return x.off === off; })[0];
    return t && loose >= t.min ? off : 0;
  }
  function resetDisc(dd) { dd.off = 0; dd.custom = null; dd.customOpen = false; }
  // At Paid the discount is spread over the loose lines (each keeps its list price), so every line carries what was actually
  // charged and the server's total (the sum of line prices) matches the UPI or cash received. Every rupee is placed, none below zero.
  function applyOffer(basket, off) {
    var lines = basket.map(function (l) { var c = {}; for (var k in l) c[k] = l[k]; return c; });
    if (!off) return { lines: lines, off: 0 };
    var loose = looseTotal(lines), idx = [];
    lines.forEach(function (l, i) { if (!l.hamper) idx.push(i); });
    var share = idx.map(function (i) { return Math.floor(off * lines[i].price / loose); });
    var rem = off - share.reduce(function (a, b) { return a + b; }, 0), k = 0, guard = 0;
    while (rem > 0 && guard++ < 10000) { var j = k++ % idx.length; if (share[j] < lines[idx[j]].price) { share[j]++; rem--; } }
    idx.forEach(function (i, j) { lines[i].list = lines[i].price; lines[i].price -= share[j]; });
    return { lines: lines, off: off };
  }
  var orderTotal = function (o) { return o.lines.reduce(function (a, l) { return a + l.price; }, 0); };
  function totals(orders) {
    var t = { total: 0, upi: 0, cash: 0, n: {}, customers: orders.length };
    FLAV.forEach(function (f) { t.n[f.id] = 0; });
    orders.forEach(function (o) {
      var ot = orderTotal(o); t.total += ot; t[o.pay] += ot;
      o.lines.forEach(function (l) { FLAV.forEach(function (f) { t.n[f.id] += l.mix[f.id] || 0; }); });
    });
    return t;
  }
  function mixText(mix) {
    return FLAV.filter(function (f) { return mix[f.id]; }).map(function (f) { return (mix[f.id] > 1 ? mix[f.id] + '× ' : '') + f.name; }).join(', ');
  }
  var lineText = function (l) { return l.name + (l.hamper ? ' (' + mixText(l.mix) + ')' : ''); };
  var offerText = function (o) { return o.offer ? ' (' + rupees(o.offer) + ' off' + (o.offerKind === 'custom' ? ' · custom' : '') + ')' : ''; };
  var orderText = function (o, who) { return '#' + o.n + '  ' + istParts(o.t).time + '  ' + o.lines.map(lineText).join(' + ') + '  ' + rupees(orderTotal(o)) + offerText(o) + (o.pay === 'cash' ? ' · cash' : ' · UPI') + (o.buyer ? ' · 📱' + (who ? ' ' + (o.buyer.name || o.buyer.phone) : '') : ''); };
  var signed = function (n) { return (n < 0 ? '-' : '') + rupees(Math.abs(n)); };

  // ── basket and payment ──
  function addLine(itemId, mix) {
    var it = ITEMS[itemId];
    dayData(today).basket.push({ item: itemId, name: it.name, price: priceOf(itemId), hamper: !!it.hamper, mix: mix });
    persist(); render();
  }
  function removeLine(i) { dayData(today).basket.splice(i, 1); persist(); render(); }
  function clearBasket() { var dd = dayData(today); dd.basket = []; resetDisc(dd); persist(); render(); }
  function setOff(off) { var dd = dayData(today), was = dd.off === off && !dd.custom; resetDisc(dd); dd.off = was ? 0 : off; persist(); render(); }
  // Custom button: opens or closes the amount box; typing an amount takes any tier off.
  function toggleCustom() {
    var dd = dayData(today);
    if (dd.customOpen || dd.custom) resetDisc(dd); else { resetDisc(dd); dd.customOpen = true; }
    persist(); render();
  }
  function setCustomKind(kind) { var dd = dayData(today); dd.ckind = kind; if (dd.custom) dd.custom.kind = kind; persist(); render(); }
  function setCustomValue(raw) {
    var dd = dayData(today), v = Number(String(raw).replace(/,/g, '').trim());
    dd.off = 0; dd.customOpen = true;
    dd.custom = isFinite(v) && v > 0 ? { kind: dd.ckind || 'rs', v: v } : null;
    persist(); render();
  }
  // Buyer details: kept ONLY with a valid 10-digit mobile AND the ticked marketing box. No tick, nothing about the buyer is stored.
  function tenDigits(v) { var d = String(v || '').replace(/\D/g, ''); if (d.length === 12 && d.indexOf('91') === 0) d = d.slice(2); if (d.length === 11 && d[0] === '0') d = d.slice(1); return /^[6-9]\d{9}$/.test(d) ? d : null; }
  function readBuyer() {
    var name = $('st-b-name').value.trim(), phoneRaw = $('st-b-phone').value.trim(), ticked = $('st-b-ok').checked;
    if (!phoneRaw && !name) return { buyer: null, note: '' };
    var ph = tenDigits(phoneRaw);
    if (!ticked) return { buyer: null, note: 'Not saved: the buyer must tick the box.' };
    if (!ph) return { buyer: null, note: 'Not saved: check the 10-digit mobile number.' };
    return { buyer: { name: name.slice(0, 60), phone: ph, consent: true, consentText: CONSENT }, note: '' };
  }
  function clearBuyer() { $('st-b-name').value = ''; $('st-b-phone').value = ''; $('st-b-ok').checked = false; $('st-b-note').textContent = ''; $('st-buyer').open = false; }
  function paid(pay) {
    var dd = dayData(today); if (!dd.basket.length) return;
    var off = chosenOff(dd), isCustom = !!(off && dd.custom), loose = looseTotal(dd.basket);
    if (isCustom && off * 100 > loose * CUSTOM_ASK_PCT && !window.confirm(rupees(off) + ' off is ' + Math.round(off * 100 / loose) + '% of the boxes. Record this sale?')) return;
    var rb = readBuyer();
    var now = Date.now(); dd.seq += 1;
    var ap = applyOffer(dd.basket, off);
    var o = { id: now + '-' + Math.random().toString(36).slice(2, 6), n: dd.seq, t: now, pay: pay, lines: ap.lines };
    if (ap.off) { o.offer = ap.off; o.offerKind = isCustom ? 'custom' : 'tier'; }
    if (rb.buyer) o.buyer = rb.buyer;
    dd.orders.push(o); dd.basket = []; resetDisc(dd);
    clearBuyer();
    persist(); render(); flash('#' + o.n + ' ' + rupees(orderTotal(o)) + (pay === 'cash' ? ' cash' : ' UPI') + (rb.buyer ? ' · buyer saved' : '') + (rb.note ? ' · ' + rb.note : ''));
  }
  function undo() { var o = dayData(today).orders.pop(); if (o) { persist(); render(); flash('Undone: customer #' + o.n); } }
  function del(id) {
    var list = dayData(today).orders, i = list.findIndex(function (o) { return o.id === id; });
    if (i < 0) return;
    if (!window.confirm('Delete customer #' + list[i].n + ' (' + rupees(orderTotal(list[i])) + ')?')) return;
    list.splice(i, 1); persist(); render();
  }

  var flashTimer;
  function flash(msg) { var el = $('st-flash'); el.textContent = msg; el.hidden = false; clearTimeout(flashTimer); flashTimer = setTimeout(function () { el.hidden = true; }, 1600); }

  // hampers: choose the packs inside
  var pick = {}, pickItem = null;
  function openMix(itemId) {
    pickItem = itemId; pick = {}; FLAV.forEach(function (f) { pick[f.id] = 0; });
    $('st-mix-title').textContent = ITEMS[itemId].name + ': which Flavors?';
    $('st-mix-ok').textContent = 'Add ' + rupees(priceOf(itemId));
    renderMix(); $('st-mix').hidden = false;
  }
  var need = function () { return ITEMS[pickItem].pick; };
  function mixCount() { return FLAV.reduce(function (a, f) { return a + pick[f.id]; }, 0); }
  function renderMix() {
    FLAV.forEach(function (f) { $('st-mix-n-' + f.id).textContent = pick[f.id]; });
    $('st-mix-count').textContent = mixCount() + ' / ' + need();
    $('st-mix-ok').disabled = mixCount() !== need();
    $('st-mix-each').hidden = need() !== FLAV.length;
  }

  // ── what the iPad shows: both saved on this device only, never sent to the server ──
  function readStore(key) { try { return JSON.parse(window.localStorage.getItem(key)) || {}; } catch (e) { return {}; } }
  function writeStore(key, v) { try { window.localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* storage blocked: lasts until reload */ } }
  var view = readStore(VIEW_STORE), costs = readStore(COST_STORE);
  function applyView() {
    var any = false;
    CARDS.forEach(function (c) {
      var on = view[c] === true; any = any || on;
      document.querySelector('[data-card="' + c + '"]').hidden = !on;
      document.querySelector('input[data-view="' + c + '"]').checked = on;
    });
    $('st-aside').hidden = !any;
    document.querySelector('main').classList.toggle('solo', !any);
  }
  // Price less GST, less the boxes sold, less the hamper's outer box. Null until every cost is typed: never a guess.
  function contribution(orders) {
    if (!COSTS.every(function (k) { return costs[k] != null; })) return null;
    return orders.reduce(function (a, o) {
      return a + o.lines.reduce(function (b, l) {
        var c = l.price / (1 + GST) - (l.hamper ? costs[l.item] : 0);
        FLAV.forEach(function (f) { c -= (l.mix[f.id] || 0) * costs[f.id]; });
        return b + c;
      }, 0);
    }, 0);
  }
  function openView() { COSTS.forEach(function (k) { $('st-cost-' + k).value = costs[k] == null ? '' : costs[k]; }); $('st-view').hidden = false; }
  function hideAll() { view = {}; writeStore(VIEW_STORE, view); applyView(); $('st-view').hidden = true; }

  // ── view ──
  function render() {
    var dd = dayData(today), t = totals(dd.orders), contrib = contribution(dd.orders);
    $('st-contrib').textContent = contrib == null ? '–' : rupees(contrib);
    $('st-contrib-note').textContent = contrib == null ? 'Type the box costs under the gear to see this.' : 'After GST and box costs, before the stall fee and travel.';
    $('st-total').textContent = rupees(t.total);
    $('st-upi').textContent = rupees(t.upi);
    $('st-cash').textContent = rupees(t.cash);
    $('st-sales').textContent = t.customers;
    $('st-sales-word').textContent = t.customers === 1 ? 'customer' : 'customers';
    $('st-avg').textContent = rupees(t.customers ? t.total / t.customers : 0);
    FLAV.forEach(function (f) {
      $('st-n-' + f.id).textContent = t.n[f.id];
      var open = dd.opening[f.id], input = $('st-open-' + f.id);
      if (document.activeElement !== input) input.value = open == null ? '' : open;
      $('st-left-' + f.id).textContent = open == null ? '–' : (open - t.n[f.id]);
    });

    var b = $('st-basket'), off = chosenOff(dd), bt = dd.basket.reduce(function (a, l) { return a + l.price; }, 0) - off, loose = looseTotal(dd.basket); b.textContent = '';
    dd.basket.forEach(function (l, i) {
      var li = document.createElement('li');
      li.appendChild(document.createTextNode(lineText(l) + '  ' + rupees(l.price)));
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('data-remove', String(i)); x.setAttribute('aria-label', 'Take out ' + l.name); x.textContent = '×';
      li.appendChild(x); b.appendChild(li);
    });
    $('st-basket-empty').hidden = dd.basket.length > 0;
    var opts = $('st-disc-opts'); opts.textContent = '';
    var isCustom = !!(dd.custom && off), tierOn = off && !dd.custom;
    TIERS.forEach(function (t) {
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('data-off', String(t.off));
      x.disabled = loose < t.min; x.className = tierOn && off === t.off ? 'on' : ''; x.setAttribute('aria-pressed', tierOn && off === t.off ? 'true' : 'false');
      x.innerHTML = rupees(t.off) + ' off<small>' + rupees(t.min) + '+</small>'; opts.appendChild(x);
    });
    var cb = document.createElement('button'); cb.type = 'button'; cb.setAttribute('data-custom', '1');
    cb.disabled = loose <= 0; cb.className = isCustom ? 'on' : ''; cb.setAttribute('aria-pressed', isCustom ? 'true' : 'false');
    cb.innerHTML = 'Custom<small>your amount</small>'; opts.appendChild(cb);
    var panel = $('st-dc-panel'), isOpen = !!(dd.customOpen || dd.custom) && loose > 0, kindNow = dd.ckind || 'rs', inp = $('st-dc-val');
    panel.hidden = !isOpen;
    Array.prototype.forEach.call(document.querySelectorAll('#st-dc-kind button'), function (k) { var on = k.getAttribute('data-ckind') === kindNow; k.className = on ? 'on' : ''; k.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    if (document.activeElement !== inp) inp.value = dd.custom ? String(dd.custom.v) : '';
    var next = TIERS.filter(function (t) { return loose < t.min; })[0], raw = customRaw(dd, loose);
    $('st-disc-note').textContent = isCustom ? rupees(off) + ' off applied (custom, loose boxes ' + rupees(loose) + ')' + (raw > off ? ' · held at the ' + CUSTOM_MAX_PCT + '% limit' : '')
      : off ? rupees(off) + ' off applied (loose boxes ' + rupees(loose) + ')'
      : isOpen ? 'Type an amount. Loose boxes only, up to ' + CUSTOM_MAX_PCT + '% off.'
      : next && loose ? 'Loose boxes ' + rupees(loose) + ' · ' + rupees(next.min - loose) + ' more unlocks ' + rupees(next.off) + ' off' : 'Loose boxes only. Hampers are never discounted.';
    $('st-basket-total').textContent = rupees(bt);
    $('st-paid-upi').textContent = 'Paid UPI' + (bt ? ' ' + rupees(bt) : '');
    $('st-paid-cash').textContent = 'Paid Cash' + (bt ? ' ' + rupees(bt) : '');
    $('st-paid-upi').disabled = $('st-paid-cash').disabled = !dd.basket.length;

    var log = $('st-log'); log.textContent = '';
    dd.orders.slice().reverse().slice(0, 30).forEach(function (o) {
      var li = document.createElement('li');
      li.appendChild(document.createTextNode(orderText(o, true)));
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('data-del', o.id); x.setAttribute('aria-label', 'Delete customer #' + o.n); x.textContent = '×';
      li.appendChild(x); log.appendChild(li);
    });
    var days = $('st-days'); days.textContent = '';
    Object.keys(mem.days).sort().reverse().filter(function (k) { return k !== today && mem.days[k].orders.length; }).forEach(function (k) {
      var x = totals(mem.days[k].orders), li = document.createElement('li');
      li.textContent = niceDay(k) + ': ' + x.customers + (x.customers === 1 ? ' customer, ' : ' customers, ') + rupees(x.total) + ' (UPI ' + rupees(x.upi) + ', cash ' + rupees(x.cash) + ')';
      days.appendChild(li);
    });
    renderHistory(); renderExpenses();
    $('st-warn').hidden = saved;
  }

  // ── export: one row per pack line, with the customer number and total to match a UPI payment ──
  function csv() {
    var rows = ['date,time,customer,item,original,ajwain,kesari,sugar_lite,price,payment,customer_total,buyer_name,buyer_phone,marketing_ok,list_price,offer_off,offer_type'];
    Object.keys(mem.days).sort().forEach(function (k) {
      mem.days[k].orders.forEach(function (o) {
        var ot = orderTotal(o);
        o.lines.forEach(function (l) {
          rows.push([k, istParts(o.t).time, o.n, l.name, l.mix.original || 0, l.mix.ajwain || 0, l.mix.kesari || 0, l.mix.lite || 0, l.price, o.pay, ot,
            o.buyer ? '"' + String(o.buyer.name || '').replace(/"/g, '""') + '"' : '', o.buyer ? o.buyer.phone : '', o.buyer ? 'yes' : '', l.list || l.price, o.offer || 0, o.offerKind || (o.offer ? 'tier' : '')].join(','));
        });
      });
    });
    return rows.join('\n') + '\n';
  }
  function exportCsv() { shareFile('munchingo-stall-' + today + '.csv', csv()); }
  function shareFile(name, data) {
    try {
      var file = new File([data], name, { type: 'text/csv' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(function () {}); return; }
    } catch (e) { /* fall through to download */ }
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // ── stall expenses: kept on this iPad per day (not sent to the server); CSV export ──
  function allExpenses() {
    var out = [];
    Object.keys(mem.days).forEach(function (k) { mem.days[k].expenses.forEach(function (e) { out.push({ day: k, e: e }); }); });
    return out.sort(function (a, b) { return a.day === b.day ? b.e.t - a.e.t : (a.day < b.day ? 1 : -1); });
  }
  function addExpense() {
    var day = $('st-x-date').value, raw = String($('st-x-amt').value).replace(/,/g, '').trim(), amt = raw === '' ? NaN : Number(raw), cat = $('st-x-cat').value, msg = $('st-x-msg');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '2024-01-01' || day > '2100-01-01') { msg.textContent = 'Pick the date of the expense.'; return; }
    if (!isFinite(amt) || amt <= 0 || amt > 1000000) { msg.textContent = 'Type the amount in rupees (more than 0).'; return; }
    if (EXP_CATS.indexOf(cat) < 0) cat = 'Other';
    var e = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 6), t: Date.now(), cat: cat, amt: Math.round(amt), note: $('st-x-note').value.trim().slice(0, 80) };
    dayData(day).expenses.push(e);
    $('st-x-amt').value = ''; $('st-x-note').value = ''; msg.textContent = '';
    persist(); render(); flash('Expense ' + rupees(e.amt) + ' saved');
  }
  function delExpense(ref) {
    var parts = ref.split('|'), list = mem.days[parts[0]] && mem.days[parts[0]].expenses; if (!list) return;
    var i = list.findIndex(function (e) { return e.id === parts[1]; }); if (i < 0) return;
    if (!window.confirm('Delete the ' + list[i].cat + ' expense of ' + rupees(list[i].amt) + '?')) return;
    list.splice(i, 1); persist(); render();
  }
  function expensesCsv() {
    var rows = ['date,category,amount,note'];
    allExpenses().reverse().forEach(function (x) { rows.push([x.day, x.e.cat, x.e.amt, '"' + String(x.e.note || '').replace(/"/g, '""') + '"'].join(',')); });
    return rows.join('\n') + '\n';
  }
  function renderExpenses() {
    var list = $('st-x-list'), all = allExpenses(); list.textContent = '';
    all.slice(0, 40).forEach(function (x) {
      var li = document.createElement('li');
      li.appendChild(document.createTextNode(niceDay(x.day).replace(/ \d{4}$/, '') + '  ' + x.e.cat + '  ' + rupees(x.e.amt) + (x.e.note ? '  ' + x.e.note : '')));
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-xdel', x.day + '|' + x.e.id); b.setAttribute('aria-label', 'Delete this expense'); b.textContent = '×';
      li.appendChild(b); list.appendChild(li);
    });
    var sum = function (a) { return a.reduce(function (n, x) { return n + x.e.amt; }, 0); };
    $('st-x-total').textContent = all.length ? 'Today ' + rupees(sum(all.filter(function (x) { return x.day === today; }))) + ' · All days ' + rupees(sum(all)) : 'Nothing logged yet.';
  }

  // ── past days: check each day's stock and sales (opening, sold, expected left, counted) ──
  var histDay = null;
  var dayHasData = function (d) { return d.orders.length || d.expenses.length || Object.keys(d.opening).length; };
  function histDays() { return Object.keys(mem.days).filter(function (k) { return dayHasData(mem.days[k]); }).sort().reverse(); }
  function el(tag, text, cls) { var n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; }
  function renderHistory() {
    var days = histDays(), sel = $('st-h-day'), body = $('st-h-body'), sig = days.join();
    if (histDay == null || days.indexOf(histDay) < 0) histDay = days.filter(function (k) { return k < today; })[0] || days[0] || null;
    if (sel.getAttribute('data-sig') !== sig) {
      sel.textContent = '';
      days.forEach(function (k) { var t = totals(mem.days[k].orders), o = el('option', niceDay(k) + (k === today ? ' (today)' : '') + ' · ' + t.customers + (t.customers === 1 ? ' customer' : ' customers') + ' · ' + rupees(t.total)); o.value = k; sel.appendChild(o); });
      sel.setAttribute('data-sig', sig);
    }
    sel.hidden = !days.length;
    if (histDay) sel.value = histDay;
    body.textContent = '';
    if (!histDay) { body.appendChild(el('p', 'No days saved on this iPad yet.', 'fee')); return; }
    var dd = mem.days[histDay], t = totals(dd.orders);
    body.appendChild(el('p', niceDay(histDay) + ' · ' + t.customers + (t.customers === 1 ? ' customer' : ' customers') + ' · ' + rupees(t.total) + ' (UPI ' + rupees(t.upi) + ', cash ' + rupees(t.cash) + ')', 'hs-head'));
    var disc = dd.orders.filter(function (o) { return o.offer; }), custom = disc.filter(function (o) { return o.offerKind === 'custom'; });
    body.appendChild(el('p', disc.length ? 'Discounts given ' + rupees(disc.reduce(function (a, o) { return a + o.offer; }, 0)) + ' on ' + disc.length + (disc.length === 1 ? ' customer' : ' customers') + ' (' + custom.length + ' custom)' : 'No discounts given.', 'fee'));
    var table = el('table'), head = el('tr');
    ['Flavor', 'Opening', 'Sold', 'Left', 'Counted', 'Diff'].forEach(function (h) { head.appendChild(el('th', h)); });
    table.appendChild(el('thead')).appendChild(head);
    var tb = el('tbody'), missing = false;
    FLAV.forEach(function (f) {
      var tr = el('tr'), open = dd.opening[f.id], sold = t.n[f.id], counted = dd.counted[f.id];
      if (sold > 0 && open == null) missing = true;
      tr.appendChild(el('td', f.name));
      var mk = function (id, val, label) { var c = el('td'), i = el('input'); i.id = id; i.setAttribute('inputmode', 'numeric'); i.setAttribute('aria-label', label); i.value = val == null ? '' : String(val); c.appendChild(i); return c; };
      tr.appendChild(mk('st-h-open-' + f.id, open, f.name + ' opening stock'));
      var s1 = el('td', String(sold)); s1.id = 'st-h-sold-' + f.id; tr.appendChild(s1);
      var left = open == null ? null : open - sold, s2 = el('td', left == null ? '–' : String(left)); s2.id = 'st-h-left-' + f.id; tr.appendChild(s2);
      tr.appendChild(mk('st-h-count-' + f.id, counted, f.name + ' counted'));
      var diff = counted == null || left == null ? null : counted - left, s3 = el('td', diff == null ? '–' : (diff > 0 ? '+' + diff : String(diff))); s3.id = 'st-h-diff-' + f.id; tr.appendChild(s3);
      tb.appendChild(tr);
    });
    table.appendChild(tb); body.appendChild(table);
    body.appendChild(el('p', 'Packs include those inside hampers. Left = opening − sold. Type what you counted at close to see any difference.', 'fee'));
    if (missing) body.appendChild(el('p', 'Opening stock was not entered for this day, so its Left cannot be checked. Type it above if you know it.', 'hs-warn'));
    var ex = dd.expenses, exTotal = ex.reduce(function (a, e) { return a + e.amt; }, 0);
    body.appendChild(el('h3', ex.length ? 'Expenses ' + rupees(exTotal) : 'No expenses logged for this day'));
    if (ex.length) { var ul = el('ul', null, 'plain'); ex.forEach(function (e) { ul.appendChild(el('li', e.cat + '  ' + rupees(e.amt) + (e.note ? '  ' + e.note : ''))); }); body.appendChild(ul); }
    var contrib = contribution(dd.orders);
    body.appendChild(el('p', contrib == null ? 'Type the box costs under the gear to see contribution.' : 'Contribution after expenses ' + signed(contrib - exTotal) + ' (' + rupees(contrib) + ' less ' + rupees(exTotal) + ' expenses)', 'fee'));
    body.appendChild(el('h3', 'Customers'));
    var ol = el('ul', null, 'plain'); ol.id = 'st-h-orders';
    dd.orders.forEach(function (o) { ol.appendChild(el('li', orderText(o, false))); });
    body.appendChild(ol);
  }

  // ── saving to the server ──
  var syncTimer = null, syncing = false, lastOk = null, syncState = 'checking';
  function snapshot(day) { var d = mem.days[day]; return { day: day, opening: d.opening || {}, orders: d.orders || [] }; }
  var hashOf = function (day) { return JSON.stringify(snapshot(day)); };
  function setSync(state, text) {
    syncState = state; var el = $('st-sync'); if (!el) return;
    el.className = state === 'ok' ? 'ok' : state === 'bad' || state === 'off' ? 'bad' : 'warn'; el.textContent = text;
  }
  function pendingDays() { return Object.keys(mem.days).sort().filter(function (k) { var d = mem.days[k]; return (d.orders.length || Object.keys(d.opening).length) && d.syncedHash !== hashOf(k); }); }
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 1200); showSync(); }
  function showSync() {
    var key = readKey(), n = pendingDays().length;
    if (!key) return setSync('off', 'Server backup OFF · tap to enter the stall key');
    if (syncing) return setSync('warn', 'Saving…');
    if (n) return setSync('warn', 'Not yet saved to server (' + n + (n === 1 ? ' day' : ' days') + ') · retrying');
    setSync('ok', lastOk ? 'Saved to server ✓ ' + lastOk : 'Saved to server ✓');
  }
  function readKey() { try { return window.localStorage.getItem(KEY_STORE) || ''; } catch (e) { return ''; } }
  function askKey() {
    var v = window.prompt('Stall key (ask Prashant; type it once):', ''); if (v == null) return;
    try { window.localStorage.setItem(KEY_STORE, v.trim()); } catch (e) { /* storage blocked */ }
    syncNow();
  }
  function syncNow() {
    if (syncing) return;
    var key = readKey(); if (!key || !window.fetch) return showSync();
    var days = pendingDays(); if (!days.length) return showSync();
    syncing = true; showSync();
    var day = days[0], body = hashOf(day);
    window.fetch(SYNC_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Stall-Key': key }, body: body })
      .then(function (r) {
        if (r.status === 403) { syncing = false; setSync('bad', 'Wrong stall key · tap to fix'); return; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        mem.days[day].syncedHash = body; lastOk = istParts(Date.now()).time;
        try { window.localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* same as persist */ }
        syncing = false; showSync(); if (pendingDays().length) syncNow();
      })
      .catch(function () { syncing = false; showSync(); });
  }
  setInterval(function () { if (pendingDays().length) syncNow(); }, 30000);
  window.addEventListener('online', syncNow);

  // ── wire up ──
  load();
  dayData(today);
  renderLabels();
  window.addEventListener('munchingo:prices', renderLabels);   // prices.js (data-no-reload) says fresh prices arrived: relabel, never reload mid-sale
  $('st-day').textContent = niceDay(today);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.item) { var it = ITEMS[b.dataset.item]; return it.pick ? openMix(b.dataset.item) : addLine(b.dataset.item, it.mix); }
    if (b.dataset.plus) { if (mixCount() < need()) pick[b.dataset.plus] += 1; return renderMix(); }
    if (b.dataset.minus) { if (pick[b.dataset.minus] > 0) pick[b.dataset.minus] -= 1; return renderMix(); }
    if (b.dataset.off != null) return setOff(Number(b.dataset.off));
    if (b.dataset.custom != null) return toggleCustom();
    if (b.dataset.ckind) return setCustomKind(b.dataset.ckind);
    if (b.dataset.xdel) return delExpense(b.dataset.xdel);
    if (b.dataset.remove != null) return removeLine(Number(b.dataset.remove));
    if (b.dataset.del) return del(b.dataset.del);
    switch (b.id) {
      case 'st-paid-upi': return paid('upi');
      case 'st-paid-cash': return paid('cash');
      case 'st-clear': return clearBasket();
      case 'st-undo': return undo();
      case 'st-mix-each': FLAV.forEach(function (f) { pick[f.id] = 1; }); return renderMix();
      case 'st-mix-ok': if (mixCount() === need()) { $('st-mix').hidden = true; var m = {}; FLAV.forEach(function (f) { if (pick[f.id]) m[f.id] = pick[f.id]; }); addLine(pickItem, m); } return;
      case 'st-mix-cancel': $('st-mix').hidden = true; return;
      case 'st-export': return exportCsv();
      case 'st-x-add': return addExpense();
      case 'st-x-export': return shareFile('munchingo-stall-expenses.csv', expensesCsv());
      case 'st-sync': return askKey();
      case 'st-view-open': return openView();
      case 'st-view-close': $('st-view').hidden = true; return;
      case 'st-view-hide': return hideAll();
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.dataset.view) { view[e.target.dataset.view] = e.target.checked; writeStore(VIEW_STORE, view); return applyView(); }
    var c = e.target.id && e.target.id.match(/^st-cost-(\w+)$/);
    if (c) {
      var n = e.target.value.trim();
      if (n === '' || isNaN(Number(n))) delete costs[c[1]]; else costs[c[1]] = Math.max(0, Number(n));
      writeStore(COST_STORE, costs); return render();
    }
    if (e.target.id === 'st-dc-val') return setCustomValue(e.target.value);
    if (e.target.id === 'st-h-day') { histDay = e.target.value; return render(); }
    var h = e.target.id && e.target.id.match(/^st-h-(open|count)-(\w+)$/);
    if (h && histDay && mem.days[histDay]) {
      var hv = e.target.value.trim(), store = h[1] === 'open' ? mem.days[histDay].opening : mem.days[histDay].counted;
      if (hv === '' || isNaN(Number(hv))) delete store[h[2]]; else store[h[2]] = Math.max(0, Math.round(Number(hv)));
      persist(); return render();
    }
    var m = e.target.id && e.target.id.match(/^st-open-(\w+)$/); if (!m) return;
    var v = e.target.value.trim(), dd = dayData(today);
    if (v === '' || isNaN(Number(v))) delete dd.opening[m[1]]; else dd.opening[m[1]] = Math.max(0, Math.round(Number(v)));
    persist(); render();
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'st-dc-val') setCustomValue(e.target.value); });
  $('st-x-date').value = today;
  persist();
  applyView();
  render();
  if (navigator.serviceWorker && navigator.serviceWorker.register) navigator.serviceWorker.register('/stall-sw.js', { scope: '/stall' }).catch(function () {});

  syncNow();
  window.StallTally = { csv: csv, expensesCsv: expensesCsv, version: 7 };   // version must match stall.js?v= in stall.html and stall-sw.js   // for the test and for a manual copy if sharing fails
})();
