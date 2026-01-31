-- Add workflow management columns to feedback table
ALTER TABLE feedback ADD COLUMN resolved BOOLEAN DEFAULT 0;
ALTER TABLE feedback ADD COLUMN in_todo BOOLEAN DEFAULT 0;
