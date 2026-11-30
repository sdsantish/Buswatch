import { Module } from '@nestjs/common';
import { TelemetryModule } from './telemetry.module';

@Module({
  imports: [TelemetryModule],
})
export class AppModule {}
