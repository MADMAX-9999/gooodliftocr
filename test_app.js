// Test integracyjny w jsdom:  node test_app.js [ścieżka/do/index.html]
// Wymaga:  npm i jsdom
const fs = require('fs');
const assert = require('assert');
const { JSDOM } = require('jsdom');
const file = process.argv[2] || __dirname + '/index.html';
const html = fs.readFileSync(file, 'utf8');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + e.message.split('\n')[0]); }
}

function boot(preset = {}) {
  const dom = new JSDOM(html, { url: 'https://example.test/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      Object.entries(preset).forEach(([k, v]) => w.localStorage.setItem(k, v));
      w.__alerts = [];
      w.alert = msg => w.__alerts.push(String(msg));
      w.confirm = () => true;
      w.prompt = () => 'Test';
      w.__now = 1_700_000_000_000;
      w.Date.now = () => w.__now;
    } });
  const w = dom.window;
  w.__errors = [];
  w.addEventListener('error', e => w.__errors.push(e.message));
  return w;
}
const ev = (w, code) => w.eval(code);
const vis = (w, id) => !w.document.getElementById(id).classList.contains('hidden');
const advance = (w, sec) => { w.__now += sec * 1000; ev(w, 'timerTick()'); };

console.log('Start i odporność na uszkodzone dane');
test('aplikacja startuje bez błędów, widoczny krok 1', () => {
  const w = boot(); assert.deepStrictEqual(w.__errors, []); assert.ok(vis(w, 'step-1'));
});
test('uszkodzony wl_profiles / wl_history nie wywala aplikacji', () => {
  const w = boot({ wl_profiles: '{zepsute', wl_history: 'NIE-JSON', wl_cur_profile: 'nieistnieje' });
  assert.deepStrictEqual(w.__errors, []); assert.ok(vis(w, 'step-1'));
  assert.strictEqual(w.document.getElementById('p-snatch').value, '100');
  assert.strictEqual(w.localStorage.getItem('wl_profiles__corrupt'), '{zepsute');
});
test('wl_history jako obiekt (nie tablica) jest ignorowane', () => {
  const w = boot({ wl_history: '{"a":1}' }); assert.strictEqual(JSON.stringify(ev(w, 'appData.history')), '[]');
});

console.log('Walidacja profilu (bez cichych domyślnych)');
test('puste pole 1RM blokuje parsowanie i oznacza pole', () => {
  const w = boot();
  w.document.getElementById('p-snatch').value = '';
  w.document.getElementById('board-text').value = '1/ RW\n60 / 2, 3 serie';
  ev(w, 'processText()');
  assert.ok(w.document.getElementById('p-snatch').classList.contains('invalid'));
  assert.ok(vis(w, 'step-1')); assert.ok(w.__alerts.some(a => a.includes('Rwanie 1RM')));
  assert.strictEqual(ev(w, 'appData.profiles[0].snatch'), 100); // poprzednia poprawna wartość zachowana
});

console.log('Plan → trening');
function startDemo(w, textPlan, extra = '') {
  w.document.getElementById('board-text').value = textPlan;
  ev(w, 'processText()');
  assert.ok(vis(w, 'step-2'), 'powinien być krok 2: ' + w.__alerts.join('|'));
  ev(w, 'startWorkout()');
}
const PLAN = `1/ ZARZUT NA WYS + SIAD PRZÓD + GÓRA
60-70 / 1+2+1 powtórzenia, 4 serie
2/ CIĄG ZARZUTOWY
100 / 3 powtórzenia, 2 serie`;

test('edytor planu pokazuje rozpoznany bój i ostrzega o nierozpoznanym', () => {
  const w = boot();
  w.document.getElementById('board-text').value = '1/ ZARZUT\n60 / 2, 3 serie\n2/ Wiosłowanie\n60 / 5, 3 serie';
  ev(w, 'processText()');
  const cont = w.document.getElementById('parsed-plan-container').textContent;
  assert.ok(cont.includes('Zarzut na klatkę')); assert.ok(cont.includes('Nie rozpoznano boju'));
});
test('cudzysłów w nazwie nie psuje pola edycji (escape)', () => {
  const w = boot();
  ev(w, `renderPlanEditor([{ name: 'Zarzut "wys" <b>x</b>', base: 'clean', minPercent: 60, maxPercent: 70, reps: '2', sets: 3 }])`);
  assert.strictEqual(w.document.getElementById('plan-name-0').value, 'Zarzut "wys" <b>x</b>');
  assert.strictEqual(w.document.querySelectorAll('#parsed-plan-container b').length, 0);
});
test('trening startuje, baza z leksykonu: zarzut/ciąg zarzutowy liczone od 1RM zarzutu (130)', () => {
  const w = boot(); startDemo(w, PLAN);
  assert.ok(vis(w, 'step-3'));
  const sets = ev(w, 'activeWorkout.flattenedSets');
  assert.ok(sets.every(s => s.base === 'clean'));
  assert.strictEqual(sets[0].targetKg, 77.5); // 60% × 130 = 78 → 77.5
  const pull = sets[sets.length - 1].targetKg; assert.strictEqual(pull, 130); // 100% × 130
});
test('rampa 60–70% × 4 nie przekracza 70% (91 → 90 kg)', () => {
  const w = boot(); startDemo(w, PLAN);
  const ramp = ev(w, 'activeWorkout.flattenedSets').slice(0, 4).map(s => s.targetKg);
  assert.ok(Math.max(...ramp) <= 90, JSON.stringify(ramp));
});
test('początkowy zegar HUD zgodny z wybranym czasem sesji (nie stałe 55:00)', () => {
  const w = boot(); w.document.getElementById('workout-time').value = '30'; startDemo(w, PLAN);
  assert.strictEqual(w.document.getElementById('hud-total-timer').textContent, '30:00');
});
test('niepoprawne pole planu (serie=0) blokuje start', () => {
  const w = boot(); w.document.getElementById('board-text').value = '1/ RW\n60 / 2, 3 serie';
  ev(w, 'processText()'); w.document.getElementById('plan-sets-0').value = '0';
  ev(w, 'startWorkout()');
  assert.ok(vis(w, 'step-2')); assert.ok(w.document.getElementById('plan-sets-0').classList.contains('invalid'));
});

console.log('Timer oparty na czasie');
test('upływ czasu liczony zegarem, nie liczbą ticków (skok o 10 s = −10 s)', () => {
  const w = boot(); startDemo(w, PLAN);
  const rest0 = ev(w, 'activeWorkout.restRemaining'), main0 = ev(w, 'activeWorkout.mainTimeRemaining');
  advance(w, 10);
  assert.ok(Math.abs(rest0 - ev(w, 'activeWorkout.restRemaining') - 10) < 0.01);
  assert.ok(Math.abs(main0 - ev(w, 'activeWorkout.mainTimeRemaining') - 10) < 0.01);
});
test('po upływie przerwy seria przechodzi dalej (auto-start)', () => {
  const w = boot(); startDemo(w, PLAN);
  const rest = ev(w, 'activeWorkout.restRemaining');
  advance(w, rest + 1);
  assert.strictEqual(ev(w, 'activeWorkout.currentSetIndex'), 1);
});
test('długa nieobecność w tle przesuwa tylko o jedną serię i nie wywala', () => {
  const w = boot(); startDemo(w, PLAN); advance(w, 3600);
  assert.strictEqual(ev(w, 'activeWorkout.currentSetIndex'), 1);
  assert.ok(ev(w, 'activeWorkout.overtime') > 0);
  assert.ok(w.document.getElementById('hud-total-timer').textContent.startsWith('+'));
});
test('pauza zatrzymuje czas', () => {
  const w = boot(); startDemo(w, PLAN); ev(w, 'togglePauseTimer()');
  const r = ev(w, 'activeWorkout.restRemaining'); advance(w, 30);
  assert.strictEqual(ev(w, 'activeWorkout.restRemaining'), r);
});
test('BŁĄD #3: przerwanie w pauzie → nowy trening NIE startuje zapauzowany', () => {
  const w = boot(); startDemo(w, PLAN); ev(w, 'togglePauseTimer()'); ev(w, 'abortWorkout()');
  assert.ok(vis(w, 'step-1')); startDemo(w, PLAN);
  assert.strictEqual(ev(w, 'activeWorkout.isPaused'), false);
  assert.strictEqual(w.document.getElementById('btn-pause').textContent, 'Pauza zegara');
});

console.log('Wznawianie sesji po odświeżeniu');
test('stan zapisuje się po każdej serii', () => {
  const w = boot(); startDemo(w, PLAN); ev(w, 'completeSet(true)');
  const snap = JSON.parse(w.localStorage.getItem('wl_active_session'));
  assert.strictEqual(snap.currentSetIndex, 1); assert.strictEqual(snap.phase, 'training');
});
test('po „odświeżeniu” baner proponuje wznowienie i przywraca serię + czas', () => {
  const w1 = boot(); startDemo(w1, PLAN); ev(w1, 'completeSet(true)'); ev(w1, 'completeSet(true)');
  const store = { wl_active_session: w1.localStorage.getItem('wl_active_session'), wl_profiles: w1.localStorage.getItem('wl_profiles') };
  const w2 = boot(store);
  assert.ok(vis(w2, 'resume-banner'));
  w2.__now = JSON.parse(store.wl_active_session).savedAt + 20_000; // 20 s później
  ev(w2, 'resumeSession()');
  assert.ok(vis(w2, 'step-3')); assert.strictEqual(ev(w2, 'activeWorkout.currentSetIndex'), 2);
  const sets = ev(w2, 'activeWorkout.flattenedSets');
  assert.strictEqual(sets.filter(s => s.completed).length, 2);
  const saved = JSON.parse(store.wl_active_session);
  assert.ok(Math.abs(saved.mainTimeRemaining - 20 - ev(w2, 'activeWorkout.mainTimeRemaining')) < 0.5);
});
test('odświeżenie w cool-downie wraca do kroku 4 z zachowanym tonażem', () => {
  const w1 = boot(); startDemo(w1, '1/ RW\n80 / 2, 2 serie');
  ev(w1, 'completeSet(true)'); ev(w1, 'completeSet(true)'); assert.ok(vis(w1, 'step-4'));
  const w2 = boot({ wl_active_session: w1.localStorage.getItem('wl_active_session'), wl_profiles: w1.localStorage.getItem('wl_profiles') });
  assert.ok(vis(w2, 'resume-banner')); ev(w2, 'resumeSession()'); assert.ok(vis(w2, 'step-4'));
  assert.ok(w2.document.getElementById('cooldown-tonnage-val').textContent.replace(/\s/g, '').startsWith('320')); // 2×(80×2)
});
test('uszkodzona sesja jest ignorowana (brak banera)', () => {
  const w = boot({ wl_active_session: '{"v":1,"flattenedSets":[]}' }); assert.ok(!vis(w, 'resume-banner'));
});
test('zapis treningu czyści sesję i dodaje do historii faktyczne ciężary', () => {
  const w = boot(); startDemo(w, '1/ RW\n80 / 2, 2 serie');
  ev(w, 'completeSet(true)'); ev(w, 'completeSet(true)'); ev(w, 'finishFullWorkout()');
  assert.strictEqual(w.localStorage.getItem('wl_active_session'), null);
  const h = ev(w, 'appData.history[0]'); assert.strictEqual(h.sets.length, 2); assert.strictEqual(h.sets[0].kg, 80);
  assert.ok(vis(w, 'step-1'));
});
test('historia: nazwa profilu z HTML nie wstrzykuje znaczników', () => {
  const w = boot({ wl_history: JSON.stringify([{ date: new Date().toISOString(), profileName: '<img src=x onerror=alert(1)>', totalSets: 1, tonnage: { snatch: 1, clean: 0, jerk: 0, total: 1 } }]) });
  ev(w, 'showHistory()'); assert.strictEqual(w.document.querySelectorAll('#history-list img').length, 0);
});

console.log(`\nWynik: ${passed} OK, ${failed} błędów`);
process.exit(failed ? 1 : 0);
