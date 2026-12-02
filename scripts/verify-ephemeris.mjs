/**
 * 校验：src/lib/ephemeris.ts 与 Swiss Ephemeris 逐项对照
 * 运行：node scripts/verify-ephemeris.mjs
 */
import { createRequire } from 'node:module'
import {
  computeNatalChart,
  PLANET_ORDER,
} from '../src/lib/ephemeris.ts'

const require = createRequire(import.meta.url)
const sweph = require('sweph')
const { constants } = sweph

const norm = (d) => ((d % 360) + 360) % 360
const FLAGS = constants.SEFLG_MOSEPH | constants.SEFLG_SPEED
const SWE_ID = {
  sun: 0, moon: 1, mercury: 2, venus: 3, mars: 4,
  jupiter: 5, saturn: 6, uranus: 7, neptune: 8, pluto: 9,
}

const samples = [
  { date: '2008-11-11', time: '02:00', lat: 23.13, lon: 113.26, tz: 8, place: '广东' },
  { date: '1995-05-20', time: '14:30', lat: 39.90, lon: 116.41, tz: 8, place: '北京' },
  { date: '1980-03-01', time: '23:30', lat: -33.87, lon: 151.21, tz: 10, place: '悉尼' },
  { date: '1990-06-15', time: '18:45', lat: 45.80, lon: 126.53, tz: 8, place: '哈尔滨' },
  { date: '2016-02-29', time: '00:05', lat: 64.15, lon: -21.94, tz: 0, place: '冰岛' },
  { date: '1970-01-01', time: '12:00', lat: 0, lon: 0, tz: 0, place: '赤道' },
  { date: '2001-09-11', time: '09:15', lat: 40.71, lon: -74.01, tz: -4, place: '纽约' },
  { date: '2024-06-21', time: '06:30', lat: 31.23, lon: 121.47, tz: 8, place: '上海' },
]

let maxPlanet = 0
let maxAsc = 0
let maxMc = 0
let maxCusp = 0

console.log('='.repeat(78))
console.log('  本命盘引擎校验：src/lib/ephemeris.ts  vs  Swiss Ephemeris')
console.log('='.repeat(78))

for (const s of samples) {
  const mine = computeNatalChart({
    date: s.date,
    time: s.time,
    latitude: s.lat,
    longitude: s.lon,
    timezone: s.tz,
    place: s.place,
  })

  const [y, mo, d] = s.date.split('-').map(Number)
  const [h, mi] = s.time.split(':').map(Number)
  const utc = new Date(Date.UTC(y, mo - 1, d, h, mi) - s.tz * 3600_000)
  const jd = sweph.julday(
    utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate(),
    utc.getUTCHours() + utc.getUTCMinutes() / 60, constants.SE_GREG_CAL,
  )
  const houses = sweph.houses(jd, s.lat, s.lon, 'P')

  /* ---- 行星 ---- */
  const planetErrs = []
  for (const key of PLANET_ORDER) {
    const sw = norm(sweph.calc_ut(jd, SWE_ID[key], FLAGS).data[0])
    const my = mine.planets.find((p) => p.key === key).longitude
    let e = Math.abs(my - sw)
    if (e > 180) e = 360 - e
    maxPlanet = Math.max(maxPlanet, e)
    planetErrs.push(`${key} ${e.toFixed(4)}`)
  }

  /* ---- ASC / MC ---- */
  let eAsc = Math.abs(mine.ascendant - houses.data.points[0])
  if (eAsc > 180) eAsc = 360 - eAsc
  let eMc = Math.abs(mine.midheaven - houses.data.points[1])
  if (eMc > 180) eMc = 360 - eMc
  maxAsc = Math.max(maxAsc, eAsc)
  maxMc = Math.max(maxMc, eMc)

  /* ---- 宫头 ---- */
  let maxC = 0
  for (let i = 0; i < 12; i++) {
    let e = Math.abs(mine.cusps[i] - houses.data.houses[i])
    if (e > 180) e = 360 - e
    maxC = Math.max(maxC, e)
  }
  maxCusp = Math.max(maxCusp, maxC)

  console.log(`\n${s.date} ${s.time} ${s.place} (lat ${s.lat}, lon ${s.lon}, tz ${s.tz})`)
  console.log(`  行星: ${planetErrs.join(' | ')}`)
  console.log(`  ASC Δ${eAsc.toFixed(5)}°  MC Δ${eMc.toFixed(5)}°  宫头最大 Δ${maxC.toFixed(5)}°`)
}

console.log(`\n${'='.repeat(78)}`)
console.log(`  最大行星误差 : ${maxPlanet.toFixed(5)}°`)
console.log(`  最大上升误差 : ${maxAsc.toFixed(5)}°`)
console.log(`  最大天顶误差 : ${maxMc.toFixed(5)}°`)
console.log(`  最大宫头误差 : ${maxCusp.toFixed(5)}°`)
console.log('='.repeat(78))

const ok = maxPlanet < 0.02 && maxAsc < 0.02 && maxMc < 0.02 && maxCusp < 0.02
console.log(ok ? '\n✓ 全部通过 —— 引擎与专业星历一致\n' : '\n✗ 存在超差项\n')
process.exit(ok ? 0 : 1)
