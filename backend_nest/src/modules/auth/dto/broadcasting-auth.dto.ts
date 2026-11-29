import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class BroadcastingAuthDto {
  @IsString()
  @IsNotEmpty()
  channel_name!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+\.\d+$/, { message: 'socket_id must be a valid Pusher socket identifier.' })
  socket_id!: string;
}
