import { useEffect, useRef, useState } from 'react';
import { prepareMedia } from '../../services/offline/media';
import PhotoRedaction from './PhotoRedaction';
import { useTranslation } from '../../services/translations';
export default function LocalMediaInput({ files, setFiles, onProcessingChange }) {
  const t = useTranslation();
  const processing = useRef(onProcessingChange); processing.current = onProcessingChange;
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false), filesRef = useRef(files);
  filesRef.current = files;
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(''), [recording, setRecording] = useState(false);
  const recorder = useRef(null), stream = useRef(null), mounted = useRef(true);
  const add = async incoming => {
    if (preparingRef.current) return;
    preparingRef.current = true; setPreparing(true);
    onProcessingChange?.(true);
    try {
      const prepared = await Promise.all([...incoming].map(prepareMedia));
      if (!mounted.current) return;
      const current = filesRef.current;
      if (current.length + prepared.length > 5 || [...current, ...prepared].reduce((sum, file) => sum + file.size, 0) > 25 * 1024 * 1024) throw new Error('Limit: 5 attachments and 25 MB total.');
      setFiles([...current, ...prepared]); setError('');
    } catch (error) { setError(error.message); }
    finally { preparingRef.current = false; if (mounted.current) { setPreparing(false); onProcessingChange?.(false); } }
  };
  const record = async () => {
    if (recording) { recorder.current?.stop(); return; }
    onProcessingChange?.(true);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { stream.current.getTracks().forEach(track => track.stop()); onProcessingChange?.(false); return; }
      const chunks = [], rec = new MediaRecorder(stream.current);
      recorder.current = rec;
      rec.ondataavailable = event => chunks.push(event.data);
      rec.onstop = () => { stream.current?.getTracks().forEach(track => track.stop()); if (mounted.current) { setRecording(false); add([new File(chunks, 'recording.webm', { type: rec.mimeType.split(';')[0] })]); } };
      rec.start(); setRecording(true); onProcessingChange?.(true);
      setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 60000);
    } catch { onProcessingChange?.(false); stream.current?.getTracks().forEach(track => track.stop()); setError('Microphone unavailable. Type the report or attach an audio file.'); }
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; processing.current?.(false); if (recorder.current?.state === 'recording') recorder.current.stop(); stream.current?.getTracks().forEach(track => track.stop()); }; }, []);
  return <div className="space-y-2">
    <label className="block text-foreground text-sm">{t('Attachments (saved on this device before upload)')}
      <input aria-label={t('Attach report media')} type="file" disabled={recording || preparing || editing !== null} accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/*" multiple onChange={event => add(event.target.files)} className="block w-full mt-2" />
    </label>
    {globalThis.MediaRecorder && <button type="button" className="text-foreground p-2 bg-foreground/10 rounded" disabled={preparing || editing !== null} onClick={record}>{t(recording ? 'Stop recording' : 'Record voice (up to 60 seconds)')}</button>}
    <p className="text-foreground/70 text-sm">{t('Images are resized. Use Review image to cover faces, number plates and private details before publishing. Detection is manual.')}</p>
    {files.map((file, index) => <div key={index} className="flex flex-wrap items-center justify-between text-foreground text-sm"><span>{file.name} · {Math.ceil(file.size / 1024)}{t("KB")}</span>{file.type.startsWith('image/')&&<button type="button" disabled={preparing || recording} onClick={()=>{setEditing(index);onProcessingChange?.(true);}}>{t('Review image')}</button>}<button type="button" disabled={preparing || recording} onClick={() => setFiles(files.filter((_, i) => i !== index))}>{t('Remove')}</button></div>)}
    {editing!==null&&files[editing]&&<PhotoRedaction file={files[editing]} onCancel={()=>{setEditing(null);onProcessingChange?.(false);}} onApply={file=>{setFiles(files.map((current,index)=>index===editing?file:current));setEditing(null);onProcessingChange?.(false);}}/>}
    {error && <p role="alert" className="text-red-300">{t(error)}</p>}
  </div>;
}
