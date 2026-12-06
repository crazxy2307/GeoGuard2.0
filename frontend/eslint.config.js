import js from '@eslint/js';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
const browserNames = ['window','document','navigator','localStorage','sessionStorage','fetch','URL','URLSearchParams','FormData','File','Blob','Image','Audio','MediaRecorder','AbortController','AbortSignal','TextEncoder','SpeechSynthesisUtterance','indexedDB','IDBKeyRange','crypto','performance','requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout','setInterval','clearInterval','console','alert','confirm','Event','CustomEvent','ResizeObserver','IntersectionObserver','Notification','atob','btoa','createImageBitmap','getComputedStyle','matchMedia','HTMLElement','HTMLCanvasElement','queueMicrotask'];
export default [{ ignores: ['dist/**','node_modules/**','test-results/**','playwright-report/**'] }, {
  files: ['src/**/*.{js,jsx}'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: Object.fromEntries(browserNames.map(name => [name, 'readonly'])) },
  plugins: { react, 'react-hooks': hooks }, settings: { react: { version: '18.2' } },
  rules: { ...js.configs.recommended.rules, 'react/jsx-uses-vars': 'error', 'react/jsx-uses-react': 'error', 'no-unused-vars': 'warn', 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
}];
