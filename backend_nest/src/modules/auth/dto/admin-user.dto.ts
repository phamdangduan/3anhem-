import { IsIn, IsNotEmpty, IsString } from 'class-validator';
import { UserRole } from '../../../common/decorators/roles.decorator';
import { UserStatus } from '../schemas/user.schema';

export class UpdateUserRoleDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['tourist', 'provider', 'admin'], { message: 'Vai trò không hợp lệ.' })
  role!: UserRole;
}

export class UpdateUserStatusDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['active', 'banned', 'pending'], { message: 'Trạng thái không hợp lệ.' })
  status!: UserStatus;
}
