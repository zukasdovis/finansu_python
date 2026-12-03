// Paleisti: node summary.test.ts
import assert from 'node:assert/strict';
import { formatEur, matchedAmount, parseAmount, periodStart, summarize, sumIncome } from './summary.ts';

const item = (total_price: number, is_necessary: boolean, category = 'Maistas') =>
  ({ id: 0, name: '', quantity: 1, total_price, category, is_necessary, reason: '', user_corrected: false });

const receipts = [
  { id: 1, store_name: 'Lidl', purchase_date: '2026-11-25', total: 0.3, currency: 'EUR', created_at: '2026-12-01T10:00:00Z',
    items: [item(0.1, true), item(0.2, true), item(1.59, false, 'Gėrimai')] },
  { id: 2, store_name: 'Rimi', purchase_date: null, total: 5, currency: 'EUR', created_at: '2026-11-30T10:00:00Z',
    items: [item(5, false, 'Gėrimai')] },
  { id: 3, store_name: 'Kitas', purchase_date: '2026-10-31', total: 9, currency: 'EUR', created_at: '2026-11-01T10:00:00Z',
    items: [item(9, true)] },
];

const today = new Date(2026, 11, 3);
assert.equal(periodStart('1M', today), '2026-11-03');
assert.equal(periodStart('1Y', today), '2025-12-03');
assert.equal(periodStart('ALL', today), null);

const s = summarize(receipts, '2026-11-03');
assert.equal(s.necessary, 0.3); // ne 0.30000000000000004
assert.equal(s.unnecessary, 6.59);
assert.equal(s.total, 6.89);
assert.deepEqual(s.byCategory, [{ category: 'Gėrimai', total: 6.59 }, { category: 'Maistas', total: 0.3 }]);
// čekis be datos skaičiuojamas pagal įkėlimo dieną
assert.deepEqual(s.series, [{ date: '2026-11-25', cumulative: 1.89 }, { date: '2026-11-30', cumulative: 6.89 }]);

assert.equal(summarize(receipts, null).total, 15.89);
assert.equal(formatEur(6.59), '6,59 €');
assert.equal(formatEur(1234.5), '1 234,50 €');
assert.equal(parseAmount('12,5'), '12.50');
assert.equal(parseAmount(' 3 '), '3.00');
assert.equal(parseAmount('0'), null);
assert.equal(parseAmount('1,005'), null);
assert.equal(parseAmount('abc'), null);
assert.equal(parseAmount('-5'), null);
const incomes = [
  { id: 1, amount: 1850.1, category: 'Alga', note: '', received_date: '2026-11-28', created_at: '' },
  { id: 2, amount: 0.2, category: 'Dovana', note: '', received_date: '2026-11-28', created_at: '' },
  { id: 3, amount: 50, category: 'Kita', note: '', received_date: '2026-10-01', created_at: '' },
];
assert.equal(sumIncome(incomes, '2026-11-03'), 1850.3);
assert.equal(sumIncome(incomes, null), 1900.3);
// filtras: tik tinkančių prekių suma
assert.equal(matchedAmount(receipts[0], 'all'), 0.3);
assert.equal(matchedAmount(receipts[0], 'unnecessary'), 1.59);
assert.equal(matchedAmount(receipts[0], { category: 'Maistas' }), 0.3); // 0.1 + 0.2 be float klaidos
assert.equal(matchedAmount(receipts[0], { category: 'Sveikata' }), 0);
assert.equal(matchedAmount(receipts[2], 'unnecessary'), 0);
assert.equal(matchedAmount(receipts[0], 'income'), 0);
console.log('summary OK');
