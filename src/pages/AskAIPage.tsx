import { useState } from 'react';
import { Bot, Send, User } from 'lucide-react';
import { apiRequest } from '../api.ts';

interface AskAIPageProps {
  geminiConfigured: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  source?: 'Gemini' | 'Rule-based';
  note?: string;
}

const SUGGESTED_QUESTIONS = [
  'Which village needs help first?',
  'Where can we find drinking water?',
  'Which vehicles are available?',
  'Why was this route selected?',
  'What happens if a road is blocked?',
  'How many deliveries are completed?',
  "Summarize today's emergency operations.",
];

export function AskAIPage({ geminiConfigured }: AskAIPageProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hello! Ask me about current emergency requests, available warehouse supplies, vehicles, routes, weather conditions, or delivery progress. Answers use your live operational data and never approve deliveries without your permission.',
      source: geminiConfigured ? 'Gemini' : 'Rule-based',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  async function submitQuestion(questionText: string) {
    const q = questionText.trim();
    if (!q || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await apiRequest<{
        answer: string;
        source: 'Gemini' | 'Rule-based';
        cached?: boolean;
        note?: string;
      }>('/api/ai/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          source: res.source,
          note: res.note,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to answer right now.',
          source: 'Rule-based',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-white">Ask AI</h2>
        <p className="mt-1 text-sm text-slate-400">
          {geminiConfigured
            ? 'Powered by Gemini using live operational data (with automatic rule-based fallback if quota is reached).'
            : 'Running in Rule-based operational Q&A mode (connect a Gemini API key on the server to enable natural AI reasoning).'}
        </p>
      </div>

      {/* Suggested Questions */}
      <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(q)}
            className="rounded-lg border border-slate-700/70 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <section className="glass-panel rounded-2xl overflow-hidden">
        <div className="max-h-[440px] overflow-y-auto p-5 space-y-4">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex items-start gap-3 ${m.role === 'user' ? 'justify-end' : ''}`}
            >
              {m.role === 'assistant' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
                  <Bot className="h-4 w-4" />
                </div>
              )}

              <div
                className={`max-w-2xl rounded-xl px-4 py-3 text-sm ${
                  m.role === 'user'
                    ? 'bg-cyan-500 text-slate-950 font-medium'
                    : 'border border-slate-800 bg-slate-950/75 text-slate-200'
                }`}
              >
                <div className="whitespace-pre-line leading-relaxed">{m.text}</div>
                {m.role === 'assistant' && m.source && (
                  <div className="mt-2 text-[11px] text-slate-400">
                    Answer source: <strong className="text-slate-200">{m.source}</strong>
                    {m.note ? ` · ${m.note}` : ''}
                  </div>
                )}
              </div>

              {m.role === 'user' && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="text-xs text-cyan-300">
              Checking live operational data...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="flex items-center gap-2 border-t border-slate-800/80 bg-slate-950/60 p-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question about requests, supplies, vehicles, weather, or routes..."
            aria-label="Ask a question"
            className="flex-1 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="h-4 w-4" /> Ask
          </button>
        </form>
      </section>
    </div>
  );
}
