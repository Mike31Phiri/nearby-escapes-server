import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, mergeMap } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';

const SENSITIVE_KEY = /password|token|secret|authorization|cookie/i;

function safeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(safeValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [
      key,
      SENSITIVE_KEY.test(key) ? '[REDACTED]' : safeValue(nested),
    ]),
  );
}

@Injectable()
export class ActivityLogInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest();
    const user = request.user;
    if (!user?.id) return next.handle();

    const method = String(request.method || 'UNKNOWN').toUpperCase();
    const path = String(request.route?.path || request.path || request.url || 'unknown');
    const type = path.split('/').filter(Boolean)[0] || 'platform';
    const target = request.params?.id || request.params?.listingId || null;
    const newValue = request.body && Object.keys(request.body).length
      ? (safeValue(request.body) as object)
      : undefined;

    return next.handle().pipe(
      mergeMap(async (response) => {
        try {
          await this.prisma.activityLog.create({
            data: {
              actorId: user.id,
              userRole: user.role,
              action: `${method} ${path}`,
              type,
              target: target ? String(target) : null,
              ...(newValue ? { newValue } : {}),
              metadata: { method, path },
            },
          });
        } catch {
          // Activity logging must not fail a successful request.
        }
        return response;
      }),
    );
  }
}
