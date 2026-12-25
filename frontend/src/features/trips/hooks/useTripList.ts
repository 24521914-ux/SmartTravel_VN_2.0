import { useCallback, useEffect, useState } from 'react';
import { ApiError, type Resource, type TravelClient } from '../../../shared/api';
import { cachedTaxonomy } from '../../places/catalogCache';
import { consumeMyTripsPrefetch } from '../tripPrefetch';
import {
  PENDING_TRIP_TEMPLATE_KEY,
  TRIP_SUGGESTION_TEMPLATES,
  type TripSuggestionTemplate,
} from '../TripSuggestionsSection';
import { addDaysIso, todayInVietnam } from '../tripDateUtils';

export interface TripCreatePayload {
  name: string;
  start_date: string;
  end_date: string;
  budget: number | null;
  currency: 'VND';
  default_transport_mode?: 'MOTORBIKE' | 'DRIVE' | 'BICYCLE' | 'WALK' | 'SELF_MANAGED';
  initialDestination?: string;
}

export interface TemplateDraft {
  name: string;
  start_date: string;
  end_date: string;
  initialDestination?: string;
}

function normalizeSearchText(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function matchDestinationId(
  template: TripSuggestionTemplate,
  destinations: Resource[],
): string | undefined {
  for (const rawKw of template.matchKeywords) {
    const kw = normalizeSearchText(rawKw);
    const found = destinations.find(row => {
      const hay = [row.name, row.name_vi, row.name_en].map(normalizeSearchText).join(' ');
      return hay.includes(kw);
    });
    if (found) return String(found.destination_id ?? found.id ?? '');
  }
  return undefined;
}

export function buildTemplateDraft(
  template: TripSuggestionTemplate,
  destinations: Resource[],
  locale: 'vi' | 'en',
): TemplateDraft {
  const start_date = todayInVietnam();
  const end_date = addDaysIso(start_date, Math.max(0, template.daysCount - 1));
  return {
    name: locale === 'en' ? template.titleEn : template.titleVi,
    start_date,
    end_date,
    initialDestination: matchDestinationId(template, destinations),
  };
}

export function useTripList(travel: TravelClient, locale: 'vi' | 'en') {
  const [trips, setTrips] = useState<Resource[]>([]);
  const [destinations, setDestinations] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingTemplate, setPendingTemplate] = useState<TripSuggestionTemplate | null>(null);

  const load = useCallback(async (forceFresh = false) => {
    setLoading(true);
    setError('');
    try {
      const [tripsPage, dests] = await Promise.all([
        forceFresh ? travel.readAll('trip', '/me/trips') : consumeMyTripsPrefetch(travel),
        cachedTaxonomy(travel, 'destinations').catch(() => [] as Resource[]),
      ]);
      setTrips(tripsPage.items);
      setDestinations(dests);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : locale === 'en'
            ? 'Could not load your trips. Please try again.'
            : 'Chưa tải được danh sách chuyến đi. Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [travel, locale]);

  useEffect(() => {
    void load(false);
  }, [load]);

  // Pick up guest template intent saved in sessionStorage before sign-in
  useEffect(() => {
    try {
      const id = sessionStorage.getItem(PENDING_TRIP_TEMPLATE_KEY);
      if (!id) return;
      const found = TRIP_SUGGESTION_TEMPLATES.find(t => t.id === id) ?? null;
      if (found) {
        setPendingTemplate(found);
        sessionStorage.removeItem(PENDING_TRIP_TEMPLATE_KEY);
      }
    } catch {
      // Ignore restricted storage errors
    }
  }, []);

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
        // Trip was created; destination attachment failure is non-fatal and editable inside Overview.
      }
    }
    setTrips(prev => [created, ...prev]);
    return created;
  }, [travel]);

  return {
    trips,
    destinations,
    loading,
    error,
    reload: () => load(true),
    createTrip,
    pendingTemplate,
    clearPendingTemplate,
  };
}
