// A "practice brain" with canned lines, only for testing the show flow with
// `npm run fake` when you have no AI key yet. It is NOT used in real mode.

class MockBrain {
  constructor() { this.lastError = ''; this.n = 0; }

  async generate({ mode, bundle, opponent, topic, host = 'hostA' }) {
    this.n++;
    if (mode === 'opponent') {
      const what = opponent && opponent.text ? `"${opponent.text}"` : (opponent && opponent.kind) || 'something';
      return [{ speaker: host, text: `Practice reply to the opponent: ${what}`, emotion: 'sarcastic', gesture: 'point' }];
    }
    if (mode === 'topic') return [{ speaker: host, text: `Practice line ${this.n} about ${topic}.`, emotion: 'neutral' }];
    const c = bundle && bundle.chats && bundle.chats[0];
    return [{ speaker: host, text: c ? `Practice mode! ${c.name} said: ${c.text}` : `Practice line ${this.n}.`, emotion: 'happy' }];
  }
}

module.exports = { MockBrain };
