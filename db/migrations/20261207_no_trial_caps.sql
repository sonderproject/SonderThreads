-- Dec 7, 2026 (owner's decision): no people or form-response caps during a Business trial.
drop trigger if exists people_trial_cap on people;
drop trigger if exists form_submissions_trial_cap on form_submissions;
drop function if exists people_trial_cap();
drop function if exists form_submissions_trial_cap();
