import type { Income, Receipt } from './api';

export type Period = '1M' | '3M' | '6M' | '1Y' | 'ALL';

export type Summary = {
  total: number;
  necessary: number;
  unnecessary: number;
  byCategory: { category: string; total: number }[];
  // sukauptos išlaidos pagal dieną, kreivei
  series: { date: string; cumulative: number }[];
};

const MONTHS: Record<Exclude<Period, 'ALL'>, number> = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 };

export const receiptDate = (r: Receipt) => r.purchase_date ?? r.created_at.slice(0, 10);

// Laikotarpio pradžia (imtinai) formatu YYYY-MM-DD; null = visi čekiai
export function periodStart(period: Period, today: Date): string | null {
  if (period === 'ALL') return null;
  const d = new Date(Date.UTC(today.getFullYear(), today.getMonth() - MONTHS[period], today.getDate()));
  return d.toISOString().slice(0, 10);
}

export function summarize(receipts: Receipt[], from: string | null): Summary {
  // skaičiuojam centais, kad nesusikauptų 0.1 + 0.2 tipo klaidos
  let necessary = 0;
  let unnecessary = 0;
  const categories = new Map<string, number>();
  const days = new Map<string, number>();

  for (const receipt of receipts) {
    const date = receiptDate(receipt);
    if (from && date < from) continue;

    for (const item of receipt.items) {
      const cents = Math.round(item.total_price * 100);
      if (item.is_necessary) necessary += cents;
      else unnecessary += cents;
      categories.set(item.category, (categories.get(item.category) ?? 0) + cents);
      days.set(date, (days.get(date) ?? 0) + cents);
    }
  }

  let running = 0;
  const series = [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, cents]) => ({ date, cumulative: (running += cents) / 100 }));

  return {
    total: (necessary + unnecessary) / 100,
    necessary: necessary / 100,
    unnecessary: unnecessary / 100,
    byCategory: [...categories]
      .map(([category, cents]) => ({ category, total: cents / 100 }))
      .sort((a, b) => b.total - a.total),
    series,
  };
}

// Įrašų filtras: visi, tik nereikalingos išlaidos, tik pajamos arba viena kategorija
export type EntryFilter = 'all' | 'unnecessary' | 'income' | { category: string };

// Kiek čekio sumos tenka filtrui (tik tinkančios prekės); 0 = čekis netinka
export function matchedAmount(receipt: Receipt, filter: EntryFilter): number {
  if (filter === 'all') return receipt.total;
  if (filter === 'income') return 0;
  const cents = receipt.items
    .filter((i) => (filter === 'unnecessary' ? !i.is_necessary : i.category === filter.category))
    .reduce((sum, i) => sum + Math.round(i.total_price * 100), 0);
  return cents / 100;
}

export function sumIncome(incomes: Income[], from: string | null): number {
  const cents = incomes
    .filter((i) => !from || i.received_date >= from)
    .reduce((sum, i) => sum + Math.round(i.amount * 100), 0);
  return cents / 100;
}

export const formatEur =(value: number) =>
  `${value.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} €`;

// "12,5" -> "12.50"; null, jei suma netinkama
export function parseAmount(text: string): string | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value > 0 ? value.toFixed(2) : null;
}
