// AI Enrichment for Feedback Analysis
interface AIEnrichmentResult {
    sentiment: 'negative' | 'neutral' | 'positive';
    themes: string[];
    urgency: number;
    summary: string;
    suggested_action: 'investigate' | 'triage' | 'respond' | 'feature_request';
}

export async function enrichFeedbackWithAI(title: string, body: string, env: Env): Promise<AIEnrichmentResult> {
    const prompt = `Analyze this user feedback and extract actionable insights.

Title: ${title}
Body: ${body}

CLASSIFICATION RULES:
1. **BUGS/ERRORS/BROKEN FEATURES** → sentiment="negative", urgency=3-5
   - Server errors, crashes, failures = HIGH urgency (4-5)
   - Data loss, security issues = CRITICAL urgency (5)
   - UI glitches, minor bugs = MEDIUM urgency (3)

2. **Feature requests/suggestions** → sentiment="neutral", urgency=1-2, suggested_action="feature_request"

3. **Praise/thanks** → sentiment="positive", urgency=0

URGENCY SCALE (ONLY for negative feedback):
5 = Critical: Data loss, security breach, total system failure
4 = High: Major functionality broken, affecting many users
3 = Medium: Noticeable problem, impacting workflow
2 = Low: Minor inconvenience
1 = Trivial: Cosmetic issue
0 = Not applicable (for positive/neutral feedback)

THEMES: Extract specific, relevant technical themes like:
- "webhooks", "api", "authentication", "payment", "performance", "ui", "mobile", "notifications", "integrations"
- Avoid generic terms like "general"

Return ONLY valid JSON:
{
  "sentiment": "negative" | "neutral" | "positive",
  "themes": ["specific_theme1", "specific_theme2"],
  "urgency": 0-5,
  "summary": "one clear sentence describing the issue",
  "suggested_action": "investigate" | "triage" | "respond" | "feature_request"
}`;

    try {
        // Using Llama 3.1 70B for better accuracy
        const response = (await env.AI.run('@cf/meta/llama-3.1-70b-instruct' as any, {
            messages: [
                {
                    role: 'system',
                    content: 'You are an expert at analyzing user feedback. You excel at identifying URGENT ISSUES and extracting specific technical themes. Always return valid JSON.',
                },
                { role: 'user', content: prompt },
            ],
        })) as { response?: string };

        const text = response.response || '';
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
            throw new Error('No JSON found in AI response');
        }
        const result = JSON.parse(jsonMatch[0]);

        // Post-processing: enforce rules
        if (result.suggested_action === 'feature_request') {
            result.sentiment = 'neutral';
            result.urgency = Math.min(result.urgency || 2, 2);
        }

        if (result.sentiment === 'positive') {
            result.urgency = 0;
        }

        // If sentiment is negative and urgency is low, bump it up
        if (result.sentiment === 'negative' && result.urgency < 3) {
            result.urgency = 3;
        }

        return result;
    } catch (error) {
        console.error('Failed to parse AI response:', error);
        return {
            sentiment: 'neutral',
            themes: ['general'],
            urgency: 3,
            summary: title,
            suggested_action: 'triage',
        };
    }
}
