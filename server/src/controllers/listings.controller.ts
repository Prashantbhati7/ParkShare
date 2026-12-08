import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { DomainError, ERROR_CODES } from '../utils/errors';

export function createListingsController(container: Container) {
  const listingsService = container.getListingsFacade();

  return {
    searchListings: asyncHandler(async (req: Request, res: Response) => {
      const searchService = container.getSearchFacade();
      const result = await searchService.search({
        lat: Number(req.query['lat']),
        lng: Number(req.query['lng']),
        radiusM: Number(req.query['radiusM']),
        start: new Date(req.query['start'] as string),
        end: new Date(req.query['end'] as string),
        vehicleClass: req.query['vehicleClass'] as any,
        maxPricePaise: req.query['maxPricePaise'] ? Number(req.query['maxPricePaise']) : undefined,
        ev: req.query['ev'] as unknown as boolean | undefined,
        covered: req.query['covered'] as unknown as boolean | undefined,
        cctv: req.query['cctv'] as unknown as boolean | undefined,
        sort: req.query['sort'] as 'distance' | 'price',
        limit: Number(req.query['limit']),
        cursor: req.query['cursor'] as string | undefined,
      });
      res.json(result);
    }),

    getHostListings: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const limit = Number(req.query['limit'] ?? 20);
      const listings = await listingsService.getHostListings(
        req.user!.id,
        req.query['cursor'] as string | undefined,
        limit
      );
      const last = listings[listings.length - 1];
      res.json({
        items: listings,
        nextCursor: listings.length === limit && last ? last.id : null,
      });
    }),

    getListing: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const listing = await listingsService.getListing(req.params['id']!, req.user?.id);
      if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
      res.json(listing);
    }),

    createListing: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const listing = await listingsService.createListing({ ...req.body, hostId: req.user!.id });
      res.status(201).json(listing);
    }),

    updateListing: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const listing = await listingsService.updateListing(req.params['id']!, req.user!.id, req.body);
      res.json(listing);
    }),

    submitForReview: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const listing = await listingsService.submitForReview(req.params['id']!, req.user!.id);
      res.json(listing);
    }),

    deleteListing: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await listingsService.deleteListing(req.params['id']!, req.user!.id);
      res.json({ message: 'Listing deleted' });
    }),

    createSpace: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const space = await listingsService.createSpace(req.params['id']!, req.user!.id, req.body);
      res.status(201).json(space);
    }),

    getSpaces: asyncHandler(async (req: Request, res: Response) => {
      const spaces = await listingsService.getSpaces(req.params['id']!);
      res.json({ items: spaces });
    }),

    updateSpace: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const space = await listingsService.updateSpace(
        req.params['id']!,
        req.user!.id,
        req.params['spaceId']!,
        req.body
      );
      res.json(space);
    }),

    deleteSpace: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await listingsService.deleteSpace(req.params['id']!, req.user!.id, req.params['spaceId']!);
      res.json({ message: 'Space deleted' });
    }),

    requestUploadUrl: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await listingsService.requestUploadUrl(
        req.params['id']!,
        req.user!.id,
        req.body.kind,
        req.body.contentType
      );
      res.json(result);
    }),

    uploadPhoto: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const photo = await listingsService.uploadPhoto(req.params['id']!, req.user!.id, req.body);
      res.status(201).json(photo);
    }),

    getPhotos: asyncHandler(async (req: Request, res: Response) => {
      const photos = await listingsService.getPhotos(req.params['id']!);
      res.json({ items: photos });
    }),

    deletePhoto: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await listingsService.deletePhoto(req.params['id']!, req.user!.id, req.params['photoId']!);
      res.json({ message: 'Photo deleted' });
    }),

    uploadDocument: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const doc = await listingsService.uploadDocument(
        req.params['id']!,
        req.user!.id,
        req.body.kind,
        req.body.objectKey
      );
      res.status(201).json(doc);
    }),

    createAvailabilityRule: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const rule = await listingsService.createAvailabilityRule(req.params['id']!, req.user!.id, req.body);
      res.status(201).json(rule);
    }),

    getAvailabilityRules: asyncHandler(async (req: Request, res: Response) => {
      const rules = await listingsService.getAvailabilityRules(req.params['id']!);
      res.json({ items: rules });
    }),

    deleteAvailabilityRule: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await listingsService.deleteAvailabilityRule(req.params['id']!, req.user!.id, req.params['ruleId']!);
      res.json({ message: 'Availability rule deleted' });
    }),

    createAvailabilityException: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const exception = await listingsService.createAvailabilityException(req.params['id']!, req.user!.id, {
        ...req.body,
        periodStart: new Date(req.body.periodStart),
        periodEnd: new Date(req.body.periodEnd),
      });
      res.status(201).json(exception);
    }),

    getAvailabilityExceptions: asyncHandler(async (req: Request, res: Response) => {
      const exceptions = await listingsService.getAvailabilityExceptions(req.params['id']!);
      res.json({ items: exceptions });
    }),

    deleteAvailabilityException: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      await listingsService.deleteAvailabilityException(req.params['id']!, req.user!.id, req.params['exceptionId']!);
      res.json({ message: 'Availability exception deleted' });
    }),
  };
}
