import { useState, useEffect } from 'react';
import './App.css';

// Types
interface Feedback {
  feedback_id: string;
  source: string;
  title: string;
  body: string;
  user_segment?: string;
  product_area?: string;
  sentiment?: 'negative' | 'neutral' | 'positive';
  themes?: string;
  urgency?: number;
  summary?: string;
  suggested_action?: string;
  received_at: string;
  analysis_status: string;
  resolved?: boolean;
  in_todo?: boolean;
}

interface Comment {
  comment_id: string;
  user: string;
  text: string;
  created_at: string;
  mentions: string[];
  summary?: string;
  suggested_action?: string;
  resolved?: boolean;
  in_todo?: boolean;
}

// TodoItem is just a Feedback item (no separate type needed)
type TodoItem = Feedback;

interface Stats {
  total_feedback: number;
  total_clusters: number;
  by_sentiment: Array<{ sentiment: string; count: number }>;
  by_source: Array<{ source: string; count: number }>;
}

function App() {
  const [activeTab, setActiveTab] = useState<'stats' | 'issues' | 'praise' | 'requests' | 'resolved' | 'all' | 'todo'>('stats');
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Feedback[]>([]);
  const [searchPerformed, setSearchPerformed] = useState(false);
  const [searchFallback, setSearchFallback] = useState(false);

  // Filters
  const [sourceFilter, setSourceFilter] = useState('');
  const [themeFilter, setThemeFilter] = useState('');
  const [productAreaFilter, setProductAreaFilter] = useState('');

  // Detail view
  const [selectedFeedback, setSelectedFeedback] = useState<Feedback | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');

  // Todo list
  const [todoList, setTodoList] = useState<TodoItem[]>([]);

  // Extract unique themes and product areas
  const allThemes = Array.from(
    new Set(feedback.filter((f) => f.themes).flatMap((f) => JSON.parse(f.themes!)))
  ).sort();

  const allProductAreas = Array.from(
    new Set(feedback.filter((f) => f.product_area).map((f) => f.product_area!))
  ).sort();

  // Fetch feedback
  const fetchFeedback = async () => {
    try {
      const params = new URLSearchParams();
      if (sourceFilter) params.append('source', sourceFilter);
      params.append('limit', '100');

      const res = await fetch(`/api/feedback?${params}`);
      const data = await res.json();
      let results = data.feedback || [];

      // Client-side filtering
      if (themeFilter) {
        results = results.filter((f: Feedback) =>
          f.themes && JSON.parse(f.themes).includes(themeFilter)
        );
      }
      if (productAreaFilter) {
        results = results.filter((f: Feedback) => f.product_area === productAreaFilter);
      }

      setFeedback(results);

      // Populate todo list from database (SQLite returns 0/1 for booleans)
      const todoItems = results.filter((f: Feedback) => Boolean(f.in_todo));
      setTodoList(todoItems);
    } catch (error) {
      console.error('Failed to fetch feedback:', error);
    }
  };

  // Semantic search
  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setSearchPerformed(false);
      setSearchFallback(false);
      return;
    }

    setSearchPerformed(true);
    try {
      const res = await fetch('/api/feedback/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery }),
      });
      const data = await res.json();
      setSearchResults(data.results || []);
      setSearchFallback(data.fallback || false);
    } catch (error) {
      console.error('Search failed:', error);
      setSearchResults([]);
      setSearchFallback(false);
    }
  };

  // Fetch stats
  const fetchStats = async () => {
    try {
      const res = await fetch('/api/stats');
      const data = await res.json();
      setStats(data);
    } catch (error) {
      console.error('Failed to fetch stats:', error);
    }
  };

  // Poll for updates
  useEffect(() => {
    fetchFeedback();
    fetchStats();

    const interval = setInterval(() => {
      fetchFeedback();
      fetchStats();
    }, 5000);

    return () => clearInterval(interval);
  }, [sourceFilter, themeFilter, productAreaFilter]);

  // Load sample data
  const handleLoadSampleData = async () => {
    if (!confirm('This will add 10 sample feedback items. Continue?')) return;

    setBatchLoading(true);
    try {
      const res = await fetch('/api/feedback/batch', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        alert(`Loaded ${data.successCount} items successfully`);
        fetchFeedback();
        fetchStats();
      }
    } catch (error) {
      console.error('Failed to load sample data:', error);
    } finally {
      setBatchLoading(false);
    }
  };

  // Open detail view
  const openDetail = (item: Feedback) => {
    setSelectedFeedback(item);
    // Mock comments - in production would fetch from API
    setComments([
      {
        comment_id: '1',
        user: 'sarah@company.com',
        text: 'Looking into this now. @john can you check the auth flow?',
        created_at: new Date(Date.now() - 3600000).toISOString(),
        mentions: ['john'],
      },
    ]);
  };

  // Add comment
  const addComment = () => {
    if (!newComment.trim()) return;

    const mentions = newComment.match(/@(\w+)/g)?.map((m) => m.slice(1)) || [];
    const comment: Comment = {
      comment_id: Date.now().toString(),
      user: 'you@company.com',
      text: newComment,
      created_at: new Date().toISOString(),
      mentions,
    };

    setComments([...comments, comment]);
    setNewComment('');
  };

  // Mark as resolved/unresolve - WITH DATABASE PERSISTENCE
  const markResolved = async (feedbackId: string, currentlyResolved: boolean) => {
    const newResolvedState = !currentlyResolved;

    try {
      // Update in database
      await fetch(`/api/feedback/${feedbackId}/resolved`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolved: newResolvedState }),
      });

      // Update local state
      setFeedback(feedback.map((f) => {
        if (f.feedback_id === feedbackId) {
          return {
            ...f,
            resolved: newResolvedState,
            in_todo: newResolvedState ? false : f.in_todo  // Remove from todo if resolved
          };
        }
        return f;
      }));

      // Update selected feedback in modal
      if (selectedFeedback?.feedback_id === feedbackId) {
        setSelectedFeedback({
          ...selectedFeedback,
          resolved: newResolvedState,
          in_todo: newResolvedState ? false : selectedFeedback.in_todo
        });
      }

      // Remove from to-do list if marking as resolved
      if (newResolvedState) {
        setTodoList(todoList.filter((t) => t.feedback_id !== feedbackId));
      }
    } catch (error) {
      console.error('Failed to update resolved status:', error);
    }
  };

  // Add to todo - WITH DATABASE PERSISTENCE
  const addToTodo = async (item: Feedback) => {
    if (todoList.some((t) => t.feedback_id === item.feedback_id)) return;

    try {
      // Update in database
      await fetch(`/api/feedback/${item.feedback_id}/todo`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ in_todo: true }),
      });

      // Update local state
      setTodoList([...todoList, { ...item, in_todo: true }]);
      setFeedback(feedback.map((f) =>
        f.feedback_id === item.feedback_id ? { ...f, in_todo: true } : f
      ));
      if (selectedFeedback?.feedback_id === item.feedback_id) {
        setSelectedFeedback({ ...selectedFeedback, in_todo: true });
      }
    } catch (error) {
      console.error('Failed to add to todo:', error);
    }
  };

  // Remove from todo - WITH DATABASE PERSISTENCE
  const removeFromTodo = async (feedbackId: string) => {
    try {
      // Update in database
      await fetch(`/api/feedback/${feedbackId}/todo`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ in_todo: false }),
      });

      // Update local state
      setTodoList(todoList.filter((t) => t.feedback_id !== feedbackId));
      setFeedback(feedback.map((f) =>
        f.feedback_id === feedbackId ? { ...f, in_todo: false } : f
      ));
      if (selectedFeedback?.feedback_id === feedbackId) {
        setSelectedFeedback({ ...selectedFeedback, in_todo: false });
      }
    } catch (error) {
      console.error('Failed to remove from todo:', error);
    }
  };

  // Filter feedback by type (SQLite returns 0/1 for booleans, so use Boolean conversion)
  const issues = feedback.filter((f) => f.sentiment === 'negative' && !Boolean(f.resolved));
  const praise = feedback.filter((f) => f.sentiment === 'positive');
  const requests = feedback.filter((f) => f.suggested_action === 'feature_request');
  const resolved = feedback.filter((f) => Boolean(f.resolved));

  // Render sentiment badge
  const SentimentBadge = ({ sentiment }: { sentiment?: string }) => {
    if (!sentiment) return <span className="badge badge-gray">pending</span>;
    return <span className={`badge badge-${sentiment}`}>{sentiment}</span>;
  };

  // Render feedback list
  const FeedbackList = ({ items, showUrgency = true }: { items: Feedback[]; showUrgency?: boolean }) => (
    <div className="feedback-list">
      {items.length === 0 && (
        <div className="empty-state">
          <p>No feedback in this category yet.</p>
        </div>
      )}

      {items.map((item) => (
        <div
          key={item.feedback_id}
          className={`feedback-card ${Boolean(item.resolved) ? 'resolved' : ''}`}
          onClick={() => openDetail(item)}
        >
          <div className="feedback-header">
            <div className="feedback-meta">
              <span className="source-badge">{item.source}</span>
              <SentimentBadge sentiment={item.sentiment} />
              {showUrgency && item.urgency && item.urgency > 0 && item.sentiment !== 'positive' && (
                <span className="urgency">Urgency: {item.urgency}/5</span>
              )}
              {Boolean(item.resolved) && <span className="badge badge-resolved">Resolved</span>}
              {Boolean(item.in_todo) && <span className="badge badge-todo">In To Do</span>}
            </div>
            <span className="timestamp">{new Date(item.received_at).toLocaleString()}</span>
          </div>

          <h3 className="feedback-title">{item.title}</h3>

          {item.summary && (
            <p className="feedback-summary">
              <strong>AI Summary:</strong> {item.summary}
            </p>
          )}

          <p className="feedback-body">{item.body}</p>

          <div className="feedback-footer">
            {item.themes && (
              <div className="themes">
                {JSON.parse(item.themes).map((theme: string, i: number) => (
                  <span key={i} className="theme-tag">
                    {theme}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="app">
      <header className="header">
        <h1>Feedback Intelligence Hub</h1>
        <p className="subtitle">Product feedback analysis powered by Cloudflare Workers AI</p>

        <div className="header-controls">
          <div className="search-bar">
            <input
              type="text"
              placeholder="Semantic search... (e.g., 'login problems', 'performance issues')"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
            />
            <button onClick={handleSearch}>Search</button>
          </div>

          <button className="btn-load-sample" onClick={handleLoadSampleData} disabled={batchLoading}>
            {batchLoading ? 'Loading...' : 'Load Sample Data'}
          </button>
        </div>

        {searchPerformed && (
          <div className="search-results">
            <div className="search-header">
              <h3>Search Results ({searchResults.length})</h3>
              {searchFallback && (
                <span className="search-fallback-notice">Using text search (Vectorize unavailable locally)</span>
              )}
              <button className="close-search" onClick={() => { setSearchResults([]); setSearchPerformed(false); setSearchFallback(false); }}>
                Close
              </button>
            </div>
            {searchResults.length === 0 ? (
              <div className="search-empty">
                <p>No results found for "{searchQuery}"</p>
                <p className="search-hint">Try different keywords or check your spelling</p>
              </div>
            ) : (
              <FeedbackList items={searchResults} />
            )}
          </div>
        )}
      </header>

      <nav className="tabs">
        <button className={activeTab === 'stats' ? 'tab active' : 'tab'} onClick={() => setActiveTab('stats')}>
          Stats
        </button>
        <button className={activeTab === 'all' ? 'tab active' : 'tab'} onClick={() => setActiveTab('all')}>
          All ({feedback.length})
        </button>
        <button className={activeTab === 'issues' ? 'tab active' : 'tab'} onClick={() => setActiveTab('issues')}>
          Issues ({issues.length})
        </button>
        <button className={activeTab === 'requests' ? 'tab active' : 'tab'} onClick={() => setActiveTab('requests')}>
          Requests ({requests.length})
        </button>
        <button className={activeTab === 'praise' ? 'tab active' : 'tab'} onClick={() => setActiveTab('praise')}>
          Praise ({praise.length})
        </button>
        <button className={activeTab === 'resolved' ? 'tab active' : 'tab'} onClick={() => setActiveTab('resolved')}>
          Resolved ({resolved.length})
        </button>
        <div className="tab-spacer"></div>
        <button className={activeTab === 'todo' ? 'tab active tab-todo' : 'tab tab-todo'} onClick={() => setActiveTab('todo')}>
          To Do ({todoList.length})
        </button>
      </nav>

      <main className="content">
        {/* Stats Tab */}
        {activeTab === 'stats' && stats && (
          <div className="stats">
            <h2>Dashboard</h2>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-value">{stats.total_feedback}</div>
                <div className="stat-label">Total Feedback</div>
              </div>

              <div className="stat-card urgent">
                <div className="stat-value">{issues.length}</div>
                <div className="stat-label">Issues to Address</div>
              </div>

              <div className="stat-card positive">
                <div className="stat-value">{praise.length}</div>
                <div className="stat-label">Positive Feedback</div>
              </div>

              <div className="stat-card neutral">
                <div className="stat-value">{requests.length}</div>
                <div className="stat-label">Feature Requests</div>
              </div>
            </div>

            <div className="charts">
              <div className="chart-card">
                <h3>By Sentiment</h3>
                {stats.by_sentiment.map((item) => (
                  <div key={item.sentiment} className="chart-row">
                    <SentimentBadge sentiment={item.sentiment} />
                    <div className="chart-bar">
                      <div
                        className={`chart-fill sentiment-${item.sentiment}`}
                        style={{
                          width: `${(item.count / stats.total_feedback) * 100}%`,
                        }}
                      />
                    </div>
                    <span>{item.count}</span>
                  </div>
                ))}
              </div>

              <div className="chart-card">
                <h3>By Source</h3>
                {stats.by_source.map((item) => (
                  <div key={item.source} className="chart-row">
                    <span className="source-label">{item.source}</span>
                    <div className="chart-bar">
                      <div
                        className="chart-fill"
                        style={{
                          width: `${(item.count / stats.total_feedback) * 100}%`,
                        }}
                      />
                    </div>
                    <span>{item.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Issues Tab */}
        {activeTab === 'issues' && (
          <div className="feedback-tab">
            <div className="tab-header">
              <h2>Issues & Problems</h2>
              <p className="tab-description">Bugs, errors, and things that need fixing</p>
            </div>

            <div className="filters">
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="">All Sources</option>
                <option value="GitHub">GitHub</option>
                <option value="Support">Support</option>
                <option value="Discord">Discord</option>
                <option value="Email">Email</option>
                <option value="Reddit">Reddit</option>
              </select>

              <select value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
                <option value="">All Themes</option>
                {allThemes.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>

              <select value={productAreaFilter} onChange={(e) => setProductAreaFilter(e.target.value)}>
                <option value="">All Product Areas</option>
                {allProductAreas.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>

            <FeedbackList items={issues} showUrgency={true} />
          </div>
        )}

        {/* Praise Tab */}
        {activeTab === 'praise' && (
          <div className="feedback-tab">
            <div className="tab-header">
              <h2>Positive Feedback</h2>
              <p className="tab-description">Things users love and appreciate</p>
            </div>

            <div className="filters">
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="">All Sources</option>
                <option value="GitHub">GitHub</option>
                <option value="Support">Support</option>
                <option value="Discord">Discord</option>
                <option value="Email">Email</option>
                <option value="Reddit">Reddit</option>
              </select>

              <select value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
                <option value="">All Themes</option>
                {allThemes.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>
            </div>

            <FeedbackList items={praise} showUrgency={false} />
          </div>
        )}

        {/* Requests Tab */}
        {activeTab === 'requests' && (
          <div className="feedback-tab">
            <div className="tab-header">
              <h2>Feature Requests</h2>
              <p className="tab-description">New features and improvements users want</p>
            </div>

            <div className="filters">
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="">All Sources</option>
                <option value="GitHub">GitHub</option>
                <option value="Support">Support</option>
                <option value="Discord">Discord</option>
                <option value="Email">Email</option>
                <option value="Reddit">Reddit</option>
              </select>

              <select value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
                <option value="">All Themes</option>
                {allThemes.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>
            </div>

            <FeedbackList items={requests} showUrgency={false} />
          </div>
        )}

        {/* Resolved Tab */}
        {activeTab === 'resolved' && (
          <div className="feedback-tab">
            <div className="tab-header">
              <h2>Resolved Feedback</h2>
              <p className="tab-description">Issues that have been marked as resolved</p>
            </div>

            <div className="filters">
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="">All Sources</option>
                <option value="GitHub">GitHub</option>
                <option value="Support">Support</option>
                <option value="Discord">Discord</option>
                <option value="Email">Email</option>
                <option value="Reddit">Reddit</option>
              </select>

              <select value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
                <option value="">All Themes</option>
                {allThemes.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>
            </div>

            <FeedbackList items={resolved} showUrgency={true} />
          </div>
        )}

        {/* All Feedback Tab */}
        {activeTab === 'all' && (
          <div className="feedback-tab">
            <div className="tab-header">
              <h2>All Feedback</h2>
              <p className="tab-description">Unfiltered view of all submissions</p>
            </div>

            <div className="filters">
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="">All Sources</option>
                <option value="GitHub">GitHub</option>
                <option value="Support">Support</option>
                <option value="Discord">Discord</option>
                <option value="Email">Email</option>
                <option value="Reddit">Reddit</option>
              </select>

              <select value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
                <option value="">All Themes</option>
                {allThemes.map((theme) => (
                  <option key={theme} value={theme}>
                    {theme}
                  </option>
                ))}
              </select>

              <select value={productAreaFilter} onChange={(e) => setProductAreaFilter(e.target.value)}>
                <option value="">All Product Areas</option>
                {allProductAreas.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>

            <FeedbackList items={feedback} showUrgency={true} />
          </div>
        )}

        {/* To Do Tab */}
        {activeTab === 'todo' && (
          <div className="todo-tab">
            <div className="tab-header">
              <h2>To Do List</h2>
              <p className="tab-description">Feedback items you're tracking</p>
            </div>

            {todoList.length === 0 && (
              <div className="empty-state">
                <p>No items in your to do list yet. Click "Add to To Do" on any feedback item.</p>
              </div>
            )}

            <div className="todo-list">
              {todoList.map((item) => {
                const fullFeedback = feedback.find((f) => f.feedback_id === item.feedback_id);
                return fullFeedback ? (
                  <div key={item.feedback_id} className="todo-item">
                    <div className="todo-header">
                      <h3 onClick={() => openDetail(fullFeedback)}>{item.title}</h3>
                      <button className="btn-remove" onClick={() => removeFromTodo(item.feedback_id)}>
                        Remove
                      </button>
                    </div>
                    <span className="todo-meta">
                      {item.sentiment && <span className={`badge badge-${item.sentiment}`}>{item.sentiment}</span>}
                      <span className="todo-date">Added: {new Date(item.received_at).toLocaleDateString()}</span>
                    </span>
                  </div>
                ) : null;
              })}
            </div>
          </div>
        )}
      </main>

      {/* Detail Modal */}
      {selectedFeedback && (
        <div className="modal-overlay" onClick={() => setSelectedFeedback(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Feedback Detail</h2>
              <button className="close-btn" onClick={() => setSelectedFeedback(null)}>×</button>
            </div>

            <div className="modal-body">
              <div className="detail-meta">
                <span className="source-badge">{selectedFeedback.source}</span>
                <SentimentBadge sentiment={selectedFeedback.sentiment} />
                {selectedFeedback.urgency && selectedFeedback.urgency > 0 && selectedFeedback.sentiment !== 'positive' && (
                  <span className="urgency">Urgency: {selectedFeedback.urgency}/5</span>
                )}
                {Boolean(selectedFeedback.resolved) && <span className="badge badge-resolved">Resolved</span>}
              </div>

              <h3>{selectedFeedback.title}</h3>

              {selectedFeedback.summary && (
                <div className="detail-summary">
                  <strong>AI Summary:</strong> {selectedFeedback.summary}
                </div>
              )}

              <div className="detail-body">
                <strong>Full Feedback:</strong>
                <p>{selectedFeedback.body}</p>
              </div>

              {selectedFeedback.themes && (
                <div className="detail-themes">
                  <strong>Themes:</strong>
                  {JSON.parse(selectedFeedback.themes).map((theme: string, i: number) => (
                    <span key={i} className="theme-tag">
                      {theme}
                    </span>
                  ))}
                </div>
              )}

              <div className="detail-actions">
                <button
                  className={Boolean(selectedFeedback.resolved) ? "btn-action btn-unresolve" : "btn-action btn-resolve"}
                  onClick={() => markResolved(selectedFeedback.feedback_id, Boolean(selectedFeedback.resolved))}
                >
                  {Boolean(selectedFeedback.resolved) ? 'Unresolve' : 'Mark as Resolved'}
                </button>
                {!Boolean(selectedFeedback.in_todo) && (
                  <button
                    className="btn-action btn-todo"
                    onClick={() => addToTodo(selectedFeedback)}
                  >
                    Add to To Do
                  </button>
                )}
              </div>

              <div className="comments-section">
                <h4>Comments & Discussion</h4>

                <div className="comments-list">
                  {comments.map((comment) => (
                    <div key={comment.comment_id} className="comment">
                      <div className="comment-header">
                        <strong>{comment.user}</strong>
                        <span className="comment-time">
                          {new Date(comment.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p>{comment.text}</p>
                      {comment.mentions && comment.mentions.length > 0 && (
                        <div className="comment-mentions">
                          Mentioned: {comment.mentions.map((m) => `@${m}`).join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="comment-input">
                  <textarea
                    placeholder="Add a comment... Use @username to mention someone"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    rows={3}
                  />
                  <button className="btn-comment" onClick={addComment}>
                    Post Comment
                  </button>
                  <p className="mention-hint">Tip: Use @username to notify team members</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
