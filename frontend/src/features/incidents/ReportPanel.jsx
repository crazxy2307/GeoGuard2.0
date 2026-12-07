import AppDrawer from '../../components/ui/AppDrawer';
import useSafetyStore from '../../store/useSafetyStore';
import { useTranslation } from '../../services/translations';
import { useState, useRef, useCallback, useEffect } from 'react';
import { motion } from 'framer-motion';
import { MapPin, ChevronRight, Check, Mic, MicOff } from "lucide-react";
import useAppStore from '../../store/useAppStore';
import { INCIDENT_CATEGORIES } from '../../utils/constants';
import Button from '../../components/ui/Button';
import { getSeverityColor } from '../../utils/helpers';

import { enqueueReport } from '../../services/offline/reportQueue';
import { get, put, remove } from '../../services/offline/database';
import { ownerOf } from '../../services/offline/identity';
import LocalMediaInput from '../../components/safety/LocalMediaInput';
import CameraCapture from '../../components/safety/CameraCapture';
import { evidencePolicy, loadEvidencePolicy, requiresLiveEvidence } from '../../services/evidence';
import { categorySuggestion, duplicateSuggestions } from '../../domain/reportSuggestions';

const SEVERITY_DESCS = ['Minor nuisance', 'Low concern', 'Moderate risk', 'High danger', 'Critical emergency'];

/* ── Voice reporter ─────────────────────────────────────── */
function VoiceButton({ onTranscript }) {
  const locale = useSafetyStore(s => s.locale);
  const t = useTranslation();
  const [listening, setListening] = useState(false);
  const recogRef = useRef(null);
  useEffect(() => () => { recogRef.current?.abort(); }, []);

  const toggle = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert(t('Speech recognition not supported in this browser')); return; }

    if (listening) {
      recogRef.current?.stop();
      setListening(false);
      return;
    }

    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = locale === 'hi' ? 'hi-IN' : 'en-US';

    rec.onresult = (e) => {
      const text = e.results[0][0].transcript;
      onTranscript(text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);

    recogRef.current = rec;
    rec.start();
    setListening(true);
  }, [listening, onTranscript, locale, t]);

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={toggle}
      title={t(listening ? 'Stop recording' : 'Report by voice')}
      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all border
        ${listening
          ? 'bg-red-500/20 border-red-500/40 text-red-400 animate-pulse'
          : 'bg-foreground/5 border-border/15 text-foreground/65 hover:text-foreground hover:bg-foreground/10'
        }`}
    >
      {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
    </motion.button>
  );
}

/* ── Main panel ─────────────────────────────────────────── */
export default function ReportPanel() {
  const t = useTranslation();
  const { reportPanelOpen, setReportPanelOpen, userLocation, isAuthenticated, pickingLocation, setPickingLocation, reportLocation, setReportLocation } = useAppStore();
  const [saving, setSaving] = useState(false);
  const [localFiles, setLocalFiles] = useState([]);
  // On-site camera capture for categories that require live photo evidence.
  const [liveCapture, setLiveCapture] = useState(null);
  const [policy, setPolicy] = useState(evidencePolicy);
  useEffect(() => { if (reportPanelOpen) loadEvidencePolicy().then(setPolicy); }, [reportPanelOpen]);
  const [draftStatus, setDraftStatus] = useState('Draft');
  const [preparingMedia, setPreparingMedia] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const owner = ownerOf(useAppStore(s => s.user));

  const [step,       setStep]       = useState(1);
  const [submitted,  setSubmitted]  = useState(false);

  const [form, setForm] = useState({
    category: '', title: '', description: '', severity: 3, address: '', city: '',
  });
  const evidenceRequired = requiresLiveEvidence(form.category, policy);
  const records = useAppStore(state=>state.liveIncidents);
  const suggestedCategory = categorySuggestion(`${form.title} ${form.description}`);
  const duplicates = duplicateSuggestions({ ...form, ...(reportLocation||userLocation) },records);

  useEffect(() => {
    let active = true;
    get('userPreferences', owner, 'report-draft').then(row => {
      if (active && row) { setDraftStatus('Draft restored from this device'); setForm(row.form); setLocalFiles(row.files || []); if (row.location) setReportLocation(row.location); }
    }).catch(() => {}).finally(() => { if (active) setDraftLoaded(true); });
    return () => { active = false; };
  }, [owner, setReportLocation]);
  useEffect(() => {
    if (owner === 'guest' || !draftLoaded || submitted || !form.title && !form.description && !form.category) return;
    setDraftStatus('Saving draft…');
    const timer = setTimeout(() => put('userPreferences', owner, 'report-draft', { form, files: localFiles, location: reportLocation }).then(() => setDraftStatus('Draft saved on this device')).catch(error => { setDraftStatus('Draft not saved — keep this form open'); useAppStore.getState().addNotification({ type: 'error', title: 'Draft not saved', message: error.message }); }), 400);
    return () => clearTimeout(timer);
  }, [form, localFiles, reportLocation, owner, draftLoaded, submitted]);
  const close = () => {
    setReportPanelOpen(false); setPickingLocation(false);
    if (submitted) { setSubmitted(false); setStep(1); setLocalFiles([]); setForm({ category: '', title: '', description: '', severity: 3, address: '', city: '' }); setReportLocation(null); }
  };

  const reverseGeocode = async (lng, lat) => {
    const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
    if (!MAPBOX_TOKEN || MAPBOX_TOKEN === 'pk.demo') return;
    try {
      const res = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${MAPBOX_TOKEN}&types=address,poi`, { signal: AbortSignal.timeout(10000) });
      const data = await res.json();
      if (data.features?.length > 0) {
        const place = data.features[0];
        setForm(f => ({
          ...f,
          address: place.place_name.split(',')[0],
          city: place.context?.find(c => c.id.startsWith('place'))?.text || f.city
        }));
      }
    } catch (e) { console.error(e); }
  };

  // When panel opens, set initial location
  useEffect(() => {
    if (reportPanelOpen && userLocation && !reportLocation) {
      setReportLocation(userLocation);
      reverseGeocode(userLocation.lng, userLocation.lat);
    }
  }, [reportPanelOpen, userLocation, reportLocation, setReportLocation]);

  // When reportLocation changes, update address
  useEffect(() => {
    if (reportLocation && pickingLocation) {
      reverseGeocode(reportLocation.lng, reportLocation.lat);
    }
  }, [reportLocation, pickingLocation]);

  const handleVoiceTranscript = (text) => {
    setForm(f => ({
      ...f,
      title: f.title || text.slice(0, 100),
      description: f.description ? `${f.description} ${text}` : text,
    }));
  };

  const handleSubmit = async () => {
    if (!form.category || !form.title) return;
    if (evidenceRequired && !liveCapture) { useAppStore.getState().addNotification({ type: 'error', title: 'Photo needed', message: 'Take an on-site photo with the in-app camera to report this category.' }); return; }
    // With live evidence the report location is the photo's GPS fix, not a map pick.
    const loc = evidenceRequired ? { ...liveCapture.capture, timestamp: Date.parse(liveCapture.capture.fixAt), source: 'camera' } : reportLocation || userLocation;
    if (!loc) { useAppStore.getState().addNotification({ type: 'error', title: 'Location needed', message: 'Choose the report location on the map or set a manual location.' }); return; }
    try {
      setSaving(true);
      await enqueueReport(owner, { ...form, lng: loc.lng, lat: loc.lat,
        locationAccuracy: loc.accuracy, reportedAt: evidenceRequired ? liveCapture.capture.capturedAt : form.reportedAt ? new Date(form.reportedAt).toISOString() : new Date().toISOString(), mediaUrls: [], mediaMeta: [],
        ...(evidenceRequired && { evidence: [{ index: 0, ...liveCapture.capture }] }) }, evidenceRequired ? [liveCapture.file] : localFiles);
      setLiveCapture(null);
      await remove('userPreferences', owner, 'report-draft');
      setSubmitted(true); setSaving(false);
      window.dispatchEvent(new Event('geoguard:sync'));
    } catch (err) {
      setSaving(false);
      console.error('Submit error:', err);
      const data = err.response?.data;
      const ver = data?.verification;
      const scoreInfo = ver?.combined_score != null
        ? ` (Score: ${Math.round(ver.combined_score * 100)}% / Threshold: ${Math.round((ver.threshold ?? 0.55) * 100)}%)`
        : '';
      const msg = (data?.error || err.message || 'Failed to submit incident report. Please try again.') + scoreInfo;
      useAppStore.getState().addNotification({
        type: 'error',
        title: 'Report Blocked',
        message: msg,
      });
    }
  };


  return (
    <AppDrawer open={reportPanelOpen} onClose={close} label="report" closeLabel={t("Close report")} picking={pickingLocation} onFinishPicking={() => setPickingLocation(false)}>
            <div className={`drawer-surface bg-surface border border-border/15 rounded-t-3xl shadow-card overflow-hidden transition-opacity ${pickingLocation ? 'opacity-30 pointer-events-none' : ''}`}>
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-3 border-b border-border/8">
                <div>
                  <h2 id="report-title" className="text-foreground font-bold text-lg">{t('Report Incident')}</h2>
                  <p className="text-foreground/70 text-xs mt-0.5" role="status">{t(submitted ? 'Pending synchronization' : draftStatus)} {t("· Step")} {step} {t("of 3")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <VoiceButton onTranscript={handleVoiceTranscript} />

                </div>
              </div>

              {/* Progress */}
              <div className="flex gap-1.5 px-6 py-3">
                {[1, 2, 3].map((s) => (
                  <div key={s} className={`h-1 flex-1 rounded-full transition-all duration-300 ${s <= step ? 'bg-primary' : 'bg-foreground/15'}`} />
                ))}
              </div>

              <div className="px-6 pb-6 max-h-[70vh] overflow-y-auto scrollbar-thin">
                {submitted ? (
                  <motion.div
                    initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                    className="py-8 flex flex-col items-center gap-4"
                  >
                    <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center">
                      <Check className="w-8 h-8 text-emerald-400" />
                    </div>
                    <div className="text-center">
                      <p className="text-foreground font-bold text-lg">{t('Report saved on this device')}</p>
                      <p className="text-foreground/65 text-sm mt-1">{t('Pending synchronization. This is not a server acknowledgment. Review status in Offline & safety.')}</p>
                    </div>

                  </motion.div>
                ) : (
                  <>
                    {/* Step 1: Category */}
                    {step === 1 && (
                      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
                        <h3 className="text-foreground/80 text-sm font-semibold">{t('What type of incident?')}</h3>
                        <div className="fluid-grid [--fluid-min:5.5rem] gap-2">
                          {INCIDENT_CATEGORIES.map((cat) => (
                            <motion.button
                              key={cat.id}
                              whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                              onClick={() => { setForm(f => ({ ...f, category: cat.id })); setStep(2); }}
                              className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border transition-all duration-200
                                ${form.category === cat.id ? 'scale-105' : 'bg-foreground/4 border-border/10 hover:bg-foreground/8'}`}
                              style={form.category === cat.id ? { backgroundColor: `${cat.color}20`, borderColor: `${cat.color}60` } : {}}
                            >
                              <span aria-hidden="true" className="text-xl">{cat.icon}</span>
                              <span className="text-[9px] text-foreground/70 font-medium leading-tight text-center hyphens-auto break-words">{t(cat.label)}</span>
                            </motion.button>
                          ))}
                        </div>
                      </motion.div>
                    )}

                    {/* Step 2: Details */}
                    {step === 2 && (
                      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
                        <h3 className="text-foreground/80 text-sm font-semibold">{t('Incident Details')}</h3>
                        <div>
                          <label className="text-xs text-foreground/65 mb-1.5 block">{t('Title *')}</label>
                          <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                            aria-label={t("Report title")} required minLength={3} placeholder={t("Brief description...")} className="input-glass text-sm" maxLength={100} />
                        </div>
                        {suggestedCategory&&suggestedCategory.category!==form.category&&<div className="text-sm text-foreground"><p>{t('Keyword category suggestion — review before applying')}: {t(INCIDENT_CATEGORIES.find(category=>category.id===suggestedCategory.category)?.label||suggestedCategory.category)}</p><button type="button" onClick={()=>setForm(previous=>({...previous,category:suggestedCategory.category}))}>{t('Use suggested category')}</button></div>}
                        {duplicates.length>0&&<div className="text-sm text-foreground"><h4>{t('Possibly related nearby reports')}</h4><p>{t('These are local text and distance matches, not verified duplicates. You may continue your report.')}</p>{duplicates.map(({incident,distance})=><p key={incident.id||incident._id}>{incident.title} · {distance}{t("m")}</p>)}</div>}
                        <div>
                          <label className="text-xs text-foreground/65 mb-1.5 block">{t('Description')}</label>
                          <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                            aria-label={t("Report description")} placeholder={t("More context...")} rows={2} className="input-glass text-sm resize-none" />
                        </div>
                        <div>
                          <label className="text-xs text-foreground/65 mb-2 flex items-center gap-2">{t("Severity")}<span className="font-semibold" style={{ color: getSeverityColor(form.severity) }}>
                              {form.severity} — {t(SEVERITY_DESCS[form.severity - 1])}
                            </span>
                          </label>
                          <input aria-label={t("Incident severity")} type="range" min={1} max={5} step={1} value={form.severity}
                            onChange={e => setForm(f => ({ ...f, severity: parseInt(e.target.value) }))}
                            className="w-full accent-primary" />
                          <div className="flex justify-between text-[9px] text-foreground/65 mt-1">
                            {['Minor', 'Low', 'Moderate', 'High', 'Critical'].map(l => <span key={l}>{l}</span>)}
                          </div>
                        </div>
                        <label className="block text-sm text-foreground/80">{t("When did this happen? (local time; leave blank for now)")}<input aria-label={t("Original incident time")} type="datetime-local" value={form.reportedAt || ''} onChange={event => setForm(form => ({ ...form, reportedAt: event.target.value }))} className="input-glass text-sm mt-2" />
                        </label>
                        <div className="flex gap-2 pt-1">
                          <Button variant="secondary" size="sm" onClick={() => setStep(1)}>{t('Back')}</Button>
                          <Button size="sm" className="flex-1" onClick={() => setStep(3)} disabled={form.title.trim().length < 3}>
                            {t('Next')} <ChevronRight className="w-4 h-4" />
                          </Button>
                        </div>
                      </motion.div>
                    )}

                    {/* Step 3: Media + Location + Submit */}
                    {step === 3 && (
                      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
                        <h3 className="text-foreground/80 text-sm font-semibold">{t('Add Evidence & Submit')}</h3>

                        {evidenceRequired
                          ? <CameraCapture policy={policy} capture={liveCapture} onCapture={setLiveCapture} onClear={() => setLiveCapture(null)} />
                          : <LocalMediaInput files={localFiles} setFiles={setLocalFiles} onProcessingChange={setPreparingMedia} />}

                        <div className="flex gap-2">
                          <div className="flex-1">
                            <label className="text-xs text-foreground/65 mb-1.5 block">{t('Address')}</label>
                            <input value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                              placeholder={t("Street...")} className="input-glass text-sm" />
                          </div>
                          <div className="w-28">
                            <label className="text-xs text-foreground/65 mb-1.5 block">{t('City')}</label>
                            <input value={form.city} onChange={e => setForm(f => ({ ...f, city: e.target.value }))}
                              placeholder={t("City")} className="input-glass text-sm" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between bg-primary/10 border border-primary/25 rounded-xl p-3">
                          <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-primary flex-shrink-0" />
                            <span className="text-xs text-foreground/70">
                              {evidenceRequired
                                ? liveCapture ? `${t('Photo position')}: ${liveCapture.capture.lat.toFixed(4)}, ${liveCapture.capture.lng.toFixed(4)} · ±${Math.round(liveCapture.capture.accuracy)} m` : t('Position comes from the on-site photo')
                                : reportLocation
                                ? `${t(reportLocation.source === 'manual' ? 'Manual' : 'Selected')} ${t('position')}: ${reportLocation.lat.toFixed(4)}, ${reportLocation.lng.toFixed(4)} · ${reportLocation.accuracy == null ? t('accuracy unknown') : `±${Math.round(reportLocation.accuracy)} m`}`
                                : t('No position selected')}
                            </span>
                          </div>
                          {!evidenceRequired && <button
                            onClick={() => setPickingLocation(true)}
                            className="text-[10px] bg-primary/20 text-primary px-2 py-1 rounded hover:bg-primary/30"
                          >{t("Pick on Map")}</button>}
                        </div>

                        {!isAuthenticated && (
                          <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-3 text-xs text-red-400">{t("You must be signed in to submit an incident report.")}</div>
                        )}

                        <div className="flex gap-2">
                          <Button variant="secondary" size="sm" onClick={() => setStep(2)}>{t('Back')}</Button>
                          <Button size="sm" className="flex-1" onClick={handleSubmit}
                            loading={saving || preparingMedia}
                            disabled={!isAuthenticated || !form.title || !form.category || preparingMedia || saving || (evidenceRequired && !liveCapture)}>
                            {t('Submit Report')}
                          </Button>
                        </div>
                      </motion.div>
                    )}
                  </>
                )}
              </div>
            </div>
    </AppDrawer>
  );
}
