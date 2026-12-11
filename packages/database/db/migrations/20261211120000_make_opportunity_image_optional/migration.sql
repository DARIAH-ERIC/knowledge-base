-- The website does not render a featured image for opportunities, so it is no longer required.
-- Existing images are kept. Safe to run again: dropping a constraint that is already gone is a no-op.
ALTER TABLE "opportunities" ALTER COLUMN "image_id" DROP NOT NULL;
