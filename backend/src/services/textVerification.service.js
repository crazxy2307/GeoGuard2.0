const { geminiModelName } = require('./geminiModel');
const { withTimeout } = require('./aiTimeout');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const TEXT_VERIFICATION_THRESHOLD = Number(process.env.TEXT_VERIFICATION_THRESHOLD || 0.55);

const CATEGORY_PROFILES = {
  accident: [
    'accident', 'crash', 'collision', 'collided', 'hit', 'vehicle', 'car', 'truck',
    'bike', 'motorcycle', 'bus', 'pedestrian', 'wreck', 'overturned', 'skid', 'pileup',
    'fender', 'highway', 'intersection', 'road', 'injured', 'ambulance',
  ],
  crime: [
    'crime', 'theft', 'stolen', 'stole', 'robbery', 'robbed', 'burglary', 'assault',
    'attacked', 'weapon', 'gun', 'knife', 'shooting', 'shots', 'suspicious', 'stalking',
    'vandalism', 'break-in', 'snatched', 'mugging', 'fight', 'threat', 'police',
  ],
  hazard: [
    'hazard', 'danger', 'dangerous', 'obstacle', 'debris', 'pothole', 'sinkhole',
    'fallen', 'tree', 'wire', 'live', 'chemical', 'leak', 'gas', 'spill', 'slippery',
    'broken', 'glass', 'blocked', 'unsafe', 'open', 'manhole', 'collapse',
  ],
  weather: [
    'weather', 'storm', 'thunderstorm', 'rain', 'heavy', 'flood', 'flooding', 'waterlogging',
    'hail', 'wind', 'cyclone', 'tornado', 'fog', 'ice', 'snow', 'lightning', 'landslide',
  ],
  fire: [
    'fire', 'flame', 'flames', 'smoke', 'burning', 'burn', 'blaze', 'arson', 'explosion',
    'blast', 'spark', 'short', 'circuit', 'wildfire', 'evacuation', 'firefighters', 'extinguish',
  ],
  medical: [
    'medical', 'injury', 'injured', 'hurt', 'bleeding', 'unconscious', 'collapsed',
    'heart', 'breathing', 'seizure', 'ambulance', 'paramedic', 'hospital', 'first', 'aid',
    'emergency', 'fainted', 'overdose', 'sick',
  ],
  infrastructure: [
    'infrastructure', 'power', 'outage', 'blackout', 'electricity', 'water', 'pipe',
    'burst', 'sewage', 'bridge', 'street', 'light', 'streetlight', 'pole', 'tower',
    'construction', 'crane', 'roadwork', 'utility', 'broken',
  ],
  traffic: [
    'traffic', 'jam', 'congestion', 'gridlock', 'blocked', 'closure', 'closed', 'detour',
    'signal', 'light', 'stuck', 'slow', 'highway', 'lane', 'bottleneck', 'delay', 'diversion',
  ],
  noise: [
    'noise', 'loud', 'disturbance', 'party', 'music', 'speaker', 'dj', 'siren', 'alarm',
    'shouting', 'fireworks', 'horn', 'construction', 'night', 'midnight', 'barking',
  ],
  other: [
    'alert', 'warning', 'issue', 'incident', 'problem', 'report', 'emergency', 'unsafe',
    'help', 'crowd', 'protest', 'rally', 'lost', 'missing', 'stray', 'animal',
  ],
};

const GENERAL_INCIDENT_CONTEXT = new Set([
  'near', 'street', 'road', 'avenue', 'highway', 'lane', 'gate', 'station', 'market',
  'park', 'building', 'floor', 'apartment', 'house', 'school', 'hospital', 'bridge',
  'corner', 'junction', 'crossing', 'outside', 'inside', 'people', 'person', 'someone',
  'man', 'woman', 'help', 'emergency', 'urgent', 'happened', 'spotted', 'seen', 'reported',
  'area', 'zone', 'city', 'block', 'campus', 'mall', 'stop', 'metro', 'bus', 'warning',
]);

const KEYBOARD_MASH_RE = /(asdf|qwer|zxcv|hjkl|fghj|dfgh|uiop|jklm|qazw|wsxc|123456|abcdef)/i;
const PROMO_SPAM_RE = /(buy now|click here|free money|crypto|bitcoin|airdrop|whatsapp|telegram|dm me|subscribe|discount|promo code|earn \$|http:\/\/|https:\/\/|www\.)/i;

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

const tokenize = (text) =>
  (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/**
 * Deterministic spam & gibberish classifier returning spam_score in [0, 1].
 */
const classifySpamHeuristic = (title = '', description = '') => {
  const combined = `${title} ${description}`.trim();
  const flags = [];
  let spamScore = 0;

  if (combined.length < 4) {
    return { spam_score: 0.95, flags: ['too_short'] };
  }

  // Repeated characters (e.g. "aaaaaaa", "!!!!!!")
  if (/(.)\1{4,}/.test(combined)) {
    spamScore += 0.55;
    flags.push('repeated_chars');
  }

  // Keyboard mashing patterns
  if (KEYBOARD_MASH_RE.test(combined)) {
    spamScore += 0.6;
    flags.push('keyboard_mash');
  }

  // Promotional / URL spam
  if (PROMO_SPAM_RE.test(combined)) {
    spamScore += 0.7;
    flags.push('promotional_spam');
  }

  const tokens = tokenize(combined);
  // Repeated identical word 3+ times
  if (/\b([a-z0-9]{2,})\b(?:\s+\1\b){2,}/i.test(combined)) {
    spamScore += 0.5;
    flags.push('repeated_words');
  }

  // Vowel ratio on alphabetic content
  const lettersOnly = combined.replace(/[^a-zA-Z]/g, '');
  if (lettersOnly.length >= 5) {
    const vowels = (lettersOnly.match(/[aeiouyAEIOUY]/g) || []).length;
    const vowelRatio = vowels / lettersOnly.length;
    if (vowels === 0) {
      spamScore += 0.75;
      flags.push('no_vowels');
    } else if (vowelRatio < 0.14) {
      spamScore += 0.5;
      flags.push('low_vowel_ratio');
    }

    // Character diversity check on longer text
    const uniqueChars = new Set(lettersOnly.toLowerCase()).size;
    if (lettersOnly.length >= 15 && uniqueChars <= 4) {
      spamScore += 0.55;
      flags.push('low_entropy');
    }
  } else if (tokens.length === 0) {
    spamScore += 0.85;
    flags.push('non_text');
  }

  // Excessive symbols/digits ratio
  const symbolCount = (combined.match(/[^a-zA-Z0-9\s.,!?'"-]/g) || []).length;
  if (combined.length > 0 && symbolCount / combined.length > 0.35) {
    spamScore += 0.45;
    flags.push('excessive_symbols');
  }

  // Single random long nonsense token with no spaces
  if (tokens.length === 1 && tokens[0].length > 14 && !CATEGORY_PROFILES.other.includes(tokens[0])) {
    spamScore += 0.4;
    flags.push('single_gibberish_token');
  }

  return {
    spam_score: clamp01(Math.round(spamScore * 100) / 100),
    flags,
  };
};

/**
 * Deterministic semantic comparison between reported text and selected category/incident domain.
 * Returns semantic_score in [0, 1].
 */
const computeSemanticHeuristic = (category, title = '', description = '') => {
  const tokens = tokenize(`${title} ${description}`);
  if (!tokens.length) return 0;

  const targetProfile = CATEGORY_PROFILES[category] || CATEGORY_PROFILES.other;
  const targetSet = new Set(targetProfile);

  let targetHits = 0;
  let contextHits = 0;

  for (const tok of tokens) {
    const matchesTarget =
      targetSet.has(tok) ||
      targetProfile.some((kw) => tok.length >= 4 && (kw.startsWith(tok) || tok.startsWith(kw)));
    if (matchesTarget) targetHits += 1;
    else if (GENERAL_INCIDENT_CONTEXT.has(tok)) contextHits += 1;
  }

  // Check if text strongly matches a DIFFERENT specific category instead
  let bestOtherCategory = null;
  let bestOtherHits = 0;
  for (const [otherCat, words] of Object.entries(CATEGORY_PROFILES)) {
    if (otherCat === category || otherCat === 'other') continue;
    const hits = tokens.filter((t) => words.includes(t)).length;
    if (hits > bestOtherHits) {
      bestOtherHits = hits;
      bestOtherCategory = otherCat;
    }
  }

  let score = 0.15; // base credit for having parseable words
  if (targetHits >= 1) score += 0.45;
  if (targetHits >= 2) score += 0.25;
  if (targetHits >= 3) score += 0.1;
  score += Math.min(0.2, contextHits * 0.08);

  // For 'other' category, general incident context carries more semantic weight
  if (category === 'other' && (contextHits >= 1 || bestOtherHits >= 1)) {
    score = Math.max(score, 0.65);
  }

  // Category mismatch penalty when zero target hits but strong match to unrelated category
  if (category !== 'other' && targetHits === 0 && bestOtherHits >= 2) {
    score = Math.min(score, 0.28);
  }

  // Meaningful multi-word description boost only if there is at least some domain relevance
  if (tokens.length >= 4 && (targetHits > 0 || contextHits > 0)) {
    score += 0.08;
  }

  return {
    semantic_score: clamp01(Math.round(score * 100) / 100),
    target_hits: targetHits,
    context_hits: contextHits,
    best_other_category: bestOtherHits >= 2 && targetHits === 0 ? bestOtherCategory : null,
  };
};

/**
 * Gemini semantic comparison + spam classifier scoring.
 */
const evaluateWithGemini = async ({ category, title, description }) => {
  if (!process.env.GEMINI_API_KEY) return null;

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({
    model: geminiModelName(),
    generationConfig: { responseMimeType: 'application/json' },
  });

  const prompt = `
You are a strict AI text verification engine for GeoGuard, a real-time public safety incident reporting platform.
Evaluate the following user submission:
- Selected Category: "${category}"
- Title: "${title}"
- Description: "${description || ''}"

Score two independent dimensions from 0.0 to 1.0:
1. "semantic_score" (0.0 to 1.0): How semantically coherent and relevant the text is as a real-world safety/incident report matching the selected category "${category}" (1.0 = clearly describes a real incident matching "${category}"; 0.4-0.6 = plausible incident but vague or slightly mismatched category; 0.0-0.3 = unrelated chatter, jokes, nonsensical, or completely mismatched to safety reporting).
2. "spam_score" (0.0 to 1.0): Probability the text is spam, keyboard-mashing gibberish, promotional links, trolling, or bot filler (0.0 = clean legitimate human report; 1.0 = definite spam/gibberish).

Respond strictly with JSON:
{
  "semantic_score": number,
  "spam_score": number,
  "reason": "brief explanation (max 20 words)"
}
  `;

  const result = await withTimeout(model.generateContent(prompt));
  const text = result.response.text();
  const parsed = JSON.parse(text);

  if (typeof parsed.semantic_score !== 'number' || typeof parsed.spam_score !== 'number') {
    return null;
  }

  return {
    semantic_score: clamp01(parsed.semantic_score),
    spam_score: clamp01(parsed.spam_score),
    reason: parsed.reason || '',
  };
};

/**
 * Combined Semantic Comparison + Spam Classifier verification with a single threshold.
 */
const verifyIncidentText = async ({ category, title = '', description = '', aiEvaluator = evaluateWithGemini }) => {
  const threshold = TEXT_VERIFICATION_THRESHOLD;
  const spamHeuristic = classifySpamHeuristic(title, description);
  const semanticHeuristic = computeSemanticHeuristic(category, title, description);

  let aiResult = null;
  try {
    aiResult = await aiEvaluator({ category, title, description });
  } catch (err) {
    console.error('Text verification AI error, using heuristic classifier:', err.message);
  }

  let semanticScore = semanticHeuristic.semantic_score;
  let spamScore = spamHeuristic.spam_score;
  let reason = '';
  let source = 'heuristic_classifier';

  if (aiResult) {
    source = 'gemini+classifier';
    // Blend AI semantic understanding with heuristic guard; avoid penalizing valid synonyms
    semanticScore = clamp01(
      0.85 * aiResult.semantic_score +
        0.15 * Math.max(semanticHeuristic.semantic_score, aiResult.semantic_score * 0.85)
    );
    // If deterministic spam classifier catches undeniable gibberish/promo, preserve high spam signal
    spamScore = clamp01(
      Math.max(
        spamHeuristic.spam_score >= 0.85 ? spamHeuristic.spam_score : 0,
        0.75 * aiResult.spam_score + 0.25 * spamHeuristic.spam_score
      )
    );
    reason = aiResult.reason;
  }

  semanticScore = Math.round(semanticScore * 100) / 100;
  spamScore = Math.round(spamScore * 100) / 100;
  const legitimacyScore = Math.round((1 - spamScore) * 100) / 100;

  // Single combined score & single decision threshold
  const combinedScore = Math.round((0.55 * semanticScore + 0.45 * legitimacyScore) * 100) / 100;
  // English keyword coverage cannot establish spam for reports in another writing system.
  const unsupportedLocale = !aiResult && /[^\u0000-\u024f\s\p{P}\p{N}]/u.test(`${title} ${description}`);
  const passed = unsupportedLocale || combinedScore >= threshold;
  if (unsupportedLocale) { source = 'locale_unassessed'; reason = 'Text saved for review; local language assessment is unavailable.'; }

  if (!reason) {
    if (passed) {
      reason = 'Text is semantically relevant and passed spam verification.';
    } else if (spamScore >= 0.6) {
      reason = 'Text appears to be gibberish or spam.';
    } else if (semanticHeuristic.best_other_category) {
      reason = `Description does not match "${category}" (looks closer to "${semanticHeuristic.best_other_category}").`;
    } else {
      reason = `Description lacks meaningful relevance to a "${category}" safety report.`;
    }
  }

  return {
    is_spam: !passed,
    passed,
    combined_score: combinedScore,
    threshold,
    semantic_score: semanticScore,
    spam_score: spamScore,
    legitimacy_score: legitimacyScore,
    spam_flags: spamHeuristic.flags,
    reason,
    source,
  };
};

module.exports = {
  TEXT_VERIFICATION_THRESHOLD,
  classifySpamHeuristic,
  computeSemanticHeuristic,
  verifyIncidentText,
};
