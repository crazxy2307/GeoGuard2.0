const axios = require('axios');
const { cacheGet, cacheSet } = require('../config/redis');

const withTimeout = (promise, ms = 4000) =>
  Promise.race([promise, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);

const getWeather = async (lat, lng) => {
  // Round to ~1.1km grid for better cache hit rate
  const cacheKey = `weather:${Math.round(lat * 100) / 100}:${Math.round(lng * 100) / 100}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return cached;

  const key = process.env.OPENWEATHER_API_KEY;
  if (!key) return { available: false };
  try {
    const { data } = await withTimeout(
      axios.get(`https://api.openweathermap.org/data/2.5/weather`, {
        params: { lat, lon: lng, appid: key, units: 'metric' }, timeout: 4000,
      })
    );
    const cond = data.weather[0].main;
    const riskMap = { Thunderstorm: 0.35, Tornado: 0.45, Snow: 0.20, Rain: 0.12, Drizzle: 0.08, Fog: 0.10 };
    
    const result = {
      available: true,
      temp: Math.round(data.main.temp),
      description: data.weather[0].description,
      condition: cond,
      windSpeed: data.wind.speed,
      riskFactor: riskMap[cond] || 0,
    };
    
    // Cache for 15 minutes (900 seconds)
    await cacheSet(cacheKey, result, 900);
    return result;
  } catch (err) {
    console.error('Weather API error:', err.message);
    return { available: false };
  }
};

const getTraffic = async (lat, lng) => {
  const key = process.env.MAPBOX_API_KEY;
  if (!key) return { available: false, congestion: null, riskFactor: 0, label: 'Traffic data unavailable' };

  const cacheKey = `traffic:${Math.round(lat * 100) / 100}:${Math.round(lng * 100) / 100}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return cached;

  try {
    // Generate a 1km sample route to the East to test local traffic conditions via Mapbox
    const destLng = parseFloat(lng) + 0.01;
    const { data } = await withTimeout(
      axios.get(`https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${lng},${lat};${destLng},${lat}`, {
        params: { access_token: key }, timeout: 4000
      })
    );

    if (!data.routes || data.routes.length === 0) {
      throw new Error('No route returned for traffic analysis');
    }

    const route = data.routes[0];
    const distanceKm = route.distance / 1000;
    const durationHrs = route.duration / 3600;
    const speedKmh = distanceKm / durationHrs;
    
    let congestion = 'low';
    let riskFactor = 0.05;
    let label = 'Normal traffic';

    // Average city traffic constraints
    if (speedKmh < 20) {
      congestion = 'high';
      riskFactor = 0.25; // 25% risk influence
      label = 'Heavy traffic';
    } else if (speedKmh < 40) {
      congestion = 'medium';
      riskFactor = 0.12; // 12% risk influence
      label = 'Moderate traffic';
    }

    const result = {
      available: true,
      congestion,
      riskFactor,
      label,
      currentSpeed: Math.round(speedKmh),
    };

    // Cache for 15 minutes
    await cacheSet(cacheKey, result, 900);
    return result;
  } catch (err) {
    console.error('Traffic API error:', err.message);
    return {
      available: false,
      congestion: 'medium',
      riskFactor: 0.1, // baseline risk if unknown
      label: 'Traffic data unavailable'
    };
  }
};

const getZoneRisk = async ({ lat, lng, recentIncidentCount = 0, avgSeverity = 2 }) => {
  const [weather, traffic] = await Promise.all([
    getWeather(lat, lng),
    getTraffic(lat, lng), // now asynchronous
  ]);

  const incidentFactor = Math.min(0.45, (recentIncidentCount / 20) * 0.45);
  const severityFactor = recentIncidentCount ? (avgSeverity / 5) * 0.30 : 0;
  const weatherFactor  = weather.available ? weather.riskFactor : 0;
  const trafficFactor = traffic.available ? traffic.riskFactor : 0;

  const zoneRisk = Math.min(100, Math.round(
    (incidentFactor + severityFactor + weatherFactor + trafficFactor) * 100
  ));

  const factors = [];
  if (weather.available && weatherFactor > 0) factors.push(weather.description);
  if (trafficFactor > 0.10) factors.push(traffic.label);
  if (recentIncidentCount > 5) factors.push(`${recentIncidentCount} recent incidents`);

  return {
    zone_risk: recentIncidentCount || weather.available || traffic.available ? zoneRisk : null,
    assessment_type: 'Heuristic summary of reported incidents and available external observations; not a safety guarantee',
    missing_data: [!weather.available && 'weather', !traffic.available && 'traffic', !recentIncidentCount && 'recent incident evidence'].filter(Boolean),
    incident_count: recentIncidentCount,
    factors,
    weather: weather.available
      ? { temp: weather.temp, condition: weather.condition, description: weather.description }
      : null,
    traffic: traffic.available ? { congestion: traffic.congestion } : null,
    generated_at: new Date(),
  };
};

module.exports = { getZoneRisk, getWeather, getTraffic };
