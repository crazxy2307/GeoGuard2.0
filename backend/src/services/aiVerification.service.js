const { geminiModelName } = require('./geminiModel');
// Optional model suggestions and transparent keyword tags never establish incident verification.
const { GoogleGenerativeAI } = require('@google/generative-ai');

const RISK_WEIGHTS = {
  fire: 0.92, crime: 0.85, medical: 0.82, accident: 0.78,
  hazard: 0.70, weather: 0.60, infrastructure: 0.50,
  traffic: 0.40, noise: 0.22, other: 0.30,
};

const AI_TAGS = {
  fire: ['fire', 'smoke', 'flames', 'burning', 'evacuation'],
  crime: ['theft', 'assault', 'suspicious', 'police', 'weapon'],
  medical: ['injury', 'ambulance', 'hospital', 'unconscious', 'bleeding'],
  accident: ['collision', 'crash', 'vehicle', 'emergency', 'wreck'],
  hazard: ['danger', 'obstacle', 'unstable', 'falling', 'leak'],
  weather: ['storm', 'flood', 'ice', 'wind', 'lightning', 'rain'],
  infrastructure: ['power', 'outage', 'road', 'construction', 'utility'],
  traffic: ['congestion', 'jam', 'blocked', 'detour', 'accident'],
  noise: ['loud', 'disturbance', 'party', 'noise', 'alarm'],
  other: ['alert', 'notice', 'warning', 'unknown'],
};

const SENSITIVE_KEYWORDS = [
  'blood', 'body', 'dead', 'death', 'violent', 'graphic',
  'gore', 'explicit', 'weapon', 'gun', 'knife',
];

const withTimeout = async (promise, ms = 8000) => {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('AI timeout')), ms); })]); }
  finally { clearTimeout(timer); }
};
const verifyIncident = async ({ category, description = '', severity, mediaUrls = [] }) => {
  // Suggestions are not calibrated confidence and never establish verification.
  const tags = (AI_TAGS[category] || []).filter(tag => description.toLowerCase().includes(tag));
  let suspectedFake = false;
  if (process.env.GEMINI_API_KEY && mediaUrls.length) {
    const url = new URL(mediaUrls[0]);
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    if (cloud && url.protocol === 'https:' && url.hostname === 'res.cloudinary.com' && url.pathname.startsWith(`/${cloud}/`)) {
      try {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/') || Number(response.headers.get('content-length')) > 5 * 1024 * 1024) throw new Error('Unsupported verification media');
        const reader = response.body.getReader(), chunks = []; let bytes = 0;
        while (true) { const { done, value } = await reader.read(); if (done) break; bytes += value.length; if (bytes > 5 * 1024 * 1024) { await reader.cancel(); throw new Error('Media too large'); } chunks.push(value); }
        const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: geminiModelName(), generationConfig: { responseMimeType: 'application/json' } });
        const result = await withTimeout(model.generateContent([{ text: `Suggest whether the attached image needs human review for this untrusted report: ${category}: ${description}. Return JSON {"needs_review": boolean}. Do not establish truth.` }, { inlineData: { data: Buffer.concat(chunks).toString('base64'), mimeType: response.headers.get('content-type') } }]));
        suspectedFake = JSON.parse(result.response.text()).needs_review === true;
      } catch { /* Keep unverified; no invented confidence on failure. */ }
    }
  }
  return { confidence_score: null, ai_tags: tags, risk_score: severity / 5,
    risk_level: severity >= 4 ? 'high' : severity >= 3 ? 'medium' : 'low',
    is_sensitive: severity >= 5 || SENSITIVE_KEYWORDS.some(word => description.toLowerCase().includes(word)),
    is_fake: false, needs_review: suspectedFake, assessment_source: 'severity heuristic', verified_at: null };
};

// "Is it safe to go to X?" — AI decision assistant
const assessSafety = async ({ question, lat, lng, recentIncidents = [] }) => {
  if (!recentIncidents.length) return { risk_level: 'unknown', risk_score: null, incident_count: 0, main_concern: null, message: 'No recent reports found. Insufficient current information; this does not establish safety.', recommendation: 'Use caution and seek current local information.', generated_at: new Date() };
  if (process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({
        model: geminiModelName(),
        generationConfig: { responseMimeType: "application/json" }
      });

      const prompt = `
You are an AI Safety Assistant for a real-time incident mapping application.
The user asks: "${question}"
Location: Latitude ${lat}, Longitude ${lng}
Recent incidents nearby (within 3km last 24h):
${JSON.stringify(recentIncidents, null, 2)}

Analyze the risk based on the incidents and the user's question. 
Respond ONLY with a JSON object with the following strictly formatted keys:
- "risk_level": string, exactly one of "low", "medium", or "high"
- "risk_score": integer from 0 to 100
- "message": a brief explanation string (include an emoji at the start like ⚠️, 🟡, or ✅)
- "main_concern": reported incident category or null. Never assert that an area or route is safe. No reported incidents means insufficient evidence, not safety. Clearly label your answer as an unverified suggestion.
- "incident_count": integer, the total number of nearby incidents
- "recommendation": short string advising the user what to do
`;
      const result = await withTimeout(model.generateContent(prompt));
      const response = await result.response;
      const text = response.text();
      const parsed = JSON.parse(text);

      return {
        risk_level: parsed.risk_level || 'low',
        risk_score: null,
        message: 'Unverified AI suggestion. Reports may be incomplete. ' + (parsed.message || 'Analysis unavailable.'),
        main_concern: parsed.main_concern || null,
        incident_count: parsed.incident_count || recentIncidents.length,
        recommendation: parsed.recommendation || 'Stay alert',
        generated_at: new Date()
      };
    } catch (err) {
      console.error("Gemini API Error, falling back to basic logic:", err);
    }
  }

  // Fallback logic
  const severe = recentIncidents.filter(i => i.severity >= 4).length;
  const moderate = recentIncidents.filter(i => i.severity === 3).length;
  const total = recentIncidents.length;

  let riskScore = Math.min(1, (severe * 0.15 + moderate * 0.05 + total * 0.02));
  const riskLevel = riskScore >= 0.6 ? 'high' : riskScore >= 0.3 ? 'medium' : 'low';

  const topCategories = recentIncidents
    .reduce((acc, i) => { acc[i.category] = (acc[i.category] || 0) + 1; return acc; }, {});
  const mainRisk = Object.entries(topCategories).sort((a, b) => b[1] - a[1])[0]?.[0];

  const messages = {
    high: `⚠️ High risk area — ${severe} severe incidents nearby. Recommend alternative route.`,
    medium: `🟡 Moderate risk — ${total} incidents in the area. Exercise caution.`,
    low: `Lower reported risk from ${total} reports. Available reports may be incomplete; safety cannot be established.`,
  };

  return {
    risk_level: riskLevel,
    risk_score: Math.round(riskScore * 100),
    message: messages[riskLevel],
    main_concern: mainRisk || null,
    incident_count: total,
    recommendation: riskLevel === 'high'
      ? 'Take an alternative route or delay your trip'
      : riskLevel === 'medium'
        ? 'Proceed with caution and stay alert'
        : 'Use caution; reports may be incomplete',
    generated_at: new Date(),
  };
};

// Validates if the text submitted by the user is gibberish or spam
const validateIncidentText = async (category, title, description = '') => {
  if (process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({
        model: geminiModelName(),
        generationConfig: { responseMimeType: "application/json" }
      });

      const prompt = `
You are an AI spam filter for an incident reporting app.
A user reported a "${category}" incident.
Title: "${title}"
Description: "${description}"

Determine if the text provided by the user is complete gibberish (e.g., keyboard mashing like "asdfghjkl"), completely nonsensical/random spam, or if it constitutes a real, meaningful attempt to describe an incident (even if brief or poorly spelled).

Respond strictly with JSON:
{
  "is_spam": boolean,
  "reason": "brief explanation"
}
      `;

      const result = await withTimeout(model.generateContent(prompt));
      const text = result.response.text();
      const parsed = JSON.parse(text);
      return parsed;
    } catch (err) {
      console.error('Text validation AI error:', err);
    }
  }

  // Basic heuristic fallback (if AI is down)
  const combined = `${title} ${description}`;
  // Check for repeated chars (aaaa)
  const hasSpamChars = /(.)\1{4,}/.test(combined);
  // Check if it's gibberish (mostly consonants, or very short and no vowels)
  const hasNoVowels = !/[aeiouy]/i.test(combined);
  const isGibberish = (combined.length > 5 && hasNoVowels);

  if (hasSpamChars || isGibberish) {
    return { is_spam: true, reason: 'Text appears to be gibberish or spam.' };
  }
  return { is_spam: false, reason: 'Looks valid' };
};

const normalizeTokens = (text = '') =>
  text.toLowerCase()
    .replace(/[^a-z0-9\s@.-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);

const assessCommentRelevance = async ({ incident = {}, text = '', parentText = '' }) => {
  const incidentContext = [
    incident.title,
    incident.description,
    incident.category,
    incident.city,
    incident.country,
    ...(incident.tags || []),
    ...(incident.aiTags || []),
  ].filter(Boolean).join(' | ');

  if (process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({
        model: geminiModelName(),
        generationConfig: { responseMimeType: 'application/json' },
      });

      const prompt = `
You are a moderation system for an incident reporting app.
Determine whether the following comment is relevant to the incident context.

Incident context:
${incidentContext}

Parent comment context:
${parentText || 'none'}

Comment text:
${text}

Return strict JSON with:
{
  "verdict": "relevant" | "borderline" | "off_topic" | "spam",
  "score": number between 0 and 1,
  "reason": "brief explanation"
}

Rules:
- Relevant means it adds useful context about the incident, location, severity, timing, confirmation, or a meaningful reply.
- Borderline means somewhat related but weak or generic.
- Off-topic means unrelated chat, promo, greetings, jokes, or random discussion.
- Spam means gibberish, repeated chars, or promotional abuse.
      `;

      const result = await withTimeout(model.generateContent(prompt));
      const textResult = result.response.text();
      const parsed = JSON.parse(textResult);
      if (parsed && parsed.verdict) return parsed;
    } catch (err) {
      console.error('Comment relevance AI error:', err);
    }
  }

  const incidentTokens = normalizeTokens(incidentContext);
  const commentTokens = normalizeTokens(text);
  const parentTokens = normalizeTokens(parentText);
  const overlap = commentTokens.filter((token) => incidentTokens.includes(token)).length;
  const parentOverlap = parentTokens.length
    ? commentTokens.filter((token) => parentTokens.includes(token)).length
    : 0;

  const contextWords = [
    incident.category,
    incident.city,
    incident.country,
    incident.title,
    ...(incident.tags || []),
    ...(incident.aiTags || []),
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());

  const hasContext = contextWords.some((word) => text.toLowerCase().includes(word));
  const spamLike = /(.)\1{5,}/.test(text) || /https?:\/\//i.test(text) || /buy now|promo|subscribe|follow me/i.test(text);
  const greetingOnly = /^(hi|hello|ok|nice|lol|same here|thanks|good)/i.test(text.trim()) && textTokensCount(text) <= 4;

  const scoreBase = Math.min(1, 0.15 + overlap * 0.18 + parentOverlap * 0.12 + (hasContext ? 0.2 : 0));
  const score = Math.max(0, Math.min(1, scoreBase - (spamLike ? 0.35 : 0) - (greetingOnly ? 0.2 : 0)));

  if (spamLike) {
    return { verdict: 'spam', score: Math.round(score * 100) / 100, reason: 'Looks like spam or promotional content.' };
  }
  if (score >= 0.7) {
    return { verdict: 'relevant', score: Math.round(score * 100) / 100, reason: 'Comment is relevant to the incident context.' };
  }
  if (score >= 0.4) {
    return { verdict: 'borderline', score: Math.round(score * 100) / 100, reason: 'Comment is somewhat related but weakly contextual.' };
  }
  return { verdict: 'off_topic', score: Math.round(score * 100) / 100, reason: 'Comment does not appear related to the incident.' };
};

const textTokensCount = (text = '') => normalizeTokens(text).length;

module.exports = { verifyIncident, assessSafety, validateIncidentText, assessCommentRelevance };
