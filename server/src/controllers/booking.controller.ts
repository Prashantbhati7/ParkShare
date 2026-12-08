import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { DomainError, ERROR_CODES } from '../utils/errors';

export function createBookingController(container: Container) {
  const bookingService = container.getBookingFacade();

  return {
    createBooking: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const startIso = req.body.startAt ?? req.body.start;
      const endIso = req.body.endAt ?? req.body.end;
      const idempotencyKey = req.body.idempotencyKey || req.header('idempotency-key');
      if (!idempotencyKey) {
        throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'idempotencyKey is required');
      }

      const result = await bookingService.createBooking({
        renterId: req.user!.id,
        listingId: req.body.listingId,
        vehicleId: req.body.vehicleId,
        startAt: new Date(startIso),
        endAt: new Date(endIso),
        idempotencyKey,
      });
      res.status(201).json(result);
    }),

    getRenterBookings: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const bookings = await bookingService.getRenterBookings(
        req.user!.id,
        req.query['cursor'] as string | undefined,
        Number(req.query['limit'])
      );
      res.json({ items: bookings });
    }),

    getHostBookings: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const bookings = await bookingService.getHostBookings(
        req.user!.id,
        req.query['cursor'] as string | undefined,
        Number(req.query['limit'])
      );
      res.json({ items: bookings });
    }),

    integrityAudit: asyncHandler(async (_req: Request, res: Response) => {
      const conflicts = await bookingService.integrityAudit();
      res.json({ conflicts, clean: conflicts.length === 0 });
    }),

    getBooking: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const booking = await bookingService.getBooking(req.params['id']!, req.user!.id);
      if (!booking) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
      res.json(booking);
    }),

    getBookingEvents: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const booking = await bookingService.getBooking(req.params['id']!, req.user!.id);
      if (!booking) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
      const events = await bookingService.getBookingEvents(req.params['id']!);
      res.json({ items: events });
    }),

    cancelBooking: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const existing = await bookingService.getBooking(req.params['id']!, userId);
      if (!existing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
      const actorType = existing.renterId === userId ? 'RENTER' : 'HOST';
      const booking = await bookingService.cancelBooking({
        bookingId: req.params['id']!,
        actorId: userId,
        actorType,
        reason: req.body.reason,
      });
      res.json(booking);
    }),

    confirmBooking: asyncHandler(async (req: Request, res: Response) => {
      const booking = await bookingService.confirmBooking(req.params['id']!, req.body.paymentId);
      res.json(booking);
    }),
  };
}
