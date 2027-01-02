import 'reflect-metadata';
jest.mock('@nestjs/schedule', () => ({
  Cron: () => () => undefined,
}));
jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
}));
jest.setTimeout(600000);
jest.mock('../src/app.service', () => ({
  AppService: class AppService {},
}));
jest.mock('../src/auth/auth.service', () => ({
  AuthService: class AuthService {},
}));
jest.mock('../src/notifications/notifications.service', () => ({
  NotificationsService: class NotificationsService {},
}));
jest.mock('../src/payments/payments.service', () => ({
  PaymentsService: class PaymentsService {},
}));
jest.mock('../src/home/home.service', () => ({
  HomeService: class HomeService {},
}));
jest.mock('../src/policies/policies.service', () => ({
  PoliciesService: class PoliciesService {},
}));
jest.mock('../src/disputes/disputes.service', () => ({
  DisputesService: class DisputesService {},
}));
jest.mock('../src/packages/packages.service', () => ({
  PackagesService: class PackagesService {},
}));
jest.mock('../src/payouts/payouts.service', () => ({
  PayoutsService: class PayoutsService {},
}));
jest.mock('../src/listings/listings.service', () => ({
  ListingsService: class ListingsService {},
}));
jest.mock('../src/uploads/uploads.service', () => ({
  UploadsService: class UploadsService {},
}));
jest.mock('../src/bookings/bookings.service', () => ({
  BookingsService: class BookingsService {},
}));
jest.mock('../src/reviews/reviews.service', () => ({
  ReviewsService: class ReviewsService {},
}));
jest.mock('../src/users/users.service', () => ({
  UsersService: class UsersService {},
}));
jest.mock('../src/search/search.service', () => ({
  SearchService: class SearchService {},
}));
jest.mock('../src/wishlist/wishlist.service', () => ({
  WishlistService: class WishlistService {},
}));
import { INestApplication, VersioningType } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { AuthService } from '../src/auth/auth.service';
import { GuestAuthController } from '../src/auth/controllers/guest.controller';
import { HostAuthController } from '../src/auth/controllers/host.controller';
import { AdminAuthController } from '../src/auth/controllers/admin.controller';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../src/auth/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { BookingRoleGuard } from '../src/bookings/booking-role.guard';
import { AdminBookingsController } from '../src/bookings/controllers/admin.controller';
import { GuestBookingsController } from '../src/bookings/controllers/guest.controller';
import { HostBookingsController } from '../src/bookings/controllers/host.controller';
import { BookingsService } from '../src/bookings/bookings.service';
import { AdminDisputesController } from '../src/disputes/controllers/admin.controller';
import { GuestDisputesController } from '../src/disputes/controllers/guest.controller';
import { HostDisputesController } from '../src/disputes/controllers/host.controller';
import { DisputesService } from '../src/disputes/disputes.service';
import { AdminHomeController } from '../src/home/controllers/admin.controller';
import { GuestHomeController } from '../src/home/controllers/guest.controller';
import { HostHomeController } from '../src/home/controllers/host.controller';
import { HomeService } from '../src/home/home.service';
import { AdminListingsController } from '../src/listings/controllers/admin.controller';
import { GuestListingsController } from '../src/listings/controllers/guest.controller';
import { HostListingsController } from '../src/listings/controllers/host.controller';
import { ListingsService } from '../src/listings/listings.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { AdminNotificationsController } from '../src/notifications/controllers/admin.controller';
import { GuestNotificationsController } from '../src/notifications/controllers/guest.controller';
import { HostNotificationsController } from '../src/notifications/controllers/host.controller';
import { AdminPackagesController } from '../src/packages/controllers/admin.controller';
import { GuestPackagesController } from '../src/packages/controllers/guest.controller';
import { PackagesService } from '../src/packages/packages.service';
import { AdminPaymentsController } from '../src/payments/controllers/admin.controller';
import { PaymentCallbackController } from '../src/payments/controllers/callback.controller';
import { GuestPaymentsController } from '../src/payments/controllers/guest.controller';
import { PaymentsService } from '../src/payments/payments.service';
import { AdminPayoutsController } from '../src/payouts/controllers/admin.controller';
import { HostPayoutsController } from '../src/payouts/controllers/host.controller';
import { PayoutsService } from '../src/payouts/payouts.service';
import { AdminPoliciesController } from '../src/policies/controllers/admin.controller';
import { GuestPoliciesController } from '../src/policies/controllers/guest.controller';
import { HostPoliciesController } from '../src/policies/controllers/host.controller';
import { PoliciesService } from '../src/policies/policies.service';
import { AdminReviewsController } from '../src/reviews/controllers/admin.controller';
import { GuestReviewsController } from '../src/reviews/controllers/guest.controller';
import { HostReviewsController } from '../src/reviews/controllers/host.controller';
import { ReviewsService } from '../src/reviews/reviews.service';
import { GuestSearchController } from '../src/search/controllers/guest.controller';
import { AdminReceiptsController } from '../src/receipts/controllers/admin.controller';
import { ReceiptsService } from '../src/receipts/receipts.service';
import { SearchService } from '../src/search/search.service';
import { AdminUploadsController } from '../src/uploads/controllers/admin.controller';
import { GuestUploadsController } from '../src/uploads/controllers/guest.controller';
import { HostUploadsController } from '../src/uploads/controllers/host.controller';
import { UploadsService } from '../src/uploads/uploads.service';
import { AdminUsersController } from '../src/users/controllers/admin.controller';
import { GuestProfileController } from '../src/users/controllers/guest.controller';
import { HostProfileController } from '../src/users/controllers/host.controller';
import { UsersService } from '../src/users/users.service';
import { AdminSavedController } from '../src/wishlist/controllers/admin.controller';
import { GuestSavedController } from '../src/wishlist/controllers/guest.controller';
import { HostSavedController } from '../src/wishlist/controllers/host.controller';
import { WishlistService } from '../src/wishlist/wishlist.service';

type ControllerClass = new (...args: any[]) => any;

const controllers: ControllerClass[] = [
  AppController,
  GuestAuthController,
  HostAuthController,
  AdminAuthController,
  AdminBookingsController,
  GuestBookingsController,
  HostBookingsController,
  AdminDisputesController,
  GuestDisputesController,
  HostDisputesController,
  AdminHomeController,
  GuestHomeController,
  HostHomeController,
  AdminListingsController,
  GuestListingsController,
  HostListingsController,
  AdminNotificationsController,
  GuestNotificationsController,
  HostNotificationsController,
  AdminPackagesController,
  GuestPackagesController,
  AdminPaymentsController,
  PaymentCallbackController,
  GuestPaymentsController,
  AdminPayoutsController,
  HostPayoutsController,
  AdminPoliciesController,
  GuestPoliciesController,
  HostPoliciesController,
  AdminReviewsController,
  GuestReviewsController,
  HostReviewsController,
  GuestSearchController,
  AdminReceiptsController,
  AdminUploadsController,
  GuestUploadsController,
  HostUploadsController,
  AdminUsersController,
  GuestProfileController,
  HostProfileController,
  AdminSavedController,
  GuestSavedController,
  HostSavedController,
];

const serviceResult = {
  success: true,
  token: 'jwt',
  accessToken: 'jwt',
  user: { id: 'u1', role: 'ADMIN' },
  message: 'ok',
};

const serviceProxy = new Proxy(
  {},
  {
    get: (_target, key: string) =>
      jest.fn().mockResolvedValue(serviceResult),
  },
);

const serviceProvider = (token: any) => ({
  provide: token,
  useValue: serviceProxy,
});

const httpMethods: Record<number, string> = {
  0: 'get',
  1: 'post',
  2: 'delete',
  3: 'put',
  4: 'patch',
};

function normalizeRoute(controllerPath: string, methodPath: string) {
  const route = `/${controllerPath}/${methodPath}`.replace(/\/+/g, '/');
  const withoutTrailingSlash =
    route.length > 1 ? route.replace(/\/$/, '') : route;
  return withoutTrailingSlash.replace(/:([A-Za-z0-9_]+)/g, 'test');
}

function endpointCases() {
  const cases: Array<{
    controller: string;
    method: string;
    httpMethod: string;
    url: string;
    expectedStatus?: number;
  }> = [];

  for (const Controller of controllers) {
    const controllerPath =
      Reflect.getMetadata(PATH_METADATA, Controller) ?? '';
    const prototype = Controller.prototype;
    for (const methodName of Object.getOwnPropertyNames(prototype)) {
      if (methodName === 'constructor') continue;
      const handler = prototype[methodName];
      const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler);
      if (requestMethod === undefined) continue;
      // A server-sent events route keeps the response open. The normal
      // request-and-finish check cannot test it.
      if (methodName === 'stream') continue;
      const methodPath = Reflect.getMetadata(PATH_METADATA, handler) ?? '';
      // Multipart listing upload routes use a validation pipe that rejects a
      // request with no image files.
      const multipartUpload =
        Controller === HostUploadsController &&
        ['uploadListing', 'uploadStay', 'uploadEscape', 'uploadTransport'].includes(methodName);
      cases.push({
        controller: Controller.name,
        method: methodName,
        httpMethod: httpMethods[requestMethod],
        url: normalizeRoute(controllerPath, methodPath),
        ...(multipartUpload ? { expectedStatus: 400 } : {}),
      });
    }
  }
  return cases;
}

describe('All active HTTP endpoints', () => {
  let app: INestApplication;
  const cases = endpointCases();

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      controllers,
      providers: [
        serviceProvider(AppService),
        serviceProvider(AuthService),
        serviceProvider(NotificationsService),
        serviceProvider(PaymentsService),
        serviceProvider(HomeService),
        serviceProvider(PoliciesService),
        serviceProvider(DisputesService),
        serviceProvider(PackagesService),
        serviceProvider(PayoutsService),
        serviceProvider(ListingsService),
        serviceProvider(UploadsService),
        serviceProvider(BookingsService),
        serviceProvider(ReviewsService),
        serviceProvider(UsersService),
        serviceProvider(SearchService),
        serviceProvider(WishlistService),
        serviceProvider(ReceiptsService),
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('development') },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          context.switchToHttp().getRequest().user = {
            id: 'u1',
            role: 'ADMIN',
          };
          return true;
        },
      })
      .overrideGuard(OptionalJwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          context.switchToHttp().getRequest().user = {
            id: 'u1',
            role: 'ADMIN',
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(BookingRoleGuard)
      .useValue({ canActivate: () => true });

    const moduleFixture: TestingModule = await builder.compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('inventories every active controller route', () => {
    // The three SSE stream routes are skipped, so they are not in this count.
    expect(cases).toHaveLength(161);
  });

  it.each(cases)(
    '$controller.$method $httpMethod /api$url',
    async ({ httpMethod, url, expectedStatus }) => {
      const requestBuilder = request(app.getHttpServer())[httpMethod](
        `/api/v1${url}`,
      );
      const response =
        httpMethod === 'get'
          ? await requestBuilder.query({ test: 'value' })
          : await requestBuilder.send({ test: 'value' });

      if (expectedStatus) {
        expect(response.status).toBe(expectedStatus);
        return;
      }

      expect(response.status).toBeGreaterThanOrEqual(200);
      expect(response.status).toBeLessThan(300);
    },
  );
});
