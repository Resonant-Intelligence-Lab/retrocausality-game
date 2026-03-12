"use client"

import { useEffect, useRef, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Play, RotateCcw, Zap, Target, TrendingUp, Award, Flame, ArrowRight } from "lucide-react"

type GameState = "intro" | "playing" | "results"

interface Event {
  time: number
  type: "pulse" | "flash" | "wave"
  triggered: boolean
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  hue: number
}

interface Vector4D {
  x: number
  y: number
  z: number
  w: number
}

interface Vector3D {
  x: number
  y: number
  z: number
}

interface FeedbackEvent {
  type: "correct" | "early"
  timestamp: number
}

interface LevelUpEvent {
  level: number
  timestamp: number
}

function project4Dto3D(point: Vector4D, distance = 2): Vector3D {
  const w = 1 / (distance - point.w)
  return {
    x: point.x * w,
    y: point.y * w,
    z: point.z * w,
  }
}

function project3Dto2D(point: Vector3D, distance = 3): { x: number; y: number } {
  const scale = distance / (distance + point.z)
  return {
    x: point.x * scale,
    y: point.y * scale,
  }
}

function rotateXW(point: Vector4D, angle: number): Vector4D {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x * cos - point.w * sin,
    y: point.y,
    z: point.z,
    w: point.x * sin + point.w * cos,
  }
}

function rotateYW(point: Vector4D, angle: number): Vector4D {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x,
    y: point.y * cos - point.w * sin,
    z: point.z,
    w: point.y * sin + point.w * cos,
  }
}

function rotateZW(point: Vector4D, angle: number): Vector4D {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x,
    y: point.y,
    z: point.z * cos - point.w * sin,
    w: point.z * sin + point.w * cos,
  }
}

function generateTesseract(): Vector4D[] {
  const vertices: Vector4D[] = []
  for (let i = 0; i < 16; i++) {
    vertices.push({
      x: i & 1 ? 1 : -1,
      y: i & 2 ? 1 : -1,
      z: i & 4 ? 1 : -1,
      w: i & 8 ? 1 : -1,
    })
  }
  return vertices
}

const tesseractEdges = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
  [8, 9], [9, 11], [11, 10], [10, 8],
  [12, 13], [13, 15], [15, 14], [14, 12],
  [8, 12], [9, 13], [10, 14], [11, 15],
  [0, 8], [1, 9], [2, 10], [3, 11],
  [4, 12], [5, 13], [6, 14], [7, 15],
]

export default function PAAGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const [gameState, setGameState] = useState<GameState>("intro")
  const [score, setScore] = useState(0)
  const [anticipationAccuracy, setAnticipationAccuracy] = useState(0)
  const [predictiveField, setPredictiveField] = useState(0)
  const [level, setLevel] = useState(1)
  const [streak, setStreak] = useState(0)
  const [bestStreak, setBestStreak] = useState(0)
  const [totalAnticipations, setTotalAnticipations] = useState(0)
  const [showHint, setShowHint] = useState(true)
  const [feedbackEvent, setFeedbackEvent] = useState<FeedbackEvent | null>(null)
  const [levelUpEvent, setLevelUpEvent] = useState<LevelUpEvent | null>(null)
  const [isTransitioning, setIsTransitioning] = useState(false)

  const gameStateRef = useRef<{
    events: Event[]
    lastEventTime: number
    startTime: number
    anticipations: number[]
    particles: Particle[]
    fieldPulse: number
    wavePhase: number
    rotation4D: { xw: number; yw: number; zw: number; xy: number; xz: number; yz: number }
    morphPhase: number
    currentStreak: number
    bestStreak: number
    totalAnticipations: number
  }>({
    events: [],
    lastEventTime: 0,
    startTime: 0,
    anticipations: [],
    particles: [],
    fieldPulse: 0,
    wavePhase: 0,
    rotation4D: { xw: 0, yw: 0, zw: 0, xy: 0, xz: 0, yz: 0 },
    morphPhase: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalAnticipations: 0,
  })

  useEffect(() => {
    if (gameState === "playing") {
      setShowHint(true)
      const timer = setTimeout(() => setShowHint(false), 6000)
      return () => clearTimeout(timer)
    }
  }, [gameState])

  useEffect(() => {
    if (feedbackEvent) {
      const timer = setTimeout(() => setFeedbackEvent(null), 600)
      return () => clearTimeout(timer)
    }
  }, [feedbackEvent])

  useEffect(() => {
    if (levelUpEvent) {
      const timer = setTimeout(() => setLevelUpEvent(null), 1800)
      return () => clearTimeout(timer)
    }
  }, [levelUpEvent])

  const initAudio = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    }
    return audioContextRef.current
  }, [])

  const playSound = useCallback((frequency: number, duration: number, volume = 0.3) => {
    const ctx = audioContextRef.current
    if (!ctx) return

    const oscillator = ctx.createOscillator()
    const gainNode = ctx.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(ctx.destination)

    oscillator.frequency.value = frequency
    oscillator.type = "sine"

    gainNode.gain.setValueAtTime(volume, ctx.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration)

    oscillator.start(ctx.currentTime)
    oscillator.stop(ctx.currentTime + duration)
  }, [])

  const generateEvent = useCallback(
    (currentTime: number): Event => {
      const types: Event["type"][] = ["pulse", "flash", "wave"]
      const baseInterval = Math.max(1500 - level * 100, 800)
      const variance = 300

      return {
        time: currentTime + baseInterval + Math.random() * variance,
        type: types[Math.floor(Math.random() * types.length)],
        triggered: false,
      }
    },
    [level],
  )

  const handleAnticipation = useCallback(() => {
    if (gameState !== "playing") return

    const currentTime = Date.now() - gameStateRef.current.startTime
    const state = gameStateRef.current

    const nextEvent = state.events.find((e) => !e.triggered && e.time > currentTime)

    if (nextEvent) {
      const timeDiff = nextEvent.time - currentTime
      const anticipationWindow = 500

      if (timeDiff <= anticipationWindow && timeDiff > 0) {
        const accuracy = 1 - timeDiff / anticipationWindow
        state.anticipations.push(accuracy)
        state.currentStreak++
        state.totalAnticipations++

        if (state.currentStreak > state.bestStreak) {
          state.bestStreak = state.currentStreak
          setBestStreak(state.bestStreak)
        }

        const points = Math.floor(accuracy * 100)
        setScore((prev) => prev + points)
        setPredictiveField((prev) => Math.min(prev + accuracy * 10, 100))
        setStreak(state.currentStreak)
        setTotalAnticipations(state.totalAnticipations)
        setFeedbackEvent({ type: "correct", timestamp: Date.now() })

        playSound(440 + accuracy * 220, 0.3, 0.2)

        const canvas = canvasRef.current
        if (canvas) {
          for (let i = 0; i < 10; i++) {
            state.particles.push({
              x: canvas.width / 2,
              y: canvas.height / 2,
              vx: (Math.random() - 0.5) * 5,
              vy: (Math.random() - 0.5) * 5,
              life: 1,
              maxLife: 1,
              size: 2 + Math.random() * 3,
              hue: 180 + accuracy * 100,
            })
          }
        }

        const avgAccuracy = state.anticipations.reduce((a, b) => a + b, 0) / state.anticipations.length
        setAnticipationAccuracy(avgAccuracy * 100)

        if (state.anticipations.length % 10 === 0) {
          const newLevel = level + 1
          setLevel(newLevel)
          setLevelUpEvent({ level: newLevel, timestamp: Date.now() })
          playSound(660, 0.2, 0.15)
          setTimeout(() => playSound(880, 0.3, 0.15), 100)
        }
      } else if (timeDiff > anticipationWindow) {
        state.currentStreak = 0
        setStreak(0)
        setFeedbackEvent({ type: "early", timestamp: Date.now() })
        playSound(200, 0.2, 0.1)
        setPredictiveField((prev) => Math.max(prev - 5, 0))
      }
    }
  }, [gameState, playSound, level])

  // Game loop
  useEffect(() => {
    if (gameState !== "playing") return

    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const resizeCanvas = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }
    resizeCanvas()
    window.addEventListener("resize", resizeCanvas)

    const state = gameStateRef.current
    state.startTime = Date.now()
    state.events = [generateEvent(0)]
    state.anticipations = []
    state.particles = []

    let animationId: number

    const animate = () => {
      const currentTime = Date.now() - state.startTime

      ctx.fillStyle = "rgba(15, 15, 25, 0.2)"
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      state.rotation4D.xw += 0.008
      state.rotation4D.yw += 0.012
      state.rotation4D.zw += 0.006
      state.rotation4D.xy += 0.004
      state.rotation4D.xz += 0.007
      state.rotation4D.yz += 0.005
      state.morphPhase += 0.01

      const tesseractVertices = generateTesseract()
      const projectedVertices: { x: number; y: number }[] = []

      tesseractVertices.forEach((vertex) => {
        let rotated = rotateXW(vertex, state.rotation4D.xw)
        rotated = rotateYW(rotated, state.rotation4D.yw)
        rotated = rotateZW(rotated, state.rotation4D.zw)

        const scale = 0.4 + Math.sin(state.morphPhase) * 0.1
        rotated = {
          x: rotated.x * scale,
          y: rotated.y * scale,
          z: rotated.z * scale,
          w: rotated.w * scale,
        }

        const point3D = project4Dto3D(rotated, 2)
        const point2D = project3Dto2D(point3D, 4)

        projectedVertices.push({
          x: canvas.width / 2 + point2D.x * 120,
          y: canvas.height / 2 + point2D.y * 120,
        })
      })

      tesseractEdges.forEach(([i, j]) => {
        const v1 = tesseractVertices[i]
        const v2 = tesseractVertices[j]

        const depth = (v1.w + v2.w) / 2
        const opacity = 0.15 + (depth + 1) * 0.15

        ctx.strokeStyle = `rgba(100, 200, 255, ${opacity})`
        ctx.lineWidth = 1.5
        ctx.shadowBlur = 8
        ctx.shadowColor = `rgba(100, 200, 255, ${opacity * 0.5})`
        ctx.beginPath()
        ctx.moveTo(projectedVertices[i].x, projectedVertices[i].y)
        ctx.lineTo(projectedVertices[j].x, projectedVertices[j].y)
        ctx.stroke()
      })
      ctx.shadowBlur = 0

      const simplexVertices: Vector4D[] = [
        { x: 1, y: 1, z: 1, w: -1 / Math.sqrt(5) },
        { x: 1, y: -1, z: -1, w: -1 / Math.sqrt(5) },
        { x: -1, y: 1, z: -1, w: -1 / Math.sqrt(5) },
        { x: -1, y: -1, z: 1, w: -1 / Math.sqrt(5) },
        { x: 0, y: 0, z: 0, w: Math.sqrt(5) - 1 / Math.sqrt(5) },
      ]

      const projectedSimplex: { x: number; y: number }[] = []
      simplexVertices.forEach((vertex) => {
        let rotated = rotateXW(vertex, state.rotation4D.xw * 1.5)
        rotated = rotateYW(rotated, state.rotation4D.yw * 1.3)
        rotated = rotateZW(rotated, state.rotation4D.zw * 1.7)

        const scale = 0.5 + Math.cos(state.morphPhase * 1.3) * 0.15
        rotated = {
          x: rotated.x * scale,
          y: rotated.y * scale,
          z: rotated.z * scale,
          w: rotated.w * scale,
        }

        const point3D = project4Dto3D(rotated, 2.5)
        const point2D = project3Dto2D(point3D, 4)

        projectedSimplex.push({
          x: canvas.width / 2 + point2D.x * 150,
          y: canvas.height / 2 + point2D.y * 150,
        })
      })

      const simplexEdges = [
        [0, 1], [0, 2], [0, 3], [0, 4],
        [1, 2], [1, 3], [1, 4],
        [2, 3], [2, 4], [3, 4],
      ]
      simplexEdges.forEach(([i, j]) => {
        ctx.strokeStyle = `rgba(150, 100, 255, 0.12)`
        ctx.lineWidth = 1
        ctx.shadowBlur = 6
        ctx.shadowColor = `rgba(150, 100, 255, 0.08)`
        ctx.beginPath()
        ctx.moveTo(projectedSimplex[i].x, projectedSimplex[i].y)
        ctx.lineTo(projectedSimplex[j].x, projectedSimplex[j].y)
        ctx.stroke()
      })
      ctx.shadowBlur = 0

      for (let layer = 0; layer < 5; layer++) {
        const layerPhase = state.morphPhase + layer * 0.4
        const layerOpacity = 0.06 + Math.sin(layerPhase) * 0.03
        const layerHue = 180 + layer * 15 + Math.sin(state.morphPhase) * 20

        ctx.strokeStyle = `hsla(${layerHue}, 100%, 60%, ${layerOpacity})`
        ctx.lineWidth = 1.5
        ctx.shadowBlur = 10
        ctx.shadowColor = `hsla(${layerHue}, 100%, 60%, ${layerOpacity * 2})`

        ctx.beginPath()
        for (let x = 0; x < canvas.width; x += 12) {
          const y =
            canvas.height / 2 +
            Math.sin(x * 0.006 + layerPhase) * (35 + layer * 12) +
            Math.cos(x * 0.009 + layerPhase * 0.7) * (18 + layer * 6) +
            Math.sin(x * 0.015 + layerPhase * 1.3) * (10 + layer * 3)

          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.shadowBlur = 0

      state.wavePhase += 0.02

      for (let wi = 0; wi < 7; wi++) {
        const waveOpacity = 0.08 + Math.sin(state.wavePhase + wi * 0.5) * 0.04
        const waveHue = 195 + wi * 10
        ctx.strokeStyle = `hsla(${waveHue}, 100%, 60%, ${waveOpacity})`
        ctx.lineWidth = 1.5
        ctx.shadowBlur = 10
        ctx.shadowColor = `hsla(${waveHue}, 100%, 60%, ${waveOpacity * 2})`

        ctx.beginPath()
        for (let x = 0; x < canvas.width; x += 15) {
          const y =
            canvas.height / 2 +
            Math.sin(x * 0.008 + state.wavePhase + wi * 0.3) * (40 + wi * 15) +
            Math.cos(x * 0.012 + state.wavePhase * 0.7 + wi * 0.5) * (20 + wi * 8)
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      ctx.shadowBlur = 0

      const fieldRadius = 60 + predictiveField * 2.5

      const outerGlow = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        fieldRadius * 0.5,
        canvas.width / 2,
        canvas.height / 2,
        fieldRadius * 1.5,
      )
      outerGlow.addColorStop(0, `rgba(100, 200, 255, ${0.15 + state.fieldPulse * 0.15})`)
      outerGlow.addColorStop(0.5, `rgba(150, 100, 255, ${0.08 + state.fieldPulse * 0.08})`)
      outerGlow.addColorStop(1, "rgba(0, 200, 255, 0)")

      ctx.fillStyle = outerGlow
      ctx.beginPath()
      ctx.arc(canvas.width / 2, canvas.height / 2, fieldRadius * 1.5, 0, Math.PI * 2)
      ctx.fill()

      const gradient = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        0,
        canvas.width / 2,
        canvas.height / 2,
        fieldRadius,
      )
      gradient.addColorStop(0, `rgba(0, 220, 255, ${0.4 + state.fieldPulse * 0.3})`)
      gradient.addColorStop(0.4, `rgba(100, 180, 255, ${0.25 + state.fieldPulse * 0.2})`)
      gradient.addColorStop(0.7, `rgba(150, 120, 255, ${0.12 + state.fieldPulse * 0.1})`)
      gradient.addColorStop(1, "rgba(0, 200, 255, 0)")

      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.arc(canvas.width / 2, canvas.height / 2, fieldRadius, 0, Math.PI * 2)
      ctx.fill()

      ctx.save()
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate(state.wavePhase * 0.5)
      ctx.strokeStyle = `rgba(0, 220, 255, ${0.3 + state.fieldPulse * 0.2})`
      ctx.lineWidth = 2
      ctx.setLineDash([10, 10])
      ctx.beginPath()
      ctx.arc(0, 0, fieldRadius * 0.8, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.restore()

      state.particles = state.particles.filter((p) => {
        p.x += p.vx
        p.y += p.vy
        p.vx *= 0.98
        p.vy *= 0.98
        p.life -= 0.015

        if (p.life > 0) {
          ctx.shadowBlur = 15
          ctx.shadowColor = `hsla(${p.hue}, 100%, 60%, ${p.life * 0.8})`
          ctx.fillStyle = `hsla(${p.hue}, 100%, 70%, ${p.life})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2)
          ctx.fill()

          ctx.fillStyle = `hsla(${p.hue}, 100%, 90%, ${p.life * 0.8})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size * p.life * 0.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.shadowBlur = 0
          return true
        }
        return false
      })

      // Process events
      state.events.forEach((event) => {
        const timeUntilEvent = event.time - currentTime

        if (!event.triggered) {
          if (timeUntilEvent < 1200 && timeUntilEvent > 0) {
            const progress = 1 - timeUntilEvent / 1200
            const baseRadius = 35

            for (let ri = 0; ri < 3; ri++) {
              const ringProgress = (progress + ri * 0.15) % 1
              const ringOpacity = (1 - ringProgress) * 0.6
              const hintRadius = baseRadius + ringProgress * 60

              ctx.strokeStyle = `rgba(0, 255, 220, ${ringOpacity})`
              ctx.lineWidth = 3
              ctx.shadowBlur = 15
              ctx.shadowColor = `rgba(0, 255, 220, ${ringOpacity * 0.5})`
              ctx.beginPath()
              ctx.arc(canvas.width / 2, canvas.height / 2, hintRadius, 0, Math.PI * 2)
              ctx.stroke()
            }
            ctx.shadowBlur = 0

            if (timeUntilEvent < 600) {
              const shapeProgress = 1 - timeUntilEvent / 600
              const shapeOpacity = shapeProgress * 0.4
              const shapeSize = 15 + shapeProgress * 10

              ctx.save()
              ctx.translate(canvas.width / 2, canvas.height / 2)
              ctx.rotate(state.wavePhase * 2)

              for (let si = 0; si < 6; si++) {
                const angle = (Math.PI * 2 * si) / 6
                const sx = Math.cos(angle) * (baseRadius + 40)
                const sy = Math.sin(angle) * (baseRadius + 40)

                ctx.fillStyle = `rgba(150, 100, 255, ${shapeOpacity})`
                ctx.fillRect(sx - shapeSize / 2, sy - shapeSize / 2, shapeSize, shapeSize)
              }
              ctx.restore()
            }
          }

          if (timeUntilEvent <= 0) {
            event.triggered = true
            state.fieldPulse = 1

            playSound(880, 0.15, 0.25)

            switch (event.type) {
              case "pulse":
                for (let pi = 0; pi < 30; pi++) {
                  const angle = (Math.PI * 2 * pi) / 30
                  const speed = 3 + Math.random() * 2
                  state.particles.push({
                    x: canvas.width / 2,
                    y: canvas.height / 2,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1,
                    maxLife: 1,
                    size: 3 + Math.random() * 2,
                    hue: 180 + Math.random() * 40,
                  })
                }
                break
              case "flash": {
                const flashGradient = ctx.createRadialGradient(
                  canvas.width / 2,
                  canvas.height / 2,
                  0,
                  canvas.width / 2,
                  canvas.height / 2,
                  Math.max(canvas.width, canvas.height) / 2,
                )
                flashGradient.addColorStop(0, "rgba(0, 255, 220, 0.3)")
                flashGradient.addColorStop(0.5, "rgba(100, 150, 255, 0.15)")
                flashGradient.addColorStop(1, "rgba(0, 255, 220, 0)")
                ctx.fillStyle = flashGradient
                ctx.fillRect(0, 0, canvas.width, canvas.height)
                break
              }
              case "wave":
                for (let wvi = 0; wvi < 20; wvi++) {
                  const angle = (Math.PI * 2 * wvi) / 20 + state.wavePhase
                  const radius = 50 + wvi * 5
                  state.particles.push({
                    x: canvas.width / 2 + Math.cos(angle) * radius,
                    y: canvas.height / 2 + Math.sin(angle) * radius,
                    vx: Math.cos(angle + Math.PI / 2) * 2,
                    vy: Math.sin(angle + Math.PI / 2) * 2,
                    life: 1,
                    maxLife: 1,
                    size: 2.5,
                    hue: 200 + wvi * 5,
                  })
                }
                break
            }

            state.events.push(generateEvent(currentTime))
          }
        }
      })

      state.fieldPulse *= 0.92
      state.events = state.events.filter((e) => !e.triggered || e.time > currentTime - 1000)

      animationId = requestAnimationFrame(animate)
    }

    animate()

    return () => {
      cancelAnimationFrame(animationId)
      window.removeEventListener("resize", resizeCanvas)
    }
  }, [gameState, predictiveField, generateEvent, playSound])

  // Keyboard handler
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.code === "Space" && gameState === "playing") {
        e.preventDefault()
        handleAnticipation()
      }
    }

    window.addEventListener("keydown", handleKeyPress)
    return () => window.removeEventListener("keydown", handleKeyPress)
  }, [gameState, handleAnticipation])

  const startGame = () => {
    initAudio()
    setIsTransitioning(true)
    setTimeout(() => {
      setGameState("playing")
      setScore(0)
      setAnticipationAccuracy(0)
      setPredictiveField(0)
      setLevel(1)
      setStreak(0)
      setBestStreak(0)
      setTotalAnticipations(0)
      gameStateRef.current.currentStreak = 0
      gameStateRef.current.bestStreak = 0
      gameStateRef.current.totalAnticipations = 0
      setIsTransitioning(false)
    }, 400)
  }

  const endGame = () => {
    setIsTransitioning(true)
    setTimeout(() => {
      setGameState("results")
      setIsTransitioning(false)
    }, 400)
  }

  const backToIntro = () => {
    setIsTransitioning(true)
    setTimeout(() => {
      setGameState("intro")
      setScore(0)
      setAnticipationAccuracy(0)
      setPredictiveField(0)
      setLevel(1)
      setStreak(0)
      setBestStreak(0)
      setTotalAnticipations(0)
      setIsTransitioning(false)
    }, 400)
  }

  const playAgain = () => {
    setIsTransitioning(true)
    setTimeout(() => {
      initAudio()
      setGameState("playing")
      setScore(0)
      setAnticipationAccuracy(0)
      setPredictiveField(0)
      setLevel(1)
      setStreak(0)
      setBestStreak(0)
      setTotalAnticipations(0)
      gameStateRef.current.currentStreak = 0
      gameStateRef.current.bestStreak = 0
      gameStateRef.current.totalAnticipations = 0
      setIsTransitioning(false)
    }, 400)
  }

  const getPerformanceLabel = (accuracy: number): string => {
    if (accuracy >= 90) return "Transcendent"
    if (accuracy >= 75) return "Resonant"
    if (accuracy >= 60) return "Attuned"
    if (accuracy >= 40) return "Awakening"
    return "Initiating"
  }

  const getPerformanceColor = (accuracy: number): string => {
    if (accuracy >= 90) return "text-purple-400"
    if (accuracy >= 75) return "text-primary"
    if (accuracy >= 60) return "text-blue-400"
    if (accuracy >= 40) return "text-cyan-300"
    return "text-muted-foreground"
  }

  return (
    <div className="relative w-full h-screen overflow-hidden bg-background">
      {isTransitioning && (
        <div className="absolute inset-0 z-50 bg-background transition-opacity duration-400" />
      )}

      {feedbackEvent && (
        <div
          key={feedbackEvent.timestamp}
          className={`absolute inset-0 z-30 pointer-events-none ${
            feedbackEvent.type === "correct" ? "animate-feedback-correct" : "animate-feedback-early"
          }`}
        />
      )}

      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" onClick={handleAnticipation} />

      <div className="absolute top-0 left-0 right-0 p-4 sm:p-8 pointer-events-none">
        <div className="max-w-7xl mx-auto flex items-start justify-between">
          <div className="space-y-2 sm:space-y-3">
            <div className="font-mono text-[10px] sm:text-xs text-primary/50 tracking-[0.2em] uppercase">
              Predictive Anticipatory Activity
            </div>
            <div
              className="text-4xl sm:text-6xl font-bold text-primary tracking-tight glow-text tabular-nums"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {score.toLocaleString()}
            </div>
            <div className="h-1 w-24 bg-gradient-to-r from-primary via-accent to-transparent rounded-full" />
          </div>

          {gameState === "playing" && (
            <div className="text-right space-y-2 sm:space-y-3 backdrop-blur-sm bg-card/30 border border-border/50 rounded-xl p-3 sm:p-4 animate-fade-in">
              <div className="font-mono text-[10px] sm:text-xs text-muted-foreground tracking-[0.15em] uppercase flex items-center gap-2 sm:gap-3 justify-end flex-wrap">
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3 w-3 text-primary" />
                  Level {level}
                </span>
                <span className="text-border hidden sm:inline">|</span>
                <span>{anticipationAccuracy.toFixed(1)}% Sync</span>
                {streak > 2 && (
                  <>
                    <span className="text-border hidden sm:inline">|</span>
                    <span className="flex items-center gap-1 text-orange-400">
                      <Flame className="h-3 w-3" />
                      {streak}x
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 sm:gap-3 justify-end">
                <span className="text-[10px] sm:text-xs text-muted-foreground font-mono tracking-wider">FIELD</span>
                <div className="w-28 sm:w-40 h-2 sm:h-2.5 bg-secondary/50 rounded-full overflow-hidden border border-border/30">
                  <div
                    className="h-full bg-gradient-to-r from-primary via-accent to-primary transition-all duration-500 ease-out relative"
                    style={{ width: `${predictiveField}%` }}
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-pulse" />
                  </div>
                </div>
                <span className="text-[10px] sm:text-xs font-mono text-primary font-bold min-w-[3ch] tabular-nums">
                  {Math.round(predictiveField)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {levelUpEvent && (
        <div
          key={levelUpEvent.timestamp}
          className="absolute top-1/3 left-1/2 -translate-x-1/2 z-40 pointer-events-none animate-level-up"
        >
          <div className="text-center">
            <div
              className="text-3xl sm:text-4xl font-black text-primary tracking-tight"
              style={{ fontFamily: "var(--font-display)" }}
            >
              LEVEL {levelUpEvent.level}
            </div>
            <div className="text-sm text-accent font-mono tracking-widest mt-1">RESONANCE DEEPENED</div>
          </div>
        </div>
      )}

      {gameState === "intro" && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-background via-background to-background/95 backdrop-blur-md">
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-[18%] left-[20%] animate-float-slow opacity-20">
              <div className="text-3xl font-light text-primary/60" style={{ fontFamily: "Georgia, serif" }}>
                <div className="flex flex-col items-center gap-1">
                  <div className="text-xl tracking-wide">A<sub className="text-sm">w</sub> =</div>
                  <div className="border-t border-primary/40 w-24 my-0.5" />
                  <div className="text-lg">{"\u27E8\u03C6|A|\u03C8\u27E9"}</div>
                  <div className="border-t border-primary/40 w-20" />
                  <div className="text-lg">{"\u27E8\u03C6|\u03C8\u27E9"}</div>
                </div>
              </div>
            </div>

            <div className="absolute top-[60%] right-[18%] animate-float-medium opacity-15">
              <div className="text-2xl font-light text-accent/50" style={{ fontFamily: "Georgia, serif" }}>
                <div className="flex flex-col items-center gap-0.5">
                  <div className="tracking-wide">{"i\u210F \u2202|\u03C8\u27E9/\u2202t"}</div>
                  <div className="text-xl mt-1">{"= H|\u03C8\u27E9"}</div>
                </div>
              </div>
            </div>

            <div className="absolute bottom-[22%] left-[30%] animate-float-fast opacity-10">
              <div className="text-4xl font-light text-primary/40" style={{ fontFamily: "Georgia, serif" }}>
                <div className="flex flex-col items-center gap-1">
                  <div className="text-2xl tracking-wider">{"\u0394E \u00B7 \u0394t \u2265 \u210F/2"}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="text-center space-y-8 sm:space-y-12 max-w-2xl px-6 sm:px-8 relative z-10">
            <div className="space-y-5 animate-fade-in">
              <div className="inline-block">
                <div className="font-mono text-[10px] sm:text-xs text-muted-foreground tracking-[0.3em] uppercase mb-3 opacity-0 animate-fade-in stagger-1">
                  Adaptive Resonance Simulator
                </div>
                <h1
                  className="text-5xl sm:text-7xl lg:text-8xl font-black text-primary tracking-tighter glow-text mb-4 opacity-0 animate-fade-in stagger-2"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  PREDICTIVE
                </h1>
                <div className="h-1 w-full bg-gradient-to-r from-transparent via-primary to-transparent rounded-full opacity-0 animate-fade-in stagger-3" />
              </div>
              <p className="text-lg sm:text-2xl text-muted-foreground font-mono tracking-wide opacity-0 animate-fade-in stagger-3">
                Don&apos;t react. <span className="text-primary font-bold">Anticipate.</span>
              </p>
            </div>

            <div className="space-y-5 text-left bg-gradient-to-br from-card/60 to-card/30 border border-border/50 rounded-2xl p-5 sm:p-8 backdrop-blur-sm shadow-2xl opacity-0 animate-fade-in stagger-4">
              <div className="space-y-4 text-sm sm:text-base leading-relaxed">
                <div className="flex items-start gap-3">
                  <Target className="h-4 w-4 sm:h-5 sm:w-5 text-primary mt-0.5 shrink-0" />
                  <p className="text-foreground/90">
                    Synchronize with events <span className="text-primary font-semibold">before they occur</span>. Press{" "}
                    <kbd className="px-2 py-1 bg-secondary text-secondary-foreground rounded-md text-xs font-mono border border-border">
                      SPACE
                    </kbd>{" "}
                    or tap to anticipate.
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5 text-accent mt-0.5 shrink-0" />
                  <p className="text-foreground/90">
                    Watch for <span className="text-accent font-semibold">visual hints</span> &mdash; ripples and geometric
                    distortions foreshadow events. Closer timing yields richer harmony.
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <Zap className="h-4 w-4 sm:h-5 sm:w-5 text-primary mt-0.5 shrink-0" />
                  <p className="text-foreground/90">
                    Your <span className="text-primary font-semibold">predictive field</span> grows with each correct
                    anticipation. Build streaks to enter a flow state.
                  </p>
                </div>
              </div>
            </div>

            <div className="opacity-0 animate-fade-in stagger-5">
              <Button
                size="lg"
                onClick={startGame}
                className="pointer-events-auto text-base sm:text-lg px-8 sm:px-10 py-6 sm:py-7 bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-primary-foreground font-bold tracking-wide shadow-lg hover:shadow-primary/50 transition-all duration-300 hover:scale-105 rounded-xl"
              >
                <Play className="mr-2 h-5 w-5 sm:h-6 sm:w-6" />
                Begin Synchronization
              </Button>
            </div>
          </div>
        </div>
      )}

      {gameState === "results" && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-background/98 via-background/95 to-background/98 backdrop-blur-lg z-20">
          <div className="text-center max-w-lg px-6 sm:px-8 space-y-8 sm:space-y-10">
            <div className="space-y-3 animate-fade-in">
              <div className="font-mono text-[10px] sm:text-xs text-muted-foreground tracking-[0.3em] uppercase">
                Session Complete
              </div>
              <h2
                className="text-4xl sm:text-5xl font-black text-primary tracking-tight glow-text"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {score.toLocaleString()}
              </h2>
              <div className={`text-lg sm:text-xl font-mono tracking-wider ${getPerformanceColor(anticipationAccuracy)}`}>
                {getPerformanceLabel(anticipationAccuracy)}
              </div>
              <div className="h-0.5 w-32 mx-auto bg-gradient-to-r from-transparent via-primary/50 to-transparent rounded-full" />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4 opacity-0 animate-fade-in stagger-2">
              <div className="bg-card/40 border border-border/40 rounded-xl p-3 sm:p-4 backdrop-blur-sm">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Target className="h-3.5 w-3.5 text-primary" />
                  <span className="text-[10px] sm:text-xs font-mono text-muted-foreground tracking-wider uppercase">Accuracy</span>
                </div>
                <div className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">{anticipationAccuracy.toFixed(1)}%</div>
              </div>
              <div className="bg-card/40 border border-border/40 rounded-xl p-3 sm:p-4 backdrop-blur-sm">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Zap className="h-3.5 w-3.5 text-primary" />
                  <span className="text-[10px] sm:text-xs font-mono text-muted-foreground tracking-wider uppercase">Level</span>
                </div>
                <div className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">{level}</div>
              </div>
              <div className="bg-card/40 border border-border/40 rounded-xl p-3 sm:p-4 backdrop-blur-sm">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Flame className="h-3.5 w-3.5 text-orange-400" />
                  <span className="text-[10px] sm:text-xs font-mono text-muted-foreground tracking-wider uppercase">Best Streak</span>
                </div>
                <div className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">{bestStreak}</div>
              </div>
              <div className="bg-card/40 border border-border/40 rounded-xl p-3 sm:p-4 backdrop-blur-sm">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Award className="h-3.5 w-3.5 text-accent" />
                  <span className="text-[10px] sm:text-xs font-mono text-muted-foreground tracking-wider uppercase">Anticipations</span>
                </div>
                <div className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">{totalAnticipations}</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 opacity-0 animate-fade-in stagger-3">
              <Button
                size="lg"
                onClick={playAgain}
                className="pointer-events-auto w-full sm:w-auto px-8 py-6 bg-gradient-to-r from-primary to-accent hover:from-primary/90 hover:to-accent/90 text-primary-foreground font-bold tracking-wide shadow-lg hover:shadow-primary/50 transition-all duration-300 hover:scale-105 rounded-xl"
              >
                <RotateCcw className="mr-2 h-5 w-5" />
                Play Again
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={backToIntro}
                className="pointer-events-auto w-full sm:w-auto px-8 py-6 bg-card/50 backdrop-blur-md border-border/50 hover:bg-card hover:border-primary/50 transition-all duration-300 rounded-xl"
              >
                <ArrowRight className="mr-2 h-5 w-5" />
                Main Menu
              </Button>
            </div>
          </div>
        </div>
      )}

      {gameState === "playing" && (
        <div className="absolute bottom-4 sm:bottom-8 right-4 sm:right-8">
          <Button
            variant="outline"
            size="icon"
            onClick={endGame}
            className="pointer-events-auto h-10 w-10 sm:h-12 sm:w-12 bg-card/50 backdrop-blur-md border-border/50 hover:bg-card hover:border-primary/50 transition-all duration-300 hover:scale-110 rounded-xl shadow-lg"
            title="End Session"
          >
            <RotateCcw className="h-4 w-4 sm:h-5 sm:w-5" />
          </Button>
        </div>
      )}

      {gameState === "playing" && (
        <div
          className={`absolute bottom-4 sm:bottom-8 left-4 sm:left-8 pointer-events-none transition-opacity duration-1000 ${
            showHint ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="text-xs sm:text-sm text-muted-foreground font-mono tracking-wider bg-card/30 backdrop-blur-sm border border-border/30 rounded-lg px-3 py-1.5 sm:px-4 sm:py-2">
            <kbd className="text-primary font-bold">SPACE</kbd> / <kbd className="text-primary font-bold">TAP</kbd> to
            anticipate
          </div>
        </div>
      )}

      {gameState !== "playing" && (
        <div className="absolute bottom-4 sm:bottom-8 left-1/2 -translate-x-1/2 pointer-events-auto z-30">
          <a
            href="https://vers3dynamics.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] sm:text-xs text-muted-foreground/60 hover:text-primary font-mono tracking-wider transition-colors duration-300 bg-card/20 backdrop-blur-sm border border-border/20 hover:border-primary/30 rounded-lg px-3 py-1.5 sm:px-4 sm:py-2 hover:bg-card/40"
          >
            Created by <span className="text-primary font-semibold">Vers3Dynamics</span>
          </a>
        </div>
      )}
    </div>
  )
}
