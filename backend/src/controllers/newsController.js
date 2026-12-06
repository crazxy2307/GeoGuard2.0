const axios = require('axios');
const { cacheGet, cacheSet } = require('../config/redis');

const pendingRequests = new Map();

const assignCategory = (title, description) => {
  const text = (title + ' ' + description).toLowerCase();
  if (text.match(/police|crime|theft|robbery|murder|assault|vandalism|shooting|arrest/)) return 'crime';
  if (text.match(/weather|storm|flood|rain|hurricane|tornado|snow|wind|alert/)) return 'weather';
  if (text.match(/accident|crash|collision|pile-up|traffic|road|highway/)) return 'accident';
  if (text.match(/infrastructure|power|water|outage|utility|construction|repair/)) return 'infrastructure';
  if (text.match(/community|forum|council|public|meeting|event|neighborhood/)) return 'community';
  return 'general';
};

const buildNewsResult = async (resolvedCity) => {
  const cacheKey = `news:${resolvedCity.toLowerCase().replace(/\s+/g, '_')}`;
  const cached = await cacheGet(cacheKey);
  if (cached) {
    return { articles: cached, source: 'cache', resolvedCity };
  }

  const apiKey = process.env.GNEWS_API_KEY;
  if (!apiKey) {
    return { articles: [], source: 'unavailable', resolvedCity };
  }

  const query = `${resolvedCity} (safety OR crime OR accident OR emergency OR hazard)`;
  const url = `https://gnews.io/api/v4/search?q=${encodeURIComponent(query)}&lang=en&max=10&sortby=publishedAt&apikey=${apiKey}`;
  const { data } = await axios.get(url, { timeout: 8000 });

  const articles = (data.articles || []).map((a) => ({
    title: a.title,
    description: a.description,
    url: a.url,
    source: a.source?.name || 'News',
    publishedAt: a.publishedAt,
    image: a.image || null,
    category: assignCategory(a.title, a.description || ''),
  }));

  const result = articles;
  const source = 'gnews';

  if (articles.length) await cacheSet(cacheKey, result, 900);

  return { articles: result, source, resolvedCity };
};

const getNews = async (req, res) => {
  let resolvedCity = 'local area';
  try {
    let { city, lat, lng } = req.query;
    
    // Resolve location
    if (city) resolvedCity = String(city).slice(0, 80).replace(/[<>"']/g, '');
    
    if (lat && lng && (!city || city === 'your area' || city === 'local area')) {
      try {
        const geoUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
        const { data: geoData } = await axios.get(geoUrl, {
          headers: { 'User-Agent': 'Geoguard/1.0' },
          timeout: 4000
        });
        resolvedCity = geoData.address?.city || geoData.address?.town || geoData.address?.village || geoData.address?.county || geoData.address?.state_district || resolvedCity;
      } catch (geocodeErr) {
        console.error('Geocoding error:', geocodeErr.message);
      }
    }

    const cacheKey = `news:${resolvedCity.toLowerCase().replace(/\s+/g, '_')}`;
    const cached = await cacheGet(cacheKey);
    if (cached) return res.json({ articles: cached, source: 'cache', resolvedCity });

    if (pendingRequests.has(cacheKey)) {
      const result = await pendingRequests.get(cacheKey);
      return res.json(result);
    }

    const requestPromise = buildNewsResult(resolvedCity)
      .catch((err) => {
        console.error('News fetch error:', err.message);
        return { articles: [], source: 'unavailable', resolvedCity };
      })
      .finally(() => {
        pendingRequests.delete(cacheKey);
      });

    pendingRequests.set(cacheKey, requestPromise);
    const result = await requestPromise;
    res.json(result);
  } catch (err) {
    console.error('News fetch error:', err.message);
    res.json({ articles: [], source: 'unavailable', resolvedCity });
  }
};

module.exports = { getNews };
