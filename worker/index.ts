// Feedback Intelligence Hub - Worker API
import { SAMPLE_FEEDBACK } from './sample-data';
import { enrichFeedbackWithAI } from './ai-enrichment';

interface FeedbackSubmission {
  source: string;
  title: string;
  body: string;
  user_segment?: string;
  product_area?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // CORS headers
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // API Routes
      if (url.pathname === '/api/feedback' && request.method === 'POST') {
        return await handleFeedbackSubmission(request, env, corsHeaders);
      }

      if (url.pathname === '/api/feedback' && request.method === 'GET') {
        return await handleListFeedback(request, env, corsHeaders);
      }

      if (url.pathname.match(/^\/api\/feedback\/[^/]+$/) && request.method === 'GET') {
        const feedbackId = url.pathname.split('/').pop()!;
        return await handleGetFeedback(feedbackId, env, corsHeaders);
      }

      if (url.pathname.match(/^\/api\/feedback\/[^/]+\/resolved$/) && request.method === 'PATCH') {
        const feedbackId = url.pathname.split('/')[3];
        return await handleUpdateResolved(feedbackId, request, env, corsHeaders);
      }

      if (url.pathname.match(/^\/api\/feedback\/[^/]+\/todo$/) && request.method === 'PATCH') {
        const feedbackId = url.pathname.split('/')[3];
        return await handleUpdateTodo(feedbackId, request, env, corsHeaders);
      }

      if (url.pathname === '/api/feedback/search' && request.method === 'POST') {
        return await handleSemanticSearch(request, env, corsHeaders);
      }

      if (url.pathname === '/api/feedback/batch' && request.method === 'POST') {
        return await handleBatchSubmit(env, corsHeaders);
      }

      if (url.pathname === '/api/clusters' && request.method === 'GET') {
        return await handleListClusters(request, env, corsHeaders);
      }

      if (url.pathname.match(/^\/api\/clusters\/[^/]+$/) && request.method === 'GET') {
        const clusterId = url.pathname.split('/').pop()!;
        return await handleGetCluster(clusterId, env, corsHeaders);
      }

      if (url.pathname === '/api/stats' && request.method === 'GET') {
        return await handleGetStats(env, corsHeaders);
      }

      if (url.pathname.startsWith('/api/')) {
        return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
      }

      return new Response(null, { status: 404 });
    } catch (error) {
      console.error('Worker error:', error);
      return jsonResponse(
        { error: 'Internal server error', message: error instanceof Error ? error.message : 'Unknown error' },
        500,
        corsHeaders
      );
    }
  },
} satisfies ExportedHandler<Env>;

// ============================================================================
// Utility function
// ============================================================================
function jsonResponse(data: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// POST /api/feedback - Submit feedback
// ============================================================================
async function handleFeedbackSubmission(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const submission = (await request.json()) as FeedbackSubmission;
  const feedbackId = crypto.randomUUID();
  const receivedAt = new Date().toISOString();

  // Insert raw feedback
  await env.feedback_db
    .prepare(
      `INSERT INTO feedback (feedback_id, source, title, body, user_segment, product_area, received_at, analysis_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
    .bind(
      feedbackId,
      submission.source,
      submission.title,
      submission.body,
      submission.user_segment || null,
      submission.product_area || null,
      receivedAt
    )
    .run();

  // Enrich with AI
  const enrichment = await enrichFeedbackWithAI(submission.title, submission.body, env);

  // Update with enrichment
  await env.feedback_db
    .prepare(
      `UPDATE feedback 
       SET sentiment = ?, themes = ?, urgency = ?, summary = ?, suggested_action = ?, 
           analysis_status = 'enriched', enriched_at = ?
       WHERE feedback_id = ?`
    )
    .bind(
      enrichment.sentiment,
      JSON.stringify(enrichment.themes),
      enrichment.urgency,
      enrichment.summary,
      enrichment.suggested_action,
      new Date().toISOString(),
      feedbackId
    )
    .run();

  // Generate and store embedding for semantic search
  try {
    const embeddingResponse = (await env.AI.run('@cf/baai/bge-base-en-v1.5', {
      text: `${submission.title} ${submission.body}`,
    })) as { data: number[][] };

    const embedding = embeddingResponse.data[0];

    await env.VECTORIZE.upsert([
      {
        id: feedbackId,
        values: embedding,
        metadata: { source: submission.source, sentiment: enrichment.sentiment },
      },
    ]);
  } catch (error) {
    console.error('Failed to create embedding:', error);
  }

  const { results } = await env.feedback_db.prepare(`SELECT * FROM feedback WHERE feedback_id = ?`).bind(feedbackId).all();

  return jsonResponse({ feedback: results[0] }, 201, corsHeaders);
}

// ============================================================================
// GET /api/feedback - List feedback
// ============================================================================
async function handleListFeedback(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const url = new URL(request.url);
  const source = url.searchParams.get('source');
  const sentiment = url.searchParams.get('sentiment');
  const limit = parseInt(url.searchParams.get('limit') || '50');

  let query = 'SELECT * FROM feedback WHERE 1=1';
  const params: string[] = [];

  if (source) {
    query += ' AND source = ?';
    params.push(source);
  }

  if (sentiment) {
    query += ' AND sentiment = ?';
    params.push(sentiment);
  }

  query += ' ORDER BY received_at DESC LIMIT ?';
  params.push(limit.toString());

  const { results } = await env.feedback_db.prepare(query).bind(...params).all();

  return jsonResponse({ feedback: results, count: results.length }, 200, corsHeaders);
}

// ============================================================================
// GET /api/feedback/:id - Get single feedback
// ============================================================================
async function handleGetFeedback(
  feedbackId: string,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { results } = await env.feedback_db.prepare(`SELECT * FROM feedback WHERE feedback_id = ?`).bind(feedbackId).all();

  if (results.length === 0) {
    return jsonResponse({ error: 'Feedback not found' }, 404, corsHeaders);
  }

  return jsonResponse({ feedback: results[0] }, 200, corsHeaders);
}

// ============================================================================
// PATCH /api/feedback/:id/resolved - Update resolved status
// ============================================================================
async function handleUpdateResolved(
  feedbackId: string,
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { resolved } = (await request.json()) as { resolved: boolean };

  await env.feedback_db
    .prepare(`UPDATE feedback SET resolved = ? WHERE feedback_id = ?`)
    .bind(resolved ? 1 : 0, feedbackId)
    .run();

  // If marking as resolved, remove from to-do
  if (resolved) {
    await env.feedback_db
      .prepare(`UPDATE feedback SET in_todo = 0 WHERE feedback_id = ?`)
      .bind(feedbackId)
      .run();
  }

  const { results } = await env.feedback_db
    .prepare(`SELECT * FROM feedback WHERE feedback_id = ?`)
    .bind(feedbackId)
    .all();

  return jsonResponse({ feedback: results[0] }, 200, corsHeaders);
}

// ============================================================================
// PATCH /api/feedback/:id/todo - Update todo status
// ============================================================================
async function handleUpdateTodo(
  feedbackId: string,
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { in_todo } = (await request.json()) as { in_todo: boolean };

  await env.feedback_db
    .prepare(`UPDATE feedback SET in_todo = ? WHERE feedback_id = ?`)
    .bind(in_todo ? 1 : 0, feedbackId)
    .run();

  const { results } = await env.feedback_db
    .prepare(`SELECT * FROM feedback WHERE feedback_id = ?`)
    .bind(feedbackId)
    .all();

  return jsonResponse({ feedback: results[0] }, 200, corsHeaders);
}

// ============================================================================
// POST /api/feedback/search - Semantic search
// ============================================================================
async function handleSemanticSearch(
  request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { query } = (await request.json()) as { query: string };

  if (!query || query.trim().length === 0) {
    return jsonResponse({ results: [] }, 200, corsHeaders);
  }

  try {
    // Generate embedding for search query
    const embeddingResponse = (await env.AI.run('@cf/baai/bge-base-en-v1.5', {
      text: query,
    })) as { data: number[][] };

    const queryVector = embeddingResponse.data[0];

    // Search Vectorize
    const vectorResults = await env.VECTORIZE.query(queryVector, {
      topK: 10,
      returnValues: false,
      returnMetadata: true,
    });

    const feedbackIds = vectorResults.matches.map((match) => match.id);

    if (feedbackIds.length === 0) {
      return jsonResponse({ results: [] }, 200, corsHeaders);
    }

    const placeholders = feedbackIds.map(() => '?').join(',');
    const { results } = await env.feedback_db
      .prepare(`SELECT * FROM feedback WHERE feedback_id IN (${placeholders})`)
      .bind(...feedbackIds)
      .all();

    const orderedResults = feedbackIds.map((id) => results.find((r: Record<string, unknown>) => r.feedback_id === id)).filter(Boolean);

    return jsonResponse({ results: orderedResults, query }, 200, corsHeaders);
  } catch (error) {
    console.error('Semantic search failed:', error);
    // Fallback to text search
    const { results } = await env.feedback_db
      .prepare(`SELECT * FROM feedback WHERE title LIKE ? OR body LIKE ? LIMIT 10`)
      .bind(`%${query}%`, `%${query}%`)
      .all();

    return jsonResponse({ results, query, fallback: true }, 200, corsHeaders);
  }
}

// ============================================================================
// GET /api/clusters - List clusters
// ============================================================================
async function handleListClusters(
  _request: Request,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { results } = await env.feedback_db.prepare(`SELECT * FROM clusters ORDER BY size DESC`).all();

  return jsonResponse({ clusters: results }, 200, corsHeaders);
}

// ============================================================================
// GET /api/clusters/:id - Get cluster details
// ============================================================================
async function handleGetCluster(
  clusterId: string,
  env: Env,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const { results: clusterResults } = await env.feedback_db
    .prepare(`SELECT * FROM clusters WHERE cluster_id = ?`)
    .bind(clusterId)
    .all();

  if (clusterResults.length === 0) {
    return jsonResponse({ error: 'Cluster not found' }, 404, corsHeaders);
  }

  const { results: feedbackResults } = await env.feedback_db
    .prepare(
      `SELECT f.* FROM feedback f
       JOIN cluster_assignments ca ON f.feedback_id = ca.feedback_id
       WHERE ca.cluster_id = ?
       ORDER BY ca.assigned_at DESC`
    )
    .bind(clusterId)
    .all();

  return jsonResponse({ cluster: clusterResults[0], feedback: feedbackResults }, 200, corsHeaders);
}

// ============================================================================
// GET /api/stats - Dashboard stats
// ============================================================================
async function handleGetStats(env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const totalFeedback = await env.feedback_db.prepare(`SELECT COUNT(*) as count FROM feedback`).first();
  const totalClusters = await env.feedback_db.prepare(`SELECT COUNT(*) as count FROM clusters`).first();

  const sentimentCounts = await env.feedback_db
    .prepare(
      `SELECT sentiment, COUNT(*) as count 
       FROM feedback 
       WHERE sentiment IS NOT NULL 
       GROUP BY sentiment`
    )
    .all();

  const sourceCounts = await env.feedback_db
    .prepare(
      `SELECT source, COUNT(*) as count 
       FROM feedback 
       GROUP BY source 
       ORDER BY count DESC`
    )
    .all();

  return jsonResponse(
    {
      total_feedback: totalFeedback?.count || 0,
      total_clusters: totalClusters?.count || 0,
      by_sentiment: sentimentCounts.results,
      by_source: sourceCounts.results,
    },
    200,
    corsHeaders
  );
}

// ============================================================================
// POST /api/feedback/batch - Batch submit sample feedback
// ============================================================================
async function handleBatchSubmit(env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const results = [];
  let successCount = 0;
  let failCount = 0;

  for (const sample of SAMPLE_FEEDBACK) {
    try {
      const feedbackId = crypto.randomUUID();
      const receivedAt = new Date().toISOString();

      // Insert raw feedback
      await env.feedback_db
        .prepare(
          `INSERT INTO feedback (feedback_id, source, title, body, user_segment, product_area, received_at, analysis_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
        )
        .bind(feedbackId, sample.source, sample.title, sample.body, sample.user_segment || null, sample.product_area || null, receivedAt)
        .run();

      // Enrich with AI
      const enrichment = await enrichFeedbackWithAI(sample.title, sample.body, env);

      // Update with enrichment
      await env.feedback_db
        .prepare(
          `UPDATE feedback 
           SET sentiment = ?, themes = ?, urgency = ?, summary = ?, suggested_action = ?, 
               analysis_status = 'enriched', enriched_at = ?
           WHERE feedback_id = ?`
        )
        .bind(
          enrichment.sentiment,
          JSON.stringify(enrichment.themes),
          enrichment.urgency,
          enrichment.summary,
          enrichment.suggested_action,
          new Date().toISOString(),
          feedbackId
        )
        .run();

      // Generate embedding
      try {
        const embeddingResponse = (await env.AI.run('@cf/baai/bge-base-en-v1.5', {
          text: `${sample.title} ${sample.body}`,
        })) as { data: number[][] };

        await env.VECTORIZE.upsert([
          {
            id: feedbackId,
            values: embeddingResponse.data[0],
            metadata: { source: sample.source, sentiment: enrichment.sentiment },
          },
        ]);
      } catch (error) {
        console.error('Embedding failed for', feedbackId, error);
      }

      successCount++;
      results.push({ feedbackId, status: 'success' });
    } catch (error) {
      failCount++;
      results.push({ sample: sample.title, status: 'failed', error: error instanceof Error ? error.message : 'Unknown error' });
    }
  }

  return jsonResponse({ successCount, failCount, results }, 200, corsHeaders);
}
