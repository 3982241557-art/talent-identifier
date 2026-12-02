/**
 * 校验：astronomy-engine + 上升点闭式解 vs Swiss Ephemeris
 */
import { createRequire } from 'node:module'
import * as Astronomy from 'astronomy-engine'

const require = createRequire(import.meta.url)
const sweph = require('sweph')
const { constants } = sweph

const norm = (d) => ((d % 360) + 360) % 360
const rad = (d) => (d * Math.PI) / 180
const deg = (r) => (r * 180) / Math.PI

const AE_BODY = {
  sun: Astronomy.Body.Sun,
  moon: Astronomy.Body.Moon,
  mercury: Astronomy.Body.Mercury,
  venus: Astronomy.Body.Venus,
  mars: Astronomy.Body.Mars,
  jupiter: Astronomy.Body.Jupiter,
  saturn: Astronomy.Body.Saturn,
  uranus: Astronomy.Body.Uranus,
  neptune: Astronomy.Body.Neptune,
  pluto: Astronomy.Body.Pluto,
}
const SWE_ID = {
  sun: 0, moon: 1, mercury: 2, venus: 3, mars: 4,
  jupiter: 5, saturn: 6, uranus: 7, neptune: 8, pluto: 9,
}
const FLAGS = constants.SEFLG_MOSEPH | constants.SEFLG_SPEED

function ascFormula(jdUT, longitude, latitude) {
  const eps = rad(23.4392911)
  const phi = rad(latitude)
  const d = jdUT - 2451545.0
  const gmst = norm(280.46061837 + 360.98564736629 * d)
  const ramc = norm(gmst + longitude)
  const denominator =
    Math.sin(rad(ramc)) * Math.cos(eps) + Math.tan(phi) * Math.sin(eps)
  return norm(deg(Math.atan2(Math.cos(rad(ramc)), -denominator)))
}

/** 更精确的 MC 黄经（Meeus 12.4/15.8）：MC 与 RAMC 同赤经 */
function mcFormula(jdUT, longitude) {
  const eps = rad(23.4392911)
  const d = jdUT - 2451545.0
  const gmst = norm(280.46061837 + 360.98564736629 * d)
  const ramc = norm(gmst + longitude)
  return norm(deg(Math.atan2(Math.sin(rad(ramc)), Math.cos(rad(ramc)) * Math.cos(eps))))
}

const samples = [
  { date: '2008-11-11', time: '02:00', lat: 23.13, lon: 113.26, tz: 8 },
  { date: '1995-05-20', time: '14:30', lat: 39.90, lon: 116.41, tz: 8 },
  { date: '1980-03-01', time: '23:30', lat: -33.87, lon: 151.21, tz: 10 },
  { date: '2001-09-11', time: '09:15', lat: 40.71, lon: -74.01, tz: -4 },
  { date: '2016-02-29', time: '00:05', lat: 64.15, lon: -21.94, tz: 0 },
  { date: '1970-01-01', time: '12:00', lat: 0, lon: 0, tz: 0 },
]

console.log('=== 行星黄经对照 (AE vs sweph) ===')
let maxPlanetErr = 0
for (const s of samples) {
  const [y, mo, d] = s.date.split('-').map(Number)
  const [h, mi] = s.time.split(':').map(Number)
  const utcMs = Date.UTC(y, mo - 1, d, h, mi) - s.tz * 3600_000
  const utc = new Date(utcMs)
  const jd = sweph.julday(
    utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(),
    utc.getUTCHours() + utc.getUTCMinutes() / 60, constants.SE_GREG_CAL,
  )
  const errs = []
  for (const [key, body] of Object.entries(AE_BODY)) {
    const geo = Astronomy.GeoVector(body, utc, true)
    const ae = norm(Astronomy.Ecliptic(geo).elon)
    const sw = norm(sweph.calc_ut(jd, SWE_ID[key], FLAGS).data[0])
    let e = Math.abs(ae - sw)
    if (e > 180) e = 360 - e
    maxPlanetErr = Math.max(maxPlanetErr, e)
    errs.push(`${key}:${e.toFixed(4)}`)
  }
  console.log(`${s.date} ${s.time} → ${errs.join(' ')}`)
}
console.log(`最大行星误差: ${maxPlanetErr.toFixed(5)}°\n`)

console.log('=== 上升点 / 天顶对照 ===')
let maxAscErr = 0
let maxMcErr = 0
for (const s of samples) {
  const [y, mo, d] = s.date.split('-').map(Number)
  const [h, mi] = s.time.split(':').map(Number)
  const utcMs = Date.UTC(y, mo - 1, d, h, mi) - s.tz * 3600_000
  const utc = new Date(utcMs)
  const jd = sweph.julday(
    utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(),
    utc.getUTCHours() + utc.getUTCMinutes() / 60, constants.SE_GREG_CAL,
  )
  const houses = sweph.houses(jd, s.lat, s.lon, 'P')
  const swAsc = norm(houses.data.points[0])
  const swMc = norm(houses.data.points[1])

  // JD(UT) from Date
  const jdUT = utc.getTime() / 86400000 + 2440587.5

  const asc = ascFormula(jdUT, s.lon, s.lat)
  const mc = mcFormula(jdUT, s.lon)

  let ea = Math.abs(asc - swAsc); if (ea > 180) ea = 360 - ea
  let em = Math.abs(mc - swMc); if (em > 180) em = 360 - em
  maxAscErr = Math.max(maxAscErr, ea)
  maxMcErr = Math.max(maxMcErr, em)
  console.log(
    `${s.date} ${s.time} lat=${s.lat} lon=${s.lon} | ASC ${asc.toFixed(4)} vs ${swAsc.toFixed(4)} Δ${ea.toFixed(4)} | MC ${mc.toFixed(4)} vs ${swMc.toFixed(4)} Δ${em.toFixed(4)}`,
  )
}
console.log(`\n最大 ASC 误差: ${maxAscErr.toFixed(5)}°`)
console.log(`最大 MC 误差: ${maxMcErr.toFixed(5)}°`)
