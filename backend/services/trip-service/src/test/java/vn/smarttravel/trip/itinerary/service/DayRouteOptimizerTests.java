package vn.smarttravel.trip.itinerary.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static vn.smarttravel.trip.shared.web.ApiValues.map;

class DayRouteOptimizerTests {
    private final ScheduleEvaluator evaluator = new ScheduleEvaluator();
    private final DayRouteOptimizer optimizer = new DayRouteOptimizer(evaluator);
    private final UUID dayId = UUID.fromString("42000000-0000-4000-8000-000000000001");
    // 2026-10-05 is Monday -> weekday=1, prevWeekday=0 (Sunday)
    private final LocalDate monday = LocalDate.of(2026, 10, 5);

    private record Score(int warnings, long durationSec, int waitMin, long distanceM) implements Comparable<Score> {
        @Override
        public int compareTo(Score o) {
            int c = Integer.compare(warnings, o.warnings);
            if (c != 0) return c;
            c = Long.compare(durationSec, o.durationSec);
            if (c != 0) return c;
            c = Integer.compare(waitMin, o.waitMin);
            if (c != 0) return c;
            return Long.compare(distanceM, o.distanceM);
        }
    }

    private Score evalViaScheduleEvaluator(
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        int[] perm,
        long[][] dist,
        long[][] dur
    ) {
        List<Map<String, Object>> ordered = new ArrayList<>(perm.length);
        for (int rank = 0; rank < perm.length; rank++) {
            var copy = new java.util.LinkedHashMap<>(items.get(perm[rank]));
            copy.put("rank", rank);
            ordered.add(copy);
        }
        List<Map<String, Object>> legs = new ArrayList<>(Math.max(0, perm.length - 1));
        for (int i = 0; i < perm.length - 1; i++) {
            int a = perm[i];
            int b = perm[i + 1];
            legs.add(map(
                "from_item_id", items.get(a).get("item_id").toString(),
                "to_item_id", items.get(b).get("item_id").toString(),
                "distance_m", dist[a][b],
                "duration_seconds", dur[a][b],
                "fallback", false
            ));
        }
        var sched = evaluator.evaluate(dayId, date, startTime, ordered, legs);
        return new Score(
            ((Number) sched.get("warning_count")).intValue(),
            sched.get("total_duration_seconds") == null ? 0L : ((Number) sched.get("total_duration_seconds")).longValue(),
            ((Number) sched.get("total_wait_minutes")).intValue(),
            sched.get("total_distance_m") == null ? 0L : ((Number) sched.get("total_distance_m")).longValue()
        );
    }

    private Score bruteForceBest(
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        long[][] dist,
        long[][] dur,
        boolean keepFirst,
        boolean keepLast
    ) {
        int n = items.size();
        boolean[] pinned = new boolean[n];
        for (int i = 0; i < n; i++) {
            pinned[i] = Boolean.TRUE.equals(items.get(i).get("locked"))
                || (keepFirst && i == 0)
                || (keepLast && i == n - 1);
        }
        Score[] best = { null };
        int[] perm = new int[n];
        boolean[] used = new boolean[n];
        permute(0, n, pinned, perm, used, () -> {
            Score sc = evalViaScheduleEvaluator(date, startTime, items, perm, dist, dur);
            if (best[0] == null || sc.compareTo(best[0]) < 0) best[0] = sc;
        });
        return best[0];
    }

    private void permute(int slot, int n, boolean[] pinned, int[] perm, boolean[] used, Runnable onLeaf) {
        if (slot == n) {
            onLeaf.run();
            return;
        }
        if (pinned[slot]) {
            perm[slot] = slot;
            permute(slot + 1, n, pinned, perm, used, onLeaf);
            return;
        }
        for (int i = 0; i < n; i++) {
            if (pinned[i] || used[i]) continue;
            used[i] = true;
            perm[slot] = i;
            permute(slot + 1, n, pinned, perm, used, onLeaf);
            used[i] = false;
        }
    }

    @SuppressWarnings("unchecked")
    private Score scoreOfSummary(Map<String, Object> summary) {
        return new Score(
            ((Number) summary.get("warning_count")).intValue(),
            summary.get("total_duration_seconds") == null ? 0L : ((Number) summary.get("total_duration_seconds")).longValue(),
            ((Number) summary.get("total_wait_minutes")).intValue(),
            summary.get("total_distance_m") == null ? 0L : ((Number) summary.get("total_distance_m")).longValue()
        );
    }

    @SuppressWarnings("unchecked")
    @Test
    void exactBranchAndBoundMatchesBruteForceOracleAcrossCraftedAndRandomScenarios() {
        Random rng = new Random(20261225L);
        List<Map<String, Object>> lunchAndOvernight = List.of(
            map(
                "item_id", UUID.randomUUID().toString(), "rank", 0, "duration_minutes", 60,
                "planned_start", "00:30", "activity_type", "STAY", "locked", false,
                "opening_hours", List.of(map("weekday", 0, "open", "21:00", "close", "02:00", "overnight", true))
            ),
            map(
                "item_id", UUID.randomUUID().toString(), "rank", 1, "duration_minutes", 60,
                "planned_start", null, "activity_type", "VISIT", "locked", false,
                "opening_hours", List.of(map("weekday", 1, "open", "09:00", "close", "12:00", "overnight", false))
            ),
            map(
                "item_id", UUID.randomUUID().toString(), "rank", 2, "duration_minutes", 60,
                "planned_start", "11:30", "activity_type", "LUNCH", "locked", true,
                "opening_hours", List.of(map("weekday", 1, "open", "10:00", "close", "15:00", "overnight", false))
            ),
            map(
                "item_id", UUID.randomUUID().toString(), "rank", 3, "duration_minutes", 60,
                "planned_start", null, "activity_type", "VISIT", "locked", false,
                "opening_hours", List.of() // HOURS_UNKNOWN must not count as warning
            ),
            map(
                "item_id", UUID.randomUUID().toString(), "rank", 4, "duration_minutes", 45,
                "planned_start", null, "activity_type", "CAFE", "locked", false,
                "opening_hours", List.of(map("weekday", 1, "open", "13:00", "close", "21:00", "overnight", false))
            ),
            map(
                "item_id", UUID.randomUUID().toString(), "rank", 5, "duration_minutes", 90,
                "planned_start", null, "activity_type", "VISIT", "locked", false,
                "opening_hours", List.of(map("weekday", 1, "open", "08:00", "close", "18:00", "overnight", false))
            )
        );
        verifyAgainstOracle(monday, "08:00", lunchAndOvernight, randomMatrix(rng, 6), randomMatrix(rng, 6), false, false);
        verifyAgainstOracle(monday, "08:00", lunchAndOvernight, randomMatrix(rng, 6), randomMatrix(rng, 6), true, true);

        // 8 randomized scenarios with 6..7 stops, mixed locks, meal windows, and opening hours
        for (int trial = 0; trial < 8; trial++) {
            int n = trial < 4 ? 6 : 7;
            boolean keepFirst = (trial % 2) == 1;
            boolean keepLast = (trial % 3) == 0;
            List<Map<String, Object>> stops = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                boolean locked = (i == 2 && trial % 2 == 0) || (i == 4 && trial == 5);
                String activity = i == 3 ? "LUNCH" : (i == 0 ? "BREAKFAST" : "VISIT");
                String planned = i == 3 ? "12:00" : (rng.nextInt(4) == 0 ? "10:00" : null);
                List<Map<String, Object>> hours = switch (rng.nextInt(4)) {
                    case 0 -> List.of();
                    case 1 -> List.of(map("weekday", 1, "open", "07:00", "close", "19:00", "overnight", false));
                    case 2 -> List.of(map("weekday", 1, "open", "08:00", "close", "12:00", "overnight", false), map("weekday", 1, "open", "13:30", "close", "20:00", "overnight", false));
                    default -> List.of(map("weekday", 2, "open", "08:00", "close", "18:00", "overnight", false));
                };
                stops.add(map(
                    "item_id", UUID.randomUUID().toString(),
                    "rank", i,
                    "duration_minutes", 30 + rng.nextInt(4) * 15,
                    "planned_start", planned,
                    "activity_type", activity,
                    "locked", locked,
                    "opening_hours", hours
                ));
            }
            long[][] dist = randomMatrix(rng, n);
            long[][] dur = new long[n][n];
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    dur[i][j] = i == j ? 0L : Math.max(60L, Math.round(dist[i][j] / 8.0));
                }
            }
            verifyAgainstOracle(monday, "08:00", stops, dist, dur, keepFirst, keepLast);
        }
    }

    @SuppressWarnings("unchecked")
    private void verifyAgainstOracle(
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        long[][] dist,
        long[][] dur,
        boolean keepFirst,
        boolean keepLast
    ) {
        Score oracle = bruteForceBest(date, startTime, items, dist, dur, keepFirst, keepLast);
        var res = optimizer.optimize(dayId, date, startTime, items, dist, dur, keepFirst, keepLast, 0);
        assertThat(res.get("algorithm")).isEqualTo("EXACT");
        Score got = scoreOfSummary((Map<String, Object>) res.get("after"));
        Score before = scoreOfSummary((Map<String, Object>) res.get("before"));
        assertThat(got).isEqualTo(oracle);
        assertThat(got.compareTo(before)).isLessThanOrEqualTo(0);

        List<String> proposed = (List<String>) res.get("proposed_item_ids");
        assertThat(proposed).hasSize(items.size());
        for (int i = 0; i < items.size(); i++) {
            boolean locked = Boolean.TRUE.equals(items.get(i).get("locked"));
            if (locked || (keepFirst && i == 0) || (keepLast && i == items.size() - 1)) {
                assertThat(proposed.get(i)).isEqualTo(items.get(i).get("item_id"));
            }
        }
        if (Boolean.FALSE.equals(res.get("improved"))) {
            assertThat(got).isEqualTo(before);
            for (int i = 0; i < items.size(); i++) {
                assertThat(proposed.get(i)).isEqualTo(items.get(i).get("item_id"));
            }
        }
    }

    @SuppressWarnings("unchecked")
    @Test
    void heuristicHandles10And20StopsWithinBudgetWithoutIncreasingWarnings() {
        Random rng = new Random(42L);
        for (int n : new int[]{10, 20}) {
            List<Map<String, Object>> stops = new ArrayList<>();
            boolean lockStop3 = n == 20; // keep movable count >= 10 (10 for n=10, 19 for n=20)
            for (int i = 0; i < n; i++) {
                stops.add(map(
                    "item_id", UUID.randomUUID().toString(),
                    "rank", i,
                    "duration_minutes", 30,
                    "planned_start", i == n / 2 ? "12:00" : null,
                    "activity_type", i == n / 2 ? "LUNCH" : "VISIT",
                    "locked", lockStop3 && i == 3,
                    "opening_hours", List.of(map("weekday", 1, "open", "07:00", "close", "22:00", "overnight", false))
                ));
            }
            long[][] dist = randomMatrix(rng, n);
            long[][] dur = new long[n][n];
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    dur[i][j] = i == j ? 0L : Math.max(60L, Math.round(dist[i][j] / 7.5));
                }
            }
            long started = System.nanoTime();
            var res = optimizer.optimize(dayId, monday, "08:00", stops, dist, dur, false, false, 200);
            long elapsedMs = (System.nanoTime() - started) / 1_000_000L;
            assertThat(res.get("algorithm")).isEqualTo("HEURISTIC");
            assertThat(res.get("credits_used")).isEqualTo(200);
            assertThat(elapsedMs).isLessThanOrEqualTo(1500L);
            Score before = scoreOfSummary((Map<String, Object>) res.get("before"));
            Score after = scoreOfSummary((Map<String, Object>) res.get("after"));
            assertThat(after.warnings()).isLessThanOrEqualTo(before.warnings());
            assertThat(after.compareTo(before)).isLessThanOrEqualTo(0);
            List<String> proposed = (List<String>) res.get("proposed_item_ids");
            assertThat(proposed).hasSize(n);
            if (lockStop3) {
                assertThat(proposed.get(3)).isEqualTo(stops.get(3).get("item_id"));
            }
        }
    }

    @Test
    void rejectsMoreThan20StopsAndKeepsSingleStopUnchanged() {
        List<Map<String, Object>> twentyOne = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            twentyOne.add(map("item_id", UUID.randomUUID().toString(), "rank", i, "duration_minutes", 30, "activity_type", "VISIT", "locked", false, "opening_hours", List.of()));
        }
        assertThatThrownBy(() -> optimizer.optimize(dayId, monday, "08:00", twentyOne, new long[21][21], new long[21][21], false, false, 0))
            .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                assertThat(e.getStatusCode().value()).isEqualTo(422);
                assertThat(e.getReason()).isEqualTo("DAY_TOO_LARGE_FOR_OPTIMIZE");
            });

        var single = optimizer.optimize(dayId, monday, "08:00", twentyOne.subList(0, 1), new long[1][1], new long[1][1], false, false, 0);
        assertThat(single).containsEntry("improved", false).containsEntry("algorithm", "EXACT");
    }

    private static long[][] randomMatrix(Random rng, int n) {
        long[][] m = new long[n][n];
        for (int i = 0; i < n; i++) {
            for (int j = 0; j < n; j++) {
                m[i][j] = i == j ? 0L : 400L + rng.nextInt(9000);
            }
        }
        return m;
    }
}
