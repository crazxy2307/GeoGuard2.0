import { distanceM, incidentActive } from './safety.js';
const rules = {
  fire: /\b(fire|smoke|flames)\b|आग|धुआँ/i,
  weather: /\b(flood|storm|heavy rain|landslide)\b|बाढ़|तूफान|भारी बारिश/i,
  accident: /\b(collision|crash|accident)\b|दुर्घटना|टक्कर/i,
  medical: /\b(injur|ambulance|medical emergency)\w*|घायल|एम्बुलेंस/i,
  infrastructure: /\b(pothole|broken streetlight|power line)\b|गड्ढा|बिजली/i,
  hazard: /\b(fallen tree|blocked path|obstacle)\b|गिरा पेड़|रास्ता बंद/i,
};
export function categorySuggestion(text) {
  const matches = Object.entries(rules).filter(([,pattern])=>pattern.test(text));
  return matches.length===1?{category:matches[0][0],source:'keyword suggestion'}:null;
}
export function duplicateSuggestions(draft, records, now = Date.now()) {
  if (!Number.isFinite(draft.lat)||!Number.isFinite(draft.lng)||!draft.title?.trim())return[];
  const words=new Set(draft.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word=>word.length>2));
  const observedAt = Date.parse(draft.reportedAt) || now;
  return records.filter(row=>incidentActive(row,now)&&Math.abs(observedAt-Date.parse(row.reportedAt || row.createdAt))<=6*3600000&&distanceM(draft,row)<=500)
    .map(row=>({incident:row,distance:Math.round(distanceM(draft,row)),overlap:row.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word=>words.has(word)).length}))
    .filter(row=>row.overlap>=2&&(!draft.category||row.incident.category===draft.category))
    .sort((a,b)=>b.overlap-a.overlap||a.distance-b.distance).slice(0,3);
}
