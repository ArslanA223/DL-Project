-- SafeSite AI: demo data (optional).
-- Run AFTER schema.sql, in Supabase Dashboard > SQL Editor.
-- Same thing as the "Load demo data" button in the app.
-- All rows are marked is_demo = true and can be removed with:
--   select public.clear_demo_data();
-- Change 'UTC' to your timezone (e.g. 'Asia/Karachi') so "today" matches your clock.

select public.load_demo_data('UTC');
