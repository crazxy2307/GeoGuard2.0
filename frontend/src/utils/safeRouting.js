const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;

const SEVERITY_WEIGHTS = { 1: 4, 2: 9, 3: 18, 4: 32, 5: 48 };
const SEVERITY_RADIUS_M = { 1: 250, 2: 320, 3: 400, 4: 500, 5: 620 };
const MODE_RADIUS_SCALE = {
  walking: 0.85,
  cycling: 0.9,
  driving: 1.0,
  'driving-traffic': 1.0,
};

export function haversineMeters(lng1, lat1, lng2, lat2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function pointToSegmentDistanceMeters(pLng, pLat, aLng, aLat, bLng, bLat) {
  const cosLat = Math.cos(pLat * DEG_TO_RAD);
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * cosLat;

  const ax = (aLng - pLng) * mPerDegLng;
  const ay = (aLat - pLat) * mPerDegLat;
  const bx = (bLng - pLng) * mPerDegLng;
  const by = (bLat - pLat) * mPerDegLat;

  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;

  if (abLenSq === 0) {
    return {
      distanceMeters: Math.hypot(ax, ay),
      closestPoint: [aLng, aLat],
    };
  }

  const t = Math.max(0, Math.min(1, -(ax * abx + ay * aby) / abLenSq));
  const cx = ax + t * abx;
  const cy = ay + t * aby;

  return {
    distanceMeters: Math.hypot(cx, cy),
    closestPoint: [aLng + t * (bLng - aLng), aLat + t * (bLat - aLat)],
  };
}

export function pointToPolylineDistance(pLng, pLat, coordinates = []) {
  if (!coordinates.length) {
    return { distanceMeters: Infinity, closestPoint: null, segmentIndex: -1 };
  }
  if (coordinates.length === 1) {
    const [lng, lat] = coordinates[0];
    return {
      distanceMeters: haversineMeters(pLng, pLat, lng, lat),
      closestPoint: coordinates[0],
      segmentIndex: 0,
    };
  }

  let minDist = Infinity;
  let bestPoint = coordinates[0];
  let bestIdx = 0;

  for (let i = 0; i < coordinates.length - 1; i++) {
    const [aLng, aLat] = coordinates[i];
    const [bLng, bLat] = coordinates[i + 1];
    const res = pointToSegmentDistanceMeters(pLng, pLat, aLng, aLat, bLng, bLat);
    if (res.distanceMeters < minDist) {
      minDist = res.distanceMeters;
      bestPoint = res.closestPoint;
      bestIdx = i;
    }
  }

  return {
    distanceMeters: minDist,
    closestPoint: bestPoint,
    segmentIndex: bestIdx,
  };
}

export function getIncidentCoords(incident) {
  if (!incident) return null;
  if (typeof incident.lng === 'number' && typeof incident.lat === 'number') {
    return [incident.lng, incident.lat];
  }
  const coords = incident.location?.coordinates;
  if (Array.isArray(coords) && coords.length >= 2) {
    return [Number(coords[0]), Number(coords[1])];
  }
  return null;
}

function getRecencyFactor(createdAt) {
  if (!createdAt) return 1.0;
  const ageHours = (Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60);
  if (Number.isNaN(ageHours) || ageHours <= 6) return 1.0;
  if (ageHours <= 24) return 0.82;
  if (ageHours <= 72) return 0.65;
  return 0.5;
}

export function mergeIncidents(primary = [], secondary = []) {
  const map = new Map();
  for (const inc of [...primary, ...secondary]) {
    if (!inc || inc.isFake || inc.isActive === false) continue;
    const coords = getIncidentCoords(inc);
    if (!coords) continue;
    const key = (inc.id || inc._id || `${coords[0].toFixed(5)},${coords[1].toFixed(5)}`).toString();
    if (!map.has(key)) {
      map.set(key, { ...inc, id: key, lng: coords[0], lat: coords[1] });
    }
  }
  return Array.from(map.values());
}

export function scoreRouteSafety(route, incidents = [], profile = 'driving') {
  const coordinates = route?.geometry?.coordinates || [];
  if (coordinates.length < 2) {
    return {
      ...route,
      risk: 0,
      rawRisk: 0,
      rawPenalty: 0,
      hazards: [],
      hazardCount: 0,
      highSeverityCount: 0,
      closestHazardMeters: null,
    };
  }

  const modeScale = MODE_RADIUS_SCALE[profile] || 1.0;

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of coordinates) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const latPad = 0.0075;
  const lngPad = 0.0075 / Math.max(0.2, Math.cos(((minLat + maxLat) / 2) * DEG_TO_RAD));

  let rawPenalty = 0;
  const hazards = [];

  for (const inc of incidents) {
    if (inc?.isFake || inc?.isActive === false) continue;
    const coords = getIncidentCoords(inc);
    if (!coords) continue;
    const [iLng, iLat] = coords;

    if (
      iLng < minLng - lngPad ||
      iLng > maxLng + lngPad ||
      iLat < minLat - latPad ||
      iLat > maxLat + latPad
    ) {
      continue;
    }

    const severity = Math.min(5, Math.max(1, Number(inc.severity) || 3));
    const hazardRadius = (SEVERITY_RADIUS_M[severity] || 400) * modeScale;

    const { distanceMeters, closestPoint, segmentIndex } = pointToPolylineDistance(
      iLng,
      iLat,
      coordinates
    );

    if (distanceMeters > hazardRadius) continue;

    const coreRadius = 75;
    const proximityFactor =
      distanceMeters <= coreRadius
        ? 1.0
        : Math.pow(
            Math.max(0, 1 - (distanceMeters - coreRadius) / Math.max(1, hazardRadius - coreRadius)),
            1.4
          );

    const baseWeight = SEVERITY_WEIGHTS[severity] || 18;
    const verifiedMult = inc.isVerified || inc.is_verified ? 1.2 : 1.0;
    const confirmBonus = Math.min(1.25, 1 + (inc.confirmCount || 0) * 0.05);
    const recencyMult = getRecencyFactor(inc.createdAt || inc.created_at);

    const penalty = baseWeight * proximityFactor * verifiedMult * confirmBonus * recencyMult;
    rawPenalty += penalty;

    hazards.push({
      id: (inc.id || inc._id || `${iLng},${iLat}`).toString(),
      title: inc.title || 'Reported incident',
      category: inc.category || 'other',
      severity,
      distanceMeters: Math.round(distanceMeters),
      lng: iLng,
      lat: iLat,
      closestPoint,
      segmentIndex,
      penalty: Math.round(penalty * 10) / 10,
      isVerified: Boolean(inc.isVerified || inc.is_verified),
    });
  }

  hazards.sort((a, b) => b.penalty - a.penalty || a.distanceMeters - b.distanceMeters);

  const risk =
    rawPenalty <= 0
      ? 0
      : Math.min(99, Math.max(1, Math.round(100 * (1 - Math.exp(-rawPenalty / 55)))));

  return {
    ...route,
    risk,
    rawRisk: risk,
    rawPenalty: Math.round(rawPenalty * 10) / 10,
    hazards,
    hazardCount: hazards.length,
    highSeverityCount: hazards.filter((h) => h.severity >= 4).length,
    closestHazardMeters: hazards.length ? Math.min(...hazards.map((h) => h.distanceMeters)) : null,
  };
}

function offsetMeters(lng, lat, eastMeters, northMeters) {
  const dLat = northMeters / 111320;
  const dLng = eastMeters / (111320 * Math.max(0.2, Math.cos(lat * DEG_TO_RAD)));
  return [lng + dLng, lat + dLat];
}

export function generateAvoidanceWaypoints(evaluatedRoute, origin, destination, allIncidents = []) {
  const hazards = evaluatedRoute?.hazards || [];
  const coordinates = evaluatedRoute?.geometry?.coordinates || [];
  if (!hazards.length || coordinates.length < 2) return [];

  const tripDist = haversineMeters(origin[0], origin[1], destination[0], destination[1]);
  const baseOffsets =
    tripDist < 1500
      ? [350, 650]
      : tripDist < 5000
      ? [550, 1050]
      : [700, 1350, 2100];

  const candidates = [];
  const topHazards = hazards.slice(0, 3);

  for (const h of topHazards) {
    const idx = Math.min(Math.max(0, h.segmentIndex ?? 0), Math.max(0, coordinates.length - 2));
    const [aLng, aLat] = coordinates[idx];
    const [bLng, bLat] = coordinates[idx + 1];

    const cosLat = Math.max(0.2, Math.cos(h.lat * DEG_TO_RAD));
    const tx = (bLng - aLng) * 111320 * cosLat;
    const ty = (bLat - aLat) * 111320;
    const tLen = Math.hypot(tx, ty);
    if (tLen < 1) continue;

    const ux = tx / tLen;
    const uy = ty / tLen;
    const normals = [
      [-uy, ux],
      [uy, -ux],
    ];

    const anchor = h.closestPoint || [aLng, aLat];
    const awayX = (anchor[0] - h.lng) * 111320 * cosLat;
    const awayY = (anchor[1] - h.lat) * 111320;

    normals.sort((n1, n2) => {
      const dot1 = n1[0] * awayX + n1[1] * awayY;
      const dot2 = n2[0] * awayX + n2[1] * awayY;
      return dot2 - dot1;
    });

    for (const [nx, ny] of normals) {
      for (const distM of baseOffsets) {
        const wp = offsetMeters(h.lng, h.lat, nx * distM, ny * distM);

        const hitsOtherHazard = allIncidents.some((inc) => {
          const ic = getIncidentCoords(inc);
          if (!ic) return false;
          return haversineMeters(wp[0], wp[1], ic[0], ic[1]) < 220;
        });
        if (hitsOtherHazard) continue;

        if (
          haversineMeters(wp[0], wp[1], origin[0], origin[1]) < 120 ||
          haversineMeters(wp[0], wp[1], destination[0], destination[1]) < 120
        ) {
          continue;
        }

        const isDupe = candidates.some((c) => haversineMeters(c[0], c[1], wp[0], wp[1]) < 250);
        if (!isDupe) candidates.push(wp);
      }
    }
  }

  return candidates.slice(0, 6);
}

export function selectFastestAndSafest(evaluatedRoutes = []) {
  if (!evaluatedRoutes.length) return { fast: null, safe: null, summary: null };

  const sortedByDuration = [...evaluatedRoutes].sort((a, b) => {
    if (Boolean(a.isDetour) !== Boolean(b.isDetour)) return a.isDetour ? 1 : -1;
    return a.duration - b.duration;
  });
  const fastestRoute = sortedByDuration[0];

  const reasonableCandidates = evaluatedRoutes.filter((r) => {
    if (!fastestRoute.duration) return true;
    const durationRatio = r.duration / fastestRoute.duration;
    const extraMinutes = (r.duration - fastestRoute.duration) / 60;
    return durationRatio <= 2.6 || extraMinutes <= 25;
  });

  const pool = reasonableCandidates.length ? reasonableCandidates : evaluatedRoutes;

  const sortedBySafety = [...pool].sort((a, b) => {
    if (a.risk !== b.risk) return a.risk - b.risk;
    return a.duration - b.duration;
  });
  const safestRoute = sortedBySafety[0];

  const avoidedHazardsCount = Math.max(
    0,
    (fastestRoute.hazardCount || 0) - (safestRoute.hazardCount || 0)
  );
  const riskReduction = Math.max(0, (fastestRoute.risk || 0) - (safestRoute.risk || 0));
  const isSameRoute =
    safestRoute === fastestRoute ||
    (Math.abs(safestRoute.duration - fastestRoute.duration) < 5 &&
      Math.abs(safestRoute.distance - fastestRoute.distance) < 20 &&
      safestRoute.risk === fastestRoute.risk);

  return {
    fast: { ...fastestRoute, label: 'Fastest', color: '#3B82F6' },
    safe: { ...safestRoute, label: 'Safest', color: '#10B981' },
    summary: {
      isSameRoute,
      avoidedHazardsCount,
      riskReduction,
      extraMinutes: Math.max(0, Math.round((safestRoute.duration - fastestRoute.duration) / 60)),
      fastestHasHazards: (fastestRoute.hazardCount || 0) > 0,
      safestClear: (safestRoute.hazardCount || 0) === 0,
    },
  };
}

export async function fetchMapboxDirectionsClient(coordinates, profile, mapboxToken, alternatives = true) {
  if (!mapboxToken || mapboxToken === 'pk.demo') {
    const [origin, ...rest] = coordinates;
    const destination = rest[rest.length - 1];
    const mid = rest.length > 1
      ? rest[0]
      : [(origin[0] + destination[0]) / 2, (origin[1] + destination[1]) / 2];
    const dist = haversineMeters(origin[0], origin[1], destination[0], destination[1]);
    return [
      {
        geometry: { type: 'LineString', coordinates: [origin, mid, destination] },
        duration: Math.max(180, Math.round(dist / 9)),
        distance: Math.max(500, Math.round(dist * 1.15)),
        steps: [],
      },
    ];
  }

  const coordString = coordinates.map(([lng, lat]) => `${lng},${lat}`).join(';');
  const url = `https://api.mapbox.com/directions/v5/mapbox/${profile}/${coordString}?alternatives=${alternatives ? 'true' : 'false'}&geometries=geojson&overview=full&steps=true&banner_instructions=true&voice_instructions=true&access_token=${mapboxToken}`;
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok || !data.routes?.length) {
    if (!alternatives) return [];
    throw new Error(data.message || 'No route found');
  }

  return data.routes.map((route) => ({
    ...route,
    steps: (route.legs || []).flatMap((leg) => leg.steps || []),
  }));
}

/**
 * Full hybrid safest-path orchestrator:
 * 1. Fetches initial Mapbox candidate routes + MongoDB corridor incidents (via backend).
 * 2. Scores each route accurately against all corridor & live incidents.
 * 3. If the safest direct route still passes near hazards, generates perpendicular
 *    avoidance waypoints, fetches detour candidates, and picks the genuinely safest path.
 */
export async function computeSafeAndFastRoutes({
  origin,
  destination,
  profile = 'driving',
  mapboxToken,
  liveIncidents = [],
  routesApi,
}) {
  // Fetch direct alternatives from Mapbox in browser AND corridor incidents from backend in parallel
  const [directRoutesResult, corridorResult] = await Promise.allSettled([
    fetchMapboxDirectionsClient([origin, destination], profile, mapboxToken, true),
    routesApi?.getCorridor
      ? routesApi.getCorridor({
          originLng: origin[0],
          originLat: origin[1],
          destLng: destination[0],
          destLat: destination[1],
        })
      : Promise.resolve({ incidents: [] }),
  ]);

  if (directRoutesResult.status === 'rejected') {
    throw directRoutesResult.reason;
  }

  const directRoutes = directRoutesResult.value.map((r) => ({ ...r, isDetour: false }));
  const corridorIncidents =
    corridorResult.status === 'fulfilled' ? corridorResult.value?.incidents || [] : [];

  const allIncidents = mergeIncidents(corridorIncidents, liveIncidents);

  let evaluated = directRoutes.map((r) => scoreRouteSafety(r, allIncidents, profile));
  let selection = selectFastestAndSafest(evaluated);

  // If the safest direct candidate still hits hazards, generate perpendicular detour waypoints
  if (selection.safe && selection.safe.hazardCount > 0) {
    const waypoints = generateAvoidanceWaypoints(selection.safe, origin, destination, allIncidents);

    if (waypoints.length > 0) {
      const detourResults = await Promise.allSettled(
        waypoints.map((wp) =>
          fetchMapboxDirectionsClient([origin, wp, destination], profile, mapboxToken, false)
        )
      );

      const detourRoutes = detourResults
        .filter((r) => r.status === 'fulfilled')
        .flatMap((r) => r.value)
        .map((r) => ({ ...r, isDetour: true }));

      if (detourRoutes.length > 0) {
        const evaluatedDetours = detourRoutes.map((r) =>
          scoreRouteSafety(r, allIncidents, profile)
        );
        evaluated = [...evaluated, ...evaluatedDetours];
        selection = selectFastestAndSafest(evaluated);
      }
    }
  }

  return {
    fast: selection.fast,
    safe: selection.safe,
    summary: selection.summary,
    incidentsUsed: allIncidents,
  };
}

