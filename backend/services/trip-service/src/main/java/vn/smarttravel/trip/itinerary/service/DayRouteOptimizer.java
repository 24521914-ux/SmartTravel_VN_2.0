package vn.smarttravel.trip.itinerary.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static vn.smarttravel.trip.shared.web.ApiValues.map;

/** Pure single-day route optimization (exact B&B <= 9 movable stops, heuristic 10..20). Zero DB/SQL/HTTP. */
public class DayRouteOptimizer {
    public static final int MAX_STOPS = 20;
    public static final int EXACT_MOVABLE_LIMIT = 9;
    public static final long DEFAULT_BUDGET_MS = 1000L;
    private static final int MINUTES_PER_DAY = 1440;
    private static final Map<String, int[]> MEAL_WINDOWS = Map.of(
        "BREAKFAST", new int[]{360, 600},
        "LUNCH", new int[]{660, 840},
        "DINNER", new int[]{1020, 1260}
    );

    private final ScheduleEvaluator evaluator;

    public DayRouteOptimizer() {
        this(new ScheduleEvaluator());
    }

    public DayRouteOptimizer(ScheduleEvaluator evaluator) {
        this.evaluator = evaluator;
    }

    public Map<String, Object> optimize(
        UUID dayId,
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        long[][] distanceM,
        long[][] durationSeconds,
        boolean keepFirst,
        boolean keepLast,
        int creditsUsed
    ) {
        return optimize(dayId, date, startTime, items, distanceM, durationSeconds, keepFirst, keepLast, creditsUsed, DEFAULT_BUDGET_MS);
    }

    public Map<String, Object> optimize(
        UUID dayId,
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        long[][] distanceM,
        long[][] durationSeconds,
        boolean keepFirst,
        boolean keepLast,
        int creditsUsed,
        long budgetMs
    ) {
        int n = items.size();
        if (n > MAX_STOPS) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "DAY_TOO_LARGE_FOR_OPTIMIZE");
        }
        String normalizedStart = normalizeTime(startTime, "08:00");
        int[] baselineOrder = identityOrder(n);
        Map<String, Object> baselineSchedule = evaluateWithOrder(dayId, date, normalizedStart, items, baselineOrder, distanceM, durationSeconds);

        if (n <= 1) {
            return buildResult(false, "EXACT", baselineSchedule, baselineSchedule, items, baselineOrder, creditsUsed);
        }

        Problem problem = Problem.from(date, normalizedStart, items, distanceM, durationSeconds, keepFirst, keepLast);
        Score baselineScore = problem.evaluateFull(baselineOrder);

        if (problem.movableSlots.length <= 1) {
            return buildResult(false, "EXACT", baselineSchedule, baselineSchedule, items, baselineOrder, creditsUsed);
        }

        String algorithm;
        int[] bestOrder = baselineOrder.clone();
        Score bestScore = baselineScore;

        if (problem.movableSlots.length <= EXACT_MOVABLE_LIMIT) {
            algorithm = "EXACT";
            SolverState state = new SolverState(bestOrder, bestScore);
            // Seed with fast local search for a tight initial upper bound without losing exactness.
            int[] seed = runHeuristic(problem, baselineOrder, System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(100));
            Score seedScore = problem.evaluateFull(seed);
            if (seedScore.compareTo(state.bestScore) < 0) {
                state.bestScore = seedScore;
                state.bestOrder = seed;
            }
            branchAndBound(problem, 0, new int[n], new boolean[n], -1, 0, 0L, 0, 0L, state);
            bestOrder = state.bestOrder;
            bestScore = state.bestScore;
        } else {
            algorithm = "HEURISTIC";
            long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(Math.max(1L, budgetMs));
            int[] candidate = runHeuristic(problem, baselineOrder, deadline);
            Score candidateScore = problem.evaluateFull(candidate);
            if (candidateScore.compareTo(bestScore) < 0) {
                bestOrder = candidate;
                bestScore = candidateScore;
            }
        }

        boolean improved = bestScore.compareTo(baselineScore) < 0;
        if (!improved) {
            bestOrder = baselineOrder;
        }
        Map<String, Object> afterSchedule = improved
            ? evaluateWithOrder(dayId, date, normalizedStart, items, bestOrder, distanceM, durationSeconds)
            : baselineSchedule;
        return buildResult(improved, algorithm, baselineSchedule, afterSchedule, items, bestOrder, creditsUsed);
    }

    private void branchAndBound(
        Problem p,
        int slot,
        int[] order,
        boolean[] used,
        int prevEnd,
        int warnings,
        long durationSec,
        int waitMin,
        long distanceM,
        SolverState state
    ) {
        int n = p.n;
        if (slot == n) {
            Score score = new Score(warnings, durationSec, waitMin, distanceM);
            if (score.compareTo(state.bestScore) < 0) {
                state.bestScore = score;
                state.bestOrder = order.clone();
            }
            return;
        }

        int fixed = p.fixedSlot[slot];
        if (fixed >= 0) {
            tryPlace(p, slot, fixed, order, used, prevEnd, warnings, durationSec, waitMin, distanceM, state);
            return;
        }

        for (int i = 0; i < p.movableItems.length; i++) {
            int item = p.movableItems[i];
            if (used[item]) continue;
            used[item] = true;
            tryPlace(p, slot, item, order, used, prevEnd, warnings, durationSec, waitMin, distanceM, state);
            used[item] = false;
        }
    }

    private void tryPlace(
        Problem p,
        int slot,
        int item,
        int[] order,
        boolean[] used,
        int prevEnd,
        int warnings,
        long durationSec,
        int waitMin,
        long distanceM,
        SolverState state
    ) {
        int nextWarnings = warnings;
        long nextDuration = durationSec;
        int nextWait = waitMin;
        long nextDistance = distanceM;
        int estArrival;
        int planned = p.plannedMin[item];

        if (slot == 0) {
            if (planned >= 0) {
                estArrival = planned;
                nextWait += Math.max(0, planned - p.dayStartMin);
            } else {
                estArrival = p.dayStartMin;
            }
        } else {
            int prevItem = order[slot - 1];
            long legDur = p.durationSeconds[prevItem][item];
            long legDist = p.distanceM[prevItem][item];
            int travelMin = (int) Math.round(legDur / 60.0);
            nextDuration += legDur;
            nextDistance += legDist;
            if (planned >= 0) {
                int earliest = prevEnd + travelMin;
                if (earliest > planned) {
                    nextWarnings += 1;
                    estArrival = earliest;
                } else {
                    nextWait += planned - earliest;
                    estArrival = planned;
                }
            } else {
                estArrival = prevEnd + travelMin;
            }
        }

        int estEnd = estArrival + p.durationMin[item];
        nextWarnings += p.itemTimingWarnings(item, estArrival, estEnd);

        // Admissible lower-bound pruning (never discards a strictly better valid solution).
        int lbWarnings = nextWarnings + p.guaranteedRemainingWarnings(slot + 1, used);
        if (lbWarnings > state.bestScore.warningCount) return;
        if (lbWarnings == state.bestScore.warningCount) {
            long lbDuration = nextDuration + p.minRemainingDuration(slot + 1, used);
            if (lbDuration > state.bestScore.totalDurationSeconds) return;
            if (lbDuration == state.bestScore.totalDurationSeconds) {
                if (nextWait > state.bestScore.totalWaitMinutes) return;
                if (nextWait == state.bestScore.totalWaitMinutes) {
                    long lbDistance = nextDistance + p.minRemainingDistance(slot + 1, used);
                    if (lbDistance >= state.bestScore.totalDistanceM) return;
                }
            }
        }

        order[slot] = item;
        branchAndBound(p, slot + 1, order, used, estEnd, nextWarnings, nextDuration, nextWait, nextDistance, state);
    }

    private int[] runHeuristic(Problem p, int[] baselineOrder, long deadlineNanos) {
        int[] bestOrder = baselineOrder.clone();
        Score bestScore = p.evaluateFull(bestOrder);

        int[] inserted = bestInsertion(p, p.movableItems, deadlineNanos);
        Score insertedScore = p.evaluateFull(inserted);
        if (insertedScore.compareTo(bestScore) < 0) {
            bestOrder = inserted;
            bestScore = insertedScore;
        }

        // Second seed: movable items sorted by planned_start ascending (unplanned last, tie by original index).
        if (System.nanoTime() < deadlineNanos) {
            Integer[] byPlanned = Arrays.stream(p.movableItems).boxed().toArray(Integer[]::new);
            Arrays.sort(byPlanned, (a, b) -> {
                int pa = p.plannedMin[a] >= 0 ? p.plannedMin[a] : Integer.MAX_VALUE;
                int pb = p.plannedMin[b] >= 0 ? p.plannedMin[b] : Integer.MAX_VALUE;
                int cmp = Integer.compare(pa, pb);
                return cmp != 0 ? cmp : Integer.compare(a, b);
            });
            int[] seeded = p.assemble(Arrays.stream(byPlanned).mapToInt(Integer::intValue).toArray());
            Score seededScore = p.evaluateFull(seeded);
            if (seededScore.compareTo(bestScore) < 0) {
                bestOrder = seeded;
                bestScore = seededScore;
            }
        }

        int m = p.movableSlots.length;
        int[] seq = new int[m];
        for (int i = 0; i < m; i++) {
            seq[i] = bestOrder[p.movableSlots[i]];
        }

        boolean improved = true;
        while (improved && System.nanoTime() < deadlineNanos) {
            improved = false;

            // 1. Pairwise swap of movable positions
            for (int i = 0; i < m - 1 && System.nanoTime() < deadlineNanos; i++) {
                for (int j = i + 1; j < m && System.nanoTime() < deadlineNanos; j++) {
                    swap(seq, i, j);
                    int[] cand = p.assemble(seq);
                    Score sc = p.evaluateFull(cand);
                    if (sc.compareTo(bestScore) < 0) {
                        bestScore = sc;
                        bestOrder = cand;
                        improved = true;
                    } else {
                        swap(seq, i, j);
                    }
                }
            }

            // 2. 2-opt reversal over movable positions
            for (int i = 0; i < m - 1 && System.nanoTime() < deadlineNanos; i++) {
                for (int j = i + 1; j < m && System.nanoTime() < deadlineNanos; j++) {
                    reverse(seq, i, j);
                    int[] cand = p.assemble(seq);
                    Score sc = p.evaluateFull(cand);
                    if (sc.compareTo(bestScore) < 0) {
                        bestScore = sc;
                        bestOrder = cand;
                        improved = true;
                    } else {
                        reverse(seq, i, j);
                    }
                }
            }

            // 3. Or-opt relocation of length 1 and 2 segments over movable positions
            for (int len = 1; len <= 2 && System.nanoTime() < deadlineNanos; len++) {
                for (int i = 0; i + len <= m && System.nanoTime() < deadlineNanos; i++) {
                    for (int target = 0; target <= m - len && System.nanoTime() < deadlineNanos; target++) {
                        if (target == i) continue;
                        int[] moved = relocate(seq, i, len, target);
                        int[] cand = p.assemble(moved);
                        Score sc = p.evaluateFull(cand);
                        if (sc.compareTo(bestScore) < 0) {
                            seq = moved;
                            bestScore = sc;
                            bestOrder = cand;
                            improved = true;
                            break;
                        }
                    }
                }
            }
        }
        return bestOrder;
    }

    private int[] bestInsertion(Problem p, int[] movableItems, long deadlineNanos) {
        int m = movableItems.length;
        // Order movable items with constrained (planned_start / opening hours) placed first.
        Integer[] orderToInsert = Arrays.stream(movableItems).boxed().toArray(Integer[]::new);
        Arrays.sort(orderToInsert, (a, b) -> {
            int ca = (p.plannedMin[a] >= 0 ? 2 : 0) + (p.hasAnyHours[a] ? 1 : 0);
            int cb = (p.plannedMin[b] >= 0 ? 2 : 0) + (p.hasAnyHours[b] ? 1 : 0);
            int cmp = Integer.compare(cb, ca);
            if (cmp != 0) return cmp;
            int pa = p.plannedMin[a] >= 0 ? p.plannedMin[a] : Integer.MAX_VALUE;
            int pb = p.plannedMin[b] >= 0 ? p.plannedMin[b] : Integer.MAX_VALUE;
            cmp = Integer.compare(pa, pb);
            return cmp != 0 ? cmp : Integer.compare(a, b);
        });

        List<Integer> placed = new ArrayList<>(m);
        for (int item : orderToInsert) {
            if (placed.isEmpty() || System.nanoTime() >= deadlineNanos) {
                placed.add(item);
                continue;
            }
            int bestPos = placed.size();
            Score bestScore = null;
            for (int pos = 0; pos <= placed.size(); pos++) {
                placed.add(pos, item);
                Score sc = p.evaluatePartialMovables(placed);
                if (bestScore == null || sc.compareTo(bestScore) < 0) {
                    bestScore = sc;
                    bestPos = pos;
                }
                placed.remove(pos);
            }
            placed.add(bestPos, item);
        }
        return p.assemble(placed.stream().mapToInt(Integer::intValue).toArray());
    }

    private Map<String, Object> evaluateWithOrder(
        UUID dayId,
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        int[] order,
        long[][] distanceM,
        long[][] durationSeconds
    ) {
        List<Map<String, Object>> orderedItems = new ArrayList<>(order.length);
        for (int rank = 0; rank < order.length; rank++) {
            var copy = new java.util.LinkedHashMap<>(items.get(order[rank]));
            copy.put("rank", rank);
            orderedItems.add(copy);
        }
        List<Map<String, Object>> legs = new ArrayList<>(Math.max(0, order.length - 1));
        for (int i = 0; i < order.length - 1; i++) {
            int from = order[i];
            int to = order[i + 1];
            legs.add(map(
                "from_item_id", items.get(from).get("item_id").toString(),
                "to_item_id", items.get(to).get("item_id").toString(),
                "distance_m", distanceM[from][to],
                "duration_seconds", durationSeconds[from][to],
                "fallback", false
            ));
        }
        return evaluator.evaluate(dayId, date, startTime, orderedItems, legs);
    }

    private static Map<String, Object> buildResult(
        boolean improved,
        String algorithm,
        Map<String, Object> beforeSchedule,
        Map<String, Object> afterSchedule,
        List<Map<String, Object>> items,
        int[] bestOrder,
        int creditsUsed
    ) {
        List<String> proposedIds = new ArrayList<>(bestOrder.length);
        for (int idx : bestOrder) {
            proposedIds.add(items.get(idx).get("item_id").toString());
        }
        return map(
            "improved", improved,
            "algorithm", algorithm,
            "before", summaryMetrics(beforeSchedule),
            "after", summaryMetrics(afterSchedule),
            "proposed_item_ids", proposedIds,
            "proposed_schedule", afterSchedule,
            "credits_used", creditsUsed
        );
    }

    private static Map<String, Object> summaryMetrics(Map<String, Object> schedule) {
        return map(
            "total_distance_m", schedule.get("total_distance_m"),
            "total_duration_seconds", schedule.get("total_duration_seconds"),
            "total_wait_minutes", schedule.get("total_wait_minutes"),
            "warning_count", schedule.get("warning_count")
        );
    }

    private static int[] identityOrder(int n) {
        int[] out = new int[n];
        for (int i = 0; i < n; i++) out[i] = i;
        return out;
    }

    private static void swap(int[] arr, int i, int j) {
        int tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }

    private static void reverse(int[] arr, int from, int to) {
        while (from < to) {
            swap(arr, from++, to--);
        }
    }

    private static int[] relocate(int[] arr, int start, int len, int target) {
        int n = arr.length;
        int[] without = new int[n - len];
        int w = 0;
        for (int i = 0; i < n; i++) {
            if (i < start || i >= start + len) without[w++] = arr[i];
        }
        int[] out = new int[n];
        int idx = 0;
        for (int i = 0; i < target; i++) out[idx++] = without[i];
        for (int i = start; i < start + len; i++) out[idx++] = arr[i];
        for (int i = target; i < without.length; i++) out[idx++] = without[i];
        return out;
    }

    private static String normalizeTime(String raw, String fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        String trimmed = raw.trim();
        return trimmed.length() >= 5 ? trimmed.substring(0, 5) : fallback;
    }

    private static int parseMinutes(String hhmm, int fallback) {
        try {
            String[] parts = hhmm.trim().split(":");
            if (parts.length < 2) return fallback;
            int h = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]);
            if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
            return h * 60 + m;
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static int asInt(Object value, int fallback) {
        if (value == null) return fallback;
        if (value instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(value.toString());
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static Integer asIntOrNull(Object value) {
        if (value == null) return null;
        if (value instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(value.toString());
        } catch (Exception ignored) {
            return null;
        }
    }

    private static List<int[]> openIntervalsForDay(Object openingHours, int weekday, int prevWeekday) {
        List<int[]> intervals = new ArrayList<>();
        if (!(openingHours instanceof List<?> list)) return intervals;
        for (Object entry : list) {
            if (!(entry instanceof Map<?, ?> shift)) continue;
            Integer w = asIntOrNull(shift.get("weekday"));
            String openStr = Objects.toString(shift.get("open"), null);
            String closeStr = Objects.toString(shift.get("close"), null);
            if (w == null || openStr == null || closeStr == null) continue;
            int openMin = parseMinutes(openStr, -1);
            int closeMin = parseMinutes(closeStr, -1);
            if (openMin < 0 || closeMin < 0) continue;
            boolean overnight = Boolean.TRUE.equals(shift.get("overnight")) || closeMin <= openMin;
            if (w == weekday) {
                intervals.add(overnight ? new int[]{openMin, closeMin + MINUTES_PER_DAY} : new int[]{openMin, closeMin});
            } else if (w == prevWeekday && overnight && closeMin > 0) {
                intervals.add(new int[]{0, closeMin});
            }
        }
        intervals.sort(Comparator.comparingInt(a -> a[0]));
        if (intervals.isEmpty()) return intervals;
        List<int[]> merged = new ArrayList<>();
        int[] current = new int[]{intervals.getFirst()[0], intervals.getFirst()[1]};
        for (int i = 1; i < intervals.size(); i++) {
            int[] next = intervals.get(i);
            if (next[0] <= current[1]) {
                current[1] = Math.max(current[1], next[1]);
            } else {
                merged.add(current);
                current = new int[]{next[0], next[1]};
            }
        }
        merged.add(current);
        return merged;
    }

    private record Score(int warningCount, long totalDurationSeconds, int totalWaitMinutes, long totalDistanceM)
        implements Comparable<Score> {
        @Override
        public int compareTo(Score o) {
            int c = Integer.compare(warningCount, o.warningCount);
            if (c != 0) return c;
            c = Long.compare(totalDurationSeconds, o.totalDurationSeconds);
            if (c != 0) return c;
            c = Integer.compare(totalWaitMinutes, o.totalWaitMinutes);
            if (c != 0) return c;
            return Long.compare(totalDistanceM, o.totalDistanceM);
        }
    }

    private static final class SolverState {
        int[] bestOrder;
        Score bestScore;

        SolverState(int[] bestOrder, Score bestScore) {
            this.bestOrder = bestOrder;
            this.bestScore = bestScore;
        }
    }

    private static final class Problem {
        final int n;
        final int dayStartMin;
        final int[] durationMin;
        final int[] plannedMin;
        final boolean[] hasAnyHours;
        final int[][][] intervals;
        final int[] mealStart;
        final int[] mealEnd;
        final int[] guaranteedItemWarning;
        final long[][] distanceM;
        final long[][] durationSeconds;
        final long[] minIncomingDuration;
        final long[] minIncomingDistance;
        final int[] fixedSlot;
        final int[] movableSlots;
        final int[] movableItems;

        private Problem(
            int n,
            int dayStartMin,
            int[] durationMin,
            int[] plannedMin,
            boolean[] hasAnyHours,
            int[][][] intervals,
            int[] mealStart,
            int[] mealEnd,
            int[] guaranteedItemWarning,
            long[][] distanceM,
            long[][] durationSeconds,
            long[] minIncomingDuration,
            long[] minIncomingDistance,
            int[] fixedSlot,
            int[] movableSlots,
            int[] movableItems
        ) {
            this.n = n;
            this.dayStartMin = dayStartMin;
            this.durationMin = durationMin;
            this.plannedMin = plannedMin;
            this.hasAnyHours = hasAnyHours;
            this.intervals = intervals;
            this.mealStart = mealStart;
            this.mealEnd = mealEnd;
            this.guaranteedItemWarning = guaranteedItemWarning;
            this.distanceM = distanceM;
            this.durationSeconds = durationSeconds;
            this.minIncomingDuration = minIncomingDuration;
            this.minIncomingDistance = minIncomingDistance;
            this.fixedSlot = fixedSlot;
            this.movableSlots = movableSlots;
            this.movableItems = movableItems;
        }

        static Problem from(
            LocalDate date,
            String startTime,
            List<Map<String, Object>> items,
            long[][] distanceM,
            long[][] durationSeconds,
            boolean keepFirst,
            boolean keepLast
        ) {
            int n = items.size();
            int dayStartMin = parseMinutes(startTime, 480);
            int weekday = date.getDayOfWeek().getValue() % 7;
            int prevWeekday = (weekday + 6) % 7;

            int[] durationMin = new int[n];
            int[] plannedMin = new int[n];
            boolean[] hasAnyHours = new boolean[n];
            int[][][] intervals = new int[n][][];
            int[] mealStart = new int[n];
            int[] mealEnd = new int[n];
            int[] guaranteedItemWarning = new int[n];
            long[] minIncomingDuration = new long[n];
            long[] minIncomingDistance = new long[n];
            int[] fixedSlot = new int[n];
            Arrays.fill(fixedSlot, -1);

            List<Integer> movSlots = new ArrayList<>();
            List<Integer> movItems = new ArrayList<>();

            for (int i = 0; i < n; i++) {
                var item = items.get(i);
                durationMin[i] = Math.max(0, asInt(item.get("duration_minutes") != null ? item.get("duration_minutes") : item.get("duration_min"), 0));
                String planned = normalizeTime(Objects.toString(item.get("planned_start"), null), null);
                int pm = planned == null ? -1 : parseMinutes(planned, -1);
                plannedMin[i] = pm;

                Object rawHours = item.get("opening_hours");
                hasAnyHours[i] = rawHours instanceof List<?> list && !list.isEmpty();
                List<int[]> merged = openIntervalsForDay(rawHours, weekday, prevWeekday);
                intervals[i] = merged.toArray(new int[0][]);

                String activity = Objects.toString(item.get("activity_type"), "VISIT").toUpperCase(Locale.ROOT);
                int[] mw = MEAL_WINDOWS.get(activity);
                mealStart[i] = mw == null ? -1 : mw[0];
                mealEnd[i] = mw == null ? -1 : mw[1];

                int guaranteed = 0;
                if (hasAnyHours[i] && intervals[i].length == 0) {
                    guaranteed += 1;
                }
                // Arrival is always >= planned_start when planned_start is set, so end > mealEnd is guaranteed.
                if (mealStart[i] >= 0 && pm >= 0 && pm + durationMin[i] > mealEnd[i]) {
                    guaranteed += 1;
                }
                guaranteedItemWarning[i] = guaranteed;

                long minDur = Long.MAX_VALUE;
                long minDist = Long.MAX_VALUE;
                for (int j = 0; j < n; j++) {
                    if (j == i) continue;
                    minDur = Math.min(minDur, durationSeconds[j][i]);
                    minDist = Math.min(minDist, distanceM[j][i]);
                }
                minIncomingDuration[i] = minDur == Long.MAX_VALUE ? 0L : minDur;
                minIncomingDistance[i] = minDist == Long.MAX_VALUE ? 0L : minDist;

                boolean locked = Boolean.TRUE.equals(item.get("locked"));
                if (locked || (keepFirst && i == 0) || (keepLast && i == n - 1)) {
                    fixedSlot[i] = i;
                } else {
                    movSlots.add(i);
                    movItems.add(i);
                }
            }

            return new Problem(
                n,
                dayStartMin,
                durationMin,
                plannedMin,
                hasAnyHours,
                intervals,
                mealStart,
                mealEnd,
                guaranteedItemWarning,
                distanceM,
                durationSeconds,
                minIncomingDuration,
                minIncomingDistance,
                fixedSlot,
                movSlots.stream().mapToInt(Integer::intValue).toArray(),
                movItems.stream().mapToInt(Integer::intValue).toArray()
            );
        }

        int itemTimingWarnings(int item, int estArrival, int estEnd) {
            int count = 0;
            if (hasAnyHours[item]) {
                int[][] itemIntervals = intervals[item];
                if (itemIntervals.length == 0) {
                    count += 1;
                } else {
                    boolean covered = false;
                    for (int[] iv : itemIntervals) {
                        if (estArrival >= iv[0] && estEnd <= iv[1]) {
                            covered = true;
                            break;
                        }
                    }
                    if (!covered) count += 1;
                }
            }
            if (mealStart[item] >= 0 && (estArrival < mealStart[item] || estEnd > mealEnd[item])) {
                count += 1;
            }
            return count;
        }

        int guaranteedRemainingWarnings(int nextSlot, boolean[] used) {
            int sum = 0;
            for (int s = nextSlot; s < n; s++) {
                if (fixedSlot[s] >= 0) sum += guaranteedItemWarning[fixedSlot[s]];
            }
            for (int item : movableItems) {
                if (!used[item]) sum += guaranteedItemWarning[item];
            }
            return sum;
        }

        long minRemainingDuration(int nextSlot, boolean[] used) {
            if (nextSlot <= 0) return 0L;
            long sum = 0L;
            for (int s = nextSlot; s < n; s++) {
                if (fixedSlot[s] >= 0) sum += minIncomingDuration[fixedSlot[s]];
            }
            for (int item : movableItems) {
                if (!used[item]) sum += minIncomingDuration[item];
            }
            return sum;
        }

        long minRemainingDistance(int nextSlot, boolean[] used) {
            if (nextSlot <= 0) return 0L;
            long sum = 0L;
            for (int s = nextSlot; s < n; s++) {
                if (fixedSlot[s] >= 0) sum += minIncomingDistance[fixedSlot[s]];
            }
            for (int item : movableItems) {
                if (!used[item]) sum += minIncomingDistance[item];
            }
            return sum;
        }

        int[] assemble(int[] movableSeq) {
            int[] order = fixedSlot.clone();
            for (int i = 0; i < movableSlots.length; i++) {
                order[movableSlots[i]] = movableSeq[i];
            }
            return order;
        }

        Score evaluateFull(int[] order) {
            return evaluateSequence(order, order.length);
        }

        Score evaluatePartialMovables(List<Integer> placedMovables) {
            int[] seq = new int[n];
            int idx = 0;
            int movCursor = 0;
            boolean allMovablesPlaced = placedMovables.size() == movableSlots.length;
            for (int s = 0; s < n; s++) {
                if (fixedSlot[s] >= 0) {
                    if (allMovablesPlaced || movCursor < placedMovables.size()) {
                        seq[idx++] = fixedSlot[s];
                    }
                } else if (movCursor < placedMovables.size()) {
                    seq[idx++] = placedMovables.get(movCursor++);
                } else {
                    break;
                }
            }
            return evaluateSequence(seq, idx);
        }

        private Score evaluateSequence(int[] order, int len) {
            int warnings = 0;
            long totalDur = 0L;
            int totalWait = 0;
            long totalDist = 0L;
            int prevEnd = 0;
            for (int i = 0; i < len; i++) {
                int item = order[i];
                int planned = plannedMin[item];
                int estArrival;
                if (i == 0) {
                    if (planned >= 0) {
                        estArrival = planned;
                        totalWait += Math.max(0, planned - dayStartMin);
                    } else {
                        estArrival = dayStartMin;
                    }
                } else {
                    int prevItem = order[i - 1];
                    long legDur = durationSeconds[prevItem][item];
                    long legDist = distanceM[prevItem][item];
                    int travelMin = (int) Math.round(legDur / 60.0);
                    totalDur += legDur;
                    totalDist += legDist;
                    if (planned >= 0) {
                        int earliest = prevEnd + travelMin;
                        if (earliest > planned) {
                            warnings += 1;
                            estArrival = earliest;
                        } else {
                            totalWait += planned - earliest;
                            estArrival = planned;
                        }
                    } else {
                        estArrival = prevEnd + travelMin;
                    }
                }
                int estEnd = estArrival + durationMin[item];
                warnings += itemTimingWarnings(item, estArrival, estEnd);
                prevEnd = estEnd;
            }
            return new Score(warnings, totalDur, totalWait, totalDist);
        }
    }
}
