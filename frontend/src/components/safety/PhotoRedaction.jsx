import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../services/translations';
import useDialogFocus from '../../hooks/useDialogFocus';
export default function PhotoRedaction({ file, onApply, onCancel }) {
  const t = useTranslation(), canvas = useRef(null), image = useRef(null), start = useRef(null);
  const [regions, setRegions] = useState([]), [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useDialogFocus(true, 'photo-redaction');
  useEffect(() => {
    let active = true; const url = URL.createObjectURL(file), picture = new Image();
    picture.onload = () => { if (active) { image.current = picture; setReady(true); } };
    picture.onerror = () => { if (active) setError('Image preview unavailable. Choose another image.'); };
    picture.src = url;
    return () => { active = false; URL.revokeObjectURL(url); };
  }, [file]);
  useEffect(() => {
    if (!ready || !canvas.current) return;
    const picture = image.current, target = canvas.current;
    target.width = picture.naturalWidth; target.height = picture.naturalHeight;
    const context = target.getContext('2d'); context.drawImage(picture, 0, 0);
    context.fillStyle = '#000';
    for (const region of regions) context.fillRect(region.x * target.width, region.y * target.height, region.width * target.width, region.height * target.height);
  }, [ready, regions]);
  useEffect(() => {
    const dismiss = event => {
      const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter(element => element.getClientRects().length);
      if (event.key === 'Escape' && dialogs.at(-1)?.id === 'photo-redaction') { event.stopImmediatePropagation(); if (!busy) onCancel(); }
    };
    document.addEventListener('keydown', dismiss, true);
    return () => document.removeEventListener('keydown', dismiss, true);
  }, [busy, onCancel]);
  const point = event => { const box = canvas.current.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (event.clientX-box.left)/box.width)), y: Math.max(0, Math.min(1, (event.clientY-box.top)/box.height)) }; };
  const coverCenter = () => setRegions(previous => [...previous, { x:.25, y:.25, width:.5, height:.5 }]);
  const apply = async () => {
    setBusy(true);
    try {
      const blob = await new Promise(resolve => canvas.current.toBlob(resolve,'image/jpeg',.9));
      if (!blob) throw new Error('Could not save the reviewed image.');
      onApply(new File([blob],'reviewed-report.jpg',{type:'image/jpeg'}));
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  };
  return createPortal(<div className="safety-dialog-backdrop photo-redaction-backdrop" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); if (!busy) onCancel(); } }}><section id="photo-redaction" className="safety-dialog" role="dialog" aria-modal="true" aria-labelledby="photo-redaction-title">
    <h2 id="photo-redaction-title">{t('Review and cover identifying details')}</h2>
    <p>{t('Drag over faces, number plates or other private details to cover them. Automatic detection is not available. Review the whole image before saving.')}</p>
    <canvas ref={canvas} aria-label={t('Redaction preview')} style={{width:'100%',height:'auto',touchAction:'none',background:'#000'}}
      onPointerDown={event=>{if(!ready)return;start.current=point(event);event.currentTarget.setPointerCapture(event.pointerId);}}
      onPointerUp={event=>{if(!start.current)return;const end=point(event),begin=start.current;start.current=null;const region={x:Math.min(begin.x,end.x),y:Math.min(begin.y,end.y),width:Math.abs(begin.x-end.x),height:Math.abs(begin.y-end.y)};if(region.width>.005&&region.height>.005)setRegions(previous=>[...previous,region]);}}
      onPointerCancel={()=>{start.current=null;}} />
    <p>{t('Covered regions')}: {regions.length}</p>
    <button disabled={!ready||busy} onClick={coverCenter}>{t('Cover center')}</button>
    <button disabled={!regions.length||busy} onClick={()=>setRegions(previous=>previous.slice(0,-1))}>{t('Undo cover')}</button>
    <button disabled={!ready||busy} onClick={apply}>{t('Save reviewed image')}</button>
    <button disabled={busy} onClick={onCancel}>{t('Cancel')}</button>
    <p>{t('Only the saved image replaces this attachment. Unsaved covers are discarded when you cancel.')}</p>
    {error&&<p role="alert">{t(error)}</p>}
  </section></div>, document.body);
}
