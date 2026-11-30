import { NestFactory } from '@nestjs/core'
import { PostgresAppModule } from './app.module.js'

async function bootstrap() {
  const app = await NestFactory.create(PostgresAppModule)
  app.enableCors()
  await app.listen(4007)
  console.log('PostgreSQL Inspector service listening on http://localhost:4007')
}

bootstrap()
