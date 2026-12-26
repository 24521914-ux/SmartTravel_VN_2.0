import { useCallback, useEffect, useState } from 'react';
import { ApiError, type Resource, type TravelClient } from '../../../shared/api';
import { cachedTaxonomy } from '../../places/catalogCache';
import { consumeMyTripsPrefetch } from '../tripPrefetch';
import {
  PENDING_TRIP_TEMPLATE_KEY,
  TRIP_SUGGESTION_TEMPLATES,
  type TemplateStopSpec,
  type TripSuggestionTemplate,
} from '../TripSuggestionsSection';
import { addDaysIso } from '../tripDateUtils';

const MAX_TEMPLATE_MATCH_METERS = 300;

export interface TripCreatePayload {
  name: string;
  start_date: string;
  end_date: string;
  budget: number | null;
  currency: 'VND';
  default_transport_mode?: 'MOTORBIKE' | 'DRIVE' | 'BICYCLE' | 'WALK' | 'SELF_MANAGED';
  initialDestination?: string;
}

export interface TemplateCreateOutcome {
  trip: Resource;
  totalRequested: number;
  addedCount: number;
  skippedNames: string[];
}

export function normalizeTemplateText(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function matchCatalogPlaceForStop(stop: TemplateStopSpec, places: Resource[]): Resource | null {
  const targetNames = new Set(
    [normalizeTemplateText(stop.name_vi), normalizeTemplateText(stop.name_en)].filter(Boolean),
  );
  let best: { place: Resource; distanceM: number } | null = null;
  for (const place of places) {
    const lat = Number(place.latitude);
    const lon = Number(place.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const names = [place.name_vi, place.name, place.name_en]
      .map(normalizeTemplateText)
      .filter(Boolean);
    if (!names.some(n => targetNames.has(n))) continue;
    const dist = haversineMeters(stop.latitude, stop.longitude, lat, lon);
    if (dist <= MAX_TEMPLATE_MATCH_METERS && (!best || dist < best.distanceM)) {
      best = { place, distanceM: dist };
    }
  }
  return best?.place ?? null;
}

export function matchDestinationId(
  template: TripSuggestionTemplate,
  destinations: Resource[],
): string | undefined {
  for (const rawKw of template.matchKeywords) {
    const kw = normalizeTemplateText(rawKw);
    const found = destinations.find(row => {
      const hay = [row.name, row.name_vi, row.name_en].map(normalizeTemplateText).join(' ');
      return hay.includes(kw);
    });
    if (found) return String(found.destination_id ?? found.id ?? '');
  }
  return undefined;
}

export function useTripList(travel: TravelClient, locale: 'vi' | 'en') {
  const [trips, setTrips] = useState<Resource[]>([]);
  const [destinations, setDestinations] = useState<Resource[]>([]);
  const [catalogPlaces, setCatalogPlaces] = useState<Resource[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingTemplate, setPendingTemplate] = useState<TripSuggestionTemplate | null>(null);

  const load = useCallback(async (forceFresh = false) => {
    setLoading(true);
    setError('');
    try {
      const [tripsPage, dests, placesPage] = await Promise.all([
        forceFresh ? travel.readAll('trip', '/me/trips') : consumeMyTripsPrefetch(travel),
        cachedTaxonomy(travel, 'destinations').catch(() => [] as Resource[]),
        travel.readAll('catalog', '/places').catch(() => ({ items: [] as Resource[], next_cursor: null })),
      ]);
      setTrips(tripsPage.items);
      setDestinations(dests);
      setCatalogPlaces(placesPage.items);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : locale === 'en'
            ? 'Could not load your trips. Please try again.'
            : 'Chưa tải được danh sách chuyến đi. Vui lòng thử lại.',
      );
    } finally {
      setCatalogLoaded(true);
      setLoading(false);
    }
  }, [travel, locale]);

  useEffect(() => {
    void load(false);
  }, [load]);

  // Wait until catalog places & destinations finish loading before consuming & clearing pending template intent.
  useEffect(() => {
    if (!catalogLoaded) return;
    try {
      const id = sessionStorage.getItem(PENDING_TRIP_TEMPLATE_KEY);
      if (!id) return;
      const found = TRIP_SUGGESTION_TEMPLATES.find(t => t.id === id) ?? null;
      sessionStorage.removeItem(PENDING_TRIP_TEMPLATE_KEY);
      if (found) setPendingTemplate(found);
    } catch {
      // Ignore restricted storage errors
    }
  }, [catalogLoaded]);

  const clearPendingTemplate = useCallback(() => setPendingTemplate(null), []);

  const createTrip = useCallback(async (payload: TripCreatePayload): Promise<Resource> => {
    const { initialDestination, budget, ...rest } = payload;
    const body: Resource = {
      ...rest,
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      ...(budget !== null && Number.isFinite(budget) ? { budget } : {}),
    };
    const created = await travel.mutate<Resource>('trip', '/me/trips', body, 'POST');
    const createdId = String(created.trip_id ?? created.id ?? '');
    if (createdId && initialDestination) {
      try {
        await travel.mutate(
          'trip',
          `/trips/${createdId}/destinations`,
          {
            destination_id: initialDestination,
            start_date: body.start_date,
            end_date: body.end_date,
          },
          'POST',
          Number(created.version ?? 1),
        );
      } catch {
        // Trip was created; destination attachment failure is non-fatal and editable inside Settings.
      }
    }
    setTrips(prev => [created, ...prev]);
    return created;
  }, [travel]);

  const createTripFromTemplate = useCallback(
    async (
      template: TripSuggestionTemplate,
      startDate: string,
      idempotencyKey: string,
    ): Promise<TemplateCreateOutcome> => {
      const endDate = addDaysIso(startDate, Math.max(0, template.days.length - 1));
      const clientSkipped: string[] = [];
      let totalRequested = 0;
      let clientMatchedCount = 0;

      const daysPayload = template.days.map((day, dayIndex) => {
        const items: Resource[] = [];
        for (const stop of day.stops) {
          totalRequested += 1;
          const matched = matchCatalogPlaceForStop(stop, catalogPlaces);
          const displayName = locale === 'en' ? stop.name_en : stop.name_vi;
          if (!matched) {
            clientSkipped.push(displayName);
            continue;
          }
          const placeId = String(matched.place_id ?? matched.id ?? '');
          if (!placeId) {
            clientSkipped.push(displayName);
            continue;
          }
          clientMatchedCount += 1;
          items.push({
            place_id: placeId,
            duration_minutes: stop.duration_minutes,
            planned_start: stop.planned_start,
            activity_type: stop.activity_type,
            note: displayName,
          });
        }
        return {
          day_offset: dayIndex,
          start_time: day.startTime || '08:00',
          items,
        };
      });

      const body: Resource = {
        name: locale === 'en' ? template.titleEn : template.titleVi,
        start_date: startDate,
        end_date: endDate,
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        default_transport_mode: 'MOTORBIKE',
        days: daysPayload,
      };

      const created = await travel.mutate<Resource>(
        'trip',
        '/me/trips',
        body,
        'POST',
        undefined,
        idempotencyKey,
      );

      const createdId = String(created.trip_id ?? created.id ?? '');
      const initialDestination = matchDestinationId(template, destinations);
      if (createdId && initialDestination) {
        try {
          await travel.mutate(
            'trip',
            `/trips/${createdId}/destinations`,
            {
              destination_id: initialDestination,
              start_date: startDate,
              end_date: endDate,
            },
            'POST',
            Number(created.version ?? 1),
          );
        } catch {
          // Non-fatal destination attachment.
        }
      }

      const rawServerSkipped = Array.isArray(created.skipped_places)
        ? (created.skipped_places as Array<{ place_id?: string; name?: string }>)
        : [];
      const serverSkippedNames = rawServerSkipped.map(s => String(s.name || s.place_id || '')).filter(Boolean);
      const addedCount =
        typeof created.added_count === 'number'
          ? created.added_count
          : Math.max(0, clientMatchedCount - rawServerSkipped.length);

      setTrips(prev => [created, ...prev]);
      return {
        trip: created,
        totalRequested,
        addedCount,
        skippedNames: [...clientSkipped, ...serverSkippedNames],
      };
    },
    [travel, catalogPlaces, destinations, locale],
  );

  return {
    trips,
    destinations,
    catalogPlaces,
    catalogLoaded,
    loading,
    error,
    reload: () => load(true),
    createTrip,
    createTripFromTemplate,
    pendingTemplate,
    clearPendingTemplate,
  };
}
