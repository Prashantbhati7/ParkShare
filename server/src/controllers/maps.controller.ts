import { Request, Response } from 'express';
import { Container } from '../config/container';
import { asyncHandler } from '../utils/asyncHandler';

export function createMapsController(container: Container) {
  const mapsService = container.getMapsFacade();

  return {
    geocode: asyncHandler(async (req: Request, res: Response) => {
      const coordinates = await mapsService.geocode(req.query['address'] as string);
      if (!coordinates) {
        res.status(404).json({ error: 'Address not found' });
        return;
      }
      res.json(coordinates);
    }),

    reverseGeocode: asyncHandler(async (req: Request, res: Response) => {
      const result = await mapsService.reverseGeocode(
        Number(req.query['lat']),
        Number(req.query['lng'])
      );
      if (!result) {
        res.status(404).json({ error: 'Location not found' });
        return;
      }
      res.json(result);
    }),

    autocomplete: asyncHandler(async (req: Request, res: Response) => {
      const results = await mapsService.autocomplete(
        req.query['input'] as string,
        req.query['sessionToken'] as string | undefined
      );
      res.json({ predictions: results });
    }),

    getPlaceDetails: asyncHandler(async (req: Request, res: Response) => {
      const result = await mapsService.getPlaceDetails(req.query['placeId'] as string);
      if (!result) {
        res.status(404).json({ error: 'Place not found' });
        return;
      }
      res.json(result);
    }),

    getRoute: asyncHandler(async (req: Request, res: Response) => {
      const route = await mapsService.getRoute(
        { lat: Number(req.query['fromLat']), lng: Number(req.query['fromLng']) },
        { lat: Number(req.query['toLat']), lng: Number(req.query['toLng']) }
      );
      res.json(route);
    }),
  };
}
