import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  app.enableCors()
  await app.listen(4008, '0.0.0.0')
  console.log('🧪 Sandbox service listening on port 4008')
  console.log('📡 Mock APIs: http://localhost:4008/mock/*')
  console.log('📡 Webhook Dispatch: http://localhost:4008/api/sandbox/webhooks/dispatch')
}

bootstrap()
