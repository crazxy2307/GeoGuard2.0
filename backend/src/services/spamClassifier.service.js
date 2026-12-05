const fs = require('fs');
const path = require('path');

const TIER2_ENABLED = process.env.TIER2_ENABLED !== 'false';
const TIER2_MODEL_DIR = process.env.TIER2_MODEL_DIR || './models/tier2-spam-classifier';
const TIER2_HF_REPO = process.env.TIER2_HF_REPO || 'mvd001/geoguard-tier2-spam-classifier';
const TIER2_SPAM_THRESHOLD = parseFloat(process.env.TIER2_SPAM_THRESHOLD || '0.65');
const TIER2_OFFTOPIC_THRESHOLD = parseFloat(process.env.TIER2_OFFTOPIC_THRESHOLD || '0.75');

const RETRY_COOLDOWN_MS = 30_000;

let classifierPipeline = null;
let initPromise = null;
let lastFailureAt = 0;

const formatInput = (category = 'other', title = '', description = '') => {
  const cleanTitle = (title || '').trim();
  const cleanDesc = (description || '').trim();
  if (cleanDesc) {
    return `[category: ${category}] ${cleanTitle} | ${cleanDesc}`;
  }
  return `[category: ${category}] ${cleanTitle}`;
};

const resolveLocalModelDir = () => {
  const backendRoot = path.resolve(__dirname, '..', '..');
  return path.isAbsolute(TIER2_MODEL_DIR)
    ? TIER2_MODEL_DIR
    : path.resolve(backendRoot, TIER2_MODEL_DIR);
};

const initTier2Classifier = async () => {
  if (!TIER2_ENABLED) return false;
  if (classifierPipeline) return true;
  if (initPromise) return initPromise;

  if (Date.now() - lastFailureAt < RETRY_COOLDOWN_MS) {
    return false;
  }

  initPromise = (async () => {
    try {
      const { env, pipeline } = await import('@huggingface/transformers');
      const localDir = resolveLocalModelDir();
      const localOnnx = path.join(localDir, 'onnx', 'model_quantized.onnx');

      if (fs.existsSync(localOnnx)) {
        env.allowLocalModels = true;
        env.allowRemoteModels = false;
        env.localModelPath = path.dirname(localDir);
        const modelName = path.basename(localDir);

        classifierPipeline = await pipeline('text-classification', modelName, {
          local_files_only: true,
          dtype: 'q8',
          device: 'cpu',
        });
        console.log(`✅ Tier 2 CPU ONNX classifier ready (local: ${modelName})`);
      } else {
        env.allowRemoteModels = true;
        classifierPipeline = await pipeline('text-classification', TIER2_HF_REPO, {
          dtype: 'q8',
          device: 'cpu',
        });
        console.log(`✅ Tier 2 CPU ONNX classifier ready (HF: ${TIER2_HF_REPO})`);
      }

      return true;
    } catch (err) {
      lastFailureAt = Date.now();
      console.warn(`⚠️  Tier 2 CPU ONNX classifier unavailable (${err.message})`);
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
};

const classifyIncidentTier2 = async ({ category = 'other', title = '', description = '' }) => {
  const startedAt = Date.now();

  if (!TIER2_ENABLED) {
    return { available: false, reason: 'Tier 2 classifier disabled', latencyMs: 0 };
  }

  const ready = await initTier2Classifier();
  if (!ready || !classifierPipeline) {
    return {
      available: false,
      reason: 'Tier 2 CPU ONNX classifier unavailable',
      latencyMs: Date.now() - startedAt,
    };
  }

  try {
    const text = formatInput(category, title, description);
    const results = await classifierPipeline(text, { top_k: 3 });

    const probabilities = { genuine: 0, spam: 0, off_topic: 0 };
    for (const item of results) {
      const key = String(item.label || '').toLowerCase();
      if (key in probabilities) {
        probabilities[key] = Math.round(item.score * 10000) / 10000;
      }
    }

    const top = results[0] || { label: 'genuine', score: 0 };
    const topLabel = String(top.label || 'genuine').toLowerCase();
    const confidence = Math.round(top.score * 10000) / 10000;
    const latencyMs = Date.now() - startedAt;

    if (probabilities.spam >= TIER2_SPAM_THRESHOLD) {
      return {
        available: true,
        tier: 'tier2_deberta_onnx',
        decision: 'reject',
        is_spam: true,
        label: 'spam',
        confidence: probabilities.spam,
        probabilities,
        reason: 'Report flagged as spam or prank content.',
        latencyMs,
      };
    }

    if (probabilities.off_topic >= TIER2_OFFTOPIC_THRESHOLD) {
      return {
        available: true,
        tier: 'tier2_deberta_onnx',
        decision: 'reject',
        is_spam: true,
        label: 'off_topic',
        confidence: probabilities.off_topic,
        probabilities,
        reason: 'Report appears off-topic and not a safety incident.',
        latencyMs,
      };
    }

    return {
      available: true,
      tier: 'tier2_deberta_onnx',
      decision: 'pass',
      is_spam: false,
      label: topLabel,
      confidence,
      probabilities,
      reason: 'Verified as a plausible safety incident by Tier 2 classifier.',
      latencyMs,
    };
  } catch (err) {
    console.warn(`⚠️  Tier 2 inference error: ${err.message}`);
    return {
      available: false,
      reason: `Tier 2 inference failed: ${err.message}`,
      latencyMs: Date.now() - startedAt,
    };
  }
};

module.exports = {
  initTier2Classifier,
  classifyIncidentTier2,
  formatInput,
};
