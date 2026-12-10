import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { CreateClearanceDto } from './dto/create-clearance.dto';
import { UpdateClearanceDto } from './dto/update-clearance.dto';

@Injectable()
export class ClearanceService {
  constructor(private prisma: PrismaService) {}

  async create(data: CreateClearanceDto) {
    return this.prisma.$transaction(async (prisma) => {
      const student = await prisma.student.findUnique({
        where: { id: data.studentId },
        include: { room: true }
      });
      if (!student) throw new BadRequestException('Student not found');
      if (student.status === 'Vacated') throw new BadRequestException('Student already vacated');

      // Calculate dues (exclude MESS, MESS DEDUCTION, ADVANCE — matching Fees page)
      const pendingFees = await prisma.feeTransaction.findMany({
        where: {
          studentId: data.studentId,
          status: 'PENDING',
          deletedAt: null,
          transactionType: { notIn: ['MESS', 'MESS DEDUCTION', 'ADVANCE', 'OUTSTANDING_PAYMENT'] }
        }
      });
      const outstandingPaidRows = await prisma.feeTransaction.findMany({
        where: {
          studentId: data.studentId,
          status: 'COMPLETED',
          deletedAt: null,
          transactionType: 'OUTSTANDING_PAYMENT',
        },
        select: { amount: true },
      });
      const outstandingPaidTotal = outstandingPaidRows.reduce(
        (acc, fee) => acc + (Number(fee.amount) || 0),
        0,
      );
      const rawOutstanding = pendingFees
        .filter((fee) => /^Outstanding/i.test(String(fee.description || '')))
        .reduce((acc, fee) => acc + (Number(fee.amount) || 0), 0);
      const nonOutstandingPending = pendingFees
        .filter((fee) => !/^Outstanding/i.test(String(fee.description || '')))
        .reduce((acc, fee) => acc + (Number(fee.amount) || 0), 0);
      const pendingDues = Math.max(
        0,
        nonOutstandingPending + Math.max(0, rawOutstanding - outstandingPaidTotal),
      );
      const advanceHeld = student.advance || 0;
      
      const deductions = data.deductions || 0;
      let netRefund =
        data.netRefund !== undefined && data.netRefund !== null
          ? Number(data.netRefund) || 0
          : advanceHeld - pendingDues - deductions;
      if (netRefund < 0) netRefund = 0; // If dues exceed advance, they might owe money, but refund is 0

      const baseRemarks = String(data.remarks || '').trim();
      const refundModeNote =
        netRefund > 0 && data.refundMode ? `Refund Mode: ${String(data.refundMode).trim()}` : '';
      const finalRemarks = [baseRemarks, refundModeNote].filter(Boolean).join(' | ');

      // Create clearance record
      const clearance = await prisma.clearanceRecord.create({
        data: {
          studentId: data.studentId,
          reason: data.reason,
          advanceHeld,
          pendingDues,
          deductions,
          netRefund,
          remarks: finalRemarks
        }
      });

      // Update student status to Vacated, free the room
      await prisma.student.update({
        where: { id: data.studentId },
        data: {
          status: 'Vacated',
          roomNo: null,
          bedNo: null
        }
      });

      // Decrement room occupied count
      if (student.roomNo) {
        await prisma.room.update({
          where: { id: student.roomNo },
          data: {
            occupiedCount: { decrement: 1 }
          }
        });
      }

      return clearance;
    });
  }

  findAll() {
    return this.prisma.clearanceRecord.findMany({
      include: { student: true },
      orderBy: { clearanceDate: 'desc' },
    });
  }

  findOne(id: string) {
    return this.prisma.clearanceRecord.findUnique({ where: { id }, include: { student: true } });
  }

  update(id: string, updateClearanceDto: UpdateClearanceDto) {
    return this.prisma.clearanceRecord.update({ where: { id }, data: updateClearanceDto });
  }

  remove(id: string) {
    return this.prisma.clearanceRecord.delete({ where: { id } });
  }
}
