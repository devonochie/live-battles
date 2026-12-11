// A tiny Gemini client that looks like the Groq one (client.chat.completions.create),
// so the brain can use both the same way. No extra package needed (uses fetch).

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

class GeminiClient {
  constructor({ apiKey, timeoutMs = 8000, fetchImpl = fetch }) {
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this.chat = { completions: { create: req => this._create(req) } };
  }

  async _create({ model, messages, temperature, max_tokens }) {
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    const contents = messages
      .filter(m => m.role !== 'system')
      .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));

    const body = {
      contents,
      generationConfig: {
        temperature,
        // room for the model's own thinking, so the JSON is not cut off
        maxOutputTokens: Math.max(max_tokens || 0, 1500),
        responseMimeType: 'application/json'
      }
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`Gemini ${res.status}: ${text.slice(0, 150)}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    return { choices: [{ message: { content: text } }] };
  }
}

module.exports = { GeminiClient };