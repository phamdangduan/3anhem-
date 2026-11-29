import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

function emptyToUndefined({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function nullableTrimmed({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class CategoryDto {
  @IsString({ message: 'Tên danh mục không hợp lệ.' })
  @IsNotEmpty({ message: 'Tên danh mục không được để trống.' })
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  slug?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(50)
  icon?: string;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(2048)
  icon_url?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;
}
