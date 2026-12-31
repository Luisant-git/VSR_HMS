const API_URL = import.meta.env.VITE_API_URL;

export const DeveloperAPI = {
  razorpayLogs: async (params: {
    status: string;
    fromDate: string;
    toDate: string;
    studentSearch: string;
    page: number;
    limit: number;
  }) => {
    const token = localStorage.getItem('access_token') || localStorage.getItem('token');
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== '' && value !== undefined) query.set(key, String(value));
    });
    const response = await fetch(`${API_URL}/fees/razorpay/logs?${query}`, {
      headers: token ? { Authorization: ['Bearer', token].join(' ') } : {},
    });
    if (!response.ok) {
      if (response.status === 401) {
        localStorage.removeItem('access_token');
        localStorage.removeItem('token');
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
      }
      const error = await response.json().catch(() => null);
      throw new Error(error?.message || 'Failed to load Razorpay payment logs');
    }
    return response.json();
  },

  truncate: async (data: { entity: string; passwordConfirm: string }) => {
    const token = localStorage.getItem('access_token') || localStorage.getItem('token');
    const response = await fetch(`${API_URL}/developer/truncate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(data)
    });
    if (!response.ok) throw new Error('Failed to truncate');
    return response.json();
  }
};
