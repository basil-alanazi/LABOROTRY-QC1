-- Apply to existing D1 before deploying the UI/Worker. Existing cases stay NULL.
ALTER TABLE "communicable_cases" ADD COLUMN "department" TEXT;
