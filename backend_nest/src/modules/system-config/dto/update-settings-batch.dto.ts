import { IsDefined } from 'class-validator';

export class UpdateSettingsBatchDto {
  @IsDefined({ message: 'Trường settings là bắt buộc.' })
  settings!: Record<string, any> | Array<{ key: string; value: any }>;
}
