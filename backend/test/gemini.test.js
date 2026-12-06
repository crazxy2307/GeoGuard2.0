const test = require('node:test');
const assert = require('node:assert/strict');
const { geminiModelName } = require('../src/services/geminiModel');
test('provider model selection supports availability changes without a source edit', () => {
 const previous=process.env.GEMINI_MODEL;
 try {
  delete process.env.GEMINI_MODEL;assert.equal(geminiModelName(),'gemini-3.5-flash-lite');
  process.env.GEMINI_MODEL='  selected-provider-model  ';assert.equal(geminiModelName(),'selected-provider-model');
  process.env.GEMINI_MODEL=' ';assert.equal(geminiModelName(),'gemini-3.5-flash-lite');
 } finally {if(previous===undefined)delete process.env.GEMINI_MODEL;else process.env.GEMINI_MODEL=previous;}
});
