package vn.smarttravel.trip.itinerary.service;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import vn.smarttravel.trip.itinerary.client.RoutingAdapter;
import vn.smarttravel.trip.itinerary.repository.TripStore;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static vn.smarttravel.trip.shared.web.ApiValues.map;
import static vn.smarttravel.trip.shared.web.ApiValues.number;
import static vn.smarttravel.trip.shared.web.ApiValues.require;

/** Derived adjacency only. UC14 transfer_items remain independently authoritative. */
@Service
@Transactional
public class DayTravelService {
    private static final Set<String> ALLOWED_MODES = Set.of("DRIVE", "MOTORBIKE", "WALK", "BICYCLE", "SELF_MANAGED");
    private static final int FALLBACK_RETRY_COOLDOWN_HOURS = 6;
    private static final int LAZY_RETENTION_BATCH = 10;
    private static final int LAZY_FALLBACK_BATCH = 5;

    private final TripStore store;
    private final ObjectProvider<DayTravelWorker> workerProvider;
    private final RoutingAdapter routing;
    private final int legRetentionDays;
    private final boolean fallbackRetryEnabled;

    public DayTravelService(TripStore store) {
        this(store, null, null, 0, false);
    }

    public DayTravelService(TripStore store, ObjectProvider<DayTravelWorker> workerProvider) {
        this(store, workerProvider, null, 0, false);
    }

    @Autowired
    public DayTravelService(
        TripStore store,
        ObjectProvider<DayTravelWorker> workerProvider,
        RoutingAdapter routing,
        @Value("${trip.routing.leg-retention-days:0}") int legRetentionDays,
        @Value("${trip.routing.fallback-retry-enabled:false}") boolean fallbackRetryEnabled
    ) {
        this.store = store;
        this.workerProvider = workerProvider;
        this.routing = routing;
        this.legRetentionDays = Math.max(0, legRetentionDays);
        this.fallbackRetryEnabled = fallbackRetryEnabled;
    }

    private void scheduleAfterCommit() {
        if (workerProvider == null) return;
        DayTravelWorker worker = workerProvider.getIfAvailable();
        if (worker == null) return;
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    worker.triggerAsync();
                }
            });
        } else {
            worker.triggerAsync();
        }
    }

    public void synchronizeTrip(UUID trip) {
        for (var day : store.travelDays(trip)) {
            synchronizeDay(trip, (UUID) day.get("day_id"));
        }
    }

    /** Called under the trip row lock, in the same transaction as the item mutation. */
    public void synchronizeDay(UUID trip, UUID day) {
        var items = store.travelItems(trip, day);
        var existing = store.travelLegs(trip, day);
        String defaultMode = store.tripDefaultTransportMode(trip);
        if (!ALLOWED_MODES.contains(defaultMode)) defaultMode = "MOTORBIKE";
        var retained = new HashSet<UUID>();
        boolean createdOrInvalidatedPending = false;
        for (int index = 1; index < items.size(); index++) {
            var from = items.get(index - 1);
            var to = items.get(index);
            var old = existing.stream()
                .filter(leg -> leg.get("from_item_id").equals(from.get("item_id")) && leg.get("to_item_id").equals(to.get("item_id")))
                .findFirst();
            String coordinates = coordinatesKey(from, to);
            if (old.isEmpty()) {
                UUID leg = UUID.randomUUID();
                retained.add(leg);
                String status = "SELF_MANAGED".equals(defaultMode) ? "SELF_MANAGED" : "PENDING";
                store.insertTravelLeg(leg, trip, day, from.get("item_id"), to.get("item_id"), defaultMode, status, coordinates, UUID.randomUUID());
                if (!"SELF_MANAGED".equals(defaultMode)) createdOrInvalidatedPending = true;
            } else {
                var leg = old.get();
                retained.add((UUID) leg.get("leg_id"));
                if (!coordinates.equals(leg.get("coordinates_key"))) {
                    String mode = leg.get("transport_mode").toString();
                    invalidate((UUID) leg.get("leg_id"), mode, coordinates);
                    if (!"SELF_MANAGED".equals(mode)) createdOrInvalidatedPending = true;
                }
            }
        }
        for (var leg : existing) {
            if (!retained.contains(leg.get("leg_id"))) {
                store.deleteTravelLeg(leg.get("leg_id"));
            }
        }
        if (createdOrInvalidatedPending) scheduleAfterCommit();
    }

    static String coordinatesKey(Map<String, Object> from, Map<String, Object> to) {
        return from.get("latitude") + "," + from.get("longitude") + ">" + to.get("latitude") + "," + to.get("longitude");
    }

    private void invalidate(UUID leg, String mode, String coordinates) {
        store.invalidateTravelLeg(mode, coordinates, UUID.randomUUID(), "SELF_MANAGED".equals(mode) ? "SELF_MANAGED" : "PENDING", leg);
    }

    public Map<String, Object> list(UUID trip, UUID user, UUID day) {
        var owner = store.owner(trip, user, false);
        store.requireTravelDay(trip, day);
        int resetCount = 0;
        if (legRetentionDays > 0) {
            resetCount += store.resetExpiredGeoapifyLegs(trip, day, legRetentionDays, LAZY_RETENTION_BATCH);
        }
        if (fallbackRetryEnabled && routing != null && routing.isGeoapifyActive()) {
            int remaining = routing.remainingGlobalCredits();
            if (remaining > 0) {
                resetCount += store.resetExpiredFallbackLegs(trip, day, FALLBACK_RETRY_COOLDOWN_HOURS, Math.min(LAZY_FALLBACK_BATCH, remaining));
            }
        }
        if (resetCount > 0) {
            scheduleAfterCommit();
        }
        long version = number(owner.get("version"));
        var rows = store.orderedTravelLegs(trip, day);
        return store.page(rows.stream().map(row -> response(row, version)).toList(), version);
    }

    public Map<String, Object> mode(UUID trip, UUID user, UUID day, UUID leg, String version, Map<String, Object> body) {
        var owner = store.owner(trip, user, true);
        store.expected(owner, version);
        require(body.size() == 1 && body.get("mode") instanceof String, 400, "INVALID_MODE");
        String mode = body.get("mode").toString();
        require(ALLOWED_MODES.contains(mode), 400, "INVALID_MODE");
        var row = store.requireTravelLeg(trip, day, leg);
        invalidate(leg, mode, row.get("coordinates_key").toString());
        if (!"SELF_MANAGED".equals(mode)) scheduleAfterCommit();
        long next = store.changed(trip, user, "TRAVEL_MODE_CHANGED");
        return response(store.travelLeg(leg), next);
    }

    private Map<String, Object> response(Map<String, Object> row, long version) {
        var route = store.decode(row.get("route_payload"));
        return map(
            "leg_id", row.get("leg_id"),
            "day_id", row.get("day_id"),
            "from_item_id", row.get("from_item_id"),
            "to_item_id", row.get("to_item_id"),
            "mode", row.get("transport_mode"),
            "status", row.get("status"),
            "distance_m", row.get("distance_m"),
            "duration_seconds", row.get("duration_seconds"),
            "fallback", row.get("fallback"),
            "geometry", route.get("geometry"),
            "version", version
        );
    }
}
