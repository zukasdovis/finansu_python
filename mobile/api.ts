import { File } from 'expo-file-system';

// Backendo adresas iš mobile/.env (pvz. http://172.20.10.5:8000)
const API_URL = process.env.EXPO_PUBLIC_API_URL;

export type ReceiptItem = {
  id: number;
  name: string;
  quantity: number;
  total_price: number;
  category: string;
  is_necessary: boolean;
  reason: string;
  user_corrected: boolean;
};

export type Receipt = {
  id: number;
  store_name: string;
  purchase_date: string | null;
  total: number;
  currency: string;
  created_at: string;
  items: ReceiptItem[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!API_URL) throw new Error('Nenustatytas EXPO_PUBLIC_API_URL faile mobile/.env');

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { ...init?.headers, 'X-API-Key': process.env.EXPO_PUBLIC_API_KEY ?? '' },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = typeof body?.detail === 'string' ? body.detail : `Klaida ${response.status}`;
    throw new Error(detail);
  }
  return response.json();
}

export function scanReceipt(uri: string): Promise<Receipt> {
  const form = new FormData();
  // Expo fetch priima tik Blob tipo failus; senas RN {uri, name, type} formatas meta klaidą.
  // File tipą (image/jpeg) nustato pagal failo plėtinį.
  form.append('image', new File(uri));
  return request('/receipts/scan', { method: 'POST', body: form });
}

export type ManualExpense = {
  amount: string; // "12.50": siunčiam tekstu, kad neprarastume centų
  category: string;
  note: string;
  is_necessary: boolean;
  purchase_date: string; // YYYY-MM-DD
};

export const createManualExpense = (expense: ManualExpense) =>
  request<Receipt>('/receipts/manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expense),
  });

export const getReceipts = () => request<Receipt[]>('/receipts/');

export type Income = {
  id: number;
  amount: number;
  category: string;
  note: string;
  received_date: string;
  created_at: string;
};

export const getIncomes = () => request<Income[]>('/incomes/');

export const getIncomeCategories = () => request<string[]>('/incomes/categories');

export const createIncome = (income: { amount: string; category: string; note: string; received_date: string }) =>
  request<Income>('/incomes/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(income),
  });

export const deleteIncome = (id: number) => request<Income>(`/incomes/${id}`, { method: 'DELETE' });

export const getCategories = () => request<string[]>('/receipts/categories');

export const deleteReceipt = (id: number) =>
  request<Receipt>(`/receipts/${id}`, { method: 'DELETE' });

export const updateItem = (
  id: number,
  changes: { category?: string; is_necessary?: boolean },
) =>
  request<ReceiptItem>(`/receipts/items/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  });
