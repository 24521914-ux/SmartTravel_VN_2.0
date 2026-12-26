package vn.smarttravel.trip.itinerary.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static vn.smarttravel.trip.shared.web.ApiValues.map;

class ScheduleEvaluatorTests {
    private final ScheduleEvaluator evaluator = new ScheduleEvaluator();
    private final UUID dayId = UUID.fromString("42000000-0000-4000-8000-000000000001");
    // 2026-10-05 is Monday -> weekday = 1, prevWeekday = 0 (Sunday)
    private final LocalDate monday = LocalDate.of(2026, 10, 5);

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> items(Map<String, Object> result) {
        return (List<Map<String, Object>>) result.get("items");
    }

    @SuppressWarnings("unchecked")
    private List<String> warningCodes(Map<String, Object> item) {
        return ((List<Map<String, Object>>) item.get("warnings")).stream()
            .map(w -> w.get("code").toString())
            .toList();
    }

    @Test
    void handlesHoursUnknownAsNoteExcludedFromWarningCount() {
        var result = evaluator.evaluate(
            dayId, monday, "08:00",
            List.of(map("item_id", "i1", "rank", 0, "duration_minutes", 60, "activity_type", "VISIT", "opening_hours", List.of())),
            List.of()
        );
        assertThat(result.get("warning_count")).isEqualTo(0);
        var item = items(result).getFirst();
        assertThat(item.get("estimated_arrival")).isEqualTo("08:00");
        assertThat(item.get("estimated_end")).isEqualTo("09:00");
        assertThat((List<String>) item.get("notes")).containsExactly("HOURS_UNKNOWN");
        assertThat(warningCodes(item)).isEmpty();
    }

    @Test
    void detectsClosedOnDayWhenHoursExistForOtherWeekdaysOnly() {
        var tuesdayOnly = List.of(map("weekday", 2, "open", "08:00", "close", "18:00", "overnight", false));
        var result = evaluator.evaluate(
            dayId, monday, "09:00",
            List.of(map("item_id", "i1", "rank", 0, "duration_minutes", 60, "activity_type", "VISIT", "opening_hours", tuesdayOnly)),
            List.of()
        );
        assertThat(result.get("warning_count")).isEqualTo(1);
        assertThat(warningCodes(items(result).getFirst())).containsExactly("CLOSED_ON_DAY");
    }

    @Test
    void supportsMultiShiftAndOvernightSpilloverFromPreviousDay() {
        // Sunday overnight 20:00 -> 02:00 spills into Monday 00:00..02:00
        var hours = List.of(
            map("weekday", 0, "open", "20:00", "close", "02:00", "overnight", true),
            map("weekday", 1, "open", "09:00", "close", "12:00", "overnight", false),
            map("weekday", 1, "open", "14:00", "close", "23:00", "overnight", false),
            map("weekday", 1, "open", "22:00", "close", "02:00", "overnight", true)
        );
        var result = evaluator.evaluate(
            dayId, monday, "00:30",
            List.of(
                map("item_id", "i1", "rank", 0, "duration_minutes", 60, "planned_start", "00:30", "activity_type", "STAY", "opening_hours", hours),
                map("item_id", "i2", "rank", 1, "duration_minutes", 90, "planned_start", "12:30", "activity_type", "VISIT", "opening_hours", hours),
                map("item_id", "i3", "rank", 2, "duration_minutes", 120, "planned_start", "23:00", "activity_type", "STAY", "opening_hours", hours)
            ),
            List.of(
                map("from_item_id", "i1", "to_item_id", "i2", "distance_m", 1000, "duration_seconds", 600, "fallback", false),
                map("from_item_id", "i2", "to_item_id", "i3", "distance_m", 1000, "duration_seconds", 600, "fallback", false)
            )
        );
        var evaluated = items(result);
        // i1 fits inside Sunday overnight spillover 00:00..02:00
        assertThat(warningCodes(evaluated.get(0))).isEmpty();
        // i2 falls in lunch gap 12:00..14:00 -> CLOSED_AT_TIME suggesting 14:00
        assertThat(warningCodes(evaluated.get(1))).containsExactly("CLOSED_AT_TIME");
        assertThat(evaluated.get(1).get("suggested_start")).isEqualTo("14:00");
        // i3 spans midnight 23:00..01:00 inside Monday overnight 22:00..02:00
        assertThat(evaluated.get(2).get("estimated_end")).isEqualTo("01:00");
        assertThat(warningCodes(evaluated.get(2))).isEmpty();
        assertThat(result.get("warning_count")).isEqualTo(1);
    }

    @Test
    void enforcesExactMealWindowBoundariesForBreakfastLunchDinner() {
        var allDay = List.of(map("weekday", 1, "open", "00:00", "close", "23:59", "overnight", false));
        var ok = evaluator.evaluate(
            dayId, monday, "06:00",
            List.of(
                map("item_id", "b1", "rank", 0, "duration_minutes", 60, "planned_start", "06:00", "activity_type", "BREAKFAST", "opening_hours", allDay),
                map("item_id", "b2", "rank", 1, "duration_minutes", 60, "planned_start", "09:00", "activity_type", "BREAKFAST", "opening_hours", allDay),
                map("item_id", "l1", "rank", 2, "duration_minutes", 60, "planned_start", "11:00", "activity_type", "LUNCH", "opening_hours", allDay),
                map("item_id", "l2", "rank", 3, "duration_minutes", 60, "planned_start", "13:00", "activity_type", "LUNCH", "opening_hours", allDay),
                map("item_id", "d1", "rank", 4, "duration_minutes", 60, "planned_start", "17:00", "activity_type", "DINNER", "opening_hours", allDay),
                map("item_id", "d2", "rank", 5, "duration_minutes", 60, "planned_start", "20:00", "activity_type", "DINNER", "opening_hours", allDay)
            ),
            List.of()
        );
        assertThat(ok.get("warning_count")).isEqualTo(0);

        var outside = evaluator.evaluate(
            dayId, monday, "08:00",
            List.of(
                map("item_id", "b", "rank", 0, "duration_minutes", 60, "planned_start", "09:30", "activity_type", "BREAKFAST", "opening_hours", allDay),
                map("item_id", "l", "rank", 1, "duration_minutes", 60, "planned_start", "14:30", "activity_type", "LUNCH", "opening_hours", allDay),
                map("item_id", "d", "rank", 2, "duration_minutes", 60, "planned_start", "20:30", "activity_type", "DINNER", "opening_hours", allDay)
            ),
            List.of()
        );
        assertThat(outside.get("warning_count")).isEqualTo(3);
        assertThat(warningCodes(items(outside).get(0))).containsExactly("OUTSIDE_MEAL_WINDOW");
        assertThat(items(outside).get(0).get("suggested_start")).isEqualTo("07:30");
        assertThat(warningCodes(items(outside).get(1))).containsExactly("OUTSIDE_MEAL_WINDOW");
        assertThat(items(outside).get(1).get("suggested_start")).isEqualTo("11:30");
        assertThat(warningCodes(items(outside).get(2))).containsExactly("OUTSIDE_MEAL_WINDOW");
        assertThat(items(outside).get(2).get("suggested_start")).isEqualTo("18:00");
    }

    @Test
    void detectsArriveLateAndPropagatesTimeUnknownUntilExplicitPlannedStart() {
        var result = evaluator.evaluate(
            dayId, monday, "08:00",
            List.of(
                map("item_id", "i1", "rank", 0, "duration_minutes", 60, "activity_type", "VISIT", "opening_hours", List.of()),
                map("item_id", "i2", "rank", 1, "duration_minutes", 30, "planned_start", "09:15", "activity_type", "VISIT", "opening_hours", List.of()),
                map("item_id", "i3", "rank", 2, "duration_minutes", 45, "activity_type", "VISIT", "opening_hours", List.of()),
                map("item_id", "i4", "rank", 3, "duration_minutes", 45, "activity_type", "VISIT", "opening_hours", List.of()),
                map("item_id", "i5", "rank", 4, "duration_minutes", 45, "planned_start", "14:00", "activity_type", "VISIT", "opening_hours", List.of())
            ),
            List.of(
                map("from_item_id", "i1", "to_item_id", "i2", "distance_m", 5000, "duration_seconds", 1800, "fallback", false),
                map("from_item_id", "i2", "to_item_id", "i3", "distance_m", 2000, "duration_seconds", null, "fallback", true),
                map("from_item_id", "i3", "to_item_id", "i4", "distance_m", 1000, "duration_seconds", 600, "fallback", false),
                map("from_item_id", "i4", "to_item_id", "i5", "distance_m", 1000, "duration_seconds", 600, "fallback", false)
            )
        );
        assertThat(result.get("has_fallback_legs")).isEqualTo(true);
        assertThat(result.get("total_distance_m")).isEqualTo(9000L);
        assertThat(result.get("total_duration_seconds")).isNull();
        var eval = items(result);
        // i2: i1 ends 09:00 + 30m travel = 09:30 > 09:15 planned -> ARRIVE_LATE
        assertThat(warningCodes(eval.get(1))).containsExactly("ARRIVE_LATE");
        assertThat(eval.get(1).get("estimated_arrival")).isEqualTo("09:30");
        assertThat(eval.get(1).get("estimated_end")).isEqualTo("10:00");
        // i3 has null duration leg -> time_unknown true; i4 inherits time_unknown
        assertThat(eval.get(2).get("time_unknown")).isEqualTo(true);
        assertThat(eval.get(2).get("estimated_arrival")).isNull();
        assertThat(eval.get(3).get("time_unknown")).isEqualTo(true);
        // i5 has explicit planned_start -> resets time_unknown
        assertThat(eval.get(4).get("time_unknown")).isEqualTo(false);
        assertThat(eval.get(4).get("estimated_arrival")).isEqualTo("14:00");
        assertThat(eval.get(4).get("estimated_end")).isEqualTo("14:45");
    }
}
