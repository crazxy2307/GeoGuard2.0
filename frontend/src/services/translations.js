import { useCallback } from 'react';
import useSafetyStore from '../store/useSafetyStore';
import { translate } from '../domain/messages.js';
export { translate };
export function useTranslation() { const locale = useSafetyStore(s => s.locale); return useCallback(text => translate(locale, text), [locale]); }
