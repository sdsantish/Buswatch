export class CreateVaultItemDto {
  key: string
  value?: string
  enabled: boolean = true
  label: string = 'default'
  description?: string
  contentType?: string = 'text/plain'
  isFeatureFlag: boolean = false
}

export class UpdateVaultItemDto {
  key?: string
  value?: string
  enabled?: boolean
  label?: string
  description?: string
  contentType?: string
  isFeatureFlag?: boolean
}

export class ExportFormatDto {
  label?: string
}
