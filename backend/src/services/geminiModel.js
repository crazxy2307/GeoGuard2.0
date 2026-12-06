// Keep provider model selection in one place; override privately as availability changes.
const geminiModelName = () => process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
module.exports = { geminiModelName };
