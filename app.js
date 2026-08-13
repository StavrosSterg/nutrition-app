/* Nutrition — offline meal planner, macro tracker and zero-waste shopping list.
   Ported from "NUTRITION - 5MEALS - GREECE rev1.xlsx".
   Storage: localStorage. No network needed after first load. */
'use strict';

const KEY = 'nutri:v1';
const SLOTS = ['PRE_WORKOUT', 'BREAKFAST', 'POST_WORKOUT', 'LUNCH', 'SALAD', 'DINNER'];
const SLOT_LABEL = {
  PRE_WORKOUT: 'Pre-workout', BREAKFAST: 'Breakfast', POST_WORKOUT: 'Post-workout',
  LUNCH: 'Lunch', SALAD: 'Salad', DINNER: 'Dinner'
};
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const GOALS = { cutting: 'Cutting', bulking: 'Bulking', maintaining: 'Maintaining' };
const FACTORS = {
  cutting: { p: 1.2, c: 1, f: 0.2 },
  bulking: { p: 1, c: 2, f: 0.4 },
  maintaining: { p: 1, c: 1.6, f: 0.35 }
};
const ACTIVITY = { '1-3': 1.2, '4-6': 1.35, '6+': 1.5 };
const VIT_LABEL = {
  vitA: 'Vitamin A', vitC: 'Vitamin C', vitD: 'Vitamin D', vitE: 'Vitamin E', vitK: 'Vitamin K',
  b1: 'B1 Thiamin', b2: 'B2 Riboflavin', b3: 'B3 Niacin', b5: 'B5 Pantothenic', b6: 'B6 Pyridoxine',
  b7: 'B7 Biotin', b9: 'B9 Folate', b12: 'B12 Cobalamin', choline: 'Choline',
  cholesterol: 'Cholesterol', sodium: 'Sodium'
};

let S = null;              // app state
let VIEW = 'today';
let cursor = todayISO();   // date shown on Today
let mealsTab = 'meals';    // meals | foods
let chartRange = 'all';

/* ============================ helpers ============================ */
const $ = (s, r = document) => r.querySelector(s);
const el = (t, a = {}, ...kids) => {
  const n = document.createElement(t);
  for (const [k, v] of Object.entries(a)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return n;
};
function todayISO(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
}
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const shiftDay = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return todayISO(d); };
const mondayIdx = iso => (parseISO(iso).getDay() + 6) % 7;   // 0 = Monday
const r1 = n => Math.round(n * 10) / 10;
const eur = n => (n || 0).toFixed(2) + ' €';
const g = n => Math.round(n) + ' g';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2000);
}

/* ============================ state ============================ */
async function boot() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { S = JSON.parse(raw); } catch { S = null; }
  }
  if (!S) {
    const seed = await fetch('./data/seed.json').then(r => r.json());
    S = fromSeed(seed);
    save();
  }
  applyTheme();
  bindShell();
  render();
}

// Bought in bulk and used a spoonful at a time — charging a whole pack every week
// would badly overstate the basket, so these are pro-rated instead.
const PANTRY = ['olive oil', 'coffee', 'honey'];

function fromSeed(seed) {
  const ingredients = seed.ingredients.map((x, i) => ({
    id: i + 1, name: x.name, kcal: x.kcal, protein: x.protein, fat: x.fat,
    satFat: x.satFat, carbs: x.carbs, pdcaa: x.pdcaa || 1, gi: x.gi,
    loose: !!x.loose, pantry: PANTRY.includes(x.name.toLowerCase()),
    vitamins: x.vitamins || {}, stores: x.stores || {}
  }));
  const byName = new Map(ingredients.map(i => [i.name.toLowerCase(), i.id]));

  const meals = seed.meals.map(m => ({
    id: uid(), name: m.name, category: m.category,
    items: m.items
      .map(it => ({ foodId: byName.get(it.food.toLowerCase()) || null, grams: it.grams }))
      .filter(it => it.foodId)
  }));
  const mealKey = (name, cat) => (name || '').trim().toLowerCase() + '|' + cat;
  const mealsByKey = new Map(meals.map(m => [mealKey(m.name, m.category), m.id]));

  const days = seed.days.map(d => ({
    id: uid(), name: d.name,
    slots: Object.fromEntries(
      d.slots.map(s => [s.slot, mealsByKey.get(mealKey(s.meal, s.slot)) || null])
    )
  }));
  const daysByName = new Map(days.map(d => [d.name, d.id]));

  return {
    version: 1,
    settings: { store: 'cheapest', goal: (seed.fitness.activeGoal || 'Maintaining').toLowerCase(), theme: 'auto' },
    stores: seed.meta.stores,
    dv: seed.dv,
    fitness: {
      weightKg: seed.fitness.weightKg,
      bodyFat: seed.fitness.bodyFat,
      activity: /4-6/.test(seed.fitness.activity || '') ? '4-6' : (/6\+/.test(seed.fitness.activity || '') ? '6+' : '1-3')
    },
    ingredients, meals, days,
    week: (seed.week || []).map(n => daysByName.get(n) || null),
    weightLog: seed.weightLog || [],
    tracking: {},
    shopDone: {}
  };
}

const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const ing = id => S.ingredients.find(i => i.id === id);
const meal = id => S.meals.find(m => m.id === id);
const day = id => S.days.find(d => d.id === id);

/* ============================ calculations ============================ */
// unit price (€ per gram) for an ingredient under the active store setting
function pricePerGram(i, store = S.settings.store) {
  const of = s => {
    const d = i.stores?.[s];
    return d && d.price > 0 && d.pack > 0 ? d.price / d.pack : null;
  };
  if (store === 'cheapest') {
    const all = S.stores.map(s => of(s.key)).filter(v => v !== null);
    return all.length ? Math.min(...all) : 0;
  }
  return of(store) ?? 0;
}
// which store CHEAPEST resolves to, for pack size / link
function activeStore(i, store = S.settings.store) {
  if (store !== 'cheapest') return i.stores?.[store] ? store : null;
  let best = null, bestV = Infinity;
  for (const s of S.stores) {
    const d = i.stores?.[s.key];
    if (d && d.price > 0 && d.pack > 0 && d.price / d.pack < bestV) { bestV = d.price / d.pack; best = s.key; }
  }
  return best;
}
function packOf(i, store = S.settings.store) {
  const k = activeStore(i, store);
  return k ? (i.stores[k].pack || 0) : 0;
}
function packPrice(i, store = S.settings.store) {
  const k = activeStore(i, store);
  return k ? (i.stores[k].price || 0) : 0;
}
function linkOf(i) {
  return i.stores?.sklavenitis?.link
    || i.stores?.[activeStore(i)]?.link
    || Object.values(i.stores || {}).find(s => s.link)?.link
    || null;
}

const EMPTY = () => ({ kcal: 0, protein: 0, proteinRaw: 0, fat: 0, satFat: 0, carbs: 0, cost: 0, vit: {} });

// `protein` is PDCAA-adjusted (digestible) — the figure the workbook tracks against
// the protein target. `proteinRaw` is the label value straight off the pack.
function mealTotals(m) {
  const t = EMPTY();
  if (!m) return t;
  for (const it of m.items) {
    const i = ing(it.foodId); if (!i) continue;
    const f = it.grams / 100;                       // macros are per 100 g
    t.kcal += (i.kcal || 0) * f;
    t.proteinRaw += (i.protein || 0) * f;
    t.protein += (i.protein || 0) * (i.pdcaa || 1) * f;
    t.fat += (i.fat || 0) * f;
    t.satFat += (i.satFat || 0) * f;
    t.carbs += (i.carbs || 0) * f;
    t.cost += it.grams * pricePerGram(i);
    for (const [k, v] of Object.entries(i.vitamins || {})) {  // vitamins are per gram
      t.vit[k] = (t.vit[k] || 0) + v * it.grams;
    }
  }
  return t;
}
function addTotals(a, b) {
  const t = { ...a, vit: { ...a.vit } };
  for (const k of ['kcal', 'protein', 'proteinRaw', 'fat', 'satFat', 'carbs', 'cost']) t[k] = a[k] + b[k];
  for (const [k, v] of Object.entries(b.vit)) t.vit[k] = (t.vit[k] || 0) + v;
  return t;
}
function dayTotals(d, only = null) {
  let t = EMPTY();
  if (!d) return t;
  for (const s of SLOTS) {
    if (only && !only.includes(s)) continue;
    const m = meal(d.slots[s]);
    if (m) t = addTotals(t, mealTotals(m));
  }
  return t;
}

// Katch-McArdle BMR + Bigger-Leaner-Stronger macro factors (ported from the workbook)
function targets(goal = S.settings.goal) {
  const { weightKg, bodyFat, activity } = S.fitness;
  const lbm = (1 - bodyFat) * weightKg;
  const bmr = 370 + 21.6 * lbm;
  const tdee = (ACTIVITY[activity] || 1.2) * bmr;
  const denom = f => (f.p + f.c) * 2.2 * 4 + f.f * 2.2 * 9;
  const eq = Math.min(bmr / denom(FACTORS.cutting), tdee / denom(FACTORS.maintaining));
  const f = FACTORS[goal] || FACTORS.maintaining;
  const protein = eq * f.p * 2.2, carbs = 2.2 * eq * f.c, fat = f.f * 2.2 * eq;
  return { lbm, bmr, tdee, protein, carbs, fat, kcal: protein * 4 + carbs * 4 + fat * 9 };
}

// weekly ingredient demand from the 7 planned days
function weekDemand() {
  const need = new Map();
  for (const dayId of S.week) {
    const d = day(dayId); if (!d) continue;
    for (const s of SLOTS) {
      const m = meal(d.slots[s]); if (!m) continue;
      for (const it of m.items) need.set(it.foodId, (need.get(it.foodId) || 0) + it.grams);
    }
  }
  return need;
}
function shoppingList(store = S.settings.store) {
  const rows = [];
  for (const [foodId, grams] of weekDemand()) {
    const i = ing(foodId); if (!i || grams <= 0) continue;
    const pack = packOf(i, store), price = packPrice(i, store), ppg = pricePerGram(i, store);
    const priced = ppg > 0;
    let packs = null, leftover = 0, waste = 0, cost = grams * ppg;
    if (!i.loose && !i.pantry && pack > 0 && priced) {
      packs = Math.ceil(grams / pack);
      leftover = packs * pack - grams;
      waste = leftover / (packs * pack);
      cost = packs * price;
    }
    rows.push({ i, grams, pack, packs, leftover, waste, cost, priced });
  }
  rows.sort((a, b) => b.cost - a.cost);
  return rows;
}
const basketTotal = store => shoppingList(store).reduce((s, r) => s + r.cost, 0);

const packs = n => n + (n === 1 ? ' pack' : ' packs');
function fitHint(r) {
  if (r.packs === null) return null;
  if (r.leftover === 0) return 'exact fit — no waste';
  const down = r.grams - (r.packs - 1) * r.pack;
  if (r.packs === 1) return `use ${Math.round(r.leftover)} g more and the pack is finished`;
  return `−${Math.round(down)} g → ${packs(r.packs - 1)} · +${Math.round(r.leftover)} g → ${packs(r.packs)}`;
}

/* ============================ shell ============================ */
function bindShell() {
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => go(b.dataset.view)));
  $('#themeBtn').addEventListener('click', cycleTheme);
  $('#storeBtn').addEventListener('click', storeSheet);
  $('#sheet').addEventListener('click', e => { if (e.target.hasAttribute('data-close')) closeSheet(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
}
function go(v) {
  VIEW = v;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  render();
  window.scrollTo(0, 0);
}
function applyTheme() {
  const t = S.settings.theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}
function cycleTheme() {
  S.settings.theme = { auto: 'light', light: 'dark', dark: 'auto' }[S.settings.theme];
  save(); applyTheme(); render();
  toast('Theme: ' + S.settings.theme);
}
const storeLabel = k => k === 'cheapest' ? 'Cheapest' : (S.stores.find(s => s.key === k)?.label || k);

function openSheet(title, body) {
  $('#sheetTitle').textContent = title;
  const b = $('#sheetBody'); b.replaceChildren(body);
  $('#sheet').hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeSheet() {
  $('#sheet').hidden = true;
  document.body.style.overflow = '';
}
function storeSheet() {
  const list = el('div', { class: 'stack' });
  for (const k of ['cheapest', ...S.stores.map(s => s.key)]) {
    const total = basketTotal(k);
    const missing = shoppingList(k).filter(r => !r.priced).length;
    list.append(el('button', {
      class: 'item' + (S.settings.store === k ? ' done' : ''),
      onclick: () => { S.settings.store = k; save(); closeSheet(); render(); }
    },
      el('div', { class: 'grow' },
        el('div', { class: 't' }, storeLabel(k)),
        el('div', { class: 's' }, missing ? `${missing} item${missing > 1 ? 's' : ''} unpriced here` : 'all items priced')),
      el('div', { class: 'num' }, eur(total)),
      S.settings.store === k ? el('span', { class: 'badge good' }, 'active') : null
    ));
  }
  list.append(el('p', { class: 'xsmall muted' },
    'Cheapest picks the lowest unit price per ingredient across stores. Totals are the real basket cost — whole packs, not pro-rated.'));
  openSheet('Shopping store', list);
}

/* ============================ render ============================ */
function render() {
  $('#storeBtn').textContent = storeLabel(S.settings.store);
  const v = $('#view');
  v.replaceChildren(({ today: viewToday, week: viewWeek, meals: viewMeals, shop: viewShop, body: viewBody })[VIEW]());
  $('#viewTitle').textContent = { today: 'Today', week: 'Week', meals: 'Meals & foods', shop: 'Shopping', body: 'Body' }[VIEW];
}

function tiles(t, tg) {
  const mk = (k, val, target, unit, color) => {
    const pct = target ? val / target : 0;
    return el('div', { class: 'tile' },
      el('div', { class: 'k' }, k),
      el('div', { class: 'v num' }, Math.round(val), el('small', {}, ' / ' + Math.round(target) + unit)),
      el('div', { class: 'meter' + (pct > 1.08 ? ' over' : '') },
        el('i', { style: `width:${Math.min(100, pct * 100).toFixed(1)}%;background:${color}` })),
      el('div', { class: 'xsmall muted num' }, Math.round(pct * 100) + '%')
    );
  };
  return el('div', { class: 'tiles' },
    mk('Calories', t.kcal, tg.kcal, '', 'var(--series-1)'),
    mk('Protein', t.protein, tg.protein, ' g', 'var(--series-2)'),
    mk('Carbs', t.carbs, tg.carbs, ' g', 'var(--series-3)'),
    mk('Fat', t.fat, tg.fat, ' g', 'var(--series-4)')
  );
}

/* ---------------- Today ---------------- */
function viewToday() {
  const wrap = el('div');
  const dayId = S.week[mondayIdx(cursor)];
  const d = day(dayId);
  const track = S.tracking[cursor] || (S.tracking[cursor] = { done: {} });
  const tg = targets();

  const isToday = cursor === todayISO();
  wrap.append(el('div', { class: 'card tight row between' },
    el('button', { class: 'icon-btn', onclick: () => { cursor = shiftDay(cursor, -1); render(); }, 'aria-label': 'Previous day' }, '‹'),
    el('div', { class: 'grow', style: 'text-align:center' },
      el('div', {}, WEEKDAYS[mondayIdx(cursor)] + (isToday ? ' · today' : '')),
      el('div', { class: 'xsmall muted num' }, cursor + (d ? ' · ' + d.name : ' · no plan'))),
    el('button', { class: 'icon-btn', onclick: () => { cursor = shiftDay(cursor, 1); render(); }, 'aria-label': 'Next day' }, '›')
  ));

  if (!d) {
    wrap.append(el('div', { class: 'card empty' }, 'No day plan assigned to ',
      WEEKDAYS[mondayIdx(cursor)], '. ',
      el('button', { class: 'btn sm', style: 'margin-top:10px', onclick: () => go('week') }, 'Set up the week')));
    return wrap;
  }

  const eaten = SLOTS.filter(s => track.done[s]);
  const tEaten = dayTotals(d, eaten);
  const tPlan = dayTotals(d);

  wrap.append(el('div', { class: 'card' },
    el('div', { class: 'row between', style: 'margin-bottom:10px' },
      el('h3', {}, 'Eaten so far'),
      el('span', { class: 'xsmall muted num' }, `plan ${Math.round(tPlan.kcal)} kcal · ${eur(tPlan.cost)}`)),
    tiles(tEaten, tg)
  ));

  wrap.append(el('div', { class: 'section-title' }, 'Meals'));
  for (const s of SLOTS) {
    const m = meal(d.slots[s]);
    if (!m) continue;
    const mt = mealTotals(m);
    const on = !!track.done[s];
    wrap.append(el('div', { class: 'item' + (on ? ' done' : ''), onclick: e => { if (!e.target.closest('.check')) mealSheet(m); } },
      el('button', {
        class: 'check', 'aria-pressed': String(on), 'aria-label': 'Mark ' + SLOT_LABEL[s] + ' eaten',
        onclick: () => { track.done[s] = !on; save(); render(); }
      }, '✓'),
      el('div', { class: 'grow' },
        el('div', { class: 'slotname' }, SLOT_LABEL[s]),
        el('div', { class: 't truncate' }, m.name.replace(/\/$/, '').replace(/\//g, ' · ')),
        el('div', { class: 's num' }, `${Math.round(mt.kcal)} kcal · P ${r1(mt.protein)} · C ${r1(mt.carbs)} · F ${r1(mt.fat)}`)),
      el('span', { class: 'badge num' }, eur(mt.cost))
    ));
  }

  wrap.append(el('div', { class: 'section-title' }, 'Vitamins today (planned)'));
  wrap.append(vitCard(tPlan));

  const w = S.weightLog.find(e => e.date === cursor);
  wrap.append(el('div', { class: 'card row between' },
    el('div', {}, el('div', { class: 'small muted' }, 'Weight'),
      el('div', { style: 'font-size:18px;font-weight:650' }, w?.weight ? w.weight + ' kg' : '—')),
    el('button', { class: 'btn sm ghost', onclick: () => weightSheet(cursor) }, w?.weight ? 'Edit' : 'Log weight')
  ));
  return wrap;
}

function vitCard(t) {
  const keys = Object.keys(VIT_LABEL).filter(k => S.dv[k]);
  const rows = keys.map(k => {
    const pct = (t.vit[k] || 0) / S.dv[k];
    const cls = pct >= 1 ? 'good' : pct >= 0.5 ? 'warn' : 'bad';
    return el('div', { class: 'row', style: 'gap:8px' },
      el('div', { class: 'small', style: 'flex:0 0 120px' }, VIT_LABEL[k]),
      el('div', { class: 'meter grow', style: 'margin:0' },
        el('i', { style: `width:${Math.min(100, pct * 100).toFixed(1)}%;background:var(--series-3)` })),
      el('div', { class: 'xsmall num', style: 'flex:0 0 48px;text-align:right' }, Math.round(pct * 100) + '%'),
      el('span', { class: 'badge ' + cls, style: 'flex:0 0 auto' }, pct >= 1 ? 'met' : pct >= 0.5 ? 'low' : 'short')
    );
  });
  return el('div', { class: 'card stack' }, ...rows,
    el('p', { class: 'xsmall muted', style: 'margin:6px 0 0' },
      'Share of recommended daily intake (EFSA). Cholesterol and sodium are shown against their upper reference, so lower is better.'));
}

/* ---------------- Week ---------------- */
function viewWeek() {
  const wrap = el('div');
  const tg = targets();
  let sum = EMPTY();
  for (const id of S.week) sum = addTotals(sum, dayTotals(day(id)));
  const avg = { kcal: sum.kcal / 7, protein: sum.protein / 7, carbs: sum.carbs / 7, fat: sum.fat / 7 };

  wrap.append(el('div', { class: 'card' },
    el('div', { class: 'row between', style: 'margin-bottom:10px' },
      el('h3', {}, 'Weekly average'),
      el('span', { class: 'xsmall muted num' }, eur(sum.cost) + ' / week pro-rated')),
    tiles(avg, tg)));

  wrap.append(el('div', { class: 'section-title' }, 'Days of the week'));
  S.week.forEach((dayId, idx) => {
    const d = day(dayId), t = dayTotals(d);
    wrap.append(el('div', { class: 'item static' },
      el('div', { style: 'flex:0 0 34px' }, el('div', { class: 'slotname' }, WEEKDAYS[idx].slice(0, 3))),
      el('div', { class: 'grow' },
        el('select', {
          'aria-label': WEEKDAYS[idx] + ' plan',
          onchange: e => { S.week[idx] = e.target.value || null; save(); render(); }
        },
          el('option', { value: '' }, '— none —'),
          ...S.days.map(x => el('option', { value: x.id, selected: x.id === dayId }, x.name))),
        d ? el('div', { class: 's num', style: 'margin-top:4px' },
          `${Math.round(t.kcal)} kcal · P ${Math.round(t.protein)} · C ${Math.round(t.carbs)} · F ${Math.round(t.fat)} · ${eur(t.cost)}`) : null),
      d ? el('button', { class: 'btn sm ghost', onclick: () => daySheet(d) }, 'Edit') : null
    ));
  });

  wrap.append(el('div', { class: 'section-title' }, 'Day plans'));
  for (const d of S.days) {
    const t = dayTotals(d);
    wrap.append(el('button', { class: 'item', onclick: () => daySheet(d) },
      el('div', { class: 'grow' },
        el('div', { class: 't' }, d.name),
        el('div', { class: 's num' }, `${Math.round(t.kcal)} kcal · P ${Math.round(t.protein)} g · ${eur(t.cost)}`)),
      el('span', { class: 'muted' }, '›')));
  }
  wrap.append(el('button', {
    class: 'btn ghost', style: 'width:100%',
    onclick: () => {
      const d = { id: uid(), name: 'DAY ' + (S.days.length + 1), slots: {} };
      S.days.push(d); save(); daySheet(d);
    }
  }, '+ New day plan'));
  return wrap;
}

function daySheet(d) {
  const body = el('div');
  const draw = () => {
    const t = dayTotals(d), tg = targets();
    body.replaceChildren(
      el('label', { class: 'field', style: 'margin-bottom:12px' }, el('span', {}, 'Name'),
        el('input', { type: 'text', value: d.name, onchange: e => { d.name = e.target.value; save(); render(); } })),
      tiles(t, tg),
      el('div', { class: 'section-title' }, 'Slots'),
      ...SLOTS.map(s => {
        const opts = S.meals.filter(m => m.category === s);
        return el('label', { class: 'field', style: 'margin-bottom:10px' },
          el('span', {}, SLOT_LABEL[s]),
          el('select', {
            onchange: e => { d.slots[s] = e.target.value || null; save(); draw(); render(); }
          },
            el('option', { value: '' }, '— none —'),
            ...opts.map(m => el('option', { value: m.id, selected: m.id === d.slots[s] },
              m.name.replace(/\/$/, '').replace(/\//g, ' · ').slice(0, 60)))));
      }),
      el('div', { class: 'btn-row', style: 'margin-top:14px' },
        el('button', { class: 'btn', onclick: () => { save(); closeSheet(); render(); } }, 'Done'),
        el('button', {
          class: 'btn ghost danger', onclick: () => {
            if (!confirm('Delete ' + d.name + '?')) return;
            S.days = S.days.filter(x => x.id !== d.id);
            S.week = S.week.map(x => x === d.id ? null : x);
            save(); closeSheet(); render();
          }
        }, 'Delete'))
    );
  };
  draw();
  openSheet(d.name, body);
}

/* ---------------- Meals & foods ---------------- */
function viewMeals() {
  const wrap = el('div');
  wrap.append(el('div', { class: 'chips', style: 'margin-bottom:12px' },
    el('button', { class: 'chip chip-btn' + (mealsTab === 'meals' ? ' on' : ''), onclick: () => { mealsTab = 'meals'; render(); } }, 'Meals'),
    el('button', { class: 'chip chip-btn' + (mealsTab === 'foods' ? ' on' : ''), onclick: () => { mealsTab = 'foods'; render(); } }, 'Foods')));

  if (mealsTab === 'meals') {
    for (const cat of SLOTS) {
      const list = S.meals.filter(m => m.category === cat);
      wrap.append(el('div', { class: 'section-title' }, SLOT_LABEL[cat] + ' · ' + list.length));
      for (const m of list) {
        const t = mealTotals(m);
        wrap.append(el('button', { class: 'item', onclick: () => mealSheet(m) },
          el('div', { class: 'grow' },
            el('div', { class: 't truncate' }, m.name.replace(/\/$/, '').replace(/\//g, ' · ')),
            el('div', { class: 's num' }, `${Math.round(t.kcal)} kcal · P ${r1(t.protein)} · C ${r1(t.carbs)} · F ${r1(t.fat)}`)),
          el('span', { class: 'badge num' }, eur(t.cost))));
      }
      wrap.append(el('button', {
        class: 'btn ghost sm', onclick: () => {
          const m = { id: uid(), name: 'New ' + SLOT_LABEL[cat], category: cat, items: [] };
          S.meals.push(m); save(); mealSheet(m);
        }
      }, '+ Add ' + SLOT_LABEL[cat]));
    }
  } else {
    wrap.append(el('input', {
      type: 'text', placeholder: 'Search foods…', style: 'margin-bottom:10px',
      oninput: e => {
        const q = e.target.value.toLowerCase();
        wrap.querySelectorAll('[data-food]').forEach(n => {
          n.style.display = n.dataset.food.includes(q) ? '' : 'none';
        });
      }
    }));
    for (const i of [...S.ingredients].sort((a, b) => a.name.localeCompare(b.name))) {
      const ppg = pricePerGram(i);
      wrap.append(el('button', { class: 'item', 'data-food': i.name.toLowerCase(), onclick: () => foodSheet(i) },
        el('div', { class: 'grow' },
          el('div', { class: 't truncate' }, i.name),
          el('div', { class: 's num' }, `${Math.round(i.kcal)} kcal · P ${r1(i.protein)} · C ${r1(i.carbs)} · F ${r1(i.fat)} per 100 g`)),
        el('span', { class: 'badge num' }, ppg ? (ppg * 1000).toFixed(2) + ' €/kg' : 'no price')));
    }
    wrap.append(el('button', {
      class: 'btn ghost', style: 'width:100%', onclick: () => {
        const i = {
          id: Math.max(0, ...S.ingredients.map(x => x.id)) + 1, name: 'New food',
          kcal: 0, protein: 0, fat: 0, satFat: 0, carbs: 0, pdcaa: 1, gi: null,
          loose: false, vitamins: {}, stores: {}
        };
        S.ingredients.push(i); save(); foodSheet(i);
      }
    }, '+ New food'));
  }
  return wrap;
}

function mealSheet(m) {
  const body = el('div');
  const draw = () => {
    const t = mealTotals(m);
    const rows = m.items.map((it, idx) => {
      const i = ing(it.foodId);
      return el('div', { class: 'row', style: 'gap:6px;margin-bottom:8px' },
        el('select', {
          class: 'grow', onchange: e => { it.foodId = Number(e.target.value); renameMeal(m); save(); draw(); }
        }, ...[...S.ingredients].sort((a, b) => a.name.localeCompare(b.name))
          .map(x => el('option', { value: x.id, selected: x.id === it.foodId }, x.name))),
        el('input', {
          type: 'number', inputmode: 'numeric', min: '0', step: '5', value: it.grams,
          style: 'width:88px', 'aria-label': 'grams',
          onchange: e => { it.grams = Math.max(0, Number(e.target.value) || 0); save(); draw(); }
        }),
        el('button', {
          class: 'icon-btn', 'aria-label': 'Remove ' + (i?.name || ''),
          onclick: () => { m.items.splice(idx, 1); renameMeal(m); save(); draw(); }
        }, '✕'));
    });
    body.replaceChildren(
      el('div', { class: 'grid2', style: 'margin-bottom:12px' },
        el('label', { class: 'field' }, el('span', {}, 'Name'),
          el('input', {
            type: 'text', value: m.name,
            onchange: e => { m.name = e.target.value; m._named = true; save(); render(); }
          })),
        el('label', { class: 'field' }, el('span', {}, 'Slot'),
          el('select', { onchange: e => { m.category = e.target.value; save(); render(); } },
            ...SLOTS.map(s => el('option', { value: s, selected: s === m.category }, SLOT_LABEL[s]))))),
      el('div', { class: 'tiles', style: 'margin-bottom:12px' },
        el('div', { class: 'tile' }, el('div', { class: 'k' }, 'kcal'), el('div', { class: 'v num' }, Math.round(t.kcal))),
        el('div', { class: 'tile' }, el('div', { class: 'k' }, 'protein'), el('div', { class: 'v num' }, r1(t.protein), el('small', {}, ' g'))),
        el('div', { class: 'tile' }, el('div', { class: 'k' }, 'carbs'), el('div', { class: 'v num' }, r1(t.carbs), el('small', {}, ' g'))),
        el('div', { class: 'tile' }, el('div', { class: 'k' }, 'fat'), el('div', { class: 'v num' }, r1(t.fat), el('small', {}, ' g')))),
      el('div', { class: 'row between', style: 'margin-bottom:6px' },
        el('div', { class: 'small muted' }, 'Ingredients (grams)'),
        el('div', { class: 'small num' }, eur(t.cost))),
      ...rows,
      el('div', { class: 'btn-row', style: 'margin-top:6px' },
        el('button', {
          class: 'btn sm ghost', onclick: () => {
            m.items.push({ foodId: S.ingredients[0].id, grams: 100 }); renameMeal(m); save(); draw();
          }
        }, '+ Ingredient')),
      el('p', { class: 'xsmall muted' },
        `Protein shown is digestible (PDCAA-adjusted). Label protein: ${r1(t.proteinRaw)} g.`),
      el('div', { class: 'btn-row', style: 'margin-top:10px' },
        el('button', { class: 'btn', onclick: () => { save(); closeSheet(); render(); } }, 'Done'),
        el('button', {
          class: 'btn danger', onclick: () => {
            if (!confirm('Delete this meal?')) return;
            S.meals = S.meals.filter(x => x.id !== m.id);
            for (const d of S.days) for (const s of SLOTS) if (d.slots[s] === m.id) d.slots[s] = null;
            save(); closeSheet(); render();
          }
        }, 'Delete'))
    );
  };
  draw();
  openSheet('Meal', body);
}
// keep the spreadsheet's habit of naming a meal after its ingredients, while it is untouched
function renameMeal(m) {
  if (m._named) return;
  const auto = m.items.map(it => ing(it.foodId)?.name).filter(Boolean).join('/');
  if (auto) m.name = auto;
}

function foodSheet(i) {
  const body = el('div');
  const numField = (label, key, step = '0.1', suffix = '') => el('label', { class: 'field' },
    el('span', {}, label + suffix),
    el('input', {
      type: 'number', step, inputmode: 'decimal', value: i[key] ?? 0,
      onchange: e => { i[key] = Number(e.target.value) || 0; save(); render(); }
    }));
  const draw = () => {
    body.replaceChildren(
      el('label', { class: 'field', style: 'margin-bottom:10px' }, el('span', {}, 'Name'),
        el('input', {
          type: 'text', value: i.name, onchange: e => {
            i.name = e.target.value; save(); render(); $('#sheetTitle').textContent = i.name;
          }
        })),
      el('div', { class: 'section-title', style: 'margin-top:4px' }, 'Per 100 g'),
      el('div', { class: 'grid2' },
        numField('Calories', 'kcal', '1'),
        numField('Protein', 'protein'),
        numField('Fat', 'fat'),
        numField('Saturated fat', 'satFat'),
        numField('Carbs', 'carbs'),
        numField('PDCAA', 'pdcaa', '0.01')),
      el('div', { class: 'section-title' }, 'Store prices'),
      ...S.stores.map(s => {
        const d = i.stores[s.key] || (i.stores[s.key] = { price: null, pack: null, link: null });
        const set = (k, v) => { d[k] = v; save(); render(); };
        return el('div', { style: 'margin-bottom:10px' },
          el('div', { class: 'small', style: 'margin-bottom:4px' }, s.label),
          el('div', { class: 'row', style: 'gap:6px' },
            el('input', {
              type: 'number', step: '0.01', inputmode: 'decimal', placeholder: '€', value: d.price ?? '',
              onchange: e => set('price', e.target.value === '' ? null : Number(e.target.value))
            }),
            el('input', {
              type: 'number', step: '1', inputmode: 'numeric', placeholder: 'pack g', value: d.pack ?? '',
              onchange: e => set('pack', e.target.value === '' ? null : Number(e.target.value))
            }),
            d.link ? el('a', { class: 'chip', href: d.link, target: '_blank', rel: 'noopener' }, 'open') : null));
      }),
      el('label', { class: 'row', style: 'gap:8px;margin:12px 0 8px' },
        el('button', {
          class: 'check', 'aria-pressed': String(!!i.loose),
          onclick: () => { i.loose = !i.loose; save(); draw(); render(); }
        }, '✓'),
        el('span', { class: 'small' }, 'Sold loose / by weight (no pack rounding in the shopping list)')),
      el('label', { class: 'row', style: 'gap:8px;margin:0 0 12px' },
        el('button', {
          class: 'check', 'aria-pressed': String(!!i.pantry),
          onclick: () => { i.pantry = !i.pantry; save(); draw(); render(); }
        }, '✓'),
        el('span', { class: 'small' }, 'Pantry staple — one pack lasts many weeks, so cost is pro-rated')),
      el('details', {},
        el('summary', { class: 'small muted' }, 'Vitamins (per gram)'),
        el('div', { class: 'grid2', style: 'margin-top:10px' },
          ...Object.keys(VIT_LABEL).map(k => el('label', { class: 'field' },
            el('span', {}, VIT_LABEL[k]),
            el('input', {
              type: 'number', step: 'any', inputmode: 'decimal', value: i.vitamins[k] ?? 0,
              onchange: e => { i.vitamins[k] = Number(e.target.value) || 0; save(); }
            }))))),
      el('div', { class: 'btn-row', style: 'margin-top:14px' },
        el('button', { class: 'btn', onclick: () => { save(); closeSheet(); render(); } }, 'Done'),
        el('button', {
          class: 'btn danger', onclick: () => {
            const used = S.meals.filter(m => m.items.some(it => it.foodId === i.id));
            if (used.length && !confirm(`Used in ${used.length} meal(s). Delete anyway?`)) return;
            S.ingredients = S.ingredients.filter(x => x.id !== i.id);
            for (const m of S.meals) m.items = m.items.filter(it => it.foodId !== i.id);
            save(); closeSheet(); render();
          }
        }, 'Delete'))
    );
  };
  draw();
  openSheet(i.name, body);
}

/* ---------------- Shop ---------------- */
function viewShop() {
  const wrap = el('div');
  const rows = shoppingList();
  const total = rows.reduce((s, r) => s + r.cost, 0);
  const waste = rows.filter(r => r.packs !== null);
  const wasteG = waste.reduce((s, r) => s + r.leftover, 0);

  wrap.append(el('div', { class: 'card' },
    el('div', { class: 'row between' },
      el('div', {},
        el('div', { class: 'small muted' }, 'Weekly basket · ' + storeLabel(S.settings.store)),
        el('div', { style: 'font-size:26px;font-weight:680' }, eur(total))),
      el('button', { class: 'btn sm ghost', onclick: storeSheet }, 'Change store')),
    el('div', { class: 'hr' }),
    el('div', { class: 'small sec' }, `${rows.length} ingredients · ${Math.round(wasteG)} g left over across ${waste.length} packaged items`)
  ));

  wrap.append(el('div', { class: 'section-title' }, 'Cost by store'));
  const totals = ['cheapest', ...S.stores.map(s => s.key)].map(k => ({ k, v: basketTotal(k) }));
  const max = Math.max(...totals.map(t => t.v), 1);
  wrap.append(el('div', { class: 'card stack' }, ...totals.map(t => el('div', { class: 'row', style: 'gap:8px' },
    el('div', { class: 'small', style: 'flex:0 0 108px' }, storeLabel(t.k)),
    el('div', { class: 'meter grow', style: 'margin:0' },
      el('i', { style: `width:${(t.v / max * 100).toFixed(1)}%;background:${t.k === S.settings.store ? 'var(--series-1)' : 'var(--axis)'}` })),
    el('div', { class: 'small num', style: 'flex:0 0 62px;text-align:right' }, t.v ? eur(t.v) : '—')))));

  wrap.append(el('div', { class: 'section-title' }, 'Shopping list'));
  for (const r of rows) {
    const done = !!S.shopDone[r.i.id];
    const hint = fitHint(r);
    const cls = r.waste <= 0.05 ? 'good' : r.waste <= 0.2 ? 'warn' : 'bad';
    const link = linkOf(r.i);
    wrap.append(el('div', { class: 'item' + (done ? ' done' : '') },
      el('button', {
        class: 'check', 'aria-pressed': String(done), 'aria-label': 'Got ' + r.i.name,
        onclick: () => { S.shopDone[r.i.id] = !done; save(); render(); }
      }, '✓'),
      el('div', { class: 'grow', onclick: () => foodSheet(r.i), style: 'cursor:pointer' },
        el('div', { class: 't truncate' }, r.i.name),
        el('div', { class: 's num' },
          r.packs !== null
            ? `${r.packs} × ${Math.round(r.pack)} g — need ${g(r.grams)}`
            : `need ${g(r.grams)}${r.i.loose ? ' · loose' : r.i.pantry ? ' · staple, pro-rated' : ''}`),
        hint ? el('div', { class: 'xsmall muted' }, hint) : null,
        !r.priced ? el('div', { class: 'xsmall' }, el('span', { class: 'badge bad' }, 'no price at this store')) : null),
      el('div', { style: 'text-align:right' },
        el('div', { class: 'num' }, r.priced ? eur(r.cost) : '—'),
        r.packs !== null ? el('span', { class: 'badge ' + cls }, Math.round(r.waste * 100) + '% waste') : null),
      link ? el('a', { class: 'icon-btn', href: link, target: '_blank', rel: 'noopener', 'aria-label': 'Open product page', onclick: e => e.stopPropagation() }, '↗') : null
    ));
  }
  wrap.append(el('div', { class: 'btn-row' },
    el('button', { class: 'btn ghost', onclick: () => { S.shopDone = {}; save(); render(); } }, 'Clear ticks'),
    el('button', { class: 'btn ghost', onclick: copyList }, 'Copy list')));
  return wrap;
}
function copyList() {
  const txt = shoppingList().map(r =>
    `${r.i.name} — ${r.packs !== null ? r.packs + ' x ' + Math.round(r.pack) + 'g' : Math.round(r.grams) + 'g'}  ${r.priced ? r.cost.toFixed(2) + ' EUR' : ''}`
  ).join('\n');
  navigator.clipboard?.writeText(txt).then(() => toast('List copied'), () => toast('Copy failed'));
}

/* ---------------- Body ---------------- */
function viewBody() {
  const wrap = el('div');
  const tg = targets();
  const f = S.fitness;

  wrap.append(el('div', { class: 'card' },
    el('h3', { style: 'margin-bottom:10px' }, 'Your numbers'),
    el('div', { class: 'grid3' },
      el('label', { class: 'field' }, el('span', {}, 'Weight kg'),
        el('input', {
          type: 'number', step: '0.1', inputmode: 'decimal', value: f.weightKg,
          onchange: e => { f.weightKg = Number(e.target.value) || f.weightKg; save(); render(); }
        })),
      el('label', { class: 'field' }, el('span', {}, 'Body fat %'),
        el('input', {
          type: 'number', step: '0.5', inputmode: 'decimal', value: r1(f.bodyFat * 100),
          onchange: e => { f.bodyFat = (Number(e.target.value) || 0) / 100; save(); render(); }
        })),
      el('label', { class: 'field' }, el('span', {}, 'Training h/wk'),
        el('select', { onchange: e => { f.activity = e.target.value; save(); render(); } },
          ...Object.keys(ACTIVITY).map(k => el('option', { value: k, selected: k === f.activity }, k))))),
    el('div', { class: 'hr' }),
    el('div', { class: 'small sec num' },
      `Lean mass ${r1(tg.lbm)} kg · BMR ${Math.round(tg.bmr)} kcal · TDEE ${Math.round(tg.tdee)} kcal`)
  ));

  wrap.append(el('div', { class: 'card' },
    el('div', { class: 'row between', style: 'margin-bottom:10px' },
      el('h3', {}, 'Goal'),
      el('div', { class: 'chips' }, ...Object.entries(GOALS).map(([k, lab]) =>
        el('button', {
          class: 'chip chip-btn' + (S.settings.goal === k ? ' on' : ''),
          onclick: () => { S.settings.goal = k; save(); render(); }
        }, lab)))),
    el('div', { class: 'tiles' },
      el('div', { class: 'tile' }, el('div', { class: 'k' }, 'kcal'), el('div', { class: 'v num' }, Math.round(tg.kcal))),
      el('div', { class: 'tile' }, el('div', { class: 'k' }, 'protein'), el('div', { class: 'v num' }, Math.round(tg.protein), el('small', {}, ' g'))),
      el('div', { class: 'tile' }, el('div', { class: 'k' }, 'carbs'), el('div', { class: 'v num' }, Math.round(tg.carbs), el('small', {}, ' g'))),
      el('div', { class: 'tile' }, el('div', { class: 'k' }, 'fat'), el('div', { class: 'v num' }, Math.round(tg.fat), el('small', {}, ' g'))))
  ));

  // ---- weight chart ----
  const log = S.weightLog.filter(e => typeof e.weight === 'number').sort((a, b) => a.date.localeCompare(b.date));
  wrap.append(el('div', { class: 'section-title' }, 'Weight'));
  const card = el('div', { class: 'card' });
  card.append(el('div', { class: 'chips', style: 'margin-bottom:10px' },
    ...[['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']].map(([k, lab]) =>
      el('button', {
        class: 'chip chip-btn' + (chartRange === k ? ' on' : ''),
        onclick: () => { chartRange = k; render(); }
      }, lab))));
  let data = log;
  if (chartRange !== 'all' && log.length) {
    const last = parseISO(log[log.length - 1].date);
    const from = new Date(last); from.setDate(from.getDate() - Number(chartRange));
    data = log.filter(e => parseISO(e.date) >= from);
  }
  card.append(data.length >= 2 ? weightChart(data) : el('div', { class: 'empty' }, 'Log at least two weigh-ins to see the trend.'));
  if (data.length) {
    const first = data[0], last = data[data.length - 1];
    const diff = last.weight - first.weight;
    card.append(el('div', { class: 'row between', style: 'margin-top:10px' },
      el('div', { class: 'small sec num' }, `${first.weight} → ${last.weight} kg`),
      el('div', { class: 'small num', style: `color:${diff <= 0 ? 'var(--success-text)' : 'var(--text-secondary)'}` },
        (diff > 0 ? '+' : '') + r1(diff) + ' kg')));
  }
  wrap.append(card);

  wrap.append(el('button', { class: 'btn', style: 'width:100%', onclick: () => weightSheet(todayISO()) }, 'Log today’s weight'));

  wrap.append(el('div', { class: 'section-title' }, 'Recent entries'));
  for (const e of [...log].reverse().slice(0, 12)) {
    wrap.append(el('button', { class: 'item', onclick: () => weightSheet(e.date) },
      el('div', { class: 'grow' },
        el('div', { class: 't num' }, e.weight + ' kg'),
        el('div', { class: 's num' }, e.date)),
      e.waist ? el('span', { class: 'badge num' }, 'waist ' + e.waist) : null));
  }

  wrap.append(el('div', { class: 'section-title' }, 'Data'));
  wrap.append(el('div', { class: 'card btn-row' },
    el('button', { class: 'btn ghost sm', onclick: exportJSON }, 'Export backup'),
    el('button', { class: 'btn ghost sm', onclick: importJSON }, 'Import backup'),
    el('button', {
      class: 'btn ghost sm danger', onclick: async () => {
        if (!confirm('Reset everything back to the spreadsheet data? Your logs and edits will be lost.')) return;
        localStorage.removeItem(KEY); S = null; await boot(); toast('Reset to seed data');
      }
    }, 'Reset to spreadsheet')));
  wrap.append(el('p', { class: 'xsmall muted' },
    'Everything is stored on this device only. Export a backup before clearing your browser data.'));
  return wrap;
}

function weightSheet(date) {
  let e = S.weightLog.find(x => x.date === date);
  if (!e) { e = { date }; S.weightLog.push(e); }
  const num = (label, key, step = '0.1') => el('label', { class: 'field' },
    el('span', {}, label),
    el('input', {
      type: 'number', step, inputmode: 'decimal', value: e[key] ?? '',
      onchange: ev => { const v = ev.target.value; if (v === '') delete e[key]; else e[key] = Number(v); save(); }
    }));
  const body = el('div', {},
    el('label', { class: 'field', style: 'margin-bottom:10px' }, el('span', {}, 'Date'),
      el('input', { type: 'date', value: e.date, onchange: ev => { e.date = ev.target.value; save(); } })),
    el('div', { class: 'grid2' }, num('Weight kg', 'weight'), num('Waist mm', 'waist', '1')),
    el('details', { style: 'margin-top:10px' },
      el('summary', { class: 'small muted' }, 'More measurements (mm)'),
      el('div', { class: 'grid2', style: 'margin-top:10px' },
        num('Chest', 'chest', '1'), num('Hip', 'hip', '1'), num('Neck', 'neck', '1'),
        num('Biceps', 'biceps', '1'), num('Thighs', 'thighs', '1'), num('Calves', 'calves', '1'))),
    el('div', { class: 'btn-row', style: 'margin-top:14px' },
      el('button', {
        class: 'btn', onclick: () => {
          S.weightLog = S.weightLog.filter(x => Object.keys(x).length > 1);
          S.fitness.weightKg = e.weight || S.fitness.weightKg;
          save(); closeSheet(); render();
        }
      }, 'Save'),
      el('button', {
        class: 'btn danger', onclick: () => {
          S.weightLog = S.weightLog.filter(x => x !== e); save(); closeSheet(); render();
        }
      }, 'Delete')));
  openSheet('Weigh-in', body);
}

function exportJSON() {
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `nutrition-backup-${todayISO()}.json` });
  document.body.append(a); a.click(); a.remove();
  toast('Backup downloaded');
}
function importJSON() {
  const inp = el('input', { type: 'file', accept: 'application/json' });
  inp.addEventListener('change', () => {
    const file = inp.files[0]; if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result);
        if (data.ingredients && data.meals) {
          S = data; save(); applyTheme(); render(); toast('Backup restored');
        } else if (data.weightLog || data.fitness) {
          // partial file — just body stats and weigh-ins, merged into what is here
          if (data.fitness) Object.assign(S.fitness, data.fitness);
          if (data.weightLog) {
            const seen = new Set(S.weightLog.map(e => e.date));
            S.weightLog.push(...data.weightLog.filter(e => !seen.has(e.date)));
            S.weightLog.sort((a, b) => a.date.localeCompare(b.date));
          }
          save(); render();
          toast(`Merged ${data.weightLog ? data.weightLog.length + ' weigh-ins' : 'body stats'}`);
        } else throw new Error('unrecognised');
      } catch { toast('That file is not a valid backup'); }
    };
    rd.readAsText(file);
  });
  inp.click();
}

/* ---------------- weight chart (inline SVG) ---------------- */
function weightChart(data) {
  const W = 680, H = 240, P = { t: 14, r: 16, b: 26, l: 38 };
  const xs = data.map(d => parseISO(d.date).getTime());
  const ys = data.map(d => d.weight);
  // 7-day trailing average — the signal under daily noise
  const avg = data.map((d, i) => {
    const from = parseISO(d.date).getTime() - 6 * 864e5;
    const win = data.filter((e, j) => j <= i && parseISO(e.date).getTime() >= from);
    return win.reduce((s, e) => s + e.weight, 0) / win.length;
  });
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys, ...avg), y1 = Math.max(...ys, ...avg);
  const pad = Math.max(0.5, (y1 - y0) * 0.15); y0 -= pad; y1 += pad;
  const X = v => P.l + (x1 === x0 ? 0.5 : (v - x0) / (x1 - x0)) * (W - P.l - P.r);
  const Y = v => P.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);

  const ticks = [];
  const step = niceStep((y1 - y0) / 4);
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) ticks.push(v);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label',
    `Weight from ${data[0].date} to ${data[data.length - 1].date}, ${data[0].weight} to ${data[data.length - 1].weight} kilograms`);
  const ns = (t, a) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', t);
    for (const [k, v] of Object.entries(a)) n.setAttribute(k, v);
    return n;
  };
  for (const v of ticks) {
    svg.append(ns('line', { x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v), stroke: 'var(--grid)', 'stroke-width': 1 }));
    const t = ns('text', { x: P.l - 7, y: Y(v) + 4, 'text-anchor': 'end', fill: 'var(--muted)', 'font-size': 11 });
    t.textContent = v.toFixed(0); svg.append(t);
  }
  // break the line across gaps in logging rather than drawing a straight lie through them
  const GAP = 21 * 864e5;
  const path = pts => pts.map((p, i) =>
    ((i && p[0] - pts[i - 1][0] <= GAP) ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)
  ).join(' ');
  svg.append(ns('path', {
    d: path(data.map((d, i) => [xs[i], ys[i]])), fill: 'none',
    stroke: 'var(--series-1)', 'stroke-width': 1.25, 'stroke-opacity': .5,
    'stroke-linejoin': 'round', 'stroke-linecap': 'round'
  }));
  for (let i = 0; i < data.length; i++) {
    svg.append(ns('circle', { cx: X(xs[i]), cy: Y(ys[i]), r: 2.4, fill: 'var(--series-1)', 'fill-opacity': .75 }));
  }
  svg.append(ns('path', {
    d: path(data.map((d, i) => [xs[i], avg[i]])), fill: 'none',
    stroke: 'var(--series-2)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
  }));
  // direct label on the last trend value
  const lastAvg = avg[avg.length - 1];
  svg.append(ns('circle', {
    cx: X(xs[xs.length - 1]), cy: Y(lastAvg), r: 4,
    fill: 'var(--series-2)', stroke: 'var(--surface-1)', 'stroke-width': 2
  }));
  const lbl = ns('text', {
    x: Math.min(W - P.r, X(xs[xs.length - 1]) + 8), y: Y(lastAvg) - 8,
    'text-anchor': 'end', fill: 'var(--text-primary)', 'font-size': 12, 'font-weight': 600
  });
  lbl.textContent = lastAvg.toFixed(1) + ' kg';
  svg.append(lbl);
  for (const [i, anchor] of [[0, 'start'], [data.length - 1, 'end']]) {
    const t = ns('text', { x: X(xs[i]), y: H - 8, 'text-anchor': anchor, fill: 'var(--muted)', 'font-size': 11 });
    t.textContent = data[i].date.slice(2); svg.append(t);
  }
  const cross = ns('line', { y1: P.t, y2: H - P.b, stroke: 'var(--axis)', 'stroke-width': 1, opacity: 0 });
  svg.append(cross);

  const host = el('div', { class: 'chart-host' }, svg);
  const tip = el('div', { class: 'tip', hidden: true });
  host.append(tip);
  const move = ev => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) / r.width * W;
    let best = 0, bd = Infinity;
    for (let i = 0; i < xs.length; i++) { const d = Math.abs(X(xs[i]) - px); if (d < bd) { bd = d; best = i; } }
    cross.setAttribute('x1', X(xs[best])); cross.setAttribute('x2', X(xs[best])); cross.setAttribute('opacity', .5);
    tip.hidden = false;
    tip.innerHTML = `<strong>${data[best].weight} kg</strong><br><span class="muted">${data[best].date}</span><br>trend ${avg[best].toFixed(1)} kg`;
    const hostW = host.clientWidth, left = X(xs[best]) / W * hostW;
    tip.style.left = Math.max(4, Math.min(hostW - tip.offsetWidth - 4, left - tip.offsetWidth / 2)) + 'px';
    tip.style.top = '4px';
  };
  const leave = () => { tip.hidden = true; cross.setAttribute('opacity', 0); };
  svg.addEventListener('mousemove', move);
  svg.addEventListener('mouseleave', leave);
  svg.addEventListener('touchstart', move, { passive: true });
  svg.addEventListener('touchmove', move, { passive: true });
  svg.addEventListener('touchend', leave);

  const wrap = el('div', {}, host,
    el('div', { class: 'legend' },
      el('span', {}, el('i', { style: 'background:var(--series-1);opacity:.75' }), 'Daily weigh-in'),
      el('span', {}, el('i', { style: 'background:var(--series-2)' }), '7-day trend')));
  return wrap;
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = (raw || 1) / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/* ============================ start ============================ */
boot();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => { }));
}
