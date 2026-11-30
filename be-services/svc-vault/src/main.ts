import { NestFactory } from '@nestjs/core'
import { VaultModule } from './vault.module.js'

async function bootstrap() {
  const app = await NestFactory.create(VaultModule)
  app.enableCors()
  await app.listen(4006)
  console.log('Vault service listening on http://localhost:4006')
}

bootstrap()
