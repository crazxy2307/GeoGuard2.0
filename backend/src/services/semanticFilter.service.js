const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'embeddinggemma';
const EMBEDDING_TIMEOUT_MS = parseInt(process.env.EMBEDDING_TIMEOUT_MS || '5000', 10);
const SEMANTIC_FILTER_ENABLED = process.env.SEMANTIC_FILTER_ENABLED !== 'false';

const TIER1_PASS_THRESHOLD = parseFloat(process.env.TIER1_PASS_THRESHOLD || '0.47');
const TIER1_REJECT_THRESHOLD = parseFloat(process.env.TIER1_REJECT_THRESHOLD || '0.32');
const TIER1_SPAM_MAX = parseFloat(process.env.TIER1_SPAM_MAX || '0.52');
const TIER1_SPAM_MARGIN = parseFloat(process.env.TIER1_SPAM_MARGIN || '0.02');
const TIER1_PASS_MARGIN = parseFloat(process.env.TIER1_PASS_MARGIN || '0.10');

const RETRY_COOLDOWN_MS = 30_000;

const CATEGORY_PROTOTYPES = {
  accident: [
    'Multi-vehicle car crash collision on the highway with damaged vehicles and injuries',
    'Motorcycle hit by a truck at the intersection blocking lanes, ambulance needed',
    'Pedestrian struck by a speeding car near the crosswalk, emergency response required',
  ],
  crime: [
    'Armed robbery and theft reported near the store, suspect fled on foot, police needed',
    'Physical assault, mugging, or suspicious person with a weapon threatening pedestrians',
    'Car break-in, burglary, or vandalism happening in the parking lot right now',
  ],
  hazard: [
    'Fallen tree branch, debris, or downed power line creating a dangerous obstacle on the road',
    'Gas leak, chemical spill, or exposed live electrical wire posing immediate public danger',
    'Deep sinkhole, open manhole, or unstable scaffolding threatening passersby',
  ],
  weather: [
    'Severe thunderstorm, heavy flash flooding, and waterlogged streets trapping vehicles',
    'Strong windstorm, hail, dense fog, or icy slippery roads causing hazardous travel',
    'Rising river water, landslide, or extreme weather warning in the neighborhood',
  ],
  fire: [
    'Building fire with heavy black smoke and visible flames, people evacuating the area',
    'Vehicle or dumpster on fire beside the street, fire department requested urgently',
    'Wildfire, brush fire, or electrical transformer explosion sparking flames and smoke',
  ],
  medical: [
    'Person collapsed unconscious on the sidewalk needing urgent ambulance and medical aid',
    'Severe injury, heavy bleeding, or medical emergency requiring paramedics immediately',
    'Elderly person having chest pain or seizure near the station, first aid needed',
  ],
  infrastructure: [
    'Widespread power outage, broken traffic signals, or streetlights out across the block',
    'Burst water main pipe flooding the pavement and disrupting utility service',
    'Collapsed road section, bridge damage, or major pothole breaking vehicle axles',
  ],
  traffic: [
    'Severe traffic jam and road closure causing long delays and detours downtown',
    'Stalled truck blocking two highway lanes with heavy bumper-to-bumper congestion',
    'Police barricade and parade diverting all traffic away from main avenue',
  ],
  noise: [
    'Extremely loud late-night construction, fireworks, or party disturbing the neighborhood',
    'Continuous car alarm or industrial siren blaring loudly in a residential street',
    'Public disturbance with shouting and loud music past midnight',
  ],
  other: [
    'Missing person, lost child, or stray aggressive animal reported in the public park',
    'Suspicious unattended bag or unusual safety concern observed near the transit stop',
    'General neighborhood safety alert or community warning requiring local awareness',
  ],
};

const SPAM_PROTOTYPES = [
  'Buy cheap crypto, earn fast money, click this link for free cash and discount offers',
  'Test post 123 testing hello world just checking if this app works',
  'Hey everyone how are you doing today lol nothing happening just saying hi',
  'Subscribe to my YouTube channel, follow my Instagram page, and like my video',
  'Random gibberish keyboard mashing blah blah nonsense words with no real incident',
];

let prototypeCache = null;
let initPromise = null;
let lastFailureAt = 0;

const formatQuery = (text) => `task: classification | query: ${text}`;
const formatDocument = (text) => `title: none | text: ${text}`;

const normalizeVector = (vec) => {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
};

const dotProduct = (a, b) => {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
};

const requestEmbeddings = async (inputs, timeoutMs = EMBEDDING_TIMEOUT_MS) => {
  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: inputs,
      keep_alive: '30m',
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama embed failed (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = await res.json();
  if (!Array.isArray(data.embeddings) || data.embeddings.length !== inputs.length) {
    throw new Error('Unexpected embedding response shape from Ollama');
  }

  return data.embeddings.map(normalizeVector);
};

const initSemanticFilter = async () => {
  if (!SEMANTIC_FILTER_ENABLED) return false;
  if (prototypeCache) return true;
  if (initPromise) return initPromise;

  if (Date.now() - lastFailureAt < RETRY_COOLDOWN_MS) {
    return false;
  }

  initPromise = (async () => {
    try {
      const categoryEntries = Object.entries(CATEGORY_PROTOTYPES);
      const texts = [];
      const indexMap = [];

      for (const [cat, examples] of categoryEntries) {
        for (const ex of examples) {
          texts.push(formatDocument(ex));
          indexMap.push({ kind: 'category', key: cat });
        }
      }

      for (const ex of SPAM_PROTOTYPES) {
        texts.push(formatDocument(ex));
        indexMap.push({ kind: 'spam' });
      }

      const vectors = await requestEmbeddings(texts, Math.max(EMBEDDING_TIMEOUT_MS * 10, 60_000));

      const categories = {};
      const spam = [];

      vectors.forEach((vec, idx) => {
        const meta = indexMap[idx];
        if (meta.kind === 'category') {
          if (!categories[meta.key]) categories[meta.key] = [];
          categories[meta.key].push(vec);
        } else {
          spam.push(vec);
        }
      });

      prototypeCache = { categories, spam };
      console.log(`✅ Tier 1 semantic filter ready (${EMBEDDING_MODEL}, ${vectors.length} prototypes cached)`);
      return true;
    } catch (err) {
      lastFailureAt = Date.now();
      console.warn(`⚠️  Tier 1 semantic filter unavailable (${err.message})`);
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
};

const checkTextHygiene = (title = '', description = '') => {
  const combined = `${title} ${description}`.trim();
  if (combined.length < 3) {
    return { is_spam: true, reason: 'Report text is too short to describe an incident.' };
  }

  if (/(.)\1{4,}/.test(combined)) {
    return { is_spam: true, reason: 'Report contains repeated spam characters.' };
  }

  const alphaOnly = combined.replace(/[^a-zA-Z]/g, '');
  if (alphaOnly.length >= 6 && !/[aeiouy]/i.test(alphaOnly)) {
    return { is_spam: true, reason: 'Report text appears to be gibberish.' };
  }

  const alnum = combined.replace(/[^a-zA-Z0-9]/g, '');
  if (alnum.length < 3) {
    return { is_spam: true, reason: 'Report must contain meaningful text.' };
  }

  return { is_spam: false };
};

const evaluateSemanticTier1 = async ({ category = 'other', title = '', description = '' }) => {
  const startedAt = Date.now();

  const hygiene = checkTextHygiene(title, description);
  if (hygiene.is_spam) {
    return {
      tier: 'tier1_hygiene',
      decision: 'reject',
      is_spam: true,
      reason: hygiene.reason,
      scores: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  if (!SEMANTIC_FILTER_ENABLED) {
    return {
      tier: 'tier1_disabled',
      decision: 'escalate',
      is_spam: false,
      reason: 'Semantic filter disabled',
      scores: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  const ready = await initSemanticFilter();
  if (!ready || !prototypeCache) {
    return {
      tier: 'tier1_unavailable',
      decision: 'escalate',
      is_spam: false,
      reason: 'Semantic embedding service unavailable; escalating to Tier 2',
      scores: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  try {
    const cleanTitle = (title || '').trim();
    const cleanDesc = (description || '').trim();
    const reportText = cleanDesc ? `${cleanTitle}. ${cleanDesc}` : cleanTitle;

    const [queryVec] = await requestEmbeddings([formatQuery(reportText)]);

    let bestCategory = null;
    let bestCategorySim = -1;
    let selectedCategorySim = -1;

    for (const [cat, vecs] of Object.entries(prototypeCache.categories)) {
      let maxCatSim = -1;
      for (const v of vecs) {
        const sim = dotProduct(queryVec, v);
        if (sim > maxCatSim) maxCatSim = sim;
      }
      if (cat === category) selectedCategorySim = maxCatSim;
      if (maxCatSim > bestCategorySim) {
        bestCategorySim = maxCatSim;
        bestCategory = cat;
      }
    }

    let spamSim = -1;
    for (const v of prototypeCache.spam) {
      const sim = dotProduct(queryVec, v);
      if (sim > spamSim) spamSim = sim;
    }

    const round = (n) => Math.round(n * 1000) / 1000;
    const scores = {
      selectedCategorySim: round(selectedCategorySim),
      bestCategorySim: round(bestCategorySim),
      bestCategory,
      spamSim: round(spamSim),
      categoryMismatch: bestCategory !== category && (bestCategorySim - selectedCategorySim) > 0.12,
    };

    const latencyMs = Date.now() - startedAt;

    const margin = bestCategorySim - spamSim;

    if (bestCategorySim < TIER1_REJECT_THRESHOLD) {
      return {
        tier: 'tier1_semantic',
        decision: 'reject',
        is_spam: true,
        reason: 'Report does not appear to describe a real safety incident.',
        scores,
        latencyMs,
      };
    }

    if ((spamSim - bestCategorySim) > TIER1_SPAM_MARGIN || (spamSim >= TIER1_SPAM_MAX && margin < TIER1_PASS_MARGIN)) {
      return {
        tier: 'tier1_semantic',
        decision: 'reject',
        is_spam: true,
        reason: 'Report resembles spam, a test message, or off-topic content.',
        scores,
        latencyMs,
      };
    }

    if (bestCategorySim >= TIER1_PASS_THRESHOLD && margin >= TIER1_PASS_MARGIN && spamSim < TIER1_SPAM_MAX) {
      return {
        tier: 'tier1_semantic',
        decision: 'pass',
        is_spam: false,
        reason: 'Semantically verified as a plausible safety incident.',
        scores,
        latencyMs,
      };
    }

    return {
      tier: 'tier1_semantic',
      decision: 'escalate',
      is_spam: false,
      reason: 'Borderline semantic match; escalating to Tier 2 classifier.',
      scores,
      latencyMs,
    };
  } catch (err) {
    console.warn(`⚠️  Tier 1 semantic evaluation error: ${err.message}`);
    return {
      tier: 'tier1_error',
      decision: 'escalate',
      is_spam: false,
      reason: 'Semantic evaluation failed; escalating to Tier 2',
      scores: null,
      latencyMs: Date.now() - startedAt,
    };
  }
};

module.exports = {
  initSemanticFilter,
  evaluateSemanticTier1,
  checkTextHygiene,
};
