import { NestFactory } from '@nestjs/core'
import { FunctionsAppModule } from './app.module.js'

async function bootstrap() {
  const app = await NestFactory.create(FunctionsAppModule)
  await app.listen(4003)
  console.log('svc-functions listening on port 4003')
}

bootstrap().catch(console.error)
