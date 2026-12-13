-- Accounts from before email verification existed would otherwise be locked out once SMTP is configured.
UPDATE "user" SET "email_verified" = true WHERE "email_verified" = false;
