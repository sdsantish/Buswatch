import { Controller, Get, Post, Body, Param, Query, HttpException, HttpStatus } from '@nestjs/common'
import { PostgresQueryService } from '../services/postgres-query.service.js'
import { HotConfigService } from '../services/hot-config.service.js'
import { UpdateConfigDto, ExecuteQueryDto } from '../dto/postgres.dto.js'

@Controller('api/postgres')
export class PostgresController {
  constructor(
    private queryService: PostgresQueryService,
    private hotConfigService: HotConfigService
  ) {}

  @Get('status')
  getStatus() {
    return this.queryService.getConnectionStatus()
  }

  @Post('config')
  async updateConfig(@Body() dto: UpdateConfigDto) {
    const status = await this.queryService.initializePool(dto)
    if (status.connected) {
      await this.hotConfigService.updateConfig(dto)
    }
    return status
  }

  @Get('schema')
  async getSchema(@Query('schema') schema: string = 'public') {
    try {
      return await this.queryService.getSchema(schema)
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Failed to load schema',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Get('tables/:tableName')
  async getTable(
    @Param('tableName') tableName: string,
    @Query('limit') limit: string = '50',
    @Query('offset') offset: string = '0'
  ) {
    try {
      return await this.queryService.getTableData(
        tableName,
        parseInt(limit, 10),
        parseInt(offset, 10)
      )
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Failed to load table data',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Post('query')
  async executeQuery(@Body() dto: ExecuteQueryDto) {
    try {
      if (!dto.sql || !dto.sql.trim()) {
        throw new Error('SQL query cannot be empty')
      }
      return await this.queryService.executeQuery(dto.sql)
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Query execution failed',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Get('search')
  async searchGlobal(
    @Query('q') searchTerm: string,
    @Query('schema') schema: string = 'public'
  ) {
    try {
      if (!searchTerm || !searchTerm.trim()) {
        throw new Error('Search term cannot be empty')
      }
      return await this.queryService.searchGlobal(searchTerm, schema)
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Search failed',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Post('spinup')
  async spinupPostgres() {
    // This would call DockerOrchestratorService in a real implementation
    return { success: true, message: 'Docker spinup initiated (feature pending)' }
  }
}
