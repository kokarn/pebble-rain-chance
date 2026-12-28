// Rain chance for the next hours, from Open-Meteo (no API key).
//
// Why: the built-in Weather plugin only exposes chance of rain for the
// full day as a pickable metric in Pinion, even though hourly probability
// exists. This plugin exposes the upcoming hours as text metrics:
//   next_3h    "0% 0% 10%"    (the next three full hours)
//   next_hour  "0%"           (+ numericValue gauge)
//   max_6h     "40%"          (highest chance in the next 6 hours)
//   summary    "Rain 0% · 0% · 10%"
//   in_2_4_8h  "10% 40% 70%"  (chance at +2h, +4h, +8h, nearest full hour)
//   in_2h/in_4h/in_8h         (same, individually, + numericValue gauge)
//   summary_2_4_8h            (labelled "+2h 10% +4h 40% +8h 70%")
//
// Location: phone GPS via navigator.geolocation (Location permission),
// unless lat/lon are set in settings. If geolocation fails or is denied,
// falls back to Gothenburg. Only the coordinates go to api.open-meteo.com.

var STORE_KEY = 'rain-chance.coords';   // "lat,lon" override, '' = phone
var CACHE_KEY = 'rain-chance.cache';
var REFRESH_MS = 30 * 60 * 1000;
var SOURCES = ['weather/chance', 'rain/chance'];
var FALLBACK = { lat: 57.7089, lon: 11.9746, label: 'Gothenburg (fallback)' };

function storedCoords() {
  try {
    var raw = localStorage.getItem(STORE_KEY) || '';
    var m = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    var lat = Number(m[1]), lon = Number(m[2]);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat: lat, lon: lon, label: lat.toFixed(3) + ', ' + lon.toFixed(3) };
  } catch (e) { return null; }
}

function cached() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) { return null; }
}

function pad(n) { return (n < 10 ? '0' : '') + n; }
function hourLabel(ms) { var d = new Date(ms); return pad(d.getHours()) + ':00'; }
function clampPct(v) {
  v = Math.round(Number(v));
  return isNaN(v) ? null : Math.max(0, Math.min(100, v));
}

// Pure: Open-Meteo JSON (requested with timezone=GMT, so hourly times are
// UTC) + now -> upcoming full hours [{atMs, pct}]. Exported for tests.
function upcomingHours(json, nowMs) {
  if (!json || !json.hourly || !Array.isArray(json.hourly.time) ||
      !Array.isArray(json.hourly.precipitation_probability)) return null;
  var times = json.hourly.time, probs = json.hourly.precipitation_probability;
  var out = [];
  for (var i = 0; i < times.length; i++) {
    var atMs = Date.parse(times[i] + 'Z');
    var pct = clampPct(probs[i]);
    if (isNaN(atMs) || pct === null) continue;
    // Next full hour onwards: at 11:40 the first entry is 12:00.
    if (atMs > nowMs) out.push({ atMs: atMs, pct: pct });
  }
  return out.length ? out : null;
}

// Pure: entry nearest targetMs, or null if none within half an hour
// (a gap in the forecast must not be passed off as that hour).
// Ties (exactly :30) round to the later hour.
function nearestHour(hours, targetMs) {
  var best = null, bestDiff = Infinity;
  for (var i = 0; i < hours.length; i++) {
    var diff = Math.abs(hours[i].atMs - targetMs);
    if (diff <= bestDiff) { best = hours[i]; bestDiff = diff; }
  }
  return bestDiff <= 30 * 60 * 1000 ? best : null;
}

// Pure: forecast -> plugin properties. Exported for tests.
function propertiesOf(json, nowMs, label) {
  var hours = upcomingHours(json, nowMs);
  if (!hours) return null;
  var next3 = hours.slice(0, 3);
  var next6 = hours.slice(0, 6);
  var max6 = Math.max.apply(null, next6.map(function (h) { return h.pct; }));
  var text3 = next3.map(function (h) { return h.pct + '%'; }).join(' ');
  var labelled = next3.map(function (h) {
    return hourLabel(h.atMs) + ' ' + h.pct + '%';
  }).join(' · ');
  // +2h/+4h/+8h from now, each snapped to the nearest full hour
  // (at 11:40, +2h is 13:40 -> the 14:00 probability).
  var offsets = [2, 4, 8].map(function (n) {
    return { n: n, hour: nearestHour(hours, nowMs + n * 60 * 60 * 1000) };
  });
  function offsetText(o) { return o.hour ? o.hour.pct + '%' : '--%'; }
  var text248 = offsets.map(offsetText).join(' ');
  var labelled248 = offsets.map(function (o) {
    return '+' + o.n + 'h ' + (o.hour ? hourLabel(o.hour.atMs) + ' ' : '') + offsetText(o);
  }).join(' · ');
  function offsetProp(o) {
    var prop = {
      shortText: { text: offsetText(o) },
      longText: { text: 'Rain chance in ' + o.n + 'h' +
        (o.hour ? ' (' + hourLabel(o.hour.atMs) + '): ' + o.hour.pct + '%' : ': unknown') },
    };
    if (o.hour) {
      prop.numericValue = { value: o.hour.pct, unit: '%', min: 0, max: 100 };
    }
    return prop;
  }
  return {
    name: { shortText: { text: 'Rain chance' } },
    next_3h: {
      shortText: { text: text3 },
      longText: { text: 'Rain ' + labelled },
    },
    next_hour: {
      shortText: { text: hours[0].pct + '%' },
      longText: { text: 'Rain chance ' + hourLabel(hours[0].atMs) + ': ' + hours[0].pct + '%' },
      numericValue: { value: hours[0].pct, unit: '%', min: 0, max: 100 },
    },
    max_6h: {
      shortText: { text: max6 + '%' },
      longText: { text: 'Highest rain chance next 6h: ' + max6 + '%' },
      numericValue: { value: max6, unit: '%', min: 0, max: 100 },
    },
    summary: {
      shortText: { text: 'Rain ' + text3 },
      longText: { text: 'Rain ' + labelled + ' (max 6h ' + max6 + '%)' },
    },
    in_2_4_8h: {
      shortText: { text: text248 },
      longText: { text: 'Rain ' + labelled248 },
    },
    in_2h: offsetProp(offsets[0]),
    in_4h: offsetProp(offsets[1]),
    in_8h: offsetProp(offsets[2]),
    summary_2_4_8h: {
      shortText: { text: 'Rain ' + offsets.map(function (o) {
        return '+' + o.n + 'h ' + offsetText(o);
      }).join(' ') },
      longText: { text: 'Rain ' + labelled248 },
    },
    place: {
      shortText: { text: label || '' },
      longText: { text: 'Forecast for ' + (label || 'phone location') },
    },
  };
}

function forecastUrl(lat, lon) {
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(4) +
    '&longitude=' + lon.toFixed(4) +
    '&hourly=precipitation_probability&forecast_days=3&timezone=GMT';
}

async function fetchForecast(coords) {
  var response = await fetch(forecastUrl(coords.lat, coords.lon));
  if (!response.ok) throw new Error('Open-Meteo request failed: HTTP ' + response.status);
  var json = await response.json();
  if (!upcomingHours(json, Date.now())) {
    throw new Error('Open-Meteo response had no hourly precipitation_probability.');
  }
  return { json: json, label: coords.label, fetchedAt: Date.now() };
}

function phoneCoords() {
  return new Promise(function (resolve) {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null); return;
    }
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude,
                  label: 'phone location' });
      },
      function () { resolve(null); },
      { enableHighAccuracy: false, maximumAge: 30 * 60 * 1000, timeout: 10000 }
    );
  });
}

async function currentForecast() {
  var coords = storedCoords() || await phoneCoords() || FALLBACK;
  var fresh = await fetchForecast(coords);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(fresh)); } catch (e) {}
  return fresh;
}

if (typeof Pebble !== 'undefined' && Pebble.registerSourceHandler) {
  Pebble.registerSourceHandler(async function (request, respond) {
    if ((request.category !== 'weather' && request.category !== 'rain') || request.item !== 'chance') {
      respond.error('PLUGIN_UNAVAILABLE');
      return;
    }
    try {
      var fresh = await currentForecast();
      respond.data({
        validUntilMs: Date.now() + REFRESH_MS,
        instances: [{ instanceId: 'rain', properties: propertiesOf(fresh.json, Date.now(), fresh.label) }],
      });
    } catch (e) {
      // Serve the last good forecast (re-windowed to now) rather than nothing.
      var stale = cached();
      var props = stale && propertiesOf(stale.json, Date.now(), stale.label);
      if (props) {
        respond.data({
          validUntilMs: Date.now() + REFRESH_MS,
          instances: [{ instanceId: 'rain', properties: props }],
        });
      } else {
        respond.error('PLUGIN_UNAVAILABLE', String(e && e.message || e));
      }
    }
  });

  Pebble.registerConfigHandler(async function (message, respond) {
    switch (message && message.type) {
      case 'get': {
        var c = cached();
        respond({
          coords: (function () { try { return localStorage.getItem(STORE_KEY) || ''; } catch (e) { return ''; } })(),
          last: c ? propertiesOf(c.json, Date.now(), c.label) : null,
          fetchedAt: c ? c.fetchedAt : null,
        });
        return;
      }
      case 'set': {
        var raw = String(message.coords || '').trim();
        if (raw && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(raw)) {
          respond({ error: 'Use "lat, lon" (e.g. 57.7089, 11.9746), or leave blank for phone location.' });
          return;
        }
        try {
          localStorage.setItem(STORE_KEY, raw);
          var fresh = await currentForecast();
          Pebble.refreshSources(SOURCES);
          respond({ coords: raw, last: propertiesOf(fresh.json, Date.now(), fresh.label), fetchedAt: fresh.fetchedAt });
        } catch (e) {
          respond({ error: 'Could not fetch forecast (' + String(e && e.message || e) +
            '). Check Internet access to api.open-meteo.com in this plugin\'s Permissions.' });
        }
        return;
      }
      default:
        respond({ error: 'unknown message type' });
    }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { propertiesOf: propertiesOf, upcomingHours: upcomingHours, nearestHour: nearestHour, forecastUrl: forecastUrl };
}
