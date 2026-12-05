require('dotenv').config();
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const {
  formatInput,
  initTier2Classifier,
  classifyIncidentTier2,
} = require('../src/services/spamClassifier.service');
const { validateIncidentText } = require('../src/services/aiVerification.service');

describe('Tier 2 CPU ONNX Spam Classifier (DeBERTa-v3-xsmall)', () => {
  let ready = false;

  before(async () => {
    ready = await initTier2Classifier();
  });

  it('formats category, title, and description to match training schema', () => {
    assert.equal(
      formatInput('fire', 'Building fire', 'Heavy smoke on 3rd floor'),
      '[category: fire] Building fire | Heavy smoke on 3rd floor'
    );
    assert.equal(
      formatInput('hazard', 'Open manhole', ''),
      '[category: hazard] Open manhole'
    );
  });

  it('passes genuine safety incidents on CPU', async (t) => {
    if (!ready) return t.skip('Tier 2 ONNX model not available');

    const cases = [
      { category: 'fire', title: 'Smoke from third floor apartment', description: 'Residents running out, flames visible' },
      { category: 'medical', title: 'man fell down hurt leg', description: 'bleeding need help fast' },
      { category: 'other', title: 'Something weird outside', description: 'Loud bang and smell of gas near station' },
    ];

    for (const c of cases) {
      const res = await classifyIncidentTier2(c);
      assert.equal(res.available, true);
      assert.equal(res.tier, 'tier2_deberta_onnx');
      assert.equal(res.decision, 'pass', `Expected pass for "${c.title}", got ${res.decision} (${JSON.stringify(res.probabilities)})`);
      assert.equal(res.is_spam, false);
      assert.equal(res.label, 'genuine');
    }
  });

  it('rejects spam and promotional content on CPU', async (t) => {
    if (!ready) return t.skip('Tier 2 ONNX model not available');

    const cases = [
      { category: 'other', title: 'Free crypto giveaway', description: 'Click link to win 5000 dollars now' },
      { category: 'traffic', title: 'Earn 500 dollars from home', description: 'DM me on whatsapp for easy daily income' },
    ];

    for (const c of cases) {
      const res = await classifyIncidentTier2(c);
      assert.equal(res.available, true);
      assert.equal(res.decision, 'reject', `Expected reject for "${c.title}", got ${res.decision} (${JSON.stringify(res.probabilities)})`);
      assert.equal(res.is_spam, true);
      assert.equal(res.label, 'spam');
    }
  });

  it('rejects casual off-topic chatter on CPU', async (t) => {
    if (!ready) return t.skip('Tier 2 ONNX model not available');

    const res = await classifyIncidentTier2({
      category: 'noise',
      title: 'Good morning everyone',
      description: 'Hope you have a great sunny day ahead',
    });

    assert.equal(res.available, true);
    assert.equal(res.decision, 'reject');
    assert.equal(res.is_spam, true);
    assert.equal(res.label, 'off_topic');
  });

  it('handles borderline Tier 1 escalation through Tier 2 in validateIncidentText', async (t) => {
    if (!ready) return t.skip('Tier 2 ONNX model not available');

    const res = await validateIncidentText(
      'other',
      'Something weird outside',
      'Not sure what is going on'
    );

    assert.equal(res.tier, 'tier2_deberta_onnx');
    assert.ok(['pass', 'reject'].includes(res.decision));
    assert.ok(res.probabilities && typeof res.probabilities.genuine === 'number');
  });
});
