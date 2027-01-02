-- Content blocks are always looked up by their field, and sorted by position. Without an index,
-- loading, saving and publishing an entity reads the whole table.
CREATE INDEX IF NOT EXISTS "content_blocks_field_id_position_idx"
	ON "content_blocks" USING btree ("field_id", "position");
