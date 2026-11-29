import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export type SelfRegisterRole = 'tourist' | 'provider';

export class SyncAuthDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  avatarUrl?: string;

  // Accepted for FE AuthContext.jsx backward compatibility, but NEVER trusted over verified Firebase email
  @IsOptional()
  @IsString()
  @MaxLength(191)
  email?: string;

  // Privilege escalation prevention: self-registration only permits tourist or provider (never admin)
  @IsOptional()
  @IsIn(['tourist', 'provider'])
  role?: SelfRegisterRole;
}
