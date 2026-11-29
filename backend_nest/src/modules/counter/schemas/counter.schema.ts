import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { CounterKey, CounterKind } from '../counter.registry';

export type CounterDocument = HydratedDocument<Counter>;

@Schema({
  collection: 'counters',
  versionKey: false,
  _id: false,
})
export class Counter {
  @Prop({ type: String, required: true })
  _id!: CounterKey;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  seq!: unknown;

  @Prop({ type: String, enum: ['int32', 'bigint'], required: true })
  kind!: CounterKind;

  @Prop({ type: Date, default: () => new Date() })
  updatedAt!: Date;
}

export const CounterSchema = SchemaFactory.createForClass(Counter);
