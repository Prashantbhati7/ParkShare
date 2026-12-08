import { Request, Response } from 'express';
import { Container } from '../config/container';
import { asyncHandler } from '../utils/asyncHandler';

export function createSearchController(container: Container) {
  const searchService = container.getSearchFacade();

  return {
    search: asyncHandler(async (req: Request, res: Response) => {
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
  };
}
