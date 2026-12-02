/* ============================================================
 *  今日真实行运引擎（v19.1 · 共享版）
 * ============================================================
 *
 *  【存在的理由】
 *  旧版「每日运势」与真实天象**完全脱钩**：
 *    · 前端在接口失败时用本地字符串拼接一段假文案；
 *    · 后端即便拿到 AI 返回，也没有把当天真实行运相位喂进去，
 *      于是「今天」和「昨天」的运势可能长得一模一样。
 *
 *  【现在】
 *  1. 用 astronomy-engine 算出**当日**（正午世界时）
 *     太阳、月亮、水星、金星、火星、木星、土星的真实黄经；
 *  2. 与用户**本命行星**两两比对，按容许度取最精准的 3 个；
 *  3. 这 3 个相位连同日期一起进 Prompt，
 *     让「今天」和「昨天」在事实层面就不一样。
 *
 *  【措辞纪律】
 *  这里只输出**天象事实**（哪颗星、什么关系、多精准），
 *  不做任何吉凶断语 —— 断语交给 AI 自行推演，
 *  这样每个人拿到的解读才真正不同。
 * ============================================================ */

import {
  julianToDate,
  localToJulianDay,
  planetaryLongitude,
} from '../src/lib/ephemeris.ts'

/** 行运相位表（本地声明，避免在 .mjs 里用 TS 类型导入） */
const TRANSIT_ASPECTS = [
  { cn: '合相', en: 'Conjunction', angle: 0, orb: 4 },
  { cn: '六分相', en: 'Sextile', angle: 60, orb: 3 },
  { cn: '四分相', en: 'Square', angle: 90, orb: 4 },
  { cn: '三分相', en: 'Trine', angle: 120, orb: 4 },
  { cn: '对分相', en: 'Opposition', angle: 180, orb: 4 },
]

/** 参与今日行运的天体 */
export const TRANSIT_BODIES = [
  'sun',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
]

/** 行运天体中文名 */
const TRANSIT_CN = {
  sun: '太阳',
  moon: '月亮',
  mercury: '水星',
  venus: '金星',
  mars: '火星',
  jupiter: '木星',
  saturn: '土星',
}

/** 十二星座中文名 */
const SIGN_CN = [
  '白羊座', '金牛座', '双子座', '巨蟹座', '狮子座', '处女座',
  '天秤座', '天蝎座', '射手座', '摩羯座', '水瓶座', '双鱼座',
]

/** 本命行星位置 */
/**
 * 本命行星位置
 * @typedef {{ key: string, cn: string, longitude: number }} NatalPosition
 */

/** 一条真实行运相位 */
/**
 * 一条真实行运相位
 * @typedef {{ transit: string, transitCn: string, natal: string, natalCn: string,
 *   type: string, cn: string, orb: number, angle: number, text: string }} TransitAspect
 */

/** 今日行运快照 */
/**
 * 今日行运快照
 * @typedef {{ date: string, utc: string,
 *   positions: Array<{ key: string, cn: string, longitude: number, sign: string,
 *     degree: number, retrograde: boolean }>,
 *   aspects: TransitAspect[] }} DailyTransit
 */

/**
 * 计算今日真实行运。
 *
 * @param date      当日日期 YYYY-MM-DD
 * @param timezone  时区偏移小时数（东八区 = 8）
 * @param natal     本命行星位置
 */
export function computeDailyTransit(date, timezone = 8, natal = []) {
  const jd = localToJulianDay(date, '12:00', timezone)
  const utc = julianToDate(jd)

  /* ---------- 今日行运行星 ---------- */
  const positions = TRANSIT_BODIES.map((key) => {
    const { lon, retrograde } = planetaryLongitude(key, jd)
    const n = ((lon % 360) + 360) % 360
    return {
      key,
      cn: TRANSIT_CN[key] ?? key,
      longitude: Number(lon.toFixed(4)),
      sign: SIGN_CN[Math.floor(n / 30)],
      degree: Number((n % 30).toFixed(1)),
      retrograde,
    }
  })

  /* ---------- 与本命比对 ---------- */
  /*
   * 【注意】
   * 这里**不能**复用 ephemeris 的 computeAspects ——
   * 那个函数按「数组下标两两配对」设计（本命盘内相位），
   * 而行运需要「行运行星 × 本命行星」的**笛卡尔积**，
   * 且多个行运行星会共享同一天的黄经。
   * 用错会得到「流年太阳 合 本命太阳」这种明显错误的重复项。
   */
  const aspects = []

  if (natal.length > 0) {
    for (const t of positions) {
      for (const n of natal) {
        const raw = Math.abs(((t.longitude - n.longitude) % 360 + 360) % 360)
        const sep = raw > 180 ? 360 - raw : raw

        for (const asp of TRANSIT_ASPECTS) {
          const orb = Math.abs(sep - asp.angle)
          if (orb <= asp.orb) {
            aspects.push({
              transit: t.key,
              transitCn: t.cn,
              natal: n.key,
              natalCn: n.cn,
              type: asp.en,
              cn: asp.cn,
              orb: Number(orb.toFixed(2)),
              angle: asp.angle,
              text: `流年${t.cn} ${asp.cn.replace('相', '')} 本命${n.cn}，容许度 ${orb.toFixed(1)}°`,
            })
            break
          }
        }
      }
    }

    /* ---------- 取容许度最小的 3 个 ---------- */
    aspects.sort((a, b) => a.orb - b.orb)
    aspects.length = Math.min(aspects.length, 3)
  }

  return { date, utc: utc.toISOString(), positions, aspects }
}

/**
 * 行运相位的 Prompt 片段。
 *
 * 【重要】
 * 只描述天象事实，不做吉凶断语 ——
 * 断语由 AI 基于这些事实自行推演。
 */
export function describeTransit(transit) {
  if (!transit.aspects.length) {
    return [
      `【今日行运 · ${transit.date}】`,
      '今天没有高精度行运相位，可从本命盘本身的气质切入。',
    ].join('\n')
  }
  return [
    `【今日行运 · ${transit.date}】`,
    '这是今天真实天象中，与这位旅人本命盘最精准的三个相位：',
    ...transit.aspects.map((a, i) => `${i + 1}. ${a.text}`),
  ].join('\n')
}

/**
 * 从前端传来的星盘 payload 里抽取本命行星位置。
 */
export function extractNatalPositions(chart) {
  if (!chart || !Array.isArray(chart.planets)) return []
  return chart.planets
    .filter((p) => p && typeof p.longitude === 'number')
    .map((p) => ({
      key: String(p.planet ?? ''),
      cn: String(p.planetCn ?? p.planet ?? ''),
      longitude: Number(p.longitude),
    }))
    .filter((p) => p.key && Number.isFinite(p.longitude))
}
