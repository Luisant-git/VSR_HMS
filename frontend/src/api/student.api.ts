const API_URL = import.meta.env.VITE_API_URL;

export interface CreateStudentDto {
  regNo?: string;
  name: string;
  dob?: string;
  age?: number;
  gender?: string;
  maritalStatus?: string;
  bloodGroup?: string;
  emailId?: string;
  mobileNo?: string;
  fatherName?: string;
  fatherMobileNo?: string;
  motherName?: string;
  motherMobileNo?: string;
  guardianName?: string;
  guardianMobileNo?: string;
  aadharNo?: string;
  secondaryIdNo?: string;
  address?: string;
  college?: string;
  educationalQua?: string;
  courseDuration?: string;
  pursuingYear?: string;
  vsrLedger1?: string;
  dateOfJoining?: string;
  category?: string;
  foodType?: string;
  roomNo?: string;
  bedNo?: string;
  advance?: number;
  rent?: number;
  messFee?: number;
  autoGenerateInvoice?: boolean;
  manualRegsiName?: string;
  isImport?: boolean;
  photoUrl?: string;
  doc1Url?: string;
  doc2Url?: string;
}

export const StudentAPI = {
  async create(data: CreateStudentDto) {
    const res = await fetch(`${API_URL}/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const error = await res.json();
      throw new Error(error.message || 'Failed to create student');
    }
    return res.json();
  },

  async findByMobile(mobileNo: string) {
    const res = await fetch(`${API_URL}/students/mobile/${mobileNo}`);
    if (!res.ok) throw new Error('Failed to fetch student by mobile');
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  },

  async sendPortalOtp(mobileNo: string) {
    const res = await fetch(`${API_URL}/students/portal-otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNo }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Failed to send WhatsApp OTP');
    return data;
  },

  async verifyPortalOtp(mobileNo: string, otp: string) {
    const res = await fetch(`${API_URL}/students/portal-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNo, otp }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Invalid OTP');
    return data;
  },

  async getNextRegsiName() {
    const res = await fetch(`${API_URL}/students/next-regsi`);
    if (!res.ok) throw new Error('Failed to fetch next regsi name');
    return res.json();
  },

  async findAll(params?: { page?: number; limit?: number; search?: string; roomFilter?: string; blockFilter?: string; collegeFilter?: string; collegeCategory?: string; sortFilter?: string; feeFilter?: string; statusFilter?: string; fromDate?: string; toDate?: string; includeTransactions?: boolean }) {
    const query = new URLSearchParams();
    if (params?.page) query.append('page', params.page.toString());
    if (params?.limit) query.append('limit', params.limit.toString());
    if (params?.search) query.append('search', params.search);
    if (params?.roomFilter) query.append('roomFilter', params.roomFilter);
    if (params?.blockFilter) query.append('blockFilter', params.blockFilter);
    if (params?.collegeFilter) query.append('collegeFilter', params.collegeFilter);
    if (params?.collegeCategory) query.append('collegeCategory', params.collegeCategory);
    if (params?.sortFilter) query.append('sortFilter', params.sortFilter);
    if (params?.feeFilter) query.append('feeFilter', params.feeFilter);
    if (params?.statusFilter) query.append('statusFilter', params.statusFilter);
    if (params?.fromDate) query.append('fromDate', params.fromDate);
    if (params?.toDate) query.append('toDate', params.toDate);
    if (params?.includeTransactions === false) query.append('includeTransactions', 'false');
    
    const queryString = query.toString() ? `?${query.toString()}` : '';
    // Never let the table spin forever if the server stalls.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch(`${API_URL}/students${queryString}`, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) throw new Error('Failed to fetch students');
    const json = await res.json();
    
    // Return full paginated object if pagination was requested
    if (params?.page || params?.limit) {
      return json;
    }
    // Otherwise return just the array for backwards compatibility
    return json.data || json;
  },

  async findOne(id: string) {
    const res = await fetch(`${API_URL}/students/${id}`);
    if (!res.ok) throw new Error('Failed to fetch student');
    return res.json();
  },

  async update(id: string, data: any) {
    const res = await fetch(`${API_URL}/students/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const error = await res.json();
      throw new Error(error.message || 'Failed to update student');
    }
    return res.json();
  },

  async triggerFines() {
    const res = await fetch(`${API_URL}/students/actions/trigger-fines`, {
      method: 'POST'
    });
    if (!res.ok) throw new Error('Failed to trigger fines');
    return res.json();
  }
};
