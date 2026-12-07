-- "Don't remind me about tasks": 0 turns task push/text reminders off.
alter table user_settings drop constraint if exists user_settings_reminder_lead_minutes_check;
alter table user_settings add constraint user_settings_reminder_lead_minutes_check
  check (reminder_lead_minutes in (0, 5, 10, 30, 60));
