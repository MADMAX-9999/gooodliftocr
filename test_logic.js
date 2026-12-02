// Uruchom:  node test_logic.js [ścieżka/do/index.html]
// Testuje logikę czystą (leksykon, rampa, parser, powtórzenia) wprost z index.html.
const fs = require('fs');
const assert = require('assert');
const path = process.argv[2] || __dirname + '/index.html';
const html = fs.readFileSync(path, 'utf8');
const m = html.match(/\/\/ <PURE-LOGIC-START>([\s\S]*?)\/\/ <PURE-LOGIC-END>/);
if (!m) { console.error('Nie znaleziono bloku PURE-LOGIC w ' + path); process.exit(2); }
const L = new Function(m[1] + `; return { escapeHtml, parseRepsNumber, analyzeExerciseTerminology,
  generateProgressivePercentages, roundToStep, calculatePlates, buildRampWeights, parseWorkoutTextLocal };`)();

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + e.message.split('\n')[0]); }
}

console.log('Leksykon');
test('ZARZUT NA WYS + SIAD PRZÓD + GÓRA → clean', () => assert.strictEqual(L.analyzeExerciseTerminology('ZARZUT NA WYS + SIAD PRZÓD + GÓRA').base, 'clean'));
test('CIĄG ZARZUTOWY → clean', () => assert.strictEqual(L.analyzeExerciseTerminology('CIĄG ZARZUTOWY').base, 'clean'));
test('PODRZUT → jerk', () => assert.strictEqual(L.analyzeExerciseTerminology('PODRZUT').base, 'jerk'));
test('Podrzut z bloków (ZR + góra) → jerk (pierwszy token)', () => assert.strictEqual(L.analyzeExerciseTerminology('Podrzut z bloków (ZR + góra)').base, 'jerk'));
test('RW OD KOLAN NA WYS + OHS → snatch', () => assert.strictEqual(L.analyzeExerciseTerminology('RW OD KOLAN NA WYS + OHS', 'clean').base, 'snatch'));
test('CIĄG + ZAKŁADANIE + OHS → snatch (diakrytyki)', () => assert.strictEqual(L.analyzeExerciseTerminology('CIĄG + ZAKŁADANIE + OHS', 'clean').base, 'snatch'));
test('"zakladanie" bez ogonków też działa', () => assert.strictEqual(L.analyzeExerciseTerminology('zakladanie', 'clean').base, 'snatch'));
test('Siad przód → clean', () => assert.strictEqual(L.analyzeExerciseTerminology('Siad przód').base, 'clean'));
test('c&j → jerk', () => assert.strictEqual(L.analyzeExerciseTerminology('C&J z bloków').base, 'jerk'));
test('nieznana nazwa → fallback + matched=false', () => {
  const r = L.analyzeExerciseTerminology('Wiosłowanie', 'clean');
  assert.strictEqual(r.base, 'clean'); assert.strictEqual(r.matched, false);
});
test('"rw" nie łapie się w środku słowa', () => assert.strictEqual(L.analyzeExerciseTerminology('Wrwa', 'jerk').matched, false));

console.log('Powtórzenia');
test('3+3+(3+3) = 12', () => assert.strictEqual(L.parseRepsNumber('3+3+(3+3)'), 12));
test('2+1 = 3', () => assert.strictEqual(L.parseRepsNumber('2+1'), 3));
test('"5" = 5', () => assert.strictEqual(L.parseRepsNumber('5'), 5));

console.log('Rampa (sufit %Max)');
const mono = a => a.every((v, i) => i === 0 || v >= a[i - 1]);
test('70–75% × 5 przy 1RM 100 nie przekracza 75 kg', () => {
  const w = L.buildRampWeights({ minPct: 70, maxPct: 75, sets: 5, oneRM: 100 });
  assert.ok(Math.max(...w) <= 75, JSON.stringify(w)); assert.ok(mono(w)); assert.strictEqual(w[0], 70);
});
test('90–95% × 6 przy 1RM 100 nie przekracza 95 kg (wcześniej 102.5)', () => {
  const w = L.buildRampWeights({ minPct: 90, maxPct: 95, sets: 6, oneRM: 100 });
  assert.ok(Math.max(...w) <= 95, JSON.stringify(w)); assert.ok(mono(w));
});
test('80–90% × 6 przy 1RM 60 ≤ 54 kg', () => {
  const w = L.buildRampWeights({ minPct: 80, maxPct: 90, sets: 6, oneRM: 60 });
  assert.ok(Math.max(...w) <= 55, JSON.stringify(w)); // 54 kg → podziałka 2.5 → 55
});
test('rampa z intensywnością 0.9 trzyma sufit', () => {
  const w = L.buildRampWeights({ minPct: 80, maxPct: 95, sets: 8, oneRM: 120, intensity: 0.9 });
  assert.ok(Math.max(...w) <= L.roundToStep(0.95 * 0.9 * 120), JSON.stringify(w));
});
test('20–30% × 3 przy 1RM 100 → 20, 25, 30', () => assert.deepStrictEqual(L.buildRampWeights({ minPct: 20, maxPct: 30, sets: 3, oneRM: 100 }), [20, 25, 30]));
test('rozgrzewka na gryfie (1RM 60) pozostaje 20 kg', () => assert.deepStrictEqual(L.buildRampWeights({ minPct: 20, maxPct: 30, sets: 3, oneRM: 60 }), [20, 20, 20]));
test('stały % → brak wymuszania skoku', () => assert.deepStrictEqual(L.buildRampWeights({ minPct: 80, maxPct: 80, sets: 3, oneRM: 100 }), [80, 80, 80]));
test('pojedyncza wartość ≤30 = kilogramy', () => assert.deepStrictEqual(L.buildRampWeights({ minPct: 30, maxPct: 30, sets: 1, oneRM: 100 }), [30]));
test('GRYF → waga gryfu z profilu (15 kg)', () => assert.deepStrictEqual(L.buildRampWeights({ minPct: 20, maxPct: 20, sets: 2, oneRM: 100, barWeight: 15, barOnly: true }), [15, 15]));

console.log('Parser');
const P = (t, b) => L.parseWorkoutTextLocal(t, b || 'snatch');
test('przykład ze specyfikacji (4 ćwiczenia, 6 pozycji)', () => {
  const plan = P(`1/ CIĄG + ZAKŁADANIE + OHS
20-30 / 3+3+3 powtórzenia, 3 serie
2/ RW OD KOLAN NA WYS + OHS
50-60 / 2+1 powtórzenia, 3 serie
65-75 / 1+1 powtórzenia, 3 serie
3/ ZARZUT NA WYS + SIAD PRZÓD + GÓRA
60-70 / 1+2+1 powtórzenia, 4 serie
4/ CIĄG ZARZUTOWY
100 / 3 powtórzenia, 2 serie
110-120 / 2 powtórzenia, 3 serie`);
  assert.strictEqual(plan.length, 6);
  assert.deepStrictEqual(plan.map(p => p.base), ['snatch', 'snatch', 'snatch', 'clean', 'clean', 'clean']);
  assert.deepStrictEqual(plan.map(p => p.sets), [3, 3, 3, 4, 2, 3]);
  assert.strictEqual(plan[0].reps, '3+3+3');
});
test('3+3+(3+3) → reps zachowane w całości = 12', () => {
  const p = P('1/ RW\n60 / 3+3+(3+3) powtórzenia, 2 serie');
  assert.strictEqual(p[0].reps, '3+3+(3+3)'); assert.strictEqual(L.parseRepsNumber(p[0].reps), 12); assert.strictEqual(p[0].sets, 2);
});
test('87.5 → 87.5 (nie 87)', () => assert.strictEqual(P('1/ RW\n87.5 / 1 powtórzenie, 1 seria')[0].minPercent, 87.5));
test('87,5% z przecinkiem', () => assert.strictEqual(P('1/ RW\n87,5% / 1')[0].minPercent, 87.5));
test('"3x2" → 3 serie po 2', () => { const p = P('1/ RW\n70 / 3x2')[0]; assert.strictEqual(p.sets, 3); assert.strictEqual(p.reps, '2'); });
test('"5 x 3" → 5 serii po 3', () => { const p = P('1/ RW\n70 / 5 x 3')[0]; assert.strictEqual(p.sets, 5); assert.strictEqual(p.reps, '3'); });
test('"2+1 x 3" → reps 2+1, 3 serie', () => { const p = P('1/ RW\n70 / 2+1 x 3')[0]; assert.strictEqual(p.reps, '2+1'); assert.strictEqual(p.sets, 3); });
test('brak serii → 1 seria', () => assert.strictEqual(P('1/ RW\n75 / 3 powtórzenia')[0].sets, 1));
test('GRYF → barOnly', () => { const p = P('1/ RW\nGRYF / 5 powtórzeń, 2 serie')[0]; assert.ok(p.barOnly); assert.strictEqual(p.sets, 2); });
test('wielokrotna rampa pod jedną nazwą', () => assert.strictEqual(P('1/ RW\n50-60 / 2, 3 serie\n65-75 / 1, 3 serie').length, 2));
test('numeracja "1) nazwa" też działa', () => assert.strictEqual(P('1) Zarzut\n80 / 2, 3 serie')[0].base, 'clean'));
test('nierozpoznana nazwa oznaczona unmatched', () => assert.strictEqual(P('1/ Wiosłowanie\n60 / 5, 3 serie')[0].unmatched, true));

console.log('Pozostałe');
test('escapeHtml neutralizuje cudzysłów i znaczniki', () => assert.strictEqual(L.escapeHtml('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;'));
test('talerze: 102.5 kg → [25 + 15 + 1.25] na stronę', () => assert.ok(L.calculatePlates(102.5, 20).includes('[25 + 15 + 1.25]')));
test('zaokrąglenie nie schodzi poniżej gryfu', () => assert.strictEqual(L.roundToStep(5, 20, 2.5), 20));

console.log(`\nWynik: ${passed} OK, ${failed} błędów`);
process.exit(failed ? 1 : 0);
