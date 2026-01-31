-- Feedback Intelligence Hub - D1 Database Schema
-- This schema supports the entire pipeline: ingestion → enrichment → clustering → trends

-- ============================================================================
-- TABLE: feedback
-- Stores raw feedback submissions and AI enrichment results
-- ============================================================================
CREATE TABLE IF NOT EXISTS feedback (
    -- Primary identification
    feedback_id TEXT PRIMARY KEY,  -- UUID generated on ingestion
    
    -- Raw feedback fields (from submission)
    source TEXT NOT NULL,  -- 'Support', 'GitHub', 'Discord', 'Email', 'In-app'
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    user_segment TEXT,  -- 'free', 'pro', 'enterprise', NULL if unknown
    product_area TEXT,  -- 'auth', 'billing', 'performance', etc.
    
    -- AI enrichment fields (populated by Workers AI)
    sentiment TEXT,  -- 'negative', 'neutral', 'positive'
    themes TEXT,  -- JSON array: ["login", "latency", "crash"]
    urgency INTEGER,  -- 1-5 score
    summary TEXT,  -- One-line AI-generated summary
    suggested_action TEXT,  -- 'investigate', 'triage', 'respond', 'feature_request'
    resolved BOOLEAN DEFAULT 0, -- Manually marked as resolved
    in_todo BOOLEAN DEFAULT 0,  -- Added to a to-do list/workflow
    analysis_status TEXT DEFAULT 'pending',  -- 'pending', 'completed', 'failed'
    
    -- Metadata
    received_at TEXT NOT NULL,  -- ISO 8601 timestamp
    enriched_at TEXT,  -- ISO 8601 timestamp when AI completed
    client_ip_hash TEXT,  -- Hashed IP for abuse detection
    language TEXT,  -- Detected language code
    
    -- Attachment reference (links to R2 via attachments table)
    attachment_key TEXT  -- R2 object key if user uploaded file
);

-- Indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_feedback_source ON feedback(source);
CREATE INDEX IF NOT EXISTS idx_feedback_sentiment ON feedback(sentiment);
CREATE INDEX IF NOT EXISTS idx_feedback_product_area ON feedback(product_area);
CREATE INDEX IF NOT EXISTS idx_feedback_received_at ON feedback(received_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_analysis_status ON feedback(analysis_status);

-- ============================================================================
-- TABLE: clusters
-- Groups similar feedback into actionable issues
-- ============================================================================
CREATE TABLE IF NOT EXISTS clusters (
    -- Primary identification
    cluster_id TEXT PRIMARY KEY,  -- UUID
    
    -- Cluster description
    cluster_title TEXT NOT NULL,  -- AI-generated title for this issue
    top_themes TEXT,  -- JSON array of most common themes in cluster
    
    -- Volume and recency metrics
    volume_count INTEGER DEFAULT 0,  -- How many feedback items in this cluster
    first_seen TEXT NOT NULL,  -- ISO 8601 timestamp of first feedback
    last_seen TEXT NOT NULL,  -- ISO 8601 timestamp of most recent feedback
    updated_at TEXT NOT NULL,  -- When cluster metadata was last updated
    
    -- Sample references for UI display
    sample_feedback_ids TEXT  -- JSON array of 3-5 representative feedback_ids
);

-- Indexes for trend and volume queries
CREATE INDEX IF NOT EXISTS idx_clusters_volume ON clusters(volume_count DESC);
CREATE INDEX IF NOT EXISTS idx_clusters_updated ON clusters(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_clusters_last_seen ON clusters(last_seen DESC);

-- ============================================================================
-- TABLE: cluster_assignments
-- Maps individual feedback to clusters (enables many-to-one relationship)
-- ============================================================================
CREATE TABLE IF NOT EXISTS cluster_assignments (
    -- Composite relationship
    feedback_id TEXT NOT NULL,
    cluster_id TEXT NOT NULL,
    
    -- Similarity metadata from Vectorize
    similarity_score REAL,  -- 0.0 to 1.0 cosine similarity
    assigned_at TEXT NOT NULL,  -- ISO 8601 timestamp
    
    PRIMARY KEY (feedback_id, cluster_id),
    FOREIGN KEY (feedback_id) REFERENCES feedback(feedback_id) ON DELETE CASCADE,
    FOREIGN KEY (cluster_id) REFERENCES clusters(cluster_id) ON DELETE CASCADE
);

-- Index for querying all feedback in a cluster
CREATE INDEX IF NOT EXISTS idx_cluster_assignments_cluster ON cluster_assignments(cluster_id, assigned_at DESC);

-- ============================================================================
-- TABLE: daily_rollups
-- Aggregated metrics for trend analysis and dashboard
-- ============================================================================
CREATE TABLE IF NOT EXISTS daily_rollups (
    -- Composite key: date + dimension
    rollup_date TEXT NOT NULL,  -- YYYY-MM-DD format
    dimension TEXT NOT NULL,  -- 'source:GitHub', 'sentiment:negative', 'theme:login'
    
    -- Flexible metric storage
    metric_type TEXT NOT NULL,  -- 'count', 'avg_urgency', 'cluster_count', 'new_clusters'
    metric_value REAL NOT NULL,
    
    -- Metadata
    calculated_at TEXT NOT NULL,  -- ISO 8601 timestamp when rollup was computed
    
    PRIMARY KEY (rollup_date, dimension, metric_type)
);

-- Indexes for time-series queries
CREATE INDEX IF NOT EXISTS idx_rollups_date ON daily_rollups(rollup_date DESC);
CREATE INDEX IF NOT EXISTS idx_rollups_dimension ON daily_rollups(dimension, rollup_date DESC);

-- ============================================================================
-- TABLE: attachments
-- Metadata for files stored in R2 bucket
-- ============================================================================
CREATE TABLE IF NOT EXISTS attachments (
    -- Primary identification
    attachment_id TEXT PRIMARY KEY,  -- UUID
    
    -- Link to feedback
    feedback_id TEXT NOT NULL,
    
    -- R2 reference
    r2_object_key TEXT NOT NULL,  -- Full key in R2 bucket
    
    -- File metadata
    file_name TEXT NOT NULL,  -- Original filename
    file_size INTEGER NOT NULL,  -- Bytes
    mime_type TEXT,  -- 'image/png', 'application/pdf', etc.
    
    -- Timestamp
    uploaded_at TEXT NOT NULL,  -- ISO 8601 timestamp
    
    FOREIGN KEY (feedback_id) REFERENCES feedback(feedback_id) ON DELETE CASCADE
);

-- Index for finding attachments by feedback
CREATE INDEX IF NOT EXISTS idx_attachments_feedback ON attachments(feedback_id);
