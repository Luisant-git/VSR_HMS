import { Module } from '@nestjs/common';

import { UsersService } from './users/users.service';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma.module';
import { UploadModule } from './upload/upload.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { RoomsModule } from './rooms/rooms.module';
import { StudentsModule } from './students/students.module';
import { FeesModule } from './fees/fees.module';
import { GateLogsModule } from './gate-logs/gate-logs.module';
import { EbBillsModule } from './eb-bills/eb-bills.module';
import { EbTariffModule } from './eb-tariff/eb-tariff.module';
import { ClearanceModule } from './clearance/clearance.module';
import { OutpassModule } from './outpass/outpass.module';
import { CollegesModule } from './colleges/colleges.module';
import { MenuPermissionModule } from './menu-permission/menu-permission.module';
import { RolesModule } from './roles/roles.module';
import { DeveloperModule } from './developer/developer.module';
import { DeveloperSeedService } from './developer/developer.seed.service';
import { MessDeductionModule } from './mess-deduction/mess-deduction.module';
import { SystemSettingsModule } from './system-settings/system-settings.module';
import { CanteenModule } from './canteen/canteen.module';
import { MessAttendanceModule } from './mess-attendance/mess-attendance.module';
import { StaffModule } from './staff/staff.module';
import { StaffSalaryModule } from './staff-salary/staff-salary.module';
import { KitchenModule } from './kitchen/kitchen.module';
import { BiometricAttendanceModule } from './biometric-attendance/biometric-attendance.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { ReportsModule } from './reports/reports.module';

@Module({
  imports: [
    PrismaModule,
    ScheduleModule.forRoot(),
    WhatsappModule,
    UploadModule, 
    AuthModule, 
    UsersModule, 
    RoomsModule, 
    StudentsModule, 
    FeesModule, 
    GateLogsModule, 
    EbBillsModule, 
    EbTariffModule,
    ClearanceModule, 
    OutpassModule, 
    CollegesModule,
    MenuPermissionModule,
    RolesModule,
    DeveloperModule,
    MessDeductionModule,
    SystemSettingsModule,
    CanteenModule,
    MessAttendanceModule,
    StaffModule,
    StaffSalaryModule,
    KitchenModule,
    BiometricAttendanceModule,
    ReportsModule
  ],
  controllers: [],
  providers: [DeveloperSeedService],
})
export class AppModule {}

