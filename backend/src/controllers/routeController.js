const mongoose = require('mongoose');
const Incident = require('../models/incident');
const {
  scoreRouteSafety,
  generateAvoidanceWaypoints,
  selectFastestAndSafest,
  fetchMapboxDirections,
  fetchCorridorIncidents,
} = require('../services/safeRouting.service');

const VALID_PROFILES = new Set(['driving', 'cycling', 'walking', 'driving-traffic']);

const isValidCoordPair = (coord) =>
  Array.isArray(coord) &&
  coord.length === 2 &&
  Number.isFinite(Number(coord[0])) &&
  Number.isFinite(Number(coord[1])) &&
  Math.abs(Number(coord[0])) <= 180 &&
  Math.abs(Number(coord[1])) <= 90;

const normalizeCoord = (coord) => [Number(coord[0]), Number(coord[1])];

const loadCorridorIncidents = async (origin, destination, fallbackIncidents = []) => {
  try {
    if (mongoose.connection.readyState === 1) {
      return await fetchCorridorIncidents(Incident, origin, destination);
    }
  } catch (err) {
    console.warn('Corridor incident query failed, using fallback:', err.message);
  }
  return Array.isArray(fallbackIncidents) ? fallbackIncidents : [];
};

const getCorridorIncidents = async (req, res) => {
  try {
    const origin = [req.query.originLng, req.query.originLat];
    const destination = [req.query.destLng, req.query.destLat];
    if (!isValidCoordPair(origin) || !isValidCoordPair(destination)) {
      return res.status(400).json({ error: 'Valid origin and destination coordinates are required' });
    }
    const incidents = await loadCorridorIncidents(normalizeCoord(origin), normalizeCoord(destination));
    res.json({ incidents });
  } catch (err) {
    console.error('Corridor fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch corridor incidents' });
  }
};

const evaluateRoutes = async (req, res) => {
  try {
    const {
      origin,
      destination,
      profile = 'driving',
      candidateRoutes = [],
      fallbackIncidents = [],
    } = req.body || {};

    if (!isValidCoordPair(origin) || !isValidCoordPair(destination)) {
      return res.status(400).json({ error: 'Valid origin and destination [lng, lat] are required' });
    }

    const cleanProfile = VALID_PROFILES.has(profile) ? profile : 'driving';
    const orig = normalizeCoord(origin);
    const dest = normalizeCoord(destination);

    const corridorIncidents = await loadCorridorIncidents(orig, dest, fallbackIncidents);

    if (!Array.isArray(candidateRoutes) || candidateRoutes.length === 0) {
      return res.status(400).json({ error: 'candidateRoutes array is required' });
    }

    const evaluated = candidateRoutes
      .filter((r) => r?.geometry?.coordinates?.length >= 2)
      .map((r) => scoreRouteSafety(r, corridorIncidents, cleanProfile));

    if (!evaluated.length) {
      return res.status(400).json({ error: 'No valid candidate route geometries supplied' });
    }

    const { fast, safe, summary } = selectFastestAndSafest(evaluated);
    const detourWaypoints =
      safe && safe.hazardCount > 0
        ? generateAvoidanceWaypoints(safe, orig, dest, corridorIncidents)
        : [];

    res.json({
      fast,
      safe,
      summary,
      corridorIncidents,
      detourWaypoints,
    });
  } catch (err) {
    console.error('Route evaluation error:', err);
    res.status(500).json({ error: 'Failed to evaluate routes' });
  }
};

const getSafeRoute = async (req, res) => {
  try {
    const {
      origin,
      destination,
      profile = 'driving',
      candidateRoutes = [],
      fallbackIncidents = [],
    } = req.body || {};

    if (!isValidCoordPair(origin) || !isValidCoordPair(destination)) {
      return res.status(400).json({ error: 'Valid origin and destination [lng, lat] are required' });
    }

    const cleanProfile = VALID_PROFILES.has(profile) ? profile : 'driving';
    const orig = normalizeCoord(origin);
    const dest = normalizeCoord(destination);

    const corridorIncidents = await loadCorridorIncidents(orig, dest, fallbackIncidents);
    const mapboxToken = process.env.MAPBOX_API_KEY;

    let allCandidates = Array.isArray(candidateRoutes) ? [...candidateRoutes] : [];
    let usedBackendMapbox = false;

    // Fetch primary + alternatives from Mapbox on the backend if none were supplied
    if (allCandidates.length === 0 && mapboxToken && mapboxToken !== 'pk.demo') {
      try {
        const directRoutes = await fetchMapboxDirections({
          coordinates: [orig, dest],
          profile: cleanProfile,
          alternatives: true,
          mapboxToken,
        });
        allCandidates.push(...directRoutes.map((r) => ({ ...r, isDetour: false })));
        usedBackendMapbox = true;
      } catch (err) {
        console.warn('Backend Mapbox Directions unavailable:', err.message);
      }
    }

    if (allCandidates.length === 0) {
      return res.json({
        fast: null,
        safe: null,
        corridorIncidents,
        detourWaypoints: [],
        usedBackendMapbox: false,
        needsClientDirections: true,
      });
    }

    let evaluated = allCandidates
      .filter((r) => r?.geometry?.coordinates?.length >= 2)
      .map((r) => scoreRouteSafety(r, corridorIncidents, cleanProfile));

    let selection = selectFastestAndSafest(evaluated);

    // If the best route still intersects hazards, generate perpendicular avoidance waypoints
    let detourWaypoints = [];
    if (selection.safe && selection.safe.hazardCount > 0) {
      detourWaypoints = generateAvoidanceWaypoints(
        selection.safe,
        orig,
        dest,
        corridorIncidents
      );

      if (usedBackendMapbox && detourWaypoints.length > 0 && mapboxToken) {
        const detourResults = await Promise.allSettled(
          detourWaypoints.map((wp) =>
            fetchMapboxDirections({
              coordinates: [orig, wp, dest],
              profile: cleanProfile,
              alternatives: false,
              mapboxToken,
            })
          )
        );

        const detourRoutes = detourResults
          .filter((r) => r.status === 'fulfilled')
          .flatMap((r) => r.value)
          .map((r) => ({ ...r, isDetour: true }));

        if (detourRoutes.length > 0) {
          const evaluatedDetours = detourRoutes.map((r) =>
            scoreRouteSafety(r, corridorIncidents, cleanProfile)
          );
          evaluated = [...evaluated, ...evaluatedDetours];
          selection = selectFastestAndSafest(evaluated);
        }
      }
    }

    res.json({
      fast: selection.fast,
      safe: selection.safe,
      summary: selection.summary,
      corridorIncidents,
      detourWaypoints: usedBackendMapbox ? [] : detourWaypoints,
      needsClientDetours: !usedBackendMapbox && detourWaypoints.length > 0,
      usedBackendMapbox,
    });
  } catch (err) {
    console.error('Safe route error:', err);
    res.status(500).json({ error: 'Safe route calculation failed' });
  }
};

module.exports = {
  getCorridorIncidents,
  evaluateRoutes,
  getSafeRoute,
};

