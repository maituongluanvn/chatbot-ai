-- Message text now lives only in each conversation's Durable Object. Code from before
-- this change reads a NULL metadata as an empty message, so both versions keep working.
-- Drop the table in a later migration, once no deployed code writes to it.
UPDATE messages SET metadata = NULL;
