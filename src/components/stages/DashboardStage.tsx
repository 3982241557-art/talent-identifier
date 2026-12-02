import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { Chart, ChatTurn, MbtiProfile } from '../../types'
import { Astrolabe } from '../dashboard/Astrolabe'
import { TalentMatrix } from '../dashboard/TalentMatrix'
import {
  FortuneCard,
  FortuneDimensions,
  type FortuneError,
  type FortuneScope,
} from '../dashboard/FortuneCard'
import { HistoryPanel } from '../dashboard/HistoryPanel'
import { ChatDock } from '../chat/ChatDock'
import { StarOrbits } from '../dashboard/StarOrbits'
import { MbtiHub } from '../dashboard/MbtiHub'
import { AstrologyDrawer } from '../dashboard/AstrologyDrawer'
import { AuroraBackdrop } from '../dashboard/AuroraBackdrop'
import { TarotOverlay } from '../dashboard/TarotOverlay'
import { SpotlightTutorial } from '../dashboard/SpotlightTutorial'
import { AdvantagePractice } from '../dashboard/AdvantagePractice'
import { CareerAdvice } from '../dashboard/CareerAdvice'
import {
  VersionToggle,
  type ReportVersion,
} from '../common/VersionToggle'
import { PanelVersionContext, usePanelVersion } from '../common/PanelVersionContext'
import { TelescopeGlyph } from '../common/AstroGlyphs'
import { postCareerAdvice, type CareerAdviceResult } from '../../lib/api'
import type { AdvantageState } from '../../lib/advantage'
import {
  ParallaxBackdrop,
  ParallaxCard,
  ParallaxCore,
  ParallaxSpace,
} from '../dashboard/ParallaxSpace'
import { blendedTheme } from '../../data/elementThemes'
import {
  SunGlyph,
  MoonGlyph,
  AscendantGlyph,
  signGlyphComponent,
} from '../common/AstroGlyphs'
import { MBTI_TYPES } from '../../data/mbtiTypes'
import { useApp } from '../../store/AppContext'
import {
  appendTurn,
  recordFortune,
  saveProfile,
  todayKey,
} from '../../lib/storage'
import {
  ApiError,
  postFortune,
  type MultiFortuneResult,
} from '../../lib/api'
import { readTodayTarot } from '../../lib/tarot'
import {
  FLOAT_AMPLITUDE,
  ORBIT_AMPLITUDE,
  SCENE_CARDS,
  solveScene,
  type PlacedCard,
  type SceneCardSpec,
} from '../../lib/sceneLayout'

/* ============================================================
 *  P4 · 主页 —— 3D 立体环绕星盘仪表盘（v7.0）
 *
 *  v7.0 变更（任务 4：彻底打破 Flow Layout）：
 *   · **放弃一切流式布局**。整个主体是一个 `position: relative` 的
 *     绝对定位坐标系，容器本身 `perspective: 1400px` 建立 Z 轴。
 *   · 星盘放在**绝对正中央**，尺寸由求解器尽可能放大（接近容器极限）。
 *   · 5~6 张功能卡片不再是「左右两翼对齐的网格」，
 *     而是按**方位角**摆到与星盘偏移圆**相切**的位置上 ——
 *     v8.0「引力聚拢」：卡片紧贴星盘外发光边缘，形成一圈卫星带。
 *   · 每张卡片的 **尺寸 / 宽高 / Z 深度 / 浮动周期 / 延迟** 全都不同，
 *     形成真正的「错落 + 立体悬浮」质感。
 *   · 单屏锁定：容器 `overflow: hidden`，绝不出现滚动条。
 * ============================================================ */

interface DashboardStageProps {
  chart: Chart
  onRestart: () => void
  onEditMbti: () => void
  /** v17.0：打开「出生那天的真实宇宙」回看页 */
  onOpenBirthSky?: () => void
}

/** 可展开的覆盖层面板 */
type Overlay =
  | 'mbti'
  | 'talent'
  | 'advantage'
  | 'fortune'
  | 'history'
  | 'chat'
  | null

/** 布局槽位 */
type SlotId = Exclude<Overlay, null> | 'tip'

/** 大三星专用矢量图标映射（v17.0） */
const BIG_THREE_ICON = {
  太阳: SunGlyph,
  月亮: MoonGlyph,
  上升: AscendantGlyph,
} as const

export function DashboardStage({
  chart,
  onRestart,
  onEditMbti,
  onOpenBirthSky,
}: DashboardStageProps) {
  const { state, dispatch } = useApp()
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  /** 塔罗抽牌浮层（v7.0 · 任务 5） */
  const [tarotOpen, setTarotOpen] = useState(false)

  const element = chart.bigThree.sun.sign.element
  /*
   * v9.0 · 任务 3：双元素混合主题。
   * 太阳星座给主调（骨架），上升星座给辅调（外在呈现）。
   * accent 是为核心标题准备的**高对比强调色**。
   */
  const theme = useMemo(
    () => blendedTheme(chart.bigThree.sun.sign, chart.bigThree.rising.sign),
    [chart.bigThree.sun.sign, chart.bigThree.rising.sign],
  )
  const mbti = state.mbti as MbtiProfile | null

  /*
   * v19.1：本地拼接文案（fortuneText）已彻底删除。
   * 运势内容只来自真实 AI 返回。
   */

  /* ---------- 四维运势（**只有 AI，没有本地兜底**） ---------- */
  /*
   * v19.1 · 彻底废除本地拼接文案。
   *
   * 旧版这里 catch 住异常后调 localFortune()，
   * 于是在接口挂掉时用户看到的是一段拼接病句，
   * 还以为运势正常 —— 这是最坏的一种失败。
   *
   * 现在：失败就把**真实错误**（状态码 / 分类 / 信息）
   * 交给面板显示，并附上「重新推演」按钮。
   */
  const [fortunes, setFortunes] = useState<
    Record<FortuneScope, MultiFortuneResult | null>
  >({ day: null })
  const [fortuneError, setFortuneError] = useState<FortuneError | null>(null)
  const [fortuneLoading, setFortuneLoading] = useState(false)

  const loadFortune = useCallback(
    async (scope: FortuneScope) => {
      setFortuneLoading(true)
      setFortuneError(null)
      try {
        const res = await postFortune({ chart, mbti, scope })
        setFortunes((prev) => ({ ...prev, [scope]: res }))
      } catch (err) {
        /* 保留真实原因，绝不降级成假文案 */
        const e = err as ApiError
        setFortuneError({
          status: e?.status ?? 0,
          code: e?.code ?? 'unknown',
          message:
            e?.message ??
            '星象连接失败，请点击重试。',
        })
      } finally {
        setFortuneLoading(false)
      }
    },
    [chart, mbti],
  )

  /* ---------- 当日聊天记录 ---------- */
  const today = todayKey()
  const dayRecord = state.profile.days.find((d) => d.date === today)
  const turns: ChatTurn[] = dayRecord?.turns ?? []

  /* ---------- v7.0 · 今日是否已抽过塔罗 ---------- */
  const tarotRecord = useMemo(() => readTodayTarot(today), [today])

  const handleSend = useCallback(
    (turn: ChatTurn) => {
      const next = appendTurn(state.profile, turn, today)
      dispatch({ type: 'setProfile', profile: next })
      saveProfile(next)
    },
    [state.profile, dispatch, today],
  )

  /* ---------- 记录当日运势快照（只存真实 AI 返回的内容） ---------- */
  const handleRecordFortune = useCallback(() => {
    const overview = fortunes.day?.overview ?? ''
    const dims = (fortunes.day?.dimensions ?? [])
      .map((d) => `${d.label}：${d.summary}`)
      .join('\n')
    const next = recordFortune(
      state.profile,
      today,
      '今日运势',
      [overview, dims].filter(Boolean).join('\n\n'),
    )
    dispatch({ type: 'setProfile', profile: next })
    saveProfile(next)
  }, [state.profile, dispatch, today, fortunes.day])

  /* ---------- 本地兜底应答 ---------- */
  const fallback = useCallback(
    (message: string) => {
      const m = message.trim()
      if (/星盘|宫|星座|行星|上升|太阳|月亮/.test(m)) {
        return `你星盘中央的圆盘就是答案本身：外圈是黄道十二宫，刻度标出每一度；` +
          `圆环上的点是行星的真实落点。你的太阳在${chart.bigThree.sun.sign.cn}，` +
          `月亮在${chart.bigThree.moon.sign.cn}，上升在${chart.bigThree.rising.sign.cn}。` +
          `想深挖哪一个？`
      }
      if (/运势|今天|今日|年度|日子/.test(m)) {
        const overview = fortunes.day?.overview ?? ''
        return overview
          ? `今日的提示是：${overview}天空给的是倾向，不是判决 —— 迈不迈步，始终由你决定。`
          : `今日的运势还没取回来，过一会儿再问我一次。`
      }
      if (/mbti|性格|解码|类型/i.test(m)) {
        return `你骨子里是个什么样的人：${mbti?.type ?? '未记录'}。` +
          `环绕星盘的「MBTI 解码」卡片里有完整的类型解释、优势清单，` +
          `还有一群和你同类型的代表人物。`
      }
      if (/怎么|哪里|点击|功能|页面/.test(m)) {
        return `你可以从中央的星盘开始读：外圈是十二宫，折线锚点标出火土风水四大元素的占比；` +
          `四周浮动的卡片是「MBTI 解码」「天赋解析」「运势」等入口，点开就能展开；` +
          `右上角的「何为星盘？」随时能调出计算逻辑。`
      }
      return `我听见了。你的话我记下了 —— 把这件事再说一遍，或者试着问它与星盘的关系。` +
        `不过别急，先说说，是什么让你今天想开口？`
    },
    [chart, fortunes.day, mbti],
  )

  /* ---------- Esc 关闭覆盖层 ---------- */
  useEffect(() => {
    if (!overlay) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverlay(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [overlay])

  /* ---------- 打开运势面板时按需拉取四维运势 ---------- */
  useEffect(() => {
    if (overlay !== 'fortune') return
    /* v17.0：只拉今天的，不再拉年度 / 月度 */
    if (!fortunes.day) void loadFortune('day')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay])

  /* ---------- v17.0 · AI 职位建议 ---------- */
  const [career, setCareer] = useState<CareerAdviceResult | null>(null)
  const [careerLoading, setCareerLoading] = useState(false)
  const [careerError, setCareerError] = useState('')
  /** 新手引导重看 */
  const [guideReplay, setGuideReplay] = useState(false)

  const requestCareer = useCallback(
    async (advantage: AdvantageState) => {
      setCareerLoading(true)
      setCareerError('')
      try {
        const res = await postCareerAdvice({
          chart,
          mbti,
          advantage,
        })
        setCareer(res)
      } catch (e) {
        setCareerError(
          e instanceof Error ? e.message : '建议生成中断了，稍后再试。',
        )
      } finally {
        setCareerLoading(false)
      }
    },
    [chart, mbti],
  )

  const bigThree = [
    { k: '太阳', s: chart.bigThree.sun.sign },
    { k: '月亮', s: chart.bigThree.moon.sign },
    { k: '上升', s: chart.bigThree.rising.sign },
  ] as const

  /* ---------- 主体容器尺寸测量 ---------- */
  const mainRef = useRef<HTMLDivElement>(null)
  /* v10.0：星盘中心 —— 3D 倾斜的支点。
     指针正落在星盘上时，倾斜恰好为零（最自然的手感）。 */
  const coreRef = useRef<HTMLDivElement>(null)
  const [mainSize, setMainSize] = useState({ w: 1200, h: 700 })

  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setMainSize({ w: el.clientWidth, h: el.clientHeight })
    })
    ro.observe(el)
    setMainSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  /* ============================================================
   *  3D 环绕布局求解器（v7.0 · 任务 4）
   *
   *  【设计思路】
   *  卡片不再按「左翼 / 右翼」堆叠，而是分配到一圈**极坐标锚点**：
   *    · angle  —— 相对中心的角度（0° = 正上方，顺时针）
   *    · rad    —— 距中心的距离（以星盘视觉半径的倍数计）
   *    · z      —— Z 轴深度（translateZ，>0 更靠近观众）
   *
   *  求解器的目标：**让中央星盘尽可能大**，
   *  同时保证：
   *    1. 所有卡片不越出容器
   *    2. 卡片之间不重叠
   *    3. 卡片不压住星盘圆盘
   *
   *  实现：对星盘尺寸做二分搜索，取最大可行值。
   * ============================================================ */

  /* ============================================================
   *  3D 场景布局（v10.0）
   *
   *  全部在**屏幕空间**求解，再反投影回 2D 定位坐标。
   *  这样透视放大被精确抵消 —— 卡片绝不会穿模压到星盘。
   * ============================================================ */
  const layout = useMemo(() => {
    const W = mainSize.w
    const H = mainSize.h

    /* 小屏时整体缩放卡片，优先保证文字可读 */
    const scale = Math.max(
      0.46,
      Math.min(1, Math.min(W / 1500, H / 760)),
    )
    const specs: SceneCardSpec[] = SCENE_CARDS.map((c) => ({
      ...c,
      w: Math.round(c.w * scale),
      h: Math.round(c.h * scale),
    }))

    const solved = solveScene(W, H, specs)
    const byId = new Map(solved.cards.map((c) => [c.id, c]))
    return { ...solved, byId, specs }
  }, [mainSize])

  const astrolabeSize = layout.astrolabeSize

  /* ---------- 环绕卡片的内容 ---------- */
  const orbits = useMemo<Array<{
    id: SlotId
    label: string
    title: string
    hint: string
    accent: string
  }>>(() => [
    {
      id: 'mbti',
      label: 'MBTI RESONANCE',
      title: 'MBTI 解码',
      hint: mbti
        ? `${mbti.type} · ${MBTI_TYPES[mbti.type]?.nickname ?? ''}`
        : '还没测过你的性格',
      accent: theme.primary,
    },
    {
      id: 'talent',
      label: 'TALENT MATRIX',
      title: '天赋解析',
      hint: '战略规划 · 艺术创想 · 资源整合',
      accent: theme.secondary,
    },
    {
      id: 'fortune',
      label: 'FORTUNE',
      title: '运势',
      hint: '事业 · 财富 · 健康 · 感情',
      accent: theme.primary,
    },
    {
      id: 'advantage',
      label: 'ADVANTAGE',
      title: '优势挖掘实践',
      hint: '点亮优势飞轮 · 划掉不擅长的',
      accent: theme.secondary,
    },
    {
      id: 'chat',
      label: 'CHAT',
      title: '与智者对话',
      hint: `${turns.length} 条消息`,
      accent: theme.primary,
    },
  ], [theme.primary, theme.secondary, mbti, turns.length])

  /** 环绕卡片（不含塔罗入口）—— 带上屏幕空间落位 */
  const orbitPositions = useMemo(
    () =>
      orbits
        .map((o) => {
          const placed = layout.byId.get(o.id)
          if (!placed) return null
          const spec = layout.specs.find((x) => x.id === o.id)
          if (!spec) return null
          return { ...o, placed, spec }
        })
        .filter(Boolean) as Array<
        (typeof orbits)[number] & {
          placed: PlacedCard
          spec: SceneCardSpec
        }
      >,
    [layout, orbits],
  )

  /** 塔罗入口卡片 */
  const tipCard = useMemo(() => {
    const placed = layout.byId.get('tip')
    const spec = layout.specs.find((x) => x.id === 'tip')
    if (!placed || !spec) return null
    return { placed, spec }
  }, [layout])

  return (
    <div className="relative h-screen w-full overflow-hidden bg-[#080d1e]">
      {/* ============================================================
           v10.0 · 3D 立体空间（framer-motion 物理引擎）
             · 单一指针源 + 一根物理弹簧，全场景同步
             · 背景层（Z -600）反向微移 → 推远
             · 星盘核心（Z 0）固定正中央，只做 ±8° 轻微歪头
             · 悬浮卡片（Z -24 ~ 118）沿切线公转，永不侵入星盘
           ============================================================ */}
      {/* v10.0：perspective-origin 对齐到 main 的中心 ——
          main 中心 === 透视原点 === 布局求解原点 === 星盘旋转支点，
          四者必须完全重合，否则投影会把卡片整体拉偏。 */}
      <ParallaxSpace originRef={mainRef}>
        {/* ---------- 背景层（最远） ---------- */}
        <ParallaxBackdrop>
          <AuroraBackdrop
            primary={theme.primary}
            secondary={theme.secondary}
            ambient={theme.ambient}
          />
          <StarOrbits />
        </ParallaxBackdrop>

        {/* ---------- 内容层 ----------
             v10.0：**不能**加 overflow-hidden ——
             MDN：overflow 会把 preserve-3d 压平成 flat，
             星盘的厚度感会彻底消失。裁切交给最外层容器。 */}
        <div
          className="relative flex h-full w-full flex-col px-6 py-5 sm:px-10"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* ---------- 顶部栏 ---------- */}
          <header className="screen-fixed flex shrink-0 items-start justify-between gap-6">
            <div className="flex flex-col gap-3">
              {/* ---------- 主标题 + 太阳星座（强调色） ----------
                  v9.0：星座名用独立的 accent 强调色，
                  与主题主调形成高对比，一眼就能抓住。 */}
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                <div className="flex flex-col gap-1">
                  <p className="serif-title text-[clamp(1.25rem,1.6vw,1.85rem)] font-semibold tracking-[0.2em] text-mist">
                    天赋识别器
                  </p>
                  <p className="text-[clamp(0.625rem,0.7vw,0.8125rem)] font-semibold tracking-[0.4em] text-mist/55">
                    TALENT IDENTIFIER
                  </p>
                </div>

                {/* ---------- 你的底色 · 强调色大字 ----------
                    v11.0 · 任务 3：把「太阳星座」换成「你的底色」——
                    星座名本身仍然保留（它是大众文化里最好懂的符号），
                    但不再要求用户理解「太阳星座」这个概念。 */}
                <div className="flex items-baseline gap-2">
                  <span
                    className="serif-title text-[clamp(1.5rem,2.1vw,2.6rem)] font-bold leading-none"
                    style={{
                      color: theme.accent,
                      textShadow: `0 0 26px ${theme.accent}88`,
                    }}
                  >
                    {chart.bigThree.sun.sign.cn}
                  </span>
                  <span className="text-[clamp(0.6875rem,0.75vw,0.875rem)] font-semibold tracking-[0.24em] text-mist/55">
                    你的底色
                  </span>
                </div>

                {mbti && (
                  <span
                    className="hidden text-[clamp(0.9375rem,1.05vw,1.25rem)] font-semibold tracking-[0.24em] sm:inline"
                    style={{ color: theme.primary }}
                  >
                    {mbti.type}
                  </span>
                )}
              </div>
              <ConceptNote accent={theme.primary} />
            </div>

          <div className="flex items-center gap-6">
            {/* ---------- 右上角：三巨头星座图标 ---------- */}
            <div
              data-spot="bigthree"
              className="flex items-center gap-2 sm:gap-3"
            >
              {/*
               * v17.0：彻底废除 Unicode 星座符号（♈ ♉ ♊ …）。
               *
               * 旧版用字符渲染，在部分系统会变成**高饱和卡通圆圈**
               * （正是用户反馈的「幼态紫色图标」），
               * 而且颜色/字重完全不可控。
               *
               * 现在换成天文观测级矢量图标：
               *   · 太阳 = 日轮与光芒（暖金）
               *   · 月亮 = 蛾眉月（银蓝）
               *   · 上升 = 地平线与升起之箭（暗金）
               * 底衬统一为深空磨砂方块，1px 暗金描边。
               */}
              {bigThree.map((item) => {
                const Icon = BIG_THREE_ICON[item.k]
                const SignIcon = signGlyphComponent(item.s.cn)
                const tint =
                  item.k === '太阳'
                    ? 'rgba(245, 194, 107, 0.92)'
                    : item.k === '月亮'
                      ? 'rgba(196, 214, 236, 0.92)'
                      : 'rgba(228, 214, 182, 0.9)'
                return (
                  <div
                    key={item.k}
                    title={`${item.k} · ${item.s.cn}`}
                    className="flex flex-col items-center rounded-sm px-2.5 py-1.5 transition-colors duration-500 hover:bg-white/8"
                    style={{
                      boxShadow: 'inset 0 0 0 1px rgba(228, 214, 182, 0.16)',
                      background:
                        'linear-gradient(160deg, rgba(10,15,28,0.55), rgba(6,9,18,0.35))',
                    }}
                  >
                    <span
                      className="flex items-center gap-1.5 leading-none"
                      style={{
                        filter: `drop-shadow(0 0 7px ${tint}55)`,
                      }}
                    >
                      <Icon size={22} color={tint} />
                      <SignIcon size={15} color="rgba(228, 214, 182, 0.62)" />
                    </span>
                    <span className="mt-1.5 text-[clamp(0.625rem,0.68vw,0.8125rem)] font-semibold tracking-[0.12em] text-mist/85">
                      {item.k}
                    </span>
                  </div>
                )
              })}
            </div>

            <span className="hidden h-8 w-px bg-white/12 sm:block" />

            {/* ---------- v17.0 · 出生那天的星空 / 丢掉烦恼 ---------- */}
            <button
              data-spot="birthsky"
              onClick={() => onOpenBirthSky?.()}
              className="birthsky-btn group flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-full border-0 px-5 py-2.5"
              style={{
                background: 'rgba(12,18,32,0.62)',
                border: '1px solid rgba(245,194,107,0.28)',
                backdropFilter: 'blur(16px) saturate(150%)',
              }}
              title="回看哈勃在我生日那天拍下的真实宇宙，把烦恼丢进星空里"
            >
              <span
                className="transition-transform duration-700 group-hover:scale-110"
                style={{ color: '#f5c26b' }}
              >
                <TelescopeGlyph size={19} />
              </span>
              {/* 窄屏只留图标，避免顶栏被撑破 */}
              <span className="hidden text-[clamp(0.8125rem,0.9vw,1rem)] font-semibold tracking-[0.1em] text-mist/88 lg:inline">
                出生那天的星空 / 丢掉烦恼
              </span>
              <span className="text-[clamp(0.8125rem,0.9vw,1rem)] font-semibold tracking-[0.1em] text-mist/88 lg:hidden">
                星空 / 烦恼
              </span>
            </button>

            {/* ---------- v17.0 · 新手引导重看 ---------- */}
            <button
              onClick={() => setGuideReplay(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 text-[0.9375rem] font-bold transition-all duration-500 hover:scale-110"
              style={{
                background: 'rgba(12,18,32,0.62)',
                border: '1px solid rgba(255,255,255,0.16)',
                color: 'rgba(240,244,252,0.7)',
              }}
              title="新手引导"
              aria-label="新手引导"
            >
              ?
            </button>

            <button
              onClick={() => setDrawerOpen(true)}
              className="border-0 bg-transparent pb-1 text-[clamp(0.875rem,0.95vw,1.125rem)] font-semibold tracking-[0.2em] text-mist/80 transition-colors duration-700 hover:text-mist focus:outline-none"
            >
              何为星盘？
            </button>
            <button
              onClick={() => setConfirmOpen(true)}
              className="border-0 bg-transparent pb-1 text-[clamp(0.875rem,0.95vw,1.125rem)] font-semibold tracking-[0.2em] text-mist/65 transition-colors duration-700 hover:text-mist focus:outline-none"
            >
              重新开始
            </button>
          </div>
        </header>

        {/* ============================================================
             主体：绝对定位坐标系 + 3D 透视
             —— 这里彻底放弃 Flow Layout，一切靠 absolute + transform
             ============================================================ */}
        <main
          ref={mainRef}
          className="relative mt-3 min-h-0 flex-1"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* ---------- 中央星盘（绝对正中央 · 最大尺寸） ----------
               v9.0：包在 ParallaxCore 里 —— 跟随鼠标做 3D 倾斜，
               星盘的「厚度感」由此而来。 */}
          {/* ---------- 中央星盘（Z = 0，固定正中央） ----------
               v10.0：ParallaxCore 只做 ±8° 的轻微歪头，
               绝不平移、绝不缩放 —— 星盘永远钉在正中央。 */}
          <ParallaxCore className="absolute inset-0">
            {/*
              v10.0：外层 absolute inset-0 负责定位；
              ParallaxCore 内部用 flex 居中并绕**星盘自身中心**做 ±8° 歪头。
              星盘因此真正钉在正中央，不会随鼠标甩偏。
            */}
            {/*
              入场动画放在**最内层**（星盘本体），
              不用 scale —— 因为 framer-motion 会用 scale 覆写
              整条 inline transform，把 ParallaxCore 的定位吃掉。
              这里用 opacity + filter 制造「浮现」感，零 transform 冲突。
            */}
            <motion.div
              initial={{ opacity: 0, filter: 'blur(14px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)' }}
              transition={{ duration: 2.2, ease: 'easeOut' }}
              className="relative"
              style={{ transformStyle: 'preserve-3d' }}
            >
              {/* 背后柔光 —— 建立 Z 轴纵深
               *
               * v8.0：光晕从 1.42× 收到 **1.10×**。
               * 之前那圈巨大的光雾扩散到了卡片之外，
               * 让「星盘的外发光边缘」远在卡片身后，
               * 聚拢感荡然无存。收紧后，光晕的可见边缘
               * 正好落在卡片内边缘附近，形成真正的引力场。
               */}
              <div
                className="breathe pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  width: astrolabeSize * 1.1,
                  height: astrolabeSize * 1.1,
                  background: `radial-gradient(circle, ${theme.ambient} 0%, ${theme.primary}26 42%, rgba(0,0,0,0) 72%)`,
                  opacity: 0.62,
                  filter: 'blur(14px)',
                }}
              />
              {/* 星盘本体 —— drop-shadow 建立立体感 */}
              <div
                ref={coreRef}
                className="relative"
                data-spot="astrolabe"
                style={{
                  filter: `drop-shadow(0 0 46px ${theme.primary}33) drop-shadow(0 22px 60px rgba(0,0,0,0.62))`,
                  /*
                   * 【v18.2】核心层整体关闭了 pointer-events，
                   * 这里把**星盘本体**单独重新打开 ——
                   * 星盘上的元素弧 hover 高亮照常工作，
                   * 而外围那圈撑满全屏的空白容器不再拦截点击。
                   */
                  pointerEvents: 'auto',
                }}
              >
                <Astrolabe chart={chart} size={astrolabeSize} />
                {/* 零尺寸的中心标记 —— 用来精确测量星盘的投影中心。
                    （SVG 被 3D 旋转后 getBoundingClientRect 会给出
                      旋转后包围盒，其中心不再等于真实投影中心。） */}
                <span
                  data-astrolabe-center
                  className="pointer-events-none absolute left-1/2 top-1/2 block h-0 w-0"
                />
              </div>
            </motion.div>
          </ParallaxCore>

          {/* ---------- 悬浮前景卡片（v10.0） ----------
               Z 深度恒定（不随鼠标缩放）；
               视差位移沿**切线**方向 —— 只会离圆心更远，
               结构上不可能压到中心星盘。 */}
          {orbitPositions.map((o) => (
            <ParallaxCard
              key={o.id}
              depth={o.spec.z}
              angle={o.spec.angle}
              orbit={ORBIT_AMPLITUDE}
              className="absolute"
              /* v11.0 · 任务 5：新手引导靠这个属性定位高亮框 */
              data-guide-id={o.id}
              data-spot={
                o.id === 'mbti'
                  ? 'mbti'
                  : o.id === 'talent'
                    ? 'talent'
                    : o.id === 'fortune'
                      ? 'fortune'
                      : o.id === 'advantage'
                        ? 'advantage'
                        : undefined
              }
              style={{
                left: o.placed.layout.left,
                top: o.placed.layout.top,
                width: o.placed.layout.width,
                height: o.placed.layout.height,
              }}
            >
              <OrbitCard
                label={o.label}
                title={o.title}
                hint={o.hint}
                accent={o.accent}
                floatDur={o.spec.floatDur}
                floatDelay={o.spec.floatDelay}
                tilt={o.spec.tilt}
                onOpen={() => setOverlay(o.id as Overlay)}
              />
            </ParallaxCard>
          ))}

          {/* ---------- 每日灵感抽牌（塔罗入口） ---------- */}
          {tipCard && (
            <ParallaxCard
              depth={tipCard.spec.z}
              angle={tipCard.spec.angle}
              orbit={ORBIT_AMPLITUDE}
              className="absolute"
              /* v11.0 · 任务 5 */
              data-guide-id="tip"
              data-spot="tip"
              style={{
                left: tipCard.placed.layout.left,
                top: tipCard.placed.layout.top,
                width: tipCard.placed.layout.width,
                height: tipCard.placed.layout.height,
              }}
            >
              <OrbitCard
                label="TAROT"
                title="每日灵感抽牌"
                hint={
                  tarotRecord
                    ? '今日已抽 · 明日重洗'
                    : '七张牌背朝上 · 点开翻一张'
                }
                accent={theme.secondary}
                floatDur={tipCard.spec.floatDur}
                floatDelay={tipCard.spec.floatDelay}
                tilt={tipCard.spec.tilt}
                onOpen={() => setTarotOpen(true)}
                badge={tarotRecord ? '今日已抽' : undefined}
              />
            </ParallaxCard>
          )}
        </main>

        {/* ---------- 页脚 ---------- */}
        <footer className="shrink-0 pt-3 text-center">
          <p className="text-[clamp(0.6875rem,0.75vw,0.875rem)] font-semibold tracking-[0.26em] text-mist/50">
            {chart.source === 'ephemeris'
              ? `真实星历 · ${chart.engine ?? 'Swiss Ephemeris'} · ${
                  chart.houseSystemName ?? 'Placidus'
                } · 经纬度 ${chart.coordinates?.latitude?.toFixed(2)}, ${chart.coordinates?.longitude?.toFixed(2)}`
              : '本地推演星盘 · 星象给的是倾向，不是判决'}
          </p>
          {/* ---------- 往日运势记录入口 ----------
             v18.0：「往日运势」卡片被「优势挖掘实践」替换掉了，
             但存下来的历史记录还得有地方看 —— 放在页脚，不占版面。 */}
          {state.profile.days.length > 0 && (
            <button
              onClick={() => setOverlay('history')}
              className="mt-2 border-0 bg-transparent pb-0.5 text-[clamp(0.75rem,0.82vw,0.9375rem)] font-semibold tracking-[0.22em] text-mist/45 transition-colors duration-700 hover:text-mist focus:outline-none"
            >
              往日运势 · {state.profile.days.length} 条记录 →
            </button>
          )}
        </footer>
        </div>
      </ParallaxSpace>

      {/* ============================================================
           v11.0 · 任务 5 · 3D 空间新手视觉指引
           首次进入主页时，逐个高亮四周的悬浮卡片，
           配一句话说明这个板块是干嘛的。
           ============================================================ */}
      {/* ---------- v18.0 · 游戏化原位高亮新手指引 ---------- */}
      <SpotlightTutorial
        force={guideReplay}
        accent={theme.primary}
        onDone={() => setGuideReplay(false)}
        onOpenOverlay={(id) => setOverlay(id)}
        onOverlayClosed={() => setOverlay(null)}
      />

      {/* ---------- 展开覆盖层 ---------- */}
      <AnimatePresence>
        {overlay && (
          <OverlayPanel
            title={
              overlay === 'mbti'
                ? 'MBTI 解码'
                : overlay === 'talent'
                  ? '天赋解析'
                  : overlay === 'advantage'
                    ? '优势挖掘实践'
                    : overlay === 'fortune'
                      ? '今日运势'
                      : overlay === 'history'
                        ? '往日运势'
                        : '与智者对话'
            }
            accent={theme.primary}
            onClose={() => setOverlay(null)}
          >
            {overlay === 'mbti' && (
              <MbtiHub
                mbti={mbti}
                accent={theme.primary}
                accent2={theme.secondary}
                onEdit={onEditMbti}
              />
            )}

            {overlay === 'talent' && (
              <TalentMatrix
                chart={chart}
                mbti={mbti}
                alwaysOpen
                onResult={(t) => dispatch({ type: 'setTalent', talent: t })}
                onGoAdvantage={() => setOverlay('advantage')}
              />
            )}

            {/* ---------- v17.0 · 优势挖掘实践 ---------- */}
            {overlay === 'advantage' && (
              <div data-spot="advantage-panel">
                <AdvantagePractice
                  accent={theme.primary}
                  chart={chart}
                  mbti={mbti}
                  onRequestAdvice={requestCareer}
                />

                {/* ---------- AI 职位建议结果 ---------- */}
                {careerLoading && (
                  <div className="mt-12 rounded-[22px] border px-8 py-12 text-center"
                    style={{
                      borderColor: `${theme.primary}33`,
                      background: 'rgba(9,14,26,0.6)',
                    }}
                  >
                    <p
                      className="text-[clamp(1rem,1.2vw,1.3rem)] font-semibold tracking-[0.14em] text-mist/85"
                    >
                      正在结合你的星盘与优势链条推演…
                    </p>
                    <p className="mt-2 text-[clamp(0.8125rem,0.9vw,1rem)] font-medium tracking-[0.08em] text-ink-mute">
                      稍等几十秒
                    </p>
                  </div>
                )}

                {careerError && (
                  <div
                    className="mt-12 rounded-[22px] border px-8 py-8 text-center"
                    style={{
                      borderColor: 'rgba(232,138,120,0.35)',
                      background: 'rgba(28,14,14,0.4)',
                    }}
                  >
                    <p className="text-[clamp(0.9375rem,1.05vw,1.125rem)] font-medium text-mist/80">
                      {careerError}
                    </p>
                  </div>
                )}

                {career && !careerLoading && (
                  <div className="mt-12">
                    <CareerAdvice result={career} accent={theme.primary} />
                  </div>
                )}
              </div>
            )}

            {/*
             * v17.0 · 今日运势（彻底纯粹化）
             *
             * 100% 只讲今天这 24 小时：
             *   · 今日整体状态基调
             *   · 事业学业 / 财富 / 健康 / 感情 四个维度的当日提醒
             *   · 今天最该做的一件具体小事
             *
             * 年度运势、月度运势、「前半月 vs 后半月」、
             * 「本月四股力量」全部删除 —— 一个不留。
             */}
            {overlay === 'fortune' && (
              <div className="space-y-12">
                <FortuneCard
                  subtitle="今日"
                  title="今日运势"
                  body={
                    fortuneError
                      ? '这一版运势没取到真实天象，所以先不放结论。点下面的「重新推演」再试一次。'
                      : fortunes.day?.overview ??
                        '正在读取今天的真实天象…'
                  }
                  index={0}
                  accent={theme.primary}
                >
                  <div className="mt-7 border-t border-white/10 pt-6">
                    <FortuneDimensions
                      result={fortunes.day}
                      accent={theme.primary}
                      error={fortuneError}
                      onRetry={() => void loadFortune('day')}
                      loading={fortuneLoading}
                    />
                  </div>

                  {/*
                    v18.0 · 深度版才展开的「今天在发生什么」
                    ——
                    极简版：四张短卡扫完就收。
                    深度版：再讲清今天身上哪两股力量在拉扯、
                    哪几颗星在走、为什么。
                  */}
                  <FortuneDeepDetail
                    chart={chart}
                    onRecord={handleRecordFortune}
                  />

                  <button
                    onClick={handleRecordFortune}
                    className="mt-5 border-0 bg-transparent pb-0.5 text-[15px] font-bold tracking-[0.28em] text-mist/70 transition-colors duration-700 hover:text-mist focus:outline-none"
                  >
                    存入往日运势 →
                  </button>
                </FortuneCard>
              </div>
            )}

                        {overlay === 'history' && (
              <HistoryPanel days={state.profile.days} element={element} />
            )}

            {overlay === 'chat' && (
              <ChatDock
                chart={chart}
                mbti={mbti}
                history={turns}
                onSend={handleSend}
                fortune={{
                  title: '今日运势',
                  body: fortunes.day?.overview ?? '',
                }}
                fallback={fallback}
              />
            )}
          </OverlayPanel>
        )}
      </AnimatePresence>

      {/* ---------- 何为星盘？科普方框 ---------- */}
      <AstrologyDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        accent={theme.primary}
        bigThree={{
          sun: chart.bigThree.sun.sign.cn,
          moon: chart.bigThree.moon.sign.cn,
          rising: chart.bigThree.rising.sign.cn,
        }}
      />

      {/* ---------- 塔罗抽牌浮层（任务 5） ---------- */}
      <AnimatePresence>
        {tarotOpen && (
          <TarotOverlay
            open={tarotOpen}
            chart={chart}
            mbti={mbti}
            accent={theme.secondary}
            onClose={() => setTarotOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* ---------- 重新开始确认弹窗 ---------- */}
      <AnimatePresence>
        {confirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/45 px-8 backdrop-blur-[6px]"
            onClick={() => setConfirmOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.97 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              className="w-[min(560px,92vw)] border border-white/12 bg-white/8 px-10 py-11 backdrop-blur-md"
              style={{ boxShadow: '0 30px 90px rgba(0,0,0,0.6)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-[13.5px] font-bold tracking-[0.5em] text-mist/60">
                CONFIRM
              </p>
              <h3 className="serif-title mt-2 text-[clamp(1.5rem,1.9vw,2.4rem)] font-semibold tracking-[0.1em] text-mist">
                确认重新开始？
              </h3>
              <span className="mt-6 block h-px w-full bg-white/12" />
              <p className="serif-body mt-6 text-[19px] font-semibold leading-[1.62] text-mist/90">
                重新开始将清除您当前的所有星盘与答题数据，是否确认继续？
              </p>
              <p className="mt-4 text-[16.5px] font-semibold leading-[1.58] text-mist/70">
                出生信息、MBTI 答案、本命星盘、往日运势与对话记录都会被清空，
                且无法恢复。
              </p>
              <div className="mt-9 flex items-center justify-end gap-6">
                <button
                  onClick={() => setConfirmOpen(false)}
                  className="border-0 bg-transparent pb-1 text-[18px] font-semibold tracking-[0.26em] text-mist/75 transition-colors duration-500 hover:text-mist focus:outline-none"
                >
                  取消
                </button>
                <button
                  onClick={() => {
                    setConfirmOpen(false)
                    onRestart()
                  }}
                  className="border border-white/20 bg-white/12 px-9 py-4 text-[18px] font-semibold tracking-[0.22em] text-mist backdrop-blur-md transition-colors duration-500 hover:bg-white/20 focus:outline-none"
                >
                  确认清除
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ============================================================
 *  v18.0 · 今日运势的深度版专属段落
 *
 *  极简版：整页只留四张短卡，扫完就收。
 *  深度版：再补上「今天身上哪两股力量在拉扯」与
 *          「哪几颗星在走」——解释清楚为什么是��个走向。
 * ============================================================ */
function FortuneDeepDetail({
  chart,
  onRecord,
}: {
  chart: Chart
  onRecord: () => void
}) {
  const { version } = usePanelVersion()

  if (version !== 'deep') return null

  const items = chart.planets
    .map((p) => ({
      cn: p.planetCn,
      text: planetPlain(p.planetCn, p.retrograde),
      house: housePlain(p.house),
    }))
    .filter((x) => x.text)

  return (
    <div className="mt-6 border-t border-white/10 pt-6">
      {/* 相位术语换成白话 */}
      <p className="serif-body text-[16px] font-semibold leading-[1.6] text-mist/80">
        {chart.aspects[0]
          ? `今天你身上有两种力量在互相拉扯：${
              aspectPlain(chart.aspects[0].aCn ?? chart.aspects[0].a)
            }和${aspectPlain(chart.aspects[0].bCn ?? chart.aspects[0].b)}。`
          : '今天你身上的力量很统一，没有互相拉扯。'}
        {chart.aspects[0]
          ? '天空安静的时候，正好听听自己。'
          : '安静的一天，留给自己。'}
      </p>

      {items.length > 0 && (
        <div className="mt-6 space-y-2.5 border-t border-white/10 pt-6">
          <p className="text-[12.5px] font-bold tracking-[0.32em] text-mist/50">
            今 天 在 走 的 能 量
          </p>
          {items.map((x) => (
            <p
              key={x.cn}
              className="text-[15.5px] font-medium leading-[1.6] text-mist/70"
            >
              {x.text}
              {x.house ? ` —— ${x.house}` : ''}
            </p>
          ))}
        </div>
      )}

      <button
        onClick={onRecord}
        className="mt-5 border-0 bg-transparent pb-0.5 text-[15px] font-bold tracking-[0.28em] text-mist/70 transition-colors duration-700 hover:text-mist focus:outline-none"
      >
        存入往日运势 →
      </button>
    </div>
  )
}

/* ============================================================
 *  概念区分提示
 * ============================================================ */
function ConceptNote({ accent }: { accent: string }) {
  return (
    <div
      className="pointer-events-none inline-flex max-w-[min(560px,52vw)] items-center gap-3 border border-white/10 bg-white/5 px-4 py-1.5 backdrop-blur-md"
      style={{ boxShadow: '0 8px 26px rgba(0,0,0,0.32)' }}
    >
      <span
        className="shrink-0 text-[clamp(0.5625rem,0.6vw,0.6875rem)] font-bold tracking-[0.22em]"
        style={{ color: accent }}
      >
        NOTE
      </span>
      <p className="text-[clamp(0.6875rem,0.75vw,0.875rem)] font-semibold tracking-[0.04em] text-mist/70">
        日常说的「星座」通常只是其中一块。
        <span className="font-semibold text-mist/90">而这张是完整的一幅</span>
        —— 你的情绪、你的外在、你的人生十二个方面都在里面
      </p>
    </div>
  )
}

/* ============================================================
 *  3D 环绕浮动卡片（v7.0 · 任务 4）
 *
 *  三层结构，每层只负责一件事：
 *    外层 —— 绝对定位（left / top）
 *    中层 —— Z 轴深度 + 微倾（translateZ / rotateZ）
 *    内层 —— 浮动动画（translateY）
 *
 *  这样 transform 不会互相覆盖，
 *  卡片才能真正「悬浮」在三维宇宙里。
 * ============================================================ */
function OrbitCard({
  tilt,
  floatDur,
  floatDelay,
  label,
  title,
  hint,
  accent,
  onOpen,
  badge,
}: {
  tilt: number
  floatDur: number
  floatDelay: number
  label: string
  title: string
  hint: string
  accent: string
  onOpen: () => void
  badge?: string
}) {
  /*
   * v10.0：位置与 Z 深度由外层 <ParallaxCard> 负责，
   * 这里只做**浮动呼吸**（垂直方向的轻微起伏）。
   *
   * 浮动幅度必须小于布局求解时预留的 SAFE_CLEARANCE，
   * 否则卡片会在呼吸时蹭到星盘边缘。
   */
  return (
    <motion.div
      className="h-full w-full"
      animate={{ y: [0, -FLOAT_AMPLITUDE, 0] }}
      transition={{
        duration: floatDur,
        repeat: Infinity,
        ease: 'easeInOut',
        delay: floatDelay,
      }}
      style={{ transformStyle: 'preserve-3d' }}
    >
      <button
        onClick={onOpen}
        className="element-card group relative flex h-full w-full cursor-pointer flex-col border border-white/12 bg-white/5 px-5 py-4 text-left backdrop-blur-md transition-colors duration-500 hover:bg-white/10 focus:outline-none"
        style={{
          transform: `rotateZ(${tilt}deg)`,
          boxShadow:
            '0 22px 60px rgba(0,0,0,0.58), 0 2px 0 rgba(255,255,255,0.07) inset, 0 0 44px rgba(0,0,0,0.42)',
          /*
           * 【v18.2 · 点击穿透修复】
           *
           * 明确声明层级，杜绝被中央星盘的 SVG / Canvas 容器拦截：
           *   · z-index: 20          —— 永远浮在星盘平面之上
           *   · pointer-events: auto —— 明确参与命中测试
           *
           * （`position: relative` 由 className 里的 `relative` 提供，
           *   这里不重复覆盖，避免和 Tailwind 类打架。）
           *
           * 「优势挖掘实践」卡片的 3D 深度曾经是 **-24（负值）**，
           * 在 preserve-3d 上下文里会被 main 的背景平面挡住，
           * 鼠标事件直接穿透 —— 点了完全没反应。
           */
          zIndex: 20,
          pointerEvents: 'auto',
        }}
      >
        <span
          className="absolute left-0 top-0 h-px w-9 transition-all duration-700 group-hover:w-20"
          style={{ background: accent }}
        />
        <p className="text-[clamp(0.5625rem,0.6vw,0.6875rem)] font-bold tracking-[0.28em] text-mist/55">
          {label}
        </p>
        <h3 className="serif-title mt-1.5 text-[clamp(1.125rem,1.35vw,1.7rem)] font-semibold tracking-[0.06em] text-mist">
          {title}
        </h3>
        <p className="mt-1.5 text-[clamp(0.75rem,0.82vw,0.95rem)] font-semibold leading-[1.65] text-mist/70">
          {hint}
        </p>
        <span className="mt-auto flex items-center gap-3 pt-2.5">
          <span className="text-[clamp(0.6875rem,0.74vw,0.8125rem)] font-bold tracking-[0.2em] text-mist/60 transition-colors duration-700 group-hover:text-mist">
            展开 →
          </span>
          {badge && (
            <span
              className="border border-white/15 px-2 py-0.5 text-[clamp(0.5625rem,0.6vw,0.6875rem)] font-bold tracking-[0.14em]"
              style={{ color: accent }}
            >
              {badge}
            </span>
          )}
        </span>
      </button>
    </motion.div>
  )
}

/* ============================================================
 *  v11.0 · 任务 3 · 占星术语 → 白话 映射
 * ============================================================
 *
 *  底层数据不变，只是换一种说法。
 *  「第 9 宫」→ 「你的哪一块人生」；「逆行」→ 「往回收」。
 * ============================================================ */

/** 十二宫 → 白话 */
const HOUSE_PLAIN: Record<number, string> = {
  1: '给别人看的那一面',
  2: '你挣钱的本事',
  3: '你脑子的转速',
  4: '你安心的地方',
  5: '你玩得尽兴的部分',
  6: '你日常的节奏',
  7: '你一对一的关系',
  8: '你交出去的部分',
  9: '你信念撑起来的地方',
  10: '你往上走的那条路',
  11: '你一起往前走的人',
  12: '你独自消化的部分',
}

/**
 * 宫位 → 白话短语。
 *
 * v17.0：加严空值校验 ——
 * 旧版 `HOUSE_PLAIN[house] ?? '你的人生里的一块'` 在 house 为 NaN 时
 * 会落到兜底文案，用户看到的是一句莫名其妙的话。
 * 现在拿不到有效宫位就返回空串，调用方直接不渲染这一段。
 */
function housePlain(house: number): string {
  if (!Number.isFinite(house)) return ''
  return HOUSE_PLAIN[house] ?? ''
}

/**
 * 行星 → 白话描述。
 *
 * 重点是「逆行」—— 这是最容易被误解的术语，
 * 用户常以为它是不祥的，其实只是「能量往回收、事情反复」。
 *
 * v17.0 · undefined 根治：
 *   旧版 `base[planetCn] ?? planetCn` 在 planetCn 为 undefined 时
 *   会把 `undefined` 原样拼进模板字符串 ——
 *   于是页面出现「undefined正往外走」这种脏文本。
 *
 *   现在：认不出就直接返回空串，调用方不渲染。
 *   宁可少一句，也不让 undefined 出现在用户眼前。
 */
function planetPlain(planetCn: string | undefined, retrograde: boolean): string {
  if (!planetCn) return ''
  const base: Record<string, string> = {
    太阳: '你的主心骨',
    月亮: '你的情绪',
    水星: '你的想法',
    金星: '你想要的东西',
    火星: '你的行动力',
    木星: '你的扩张力',
    土星: '你的耐力',
  }
  const label = base[planetCn]
  /* 认不出的行星直接不显示 —— 绝不把原文拼出来 */
  if (!label) return ''
  return retrograde ? `${label}在往回收` : `${label}正往外走`
}

/**
 * 相位里的星体名 → 白话。
 *
 * 「太阳四分相土星」→ 「你的主心骨」和「你的耐力」在拉扯。
 */
function aspectPlain(name: string): string {
  const map: Record<string, string> = {
    太阳: '你的主心骨',
    月亮: '你的情绪',
    水星: '你的想法',
    金星: '你想要的东西',
    火星: '你的行动力',
    木星: '你的扩张力',
    土星: '你的耐力',
    海王星: '你的想象',
    天王星: '你的求新',
    冥王星: '你的深层渴望',
  }
  return map[name] ?? '一股力量'
}

/* ============================================================
 *  展开覆盖层 —— 高透毛玻璃，星空自然透出
 * ============================================================ */
function OverlayPanel({
  title,
  accent,
  onClose,
  /** 是否在顶部显示双版本切换胶囊 */
  showVersionToggle = true,
  children,
}: {
  title: string
  accent: string
  onClose: () => void
  showVersionToggle?: boolean
  children: React.ReactNode
}) {
  /*
   * v18.0 · 双版本状态提升到面板头
   *
   * 状态放在这里（而不是各个子组件里），
   * 一来切换胶囊能顶置到「收起」同一行，
   * 二来所有子组件（天赋解析 / AI 建议…）共用同一份状态，
   * 不会出现「头切了、内容没动」的割裂。
   */
  const [version, setVersion] = useState<ReportVersion>('minimal')

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
      className="fixed inset-0 z-[110] flex items-end justify-center"
    >
      {/* 遮罩：极淡，不发灰 */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[5px]"
        onClick={onClose}
      />

      {/* 面板：从下方优雅升起 */}
      <motion.div
        initial={{ y: '100%', opacity: 0.4 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0.3 }}
        transition={{ duration: 0.62, ease: [0.32, 0.72, 0, 1] }}
        className="relative flex h-[88vh] w-full max-w-[1240px] flex-col overflow-hidden border-t bg-white/5 backdrop-blur-md"
        style={{
          borderTopColor: `${accent}66`,
          boxShadow: '0 -30px 90px rgba(0,0,0,0.55)',
        }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {/* 面板头 —— 标题 + 顶置双版本切换 + 收起 */}
        <header
          data-spot="panel-header"
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-white/10 px-10 py-5"
        >
          <h3 className="serif-title text-[clamp(1.375rem,1.6vw,2rem)] font-semibold tracking-[0.1em] text-mist">
            {title}
          </h3>

          {/* ---------- v18.0 · 双版本切换顶置 ----------
              与「收起」同一行，第一眼就能看到。 */}
          <div className="flex items-center gap-5">
            {showVersionToggle && (
              <VersionToggle value={version} onChange={setVersion} />
            )}
            <button
              onClick={onClose}
              aria-label="关闭"
              className="border border-white/16 px-5 py-2 text-[15px] font-semibold tracking-[0.22em] text-mist/80 transition-colors duration-500 hover:border-white/35 hover:text-mist focus:outline-none"
            >
              收起 ▲
            </button>
          </div>
        </header>

        {/* 面板内容 —— 共享同一份版本状态 */}
        <PanelVersionContext.Provider value={{ version, setVersion }}>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-10 py-9">
            {children}
          </div>
        </PanelVersionContext.Provider>
      </motion.div>
    </motion.div>
  )
}
