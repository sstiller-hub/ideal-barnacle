-- The equipment actually used for an exercise in a logged workout.
--
-- exercise_equipment (018) holds what the user photographed and confirmed;
-- this column records the name in effect when the workout was finished
-- (today-only or standing), so history says which machine was used.

alter table public.workout_exercises
  add column if not exists equipment text;

comment on column public.workout_exercises.equipment is
  'Equipment name in effect for this exercise in this workout (from exercise_equipment). Null when none was set.';
