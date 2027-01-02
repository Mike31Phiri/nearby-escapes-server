import { DynamicModule, Module } from '@nestjs/common';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import {
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
} from './queues.constants';

const configModule = ConfigModule.forRoot({ isGlobal: true });
const redisDisabled = process.env.DISABLE_REDIS === 'true';

const noopQueue = {
  add: async () => ({ id: 'redis-disabled' }),
};

const noopQueueProviders = [
  NOTIFICATION_EVENTS_QUEUE,
  PACKAGE_EVENTS_QUEUE,
  RECEIPT_EVENTS_QUEUE,
].map((name) => ({
  provide: getQueueToken(name),
  useValue: noopQueue,
}));

@Module({
  imports: [
    configModule,
    ...(redisDisabled
      ? []
      : [
          BullModule.forRootAsync({
            imports: [ConfigModule],
            inject: [ConfigService],
            useFactory: (config: ConfigService) => {
              const redisUrl = config.get<string>('REDIS_URL');
              const tlsEnabled = config.get<string>('REDIS_TLS') === 'true';
              let connection;

              if (redisUrl) {
                const url = new URL(redisUrl);
                const useTls = url.protocol === 'rediss:';
                if (url.protocol !== 'redis:' && !useTls) {
                  throw new Error('REDIS_URL must use redis:// or rediss://');
                }

                const db = url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0;
                connection = {
                  host: url.hostname,
                  port: Number(url.port || (useTls ? 6380 : 6379)),
                  username: url.username ? decodeURIComponent(url.username) : undefined,
                  password: url.password ? decodeURIComponent(url.password) : undefined,
                  db: Number.isInteger(db) ? db : 0,
                  ...(useTls ? { tls: { servername: url.hostname } } : {}),
                  maxRetriesPerRequest: null,
                };
              } else {
                const host = config.get<string>('REDIS_HOST') || '127.0.0.1';
                connection = {
                  host,
                  port: Number(config.get<string>('REDIS_PORT') || 6379),
                  username: config.get<string>('REDIS_USERNAME') || undefined,
                  password: config.get<string>('REDIS_PASSWORD') || undefined,
                  ...(tlsEnabled ? { tls: { servername: host } } : {}),
                  maxRetriesPerRequest: null,
                };
              }

              return {
                connection,
                defaultJobOptions: {
                  attempts: 5,
                  backoff: { type: 'exponential', delay: 1000 },
                  removeOnComplete: { count: 500 },
                  removeOnFail: { count: 1000 },
                },
              };
            },
          }),
        ]),
  ],
  providers: redisDisabled ? noopQueueProviders : [],
  exports: redisDisabled
    ? noopQueueProviders.map((provider) => provider.provide)
    : [BullModule],
})
export class QueuesModule {}

@Module({})
export class QueueRegistrationModule {
  static forQueues(names: string[]): DynamicModule {
    ConfigModule.forRoot({ isGlobal: true });
    const disabled = process.env.DISABLE_REDIS === 'true';
    return {
      module: QueueRegistrationModule,
      imports: disabled ? [] : names.map((name) => BullModule.registerQueue({ name })),
    };
  }
}
