import { NestFactory } from '@nestjs/core'
import { GatewayAppModule } from './app.module.js'

async function bootstrap() {
  const app = await NestFactory.create(GatewayAppModule)
  app.enableCors()
  await app.listen(4005)
  console.log('Gateway (Entra ID & APIM) service listening on http://localhost:4005')
}

bootstrap()
