// Bound remote assessment latency without retaining a live timer after settlement.
const withTimeout = async (promise, ms = 8000) => {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('AI timeout')), ms); })]); }
  finally { clearTimeout(timer); }
};
module.exports = { withTimeout };
