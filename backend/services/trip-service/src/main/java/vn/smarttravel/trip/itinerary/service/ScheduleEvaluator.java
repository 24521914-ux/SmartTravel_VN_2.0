package vn.smarttravel.trip.itinerary.service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import static vn.smarttravel.trip.shared.web.ApiValues.map;

/** Pure schedule evaluation (opening hours, meal windows, sequential travel times). Zero DB/HTTP dependencies. */
public class ScheduleEvaluator {
    private static final int MINUTES_PER_DAY = 1440;
    private static final Map<String, int[]> MEAL_WINDOWS = Map.of(
        "BREAKFAST", new int[]{360, 600, 450},  // 06:00 - 10:00, preferred 07:30
        "LUNCH", new int[]{660, 840, 690},      // 11:00 - 14:00, preferred 11:30
        "DINNER", new int[]{1020, 1260, 1080}   // 17:00 - 21:00, preferred 18:00
    );

    public Map<String, Object> evaluate(
        UUID dayId,
        LocalDate date,
        String startTime,
        List<Map<String, Object>> items,
        List<Map<String, Object>> legs
    ) {
        String normalizedStart = normalizeTime(startTime, "08:00");
        int dayStartMin = parseMinutes(normalizedStart, 480);
        int weekday = date.getDayOfWeek().getValue() % 7; // 0 = Sunday .. 6 = Saturday
        int prevWeekday = (weekday + 6) % 7;

        Map<String, Map<String, Object>> legByPair = new LinkedHashMap<>();
        Long totalDistance = null;
        long distanceSum = 0L;
        boolean hasAnyLeg = !legs.isEmpty();
        boolean allDurationsKnown = hasAnyLeg;
        long durationSum = 0L;
        boolean hasFallbackLegs = false;

        for (var leg : legs) {
            String key = Objects.toString(leg.get("from_item_id"), "") + ">" + Objects.toString(leg.get("to_item_id"), "");
            legByPair.put(key, leg);
            if (Boolean.TRUE.equals(leg.get("fallback"))) {
                hasFallbackLegs = true;
            }
            Long dist = asLong(leg.get("distance_m"));
            if (dist != null) {
                distanceSum += dist;
                totalDistance = distanceSum;
            }
            Long dur = asLong(leg.get("duration_seconds"));
            if (dur == null) {
                allDurationsKnown = false;
            } else {
                durationSum += dur;
            }
        }
        Long totalDurationSeconds = allDurationsKnown ? durationSum : null;

        List<Map<String, Object>> evaluatedItems = new ArrayList<>();
        int warningCount = 0;
        int totalWaitMinutes = 0;
        Integer prevEnd = null;
        boolean prevTimeUnknown = false;
        String prevItemId = null;

        for (int i = 0; i < items.size(); i++) {
            var item = items.get(i);
            String itemId = Objects.toString(item.get("item_id"), "");
            int rank = asInt(item.get("rank") != null ? item.get("rank") : item.get("sort_order"), i);
            int duration = Math.max(0, asInt(item.get("duration_minutes") != null ? item.get("duration_minutes") : item.get("duration_min"), 0));
            String plannedStart = normalizeTime(Objects.toString(item.get("planned_start"), null), null);
            Integer plannedMin = plannedStart == null ? null : parseMinutes(plannedStart, -1);
            if (plannedMin != null && plannedMin < 0) plannedMin = null;
            String activityType = Objects.toString(item.get("activity_type"), "VISIT").toUpperCase(Locale.ROOT);

            List<Map<String, Object>> warnings = new ArrayList<>();
            List<String> notes = new ArrayList<>();
            int waitMinutes = 0;
            boolean timeUnknown = false;
            Integer estArrival = null;
            Integer estEnd = null;

            if (i == 0) {
                if (plannedMin != null) {
                    estArrival = plannedMin;
                    waitMinutes = Math.max(0, plannedMin - dayStartMin);
                } else {
                    estArrival = dayStartMin;
                }
            } else {
                var leg = legByPair.get(prevItemId + ">" + itemId);
                Long legDurSec = leg == null ? null : asLong(leg.get("duration_seconds"));
                Integer travelMin = legDurSec == null ? null : (int) Math.round(legDurSec / 60.0);

                if (plannedMin != null) {
                    if (!prevTimeUnknown && prevEnd != null && travelMin != null) {
                        int earliest = prevEnd + travelMin;
                        if (earliest > plannedMin) {
                            warnings.add(map(
                                "code", "ARRIVE_LATE",
                                "message", "Estimated travel arrives after planned start time.",
                                "travel_minutes", travelMin,
                                "available_minutes", plannedMin - prevEnd,
                                "suggested_start", formatMinutes(earliest)
                            ));
                            estArrival = earliest;
                        } else {
                            waitMinutes = plannedMin - earliest;
                            estArrival = plannedMin;
                        }
                    } else {
                        // Explicit planned_start anchors the schedule and stops time_unknown propagation.
                        estArrival = plannedMin;
                    }
                } else {
                    if (prevTimeUnknown || prevEnd == null || travelMin == null) {
                        timeUnknown = true;
                    } else {
                        estArrival = prevEnd + travelMin;
                    }
                }
            }

            if (!timeUnknown && estArrival != null) {
                estEnd = estArrival + duration;
            }
            totalWaitMinutes += waitMinutes;

            List<int[]> rawIntervals = openIntervalsForDay(item.get("opening_hours"), weekday, prevWeekday);
            boolean hasAnyHours = hasOpeningHoursEntries(item.get("opening_hours"));
            int[] mealWindow = MEAL_WINDOWS.get(activityType);

            if (!hasAnyHours) {
                notes.add("HOURS_UNKNOWN");
            } else if (rawIntervals.isEmpty()) {
                warnings.add(map(
                    "code", "CLOSED_ON_DAY",
                    "message", "Place is closed on this weekday.",
                    "suggested_start", null
                ));
            } else if (!timeUnknown && estArrival != null && estEnd != null) {
                if (!isCovered(rawIntervals, estArrival, estEnd)) {
                    String suggested = suggestOpeningStart(rawIntervals, mealWindow, duration, estArrival);
                    warnings.add(map(
                        "code", "CLOSED_AT_TIME",
                        "message", "Planned visit falls outside opening hours.",
                        "suggested_start", suggested
                    ));
                }
            }

            if (mealWindow != null && !timeUnknown && estArrival != null && estEnd != null) {
                if (estArrival < mealWindow[0] || estEnd > mealWindow[1]) {
                    String suggested = suggestMealStart(mealWindow, rawIntervals, hasAnyHours, duration);
                    warnings.add(map(
                        "code", "OUTSIDE_MEAL_WINDOW",
                        "message", "Meal time falls outside the recommended window.",
                        "suggested_start", suggested
                    ));
                }
            }

            String topSuggested = null;
            for (var warning : warnings) {
                Object candidate = warning.get("suggested_start");
                if (candidate instanceof String s && !s.isBlank()) {
                    topSuggested = s;
                    break;
                }
            }
            warningCount += warnings.size();

            evaluatedItems.add(map(
                "item_id", itemId,
                "rank", rank,
                "planned_start", plannedStart,
                "activity_type", activityType,
                "estimated_arrival", timeUnknown || estArrival == null ? null : formatMinutes(estArrival),
                "estimated_end", timeUnknown || estEnd == null ? null : formatMinutes(estEnd),
                "wait_minutes", waitMinutes,
                "time_unknown", timeUnknown,
                "warnings", warnings,
                "notes", notes,
                "suggested_start", topSuggested
            ));

            prevItemId = itemId;
            prevEnd = estEnd;
            prevTimeUnknown = timeUnknown;
        }

        return map(
            "day_id", dayId.toString(),
            "date", date.toString(),
            "start_time", normalizedStart,
            "total_distance_m", totalDistance,
            "total_duration_seconds", totalDurationSeconds,
            "has_fallback_legs", hasFallbackLegs,
            "warning_count", warningCount,
            "total_wait_minutes", totalWaitMinutes,
            "items", evaluatedItems
        );
    }

    private static boolean hasOpeningHoursEntries(Object openingHours) {
        return openingHours instanceof List<?> list && !list.isEmpty();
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
                if (overnight) {
                    intervals.add(new int[]{openMin, closeMin + MINUTES_PER_DAY});
                } else {
                    intervals.add(new int[]{openMin, closeMin});
                }
            } else if (w == prevWeekday && overnight && closeMin > 0) {
                intervals.add(new int[]{0, closeMin});
            }
        }
        intervals.sort(Comparator.comparingInt(a -> a[0]));
        return mergeIntervals(intervals);
    }

    private static List<int[]> mergeIntervals(List<int[]> sorted) {
        if (sorted.isEmpty()) return sorted;
        List<int[]> merged = new ArrayList<>();
        int[] current = new int[]{sorted.getFirst()[0], sorted.getFirst()[1]};
        for (int i = 1; i < sorted.size(); i++) {
            int[] next = sorted.get(i);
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

    private static boolean isCovered(List<int[]> intervals, int start, int end) {
        for (int[] interval : intervals) {
            if (start >= interval[0] && end <= interval[1]) return true;
        }
        return false;
    }

    private static String suggestOpeningStart(List<int[]> intervals, int[] mealWindow, int duration, int currentArrival) {
        if (mealWindow != null) {
            String mealFit = suggestMealStart(mealWindow, intervals, true, duration);
            if (mealFit != null) return mealFit;
        }
        Integer firstFit = null;
        for (int[] interval : intervals) {
            if (interval[1] - interval[0] < duration) continue;
            if (firstFit == null) firstFit = interval[0];
            if (interval[0] >= currentArrival) return formatMinutes(interval[0]);
            if (currentArrival >= interval[0] && currentArrival + duration <= interval[1]) {
                return formatMinutes(currentArrival);
            }
        }
        return firstFit == null ? null : formatMinutes(firstFit);
    }

    private static String suggestMealStart(int[] mealWindow, List<int[]> intervals, boolean hasHours, int duration) {
        int winStart = mealWindow[0];
        int winEnd = mealWindow[1];
        int preferred = mealWindow[2];
        if (duration > winEnd - winStart) return null;
        if (!hasHours) {
            return formatMinutes(preferred + duration <= winEnd ? preferred : winStart);
        }
        if (preferred + duration <= winEnd && isCovered(intervals, preferred, preferred + duration)) {
            return formatMinutes(preferred);
        }
        for (int[] interval : intervals) {
            int ovStart = Math.max(winStart, interval[0]);
            int ovEnd = Math.min(winEnd, interval[1]);
            if (ovEnd - ovStart >= duration) {
                if (preferred >= ovStart && preferred + duration <= ovEnd) {
                    return formatMinutes(preferred);
                }
                return formatMinutes(ovStart);
            }
        }
        return formatMinutes(preferred + duration <= winEnd ? preferred : winStart);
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

    private static String formatMinutes(int totalMinutes) {
        int wrapped = ((totalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
        int h = wrapped / 60;
        int m = wrapped % 60;
        return String.format(Locale.ROOT, "%02d:%02d", h, m);
    }

    private static Long asLong(Object value) {
        if (value == null) return null;
        if (value instanceof Number n) return Math.round(n.doubleValue());
        try {
            return Long.parseLong(value.toString());
        } catch (Exception ignored) {
            return null;
        }
    }

    private static int asInt(Object value, int fallback) {
        Integer parsed = asIntOrNull(value);
        return parsed == null ? fallback : parsed;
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
}
