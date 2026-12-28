# Rain Chance — Pebble plugin for Pinion

Chance of rain for the **next hours**, because the built-in Weather plugin
only exposes the full-day chance as a metric Pinion can pick. Data: Open-Meteo
`precipitation_probability` (hourly, no API key).

## Metrics (source `weather/chance` (legacy `rain/chance` kept))

| Property | Example | Notes |
|---|---|---|
| `next_3h` | `0% 10% 40%` | next three full hours (at 11:40 → 12, 13, 14) |
| `next_hour` | `0%` | + numeric gauge 0–100 |
| `max_6h` | `70%` | highest chance in next 6 hours + gauge |
| `summary` | `Rain 0% 10% 40%` | labelled long text with hour times |
| `in_2_4_8h` | `10% 40% 70%` | chance at +2h, +4h, +8h, nearest full hour (at 11:40 → 14:00, 16:00, 20:00) |
| `in_2h` / `in_4h` / `in_8h` | `10%` | same offsets individually + gauge 0–100 |
| `summary_2_4_8h` | `Rain +2h 10% +4h 40% +8h 70%` | labelled variant; long text adds hour times |
| `place` | `phone location` | what the forecast is for |

Offsets snap to the nearest
full hour (ties at :30 round to the later hour); if that hour is missing
from the forecast the value shows `--%` rather than a neighbouring hour.

Refresh suggested every 30 min while subscribed; last good forecast is
served (re-windowed to now) if a fetch fails.

## Location

Phone GPS via `navigator.geolocation` (Location permission, optional).
Settings can pin fixed `lat, lon` instead. If location is denied/unavailable
and no coordinates are set, it falls back to Gothenburg (57.7089, 11.9746)
— the `place` metric says which was used. Only coordinates are sent, to
`api.open-meteo.com` (the sole declared Internet domain).

## Install (sideload)

1. Send `rain-chance-plugin.pbw` to the phone and open it with the Pebble
   app (2.0.0+; plugins on). Approve install; allow **Internet →
   api.open-meteo.com** and **Location** (optional but needed for
   where-you-are forecasts).
2. Apps → Plugins → Rain Chance → Settings: leave coordinates blank for
   phone location (or enter `lat, lon`), Save. It should confirm with
   e.g. “Saved. Now: Rain 12:00 0% · …”.
3. In **Pinion's designer**, add a text element → plugin data → **Rain
   Chance** → pick `next_3h` or `in_2_4_8h` (or `summary` / `summary_2_4_8h` /
   `next_hour` / `max_6h` / `in_2h` / `in_4h` / `in_8h`).
   Exact menu wording may differ slightly by Pinion version.

## Build / test

```sh
cd plugin && node --test test/*.test.cjs   # 8 tests, sample Open-Meteo shape
pebble build                               # -> build/plugin.pbw
```

Built 2026-12-28 with Pebble SDK 4.44 / pebble-tool 5.5.1:
`rain-chance-plugin.pbw` (23 KB, v0.2.2, plugin-only, nothing installs on the
watch). Tests 8/8 pass; live Open-Meteo fetch for Gothenburg verified
through the same `propertiesOf` code (0% next hours that morning).

## Caveats

- Hour labels use the phone's local time; forecast hours are full clock
  hours, so “next hour” at 11:40 is the 12:00 probability.
- Open-Meteo probability is model precipitation probability for that hour,
  not a guarantee; it can differ from the built-in Weather provider.
