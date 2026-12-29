-- Meal photos are only visible to their owner (Edwin 29 Dec 2026). Safe to run twice.
-- The owner policies stay, so his own photos keep working.
drop policy if exists "food_photos: crew select" on public.food_photos;
drop policy if exists "meal-photos: crew read" on storage.objects;
