const API_URL = import.meta.env.VITE_API_URL;

const getHeaders = () => {
  const token = localStorage.getItem('access_token') || localStorage.getItem('token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

export interface ProfitLossResponse {
  period: {
    fromDate: string | null;
    toDate: string | null;
  };
  summary: {
    totalIncome: number;
    totalExpenses: number;
    netProfit: number;
    isLoss: boolean;
    profitMarginPct: number;
  };
  incomeBreakdown: {
    rentCollection: number;
    ebCollection: number;
    fineCollection: number;
    outstandingCollection: number;
    otherFeeCollection: number;
    otherCollection: number;
    totalIncome: number;
  };
  expenseBreakdown: Array<{
    category: string;
    amount: number;
    count: number;
    percentage: number;
  }>;
  monthlyTrend: Array<{
    month: string;
    label: string;
    income: number;
    expenses: number;
    netProfit: number;
  }>;
  counts: {
    incomeTransactions: number;
    expenseTransactions: number;
  };
}

export const ReportsAPI = {
  getProfitLoss: async (params?: { fromDate?: string; toDate?: string }): Promise<ProfitLossResponse> => {
    const qs = new URLSearchParams();
    if (params?.fromDate) qs.set('fromDate', params.fromDate);
    if (params?.toDate) qs.set('toDate', params.toDate);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(`${API_URL}/reports/profit-loss${query}`, { headers: getHeaders() });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(err?.message || `Request failed with status ${res.status}`);
    }
    return res.json();
  },
};
