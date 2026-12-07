import api from './api';

// Mirrors the backend defaults (backend/src/domain/evidence.js) so the camera requirement still
// applies offline; the server policy replaces it whenever it can be fetched.
export const DEFAULT_EVIDENCE_POLICY = { categories: ['accident', 'hazard', 'infrastructure'], radiusM: 250, maxAccuracyM: 100, maxFixAgeMs: 120000, captureWindowMs: 15 * 60000 };
let policy = DEFAULT_EVIDENCE_POLICY, loading = null;

export function evidencePolicy() { return policy; }
export function loadEvidencePolicy() {
  loading ||= api.get('/incidents/evidence-policy')
    .then(({ data }) => { if (Array.isArray(data?.categories)) policy = { ...DEFAULT_EVIDENCE_POLICY, ...data }; return policy; })
    .catch(() => { loading = null; return policy; });
  return loading;
}
export const requiresLiveEvidence = (category, current = policy) => !!category && current.categories.includes(category);
