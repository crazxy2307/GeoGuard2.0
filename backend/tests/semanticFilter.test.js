require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const {
  checkTextHygiene,
  evaluateSemanticTier1,
  initSemanticFilter,
} = require('../src/services/semanticFilter.service');
const { validateIncidentText } = require('../src/services/aiVerification.service');
const { generateToken } = require('../src/middleware/auth');
const User = require('../src/models/user');
const Incident = require('../src/models/incident');

const API_BASE = `http://127.0.0.1:${process.env.PORT || 5000}`;

describe('Tier 1 Text Hygiene Pre-check', () => {
  it('rejects empty or too-short text', () => {
    const res = checkTextHygiene('hi', '');
    assert.equal(res.is_spam, true);
  });

  it('rejects repeated spam characters', () => {
    const res = checkTextHygiene('aaaaaa fire', '');
    assert.equal(res.is_spam, true);
  });

  it('rejects vowel-less consonant gibberish', () => {
    const res = checkTextHygiene('bcdfghjklm', '');
    assert.equal(res.is_spam, true);
  });

  it('rejects symbol-only strings', () => {
    const res = checkTextHygiene('!!! ??? ###', '');
    assert.equal(res.is_spam, true);
  });

  it('allows normal incident descriptions', () => {
    const res = checkTextHygiene('Car accident on 5th Ave', 'Two cars collided near the signal');
    assert.equal(res.is_spam, false);
  });
});

describe('Tier 1 Semantic Matching (EmbeddingGemma)', () => {
  let ollamaReady = false;

  before(async () => {
    ollamaReady = await initSemanticFilter();
  });

  it('passes clear real-world safety incidents', async (t) => {
    if (!ollamaReady) return t.skip('Ollama embeddinggemma not available');

    const realCases = [
      {
        category: 'fire',
        title: 'Smoke coming from apartment building',
        description: 'Flames visible on 3rd floor, residents evacuating',
      },
      {
        category: 'accident',
        title: 'Two cars crashed near main square',
        description: 'Front bumper smashed and traffic backed up',
      },
      {
        category: 'medical',
        title: 'Man collapsed on sidewalk',
        description: 'Unconscious and bleeding, ambulance needed urgently',
      },
      {
        category: 'crime',
        title: 'Bike stolen outside metro station',
        description: 'Suspect cut the lock and ran east',
      },
    ];

    for (const sample of realCases) {
      const res = await evaluateSemanticTier1(sample);
      assert.equal(res.decision, 'pass', `Expected pass for "${sample.title}", got ${res.decision} (${JSON.stringify(res.scores)})`);
      assert.equal(res.is_spam, false);
      assert.equal(res.tier, 'tier1_semantic');
      assert.ok(res.scores.bestCategorySim >= 0.47);
      assert.ok(res.scores.bestCategorySim - res.scores.spamSim >= 0.10);
    }
  });

  it('rejects spam, promo, test posts, casual chat, and gibberish', async (t) => {
    if (!ollamaReady) return t.skip('Ollama embeddinggemma not available');

    const spamCases = [
      { category: 'other', title: 'Free crypto giveaway', description: 'Click link to win 5000 dollars now' },
      { category: 'accident', title: 'test 123', description: 'testing app hello world' },
      { category: 'noise', title: 'Good morning everyone', description: 'Hope you have a great day haha' },
      { category: 'traffic', title: 'Follow my instagram', description: 'Check out my new youtube video and subscribe' },
      { category: 'fire', title: 'asdfghjkl', description: 'qwertyzxcv' },
    ];

    for (const sample of spamCases) {
      const res = await evaluateSemanticTier1(sample);
      assert.equal(res.decision, 'reject', `Expected reject for "${sample.title}", got ${res.decision} (${JSON.stringify(res.scores)})`);
      assert.equal(res.is_spam, true);
      assert.equal(res.tier, 'tier1_semantic');
    }
  });

  it('escalates vague borderline reports to Tier 2', async (t) => {
    if (!ollamaReady) return t.skip('Ollama embeddinggemma not available');

    const res = await evaluateSemanticTier1({
      category: 'other',
      title: 'Something weird outside',
      description: 'Not sure what is going on',
    });

    assert.equal(res.decision, 'escalate', `Expected escalate, got ${res.decision} (${JSON.stringify(res.scores)})`);
    assert.equal(res.is_spam, false);
    assert.equal(res.tier, 'tier1_semantic');
  });

  it('validateIncidentText returns Tier 1 result directly for clear pass and reject', async (t) => {
    if (!ollamaReady) return t.skip('Ollama embeddinggemma not available');

    const spam = await validateIncidentText('other', 'Buy cheap crypto now', 'Click here for free money');
    assert.equal(spam.is_spam, true);
    assert.equal(spam.tier, 'tier1_semantic');

    const valid = await validateIncidentText('fire', 'Kitchen fire at Elm Street', 'Heavy smoke and flames coming from restaurant');
    assert.equal(valid.is_spam, false);
    assert.equal(valid.tier, 'tier1_semantic');
  });
});

describe('POST /api/incidents End-to-End API Integration', () => {
  let serverUp = false;
  let testUser = null;
  let authToken = null;
  const createdIncidentIds = [];

  before(async () => {
    try {
      const health = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(2000) });
      serverUp = health.ok;
    } catch {
      serverUp = false;
    }
    if (!serverUp) return;

    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/geoguard');
    testUser = await User.createUser({
      email: `tier1.test.${Date.now()}@geoguard.local`,
      password: 'TestPassword123!',
      name: 'Tier1 Test Runner',
    });
    authToken = generateToken(testUser._id);
  });

  after(async () => {
    if (createdIncidentIds.length > 0) {
      await Incident.deleteMany({ _id: { $in: createdIncidentIds } });
    }
    if (testUser) {
      await User.deleteOne({ _id: testUser._id });
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
  });

  it('blocks a spam incident report with HTTP 400', async (t) => {
    if (!serverUp) return t.skip('Backend server is not running');

    const res = await fetch(`${API_BASE}/api/incidents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        category: 'other',
        title: 'Free crypto giveaway',
        description: 'Click this link to win free cash right now',
        severity: 2,
        lng: -74.006,
        lat: 40.7128,
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 400);
    assert.ok(data.error, 'Expected error message in 400 response');
  });

  it('accepts a genuine incident report with HTTP 201 and stores Tier 1 metadata', async (t) => {
    if (!serverUp) return t.skip('Backend server is not running');

    const res = await fetch(`${API_BASE}/api/incidents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        category: 'fire',
        title: 'Warehouse fire on 8th Avenue',
        description: 'Thick black smoke and flames visible, fire trucks on the way',
        severity: 5,
        lng: -74.006,
        lat: 40.7128,
        address: '8th Avenue',
        city: 'New York',
      }),
    });

    const data = await res.json();
    assert.equal(res.status, 201);
    assert.ok(data.incident?._id);
    createdIncidentIds.push(data.incident._id);

    assert.equal(data.incident.metadata?.spamFilter?.tier, 'tier1_semantic');
    assert.equal(data.incident.metadata?.spamFilter?.decision, 'pass');
    assert.ok(data.incident.metadata?.spamFilter?.scores?.bestCategorySim >= 0.47);
  });
});
