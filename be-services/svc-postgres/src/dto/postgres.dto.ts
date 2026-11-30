export class UpdateConfigDto {
  host: string = ''
  port: number = 5432
  database: string = ''
  user: string = ''
  password: string = ''
  schema: string = 'public'
}

export class ExecuteQueryDto {
  sql: string = ''
}
