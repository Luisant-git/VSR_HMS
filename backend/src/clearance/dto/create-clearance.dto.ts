export class CreateClearanceDto {
  studentId: string;
  reason: string;
  deductions?: number;
  netRefund?: number;
  refundMode?: string;
  remarks?: string;
}
