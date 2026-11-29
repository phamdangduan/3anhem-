import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { MongoTransactionRunner } from './mongo-transaction.runner';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri:
          (process.env.NODE_ENV === 'test' ? process.env.MONGODB_URI : undefined) ||
          config.getOrThrow<string>('MONGODB_URI'),
        serverSelectionTimeoutMS: 5000,
      }),
    }),
  ],
  providers: [MongoTransactionRunner],
  exports: [MongooseModule, MongoTransactionRunner],
})
export class DatabaseModule {}
