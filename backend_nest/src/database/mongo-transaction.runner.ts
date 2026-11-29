import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';

@Injectable()
export class MongoTransactionRunner {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  /**
   * Execute an atomic multi-document MongoDB Replica Set transaction.
   * External I/O (HTTP, SMTP, Soketi) MUST NEVER be invoked inside `fn`.
   */
  async runInTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.connection.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await fn(session);
        },
        {
          readConcern: { level: 'majority' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        },
      );
      return result;
    } finally {
      await session.endSession();
    }
  }
}
