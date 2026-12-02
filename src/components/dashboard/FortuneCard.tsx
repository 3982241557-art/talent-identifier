import { motion } from 'framer-motion'
import type { Chart } from '../../types'
import { ELEMENT_THEMES } from '../../data/elementThemes'
import { deAstro } from '../../lib/copy'
import { usePanelVersion } from '../common/PanelVersionContext'
import type { FortuneDimension, MultiFortuneResult } from '../../lib/api'
import type { ReactElement } from 'react'
import {
  CareerGlyph,
  WealthGlyph,
  HealthGlyph,
  LoveGlyph,
} from '../common/AstroGlyphs'

/* ============================================================
 *  运势卡片 —— 年度 / 月度 / 每日
 *
 *  v4.0：
 *  · 每个时间尺度都拆成四个独立维度：
 *    事业/学业、财富、健康、爱情。
 *  · 每个维度包含「主线判断 / 周期性趋势 / 未来观测预警」三段。
 *  · 视觉：极浅高透毛玻璃，文字加粗纯白。
 * ============================================================ */

interface FortuneCardProps {
  subtitle: string
  title: string
  body: string
  index: number
  accent: string
  onOpen?: () => void
  children?: React.ReactNode
}

export function FortuneCard({
  subtitle,
  title,
  body,
  index,
  accent,
  onOpen,
  children,
}: FortuneCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1.2, delay: 0.2 * index, ease: 'easeOut' }}
      className="w-full"
    >
      <div
        className="group relative border border-white/10 bg-white/5 px-7 py-8 backdrop-blur-md transition-colors duration-1000 hover:bg-white/8"
        style={{ boxShadow: '0 18px 60px rgba(0,0,0,0.35)' }}
      >
        <span
          className="absolute left-0 top-0 h-px w-12 opacity-90 transition-all duration-1000 group-hover:w-28"
          style={{ background: accent }}
        />

        <p className="mb-2 text-[13.5px] font-bold tracking-[0.5em] text-mist/70">
          {subtitle}
        </p>
        {/* 核心标题：加粗纯白 */}
        <h3 className="serif-title mb-5 text-[clamp(1.5rem,1.9vw,2.4rem)] font-semibold leading-tight tracking-[0.1em] text-mist">
          {title}
        </h3>

        <p className="serif-body text-[19px] font-semibold leading-[1.62] text-mist">
          {body}
        </p>

        {children}

        {onOpen && (
          <button
            onClick={onOpen}
            className="mt-5 border-0 bg-transparent pb-0.5 text-[15px] font-bold tracking-[0.3em] text-mist/70 transition-colors duration-700 hover:text-mist focus:outline-none"
          >
            展开 →
          </button>
        )}
      </div>
    </motion.div>
  )
}

/* ============================================================
 *  真实报错面板（v19.1）
 * ============================================================
 *
 *  【存在的理由】
 *  旧版 AI 请求失败时会静默降级成本地拼接文案，
 *  用户看到的「运势」其实是死的，却没有任何提示。
 *
 *  现在：**失败就是失败**。
 *  显示真实的 HTTP 状态码 / 错误分类 / 错误信息，
 *  并给一个「重新推演」按钮。
 */

export interface FortuneError {
  /** HTTP 状态码（0 = 网络层失败） */
  status: number
  /** 错误分类（timeout / network / rate_limit / upstream …） */
  code: string
  /** 原始错误信息 */
  message: string
}

export function FortuneErrorPanel({
  error,
  onRetry,
  loading,
  accent,
}: {
  error: FortuneError | null
  onRetry: () => void
  loading: boolean
  accent: string
}) {
  if (!error) return null

  const statusText =
    error.status > 0 ? `HTTP ${error.status}` : '网络连接失败'

  return (
    <div
      className="rounded-[18px] border px-6 py-7"
      style={{
        borderColor: 'rgba(232,120,120,0.34)',
        background: 'rgba(60,20,20,0.28)',
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="rounded-full px-3 py-0.5 text-[0.625rem] font-bold tracking-[0.26em]"
          style={{
            background: 'rgba(232,120,120,0.16)',
            color: '#e8908f',
            border: '1px solid rgba(232,120,120,0.34)',
          }}
        >
          星象连接失败
        </span>
        <span className="text-[0.75rem] font-medium tracking-[0.18em] text-ink-mute">
          {statusText} · {error.code}
        </span>
      </div>

      <p className="serif-body mt-4 text-[17px] font-semibold leading-[1.6] text-mist/85">
        {error.message || '星象连接超时，请点击重试。'}
      </p>

      <p className="mt-3 text-[14px] font-medium leading-[1.6] text-mist/55">
        这一版运势要靠真实天象和模型推演才写得出来，
        所以没有预先备好的替代文案 —— 过一会儿再试一次。
      </p>

      <button
        onClick={onRetry}
        disabled={loading}
        className="mt-6 border-0 px-6 py-2.5 text-[15px] font-bold tracking-[0.24em] transition-opacity duration-500 hover:opacity-80 focus:outline-none disabled:opacity-40"
        style={{ background: accent, color: '#0a0d16' }}
      >
        {loading ? '正在重试…' : '重新推演'}
      </button>
    </div>
  )
}

/* ============================================================
 *  四维运势面板
 * ============================================================ */

/**
 * 维度图标与强调色。
 *
 * v17.0：彻底废除 Emoji（🎯💰🌿❤️）——
 * 彩色 Emoji 与深空磨砂底色完全不搭，一眼就能看出是「默认组件」。
 * 全部换成与深空美学一致的**单色微光矢量图标**。
 */
const DIM_META: Record<
  string,
  { Icon: (p: { size?: number; color?: string }) => ReactElement; label: string; color: string }
> = {
  career: { Icon: CareerGlyph, label: '事业 / 学业', color: '#e8c98a' },
  wealth: { Icon: WealthGlyph, label: '财富', color: '#a8c8b0' },
  health: { Icon: HealthGlyph, label: '健康', color: '#a8ccd8' },
  love: { Icon: LoveGlyph, label: '爱情', color: '#d8a8b4' },
}

/**
 * 四维运势面板 —— 无底色边框 / 极浅高透毛玻璃，文字加粗纯白。
 */
export function FortuneDimensions({
  result,
  accent,
  error,
  onRetry,
  loading,
}: {
  result: MultiFortuneResult | null
  accent: string
  error?: FortuneError | null
  onRetry?: () => void
  loading?: boolean
}) {
  /*
   * v18.0 · 双版本切换已顶置到面板头
   *
   * 这里读面板级共享状态 —— 面板头那颗胶囊切一下，
   * 整页结构跟着换：极简版是四张清爽短卡，
   * 深度版才展开趋势与预警。
   */
  const { version } = usePanelVersion()

  /* ---------- 失败：显示真实报错 + 重试 ---------- */
  if (error) {
    return (
      <FortuneErrorPanel
        error={error}
        onRetry={() => onRetry?.()}
        loading={Boolean(loading)}
        accent={accent}
      />
    )
  }

  if (loading) {
    return (
      <div className="w-full">
        <p className="serif-body py-6 text-[17px] font-semibold leading-[1.6] text-mist/70">
          正在读取今天的真实天象，推演四维运势……
        </p>
        <div className="mt-4 h-px w-full overflow-hidden bg-white/10">
          <motion.div
            className="h-px w-1/3"
            style={{ background: accent }}
            animate={{ x: ['-100%', '320%'] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
          />
        </div>
      </div>
    )
  }

  if (!result || result.dimensions.length === 0) {
    return (
      <p className="serif-body py-6 text-[17px] font-semibold leading-[1.6] text-mist/70">
        正在推演四维运势……
      </p>
    )
  }

  /* ---------- 取出当前版本的数据 ---------- */
  const current =
    version === 'minimal'
      ? (result.minimal ?? {
          overview: result.overview ?? '',
          dimensions: result.dimensions,
        })
      : (result.deep ?? {
          overview: result.overview ?? '',
          dimensions: result.dimensions,
        })

  /* 极简版更短，深度版放开截断上限 */
  const cap = version === 'minimal' ? 52 : 88
  const trendCap = version === 'minimal' ? 0 : 92

  return (
    <div className="w-full">
      {/* ---------- v18.0 · 版本标识条 ---------- */}
      <div className="mb-7 flex items-center gap-3">
        <span
          className="rounded-full px-3 py-0.5 text-[0.625rem] font-bold tracking-[0.26em]"
          style={
            version === 'minimal'
              ? {
                  background: 'rgba(255,255,255,0.07)',
                  color: 'rgba(244,246,250,0.62)',
                  border: '1px solid rgba(255,255,255,0.13)',
                }
              : {
                  background: `${accent}22`,
                  color: accent,
                  border: `1px solid ${accent}44`,
                }
          }
        >
          {version === 'minimal' ? '⚡️ 极简直给版' : '🔭 深度剖析版'}
        </span>
        <span className="text-[0.75rem] font-medium tracking-[0.18em] text-ink-mute">
          {version === 'minimal'
            ? '今天这块怎么样 · 一句话'
            : '为什么会这样 · 接下来会怎样 · 留意哪一点'}
        </span>
      </div>

      {current.overview && (
        <p className="serif-body mb-7 border-l-2 pl-6 text-[18px] font-semibold leading-[1.6] text-mist/90"
          style={{ borderColor: accent }}
        >
          {deAstro(current.overview, { max: version === 'minimal' ? 56 : 140 })}
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {current.dimensions.map((d: FortuneDimension, i) => {
          const meta = DIM_META[d.key] ?? {
            Icon: CareerGlyph,
            label: d.label,
            color: accent,
          }
          return (
            <motion.article
              key={d.key}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.08 * i, ease: 'easeOut' }}
              /* v18.0：两版卡片的**形制**不同 ——
                 极简版是圆润短卡，深度版是带分隔线的长文块。 */
              className={
                version === 'minimal'
                  ? 'rounded-[18px] border px-6 py-6'
                  : 'border border-white/10 bg-white/5 px-6 py-6 backdrop-blur-md'
              }
              style={
                version === 'minimal'
                  ? {
                      borderColor: 'rgba(255,255,255,0.11)',
                      background: 'rgba(9,14,26,0.6)',
                    }
                  : { boxShadow: '0 14px 44px rgba(0,0,0,0.3)' }
              }
            >
              {/* 维度标题 */}
              <div className="flex items-center gap-3">
                {/* 单色微光矢量图标（不用 Emoji） */}
                <span
                  className="leading-none"
                  style={{ filter: `drop-shadow(0 0 8px ${meta.color}55)` }}
                >
                  <meta.Icon size={22} color={meta.color} />
                </span>
                <h5
                  className="serif-title text-[clamp(1.125rem,1.3vw,1.6rem)] font-semibold tracking-[0.08em]"
                  style={{ color: meta.color }}
                >
                  {d.label || meta.label}
                </h5>
                <span
                  className="ml-auto h-px flex-1"
                  style={{ background: `${meta.color}44` }}
                />
              </div>

              {/* 主线判断 */}
              <p className="serif-body mt-4 text-[17px] font-semibold leading-[1.58] text-mist">
                {deAstro(d.summary, { max: cap })}
              </p>

              {/* 接下来会怎样 —— 只有深度版才展开 */}
              {version === 'deep' && (
                <div className="mt-4 border-t border-white/8 pt-4">
                  <p className="text-[12.5px] font-bold tracking-[0.32em] text-mist/55">
                    接 下 来
                  </p>
                  <p className="serif-body mt-2 text-[16px] font-medium leading-[1.58] text-mist/80">
                    {deAstro(d.trend, { max: trendCap })}
                  </p>
                </div>
              )}

              {/* 需要留意 —— 只有深度版才展开 */}
              {version === 'deep' && (
                <div className="mt-4 border-t border-white/8 pt-4">
                  <p className="text-[12.5px] font-bold tracking-[0.32em] text-mist/55">
                    留 意 这 一 点
                  </p>
                  <p className="serif-body mt-2 text-[16px] font-medium leading-[1.58] text-mist/80">
                    {deAstro(d.warning, { max: trendCap })}
                  </p>
                </div>
              )}
            </motion.article>
          )
        })}
      </div>
    </div>
  )
}

/* ============================================================
 *  本地四维运势引擎 —— **已彻底删除**（v19.1）
 * ============================================================
 *
 *  【为什么要删】
 *  旧版这里有一整套「按星盘拼句子」的本地兜底：
 *
 *    `这${meta.span.slice(2)}，${dimMeta.label}会顺着${rule.source(chart)}这个特点走。`
 *    `同样的事落在你身上，你的第一反应和别人不一样。`
 *
 *  它有两个致命问题：
 *    1. **它是拼接出来的**，会产出「这这 24 小时……顺着……这个特点走」
 *       这种翻译腔病句 —— 用户一看就知道这不是人写的；
 *    2. **它会静默顶替失败的 AI 请求** ——
 *       接口挂了，界面照样显示「运势」，只是内容是死的。
 *
 *  【现在的规则】
 *  AI 请求失败 → **明确显示真实报错原因 + 重试按钮**，
 *  绝不降级成假文案糊弄用户。
 *  真实文案由 `FortuneErrorPanel` 渲染。
 */

/**
 * v17.0 · 运势时间尺度 —— 只剩「今天」。
 */
export type FortuneScope = 'day'

/* ============================================================
 *  底色构成条（v11.0 · 任务 3 · 去占星术语化）
 * ============================================================
 *
 *  旧版叫「星座移动轨迹」，画的是太阳/月亮/上升在十二宫上的落点，
 *  配文里全是「太阳」「月亮」「上升」「星座」——
 *  这些词是给占星爱好者看的，不是给普通用户看的。
 *
 *  现在改成三条线：
 *   性格底色 / 情绪节律 / 给人的第一印象
 *
 *  底层依然是同一份星盘数据，只是换了人话的说法。
 * ============================================================ */

export function TransitScale({ chart }: { chart: Chart }) {
  const theme = ELEMENT_THEMES[chart.bigThree.sun.sign.element]
  const rows = [
    { label: '你骨子里是什么样的人', sign: chart.bigThree.sun.sign },
    { label: '情绪节律', sign: chart.bigThree.moon.sign },
    { label: '第一印象', sign: chart.bigThree.rising.sign },
  ]
  const ticks = Array.from({ length: 12 }, (_, i) => i)

  return (
    <div className="mt-6">
      <p className="mb-4 text-[12.5px] font-bold tracking-[0.42em] text-mist/55">
        你 的 三 块 底 色
      </p>

      <div className="relative">
        <div className="relative h-px w-full bg-white/12">
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute top-0 h-2 w-px bg-white/18"
              style={{ left: `${(t / 11) * 100}%` }}
            />
          ))}
          {rows.map((r, i) => (
            <span
              key={r.label}
              className="absolute -top-[3px] h-[7px] w-[7px] -translate-x-1/2 rounded-full"
              style={{
                left: `${(i * 37 + 14) % 100}%`,
                background: theme.primary,
                boxShadow: `0 0 8px ${theme.soft}`,
              }}
              title={`${r.label} ${r.sign.cn}`}
            />
          ))}
        </div>

        <div className="mt-4 flex justify-between">
          {rows.map((r) => (
            <div key={r.label} className="flex flex-col gap-1">
              <span className="text-[12.5px] font-bold tracking-[0.3em] text-mist/60">
                {r.label}
              </span>
              <span className="text-[15px] font-semibold text-mist/85">
                {r.sign.cn}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
