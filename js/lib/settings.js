// Every threshold in one place. Defaults are coaching judgement, not published cut-offs.
export const SETTINGS = [
  ['Adherence weights', [
    ['w_training', 50, '%', 'Training'],
    ['w_nutrition', 30, '%', 'Nutrition'],
    ['w_habits', 20, '%', 'Habits'],
  ]],
  ['Adherence bands', [
    ['green_from', 85, '%', 'On track from'],
    ['amber_from', 70, '%', 'Watch from'],
    ['baseline_days', 7, 'days', 'Days of data before a score shows'],
  ]],
  ['Nutrition', [
    ['kcal_tolerance', 10, '%', 'Calories within'],
    ['protein_floor', 90, '%', 'Protein at least'],
    ['nutrition_min_days', 4, 'of 7 days', 'Flag if fewer days are logged'],
  ]],
  ['Training flags', [
    ['quiet_days', 5, 'days', 'Gone quiet after'],
    ['drop_points', 20, 'points', 'Adherence drop'],
    ['missed_sessions', 2, 'sessions', 'Missed this week'],
    ['lift_drop', 5, '%', 'Estimated 1RM drop over 3 exposures'],
    ['program_ending_days', 10, 'days', 'Program ending within'],
    ['event_days', 14, 'days', 'Event close within'],
  ]],
  ['Body and recovery flags', [
    ['loss_rate', 1, '% a week', 'Losing too fast above'],
    ['low_readiness', 2, 'out of 5', 'Low readiness at or below'],
    ['short_sleep', 6, 'hours', 'Short sleep below'],
    ['stale_source_days', 3, 'days', 'Connected app stopped after'],
    ['min_sleep_record', 3, 'hours', 'Ignore sleep records shorter than'],
  ]],
  ['Matching', [
    ['rollover_hour', 3, 'am', 'Late sessions count for the day before until'],
    ['load_tolerance_kg', 1, 'kg', 'On-plan weight within'],
    ['load_tolerance_pct', 2, '%', 'or within, if larger'],
  ]],
];
export const DEFAULTS = Object.fromEntries(SETTINGS.flatMap(([, rows]) => rows.map(([k, v]) => [k, v])));
